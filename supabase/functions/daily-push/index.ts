/* התזכורות — הפונקציה ששולחת.
 *
 * pg_cron קורא לה כל חמש דקות, והמסד הוא שמחליט מה בשל: לכל תזכורת
 * שעה ואילו ימים משל עצמה, ו-push_due_now() מחזירה בדיוק את מה שהגיע
 * זמנו. **אין כאן יותר בדיקת שעה**, ובכוונה — שעה אחת מקודדת בפונקציה
 * היתה כל העניין של הגרסה הקודמת, שבה היתה תזכורת אחת ב-21:00.
 *
 * שלוש ההחלטות שהיא מקיימת, וכולן יושבות במסד ולא כאן:
 *   1. "רק אם עוד לא דיווח" חל על התזכורת שמסומנת skip_if_done, ולא
 *      על כולן. ל"כושר קרבי ב-18:00" אין קשר לשאלה אם הלקוח דיווח.
 *   2. פעם אחת ביום לכל תזכורת. push_mark_reminder_sent() רושם זאת,
 *      ולכן גם הרצה נוספת באותו יום לא תשלח שוב.
 *   3. חלון השלמה של חצי שעה, אם הרצה אחת נפלה.
 *
 * אין כאן שום ייבוא חיצוני בכוונה: ההצפנה ב-webpush.ts כתובה מעל
 * Web Crypto, והקריאות למסד הן fetch רגיל. ייבוא שנשבר מתגלה רק בפריסה.
 */

import { send, type Subscription, type Vapid } from "./webpush.ts";

/* ---------- סביבה, בלי להניח איזה runtime זה ---------- */

function env(name: string): string {
  const g = globalThis as Record<string, any>;
  if (g.Deno && g.Deno.env && typeof g.Deno.env.get === "function") {
    return g.Deno.env.get(name) || "";
  }
  if (g.process && g.process.env) return g.process.env[name] || "";
  return "";
}

/* Supabase מזריק את שני אלה לבד. השם של המפתח הסודי השתנה בין
   גרסאות של הפלטפורמה, ולכן נבדקים כמה שמות לפי הסדר. */
const PROJECT_URL = env("SUPABASE_URL");
const SECRET_KEY =
  env("SUPABASE_SERVICE_ROLE_KEY") ||
  env("SUPABASE_SECRET_KEY") ||
  env("SB_SECRET_KEY");

/* המפתח הציבורי, לאימות הטוקן של המלווה מול Supabase Auth בלבד */
const PUBLIC_KEY =
  env("SUPABASE_ANON_KEY") ||
  env("SUPABASE_PUBLISHABLE_KEY") ||
  env("SB_PUBLISHABLE_KEY");

const VAPID: Vapid = {
  publicKey: env("VAPID_PUBLIC_KEY"),
  privateKey: env("VAPID_PRIVATE_KEY"),
  subject: env("VAPID_SUBJECT") || "mailto:push@hatmada.invalid",
};

/* PUSH_HOUR, PUSH_TITLE ו-PUSH_BODY ירדו. השעה והטקסט של כל תזכורת
   יושבים בשורה שלה בטבלת reminders, ושם הלקוח או המלווה קובעים אותם.
   מי שהגדיר אותם כמשתני סביבה לפני השינוי — הם פשוט לא נקראים יותר. */

/* כותרת למקרה שהתזכורת הגיעה בלי טקסט. לא אמור לקרות — what הוא
   not null במסד — וזה גיבוי כדי שלא תצא התראה בלי כותרת בכלל. */
const FALLBACK_TITLE = "בונים התמדה";

/* תזכורת הבדיקה אומרת שהיא בדיקה. היא נשלחת למלווה, לא ללקוח. */
const TEST_TEXT = {
  title: "בדיקה",
  body: "ככה נראית התזכורת.",
};

/* ---------- השעה בישראל ---------- */

/* למה הפונקציה נקראת כל שעה ולא פעם ביום: pg_cron מתזמן לפי שעון
   השרת, שהוא UTC, ולכן "פעם ביום ב-18:00 UTC" זז שעה אחורה וקדימה
   פעמיים בשנה עם שעון הקיץ בישראל. cron שרץ כל שעה, עם השוואה
   לשעה המקומית כאן, נותן שעה ישראלית קבועה כל השנה. */
export function israelHour(now: Date = new Date()): number {
  const s = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jerusalem",
    hour: "numeric",
    hourCycle: "h23",
  }).format(now);
  return parseInt(s, 10);
}

/* ---------- אימות הקורא ---------- */

/* השוואה שלא מדליפה את אורך ההתאמה דרך זמן התגובה */
export function sameSecret(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* הפונקציה בודקת את המפתח בעצמה, ולא נשענת רק על שער ה-JWT של
   הפלטפורמה. כך היא מוגנת גם אם נפרסה עם --no-verify-jwt. */
/* הדרך השנייה להיכנס: טוקן שהוא service_role.
 *
 * למה היא נחוצה — הפרויקט עבר למפתחות החדשים, ולכן Supabase מזריק
 * לפונקציה כ-SUPABASE_SERVICE_ROLE_KEY מפתח בפורמט sb_secret_ (41 תווים),
 * בזמן שה-cron שולח את ה-service_role JWT (219 תווים). שני אלה לעולם לא
 * יהיו שווים, וההשוואה לבדה החזירה 401 בכל הרצה.
 *
 * **למה זה בטוח:** supabase/config.toml מקבע verify_jwt = true, ולכן
 * הפלטפורמה כבר אימתה את החתימה לפני שהקוד הזה רץ, והתביעה role אמינה.
 * טוקן anon ייפול כאן, כי ה-role שלו אינו service_role.
 *
 * ⚠ אם verify_jwt יוחזר ל-false — למחוק את הפונקציה הזאת באותה נשימה.
 *   בלי השער אפשר להמציא טוקן עם role: "service_role" ולהפעיל שליחה
 *   לכל הלקוחות. */
export function serviceRoleJwt(token: string): boolean {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return false;
  try {
    const b = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(b + "=".repeat((4 - (b.length % 4)) % 4)));
    return !!claims && claims.role === "service_role";
  } catch {
    return false;
  }
}

function allowed(req: Request): boolean {
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const apikey = req.headers.get("apikey") || "";

  // הדרך הראשונה, ללא שינוי: המפתח הסודי עצמו, בהשוואה בזמן קבוע
  if (SECRET_KEY && (sameSecret(bearer, SECRET_KEY) || sameSecret(apikey, SECRET_KEY))) {
    return true;
  }

  return serviceRoleJwt(bearer) || serviceRoleJwt(apikey);
}

/* ---------- קריאות למסד ---------- */

async function rpc(fn: string, args: unknown): Promise<any> {
  const res = await fetch(PROJECT_URL.replace(/\/+$/, "") + "/rest/v1/rpc/" + fn, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": SECRET_KEY,
      "Authorization": "Bearer " + SECRET_KEY,
    },
    body: JSON.stringify(args),
  });
  if (!res.ok) {
    throw new Error("rpc " + fn + " → " + res.status + " " + (await res.text()).slice(0, 200));
  }
  return res.status === 204 ? null : await res.json();
}

/* ---------- מי הקורא ----------
   הפונקציה נפרסה עם verify_jwt=false (הנימוק ב-supabase/config.toml),
   ולכן אימות הטוקן של המלווה הוא שלנו. Supabase Auth הוא זה שקובע אם
   הטוקן אמיתי, ולא אנחנו. */

async function callerUserId(req: Request): Promise<string | null> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  // טוקן שהוא עצמו המפתח הסודי אינו משתמש מחובר
  if (sameSecret(token, SECRET_KEY)) return null;

  try {
    const res = await fetch(PROJECT_URL.replace(/\/+$/, "") + "/auth/v1/user", {
      headers: {
        "Authorization": "Bearer " + token,
        "apikey": PUBLIC_KEY || SECRET_KEY,
      },
    });
    if (!res.ok) return null;
    const user = await res.json();
    return (user && typeof user.id === "string" && user.id) || null;
  } catch {
    return null;
  }
}

/* ---------- ההרצה ---------- */

interface Summary {
  hour: number;
  due: number;
  sent: number;
  dropped: number;
  failed: number;
  // רק המוצא של שירות ההתראות, בלי הכתובת של המכשיר עצמו.
  // כתובת מנוי היא מזהה אישי ואין לה מה להופיע ביומן.
  problems: string[];
}

/* שורה אחת לכל צירוף של תזכורת בשלה ומכשיר רשום. לקוח עם שני
   מכשירים ושתי תזכורות בשלות מייצר ארבע שורות. */
interface DueRow extends Subscription {
  reminder_id: string;
  what: string;
  why: string;
}

/* מה שרואים על המסך של הטלפון.
   הכותרת היא מה שהלקוח כתב, והגוף הוא ה"למה". **גוף ריק נשאר ריק**
   ו-sw.js לא דוחף שורה משלו במקומו — תזכורת יכולה להיות כותרת בלבד.
   התג הוא לכל תזכורת בנפרד, אחרת שתיים לאותה שעה מחליפות אחת את
   השנייה ורק אחת נראית. */
export function reminderText(
  row: { reminder_id: string; what?: string; why?: string },
): Record<string, string> {
  return {
    title: String(row.what || "").trim() || FALLBACK_TITLE,
    body: String(row.why || "").trim(),
    tag: "bh-" + row.reminder_id,
  };
}

async function run(): Promise<Summary> {
  const out: Summary = {
    hour: israelHour(), due: 0, sent: 0, dropped: 0, failed: 0, problems: [],
  };

  const rows = (await rpc("push_due_now", {})) as DueRow[] | null;
  const due = rows || [];
  out.due = due.length;

  /* מכשיר שהשירות הודיע שהוא מת נמחק פעם אחת, ולא נוסה שוב באותה
     הרצה. בלי זה כל תזכורת בשלה היתה פונה אליו מחדש ומוחקת שוב. */
  const dead = new Set<string>();

  /* תזכורת נרשמת כנשלחה אם לפחות מכשיר אחד קיבל אותה, ואחרי שכל
     השורות שלה טופלו. הסימון הוא לכל תזכורת ולא לכל מכשיר, ולכן
     מכשיר שנכשל לא יקבל אותה היום — זה המחיר של לא לשלוח פעמיים
     למכשיר שכן קיבל, וזה המחיר הנכון. */
  const landed = new Set<string>();

  for (const row of due) {
    if (dead.has(row.endpoint)) continue;

    const r = await send(row, reminderText(row), VAPID);

    if (r.ok) { landed.add(row.reminder_id); out.sent++; continue; }

    if (r.gone) {
      dead.add(row.endpoint);
      await rpc("push_forget", { p_endpoint: row.endpoint });
      out.dropped++;
      continue;
    }

    out.failed++;
    let where = "?";
    try { where = new URL(row.endpoint).host; } catch { /* כתובת לא תקינה */ }
    out.problems.push(where + " → " + r.status + " " + r.detail);
  }

  for (const id of landed) {
    await rpc("push_mark_reminder_sent", { p_reminder: id });
  }

  return out;
}

/* ---------- תזכורת בדיקה, ללקוח אחד ----------
   שלושה הבדלים מהמסלול הרגיל, וכולם במתכוון:

   1. נשלח בכל שעה ולכל מכשיר רשום (push_targets_for ולא push_due_now),
      אחרת אי אפשר לבדוק ב-10 בבוקר או אחרי שדיווחת.
   2. **אין סימון "נשלח".** אם הבדיקה היתה מסמנת את התזכורת, זאת של
      אותו יום לא היתה יוצאת — והבדיקה היתה הורסת בדיוק את מה שהיא
      באה לבדוק.
   3. הטקסט הוא של התזכורת הפעילה הראשונה שלו, כדי שיהיה אפשר לראות
      איך היא תיראה בפועל — עם "בדיקה" בכותרת, שלא יהיה ספק מה זה. */

interface TestResult {
  status: "sent" | "no-device" | "no-key" | "failed";
  devices: number;
  sent: number;
  problems: string[];
}

async function runTest(clientId: string): Promise<TestResult> {
  const out: TestResult = { status: "failed", devices: 0, sent: 0, problems: [] };

  const rows = (await rpc("push_targets_for", { p_client: clientId })) as Subscription[] | null;
  const targets = rows || [];
  out.devices = targets.length;

  if (!targets.length) {
    out.status = "no-device";
    return out;
  }

  let text: Record<string, string> = { ...TEST_TEXT, tag: "bh-test" };
  try {
    const s = (await rpc("push_sample_for", { p_client: clientId })) as
      Array<{ what: string; why: string }> | null;
    const one = s && s.length ? s[0] : null;
    if (one && String(one.what || "").trim()) {
      text = {
        title: "בדיקה · " + String(one.what).trim(),
        body: String(one.why || "").trim() || TEST_TEXT.body,
        tag: "bh-test",
      };
    }
  } catch { /* אין תזכורות, או שהקריאה נפלה — נוסח הבדיקה הכללי יעשה */ }

  for (const sub of targets) {
    const r = await send(sub, text, VAPID);

    if (r.ok) { out.sent++; continue; }

    if (r.gone) {
      await rpc("push_forget", { p_endpoint: sub.endpoint });
      out.problems.push("מנוי שלא קיים יותר — נמחק");
      continue;
    }

    let where = "?";
    try { where = new URL(sub.endpoint).host; } catch { /* כתובת לא תקינה */ }
    out.problems.push(where + " → " + r.status + " " + r.detail);
  }

  out.status = out.sent > 0 ? "sent" : "failed";
  return out;
}

/* ---------- השער ---------- */

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function handler(req: Request): Promise<Response> {
  if (!PROJECT_URL || !SECRET_KEY) {
    return json({ error: "missing SUPABASE_URL or secret key" }, 500);
  }

  let body: Record<string, any> = {};
  try { body = (await req.json()) || {}; } catch { /* גוף ריק — ככה ה-cron קורא */ }

  const haveKeys = !!(VAPID.publicKey && VAPID.privateKey);

  /* ---- מסלול הבדיקה: מלווה מחובר, לקוח אחד ----
     כאן אין מפתח סודי, ולכן ההרשאה נבדקת פעמיים: Supabase Auth מאמת
     שהטוקן אמיתי, ו-push_may_test במסד קובע אם המלווה הזה אחראי על
     הלקוח הזה. אף אחת מהשתיים אינה בדפדפן. */
  if (body.test === true) {
    const clientId = String(body.client_id || "");
    if (!clientId) return json({ status: "bad-request" }, 400);

    const uid = await callerUserId(req);
    if (!uid) return json({ status: "not-allowed" }, 401);

    const may = await rpc("push_may_test", { p_user: uid, p_client: clientId });
    if (may !== true) return json({ status: "not-allowed" }, 403);

    // לפני שיובל סיים את ההגדרה אין מה לשלוח. זאת תשובה, לא תקלה.
    if (!haveKeys) return json({ status: "no-key", devices: 0, sent: 0, problems: [] });

    try {
      return json(await runTest(clientId));
    } catch (e) {
      return json({ status: "failed", devices: 0, sent: 0, problems: [String(e)] }, 500);
    }
  }

  /* ---- המסלול הרגיל: רק ה-cron, ורק עם המפתח הסודי ---- */
  if (!allowed(req)) return json({ error: "unauthorized" }, 401);
  if (!haveKeys) {
    return json({ error: "missing VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY" }, 500);
  }

  /* force התקבל עד עכשיו כדי לדלג על בדיקת השעה. **אין יותר בדיקת
     שעה** — כל תזכורת נושאת את שלה, ו-push_due_now() היא שמחליטה —
     ולכן הוא מקובל ומתעלמים ממנו, כדי שקריאה ידנית שנשמרה במקום
     כלשהו לא תיפול. אין לו מה לכפות: תזכורת שלא הגיע זמנה לא תצא
     גם ככה, וזה בכוונה — "לשלוח עכשיו" הוא כפתור הבדיקה. */

  try {
    return json(await run());
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
}

// נרשם רק כשרצים באמת על Deno, כדי שהקובץ יהיה גם בר-ייבוא לבדיקה
const D = (globalThis as Record<string, any>).Deno;
if (D && typeof D.serve === "function") D.serve(handler);
