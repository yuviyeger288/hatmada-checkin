/* לקוח חדש עם כניסה, והחלפת סיסמה — מדף הניהול, למנהל בלבד.
 *
 * יצירת משתמש דורשת את המפתח הסודי, ולכן היא לא יכולה לקרות בדפדפן.
 * כל שאר העריכה נכתבת ישירות למסד עם הטוקן של המנהל, ולא עוברת כאן.
 *
 *   create_client  → משתמש מאושר, ואז שורת לקוח שמחוברת אליו. אם השורה
 *                    נכשלת המשתמש נמחק, כדי שלא יישאר חצי לקוח.
 *   set_password   → סיסמה חדשה למשתמש שכבר מחובר ללקוח.
 *   save_plan      → שש השאלות של ההרגל הראשון, ללקוח קיים. הן נשמרות
 *                    ב-answers, שהמלווה רשאי רק לקרוא, ולכן זה עובר כאן.
 *
 * הסיסמה לא חוזרת בתשובה ולא נכתבת ליומן. **אין בקובץ הזה הדפסות,
 * ולא מוסיפים** — יומן הפונקציות נשמר בדשבורד.
 *
 * בלי ייבוא חיצוני, כמו daily-push: ייבוא שנשבר מתגלה רק בפריסה.
 */

function env(name: string): string {
  const g = globalThis as Record<string, any>;
  if (g.Deno && g.Deno.env && typeof g.Deno.env.get === "function") return g.Deno.env.get(name) || "";
  if (g.process && g.process.env) return g.process.env[name] || "";
  return "";
}

const BASE = env("SUPABASE_URL").replace(/\/+$/, "");
const SECRET_KEY =
  env("SUPABASE_SERVICE_ROLE_KEY") || env("SUPABASE_SECRET_KEY") || env("SB_SECRET_KEY");
const PUBLIC_KEY =
  env("SUPABASE_ANON_KEY") || env("SUPABASE_PUBLISHABLE_KEY") || env("SB_PUBLISHABLE_KEY");

const ORIGINS = ["https://yuviyeger288.github.io", "http://localhost:8777"];
const USER_DOMAIN = "@hatmada.local";

/* ---------- בדיקת הקלט ---------- */

function realDate(s: unknown): boolean {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const between = (v: unknown, lo: number, hi: number): boolean =>
  Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

const UUID = /^[0-9a-f-]{36}$/i;
const PLAN_KEYS = ["when_where", "anchor", "environment", "starter"];

/* רק השדות המוכרים, או null אם משהו לא תקין */
export function cleanPlan(p: any): Record<string, unknown> | null {
  if (!p || typeof p !== "object") return null;
  const out: Record<string, unknown> = {};
  for (const k of PLAN_KEYS) {
    if (text(p[k]).length > 1500) return null;
    out[k] = text(p[k]);
  }
  const days = p.days === undefined ? [] : p.days;
  if (!Array.isArray(days) || !days.every((d) => between(d, 0, 6))) return null;
  out.days = [...new Set(days as number[])].sort();
  if (p.slots !== undefined) {
    if (!Array.isArray(p.slots) || p.slots.length > 7) return null;
    const time = (t: unknown) => text(t) === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(text(t));
    const fits = (s: any) => s && between(s.d, -1, 6) && time(s.from) && time(s.to) &&
      text(s.where).length <= 300 && text(s.after).length <= 300;
    if (!p.slots.every(fits)) return null;
    out.slots = p.slots.map((s: any) => (
      { d: s.d, from: text(s.from), to: text(s.to), where: text(s.where), after: text(s.after) }));
  }
  return out;
}

/* שם השדה הראשון שאינו תקין, או null */
export function checkInput(b: Record<string, any>): string | null {
  if (b.action === "create_client") {
    const c = b.client || {};
    if (!text(c.first_name)) return "first_name";
    if (text(c.habit_name).length > 40) return "habit_name";
    if (!between(c.weekly_target, 1, 7)) return "weekly_target";
    if (!between(c.program_weeks, 1, 52)) return "program_weeks";
    if (!realDate(c.start_date)) return "start_date";
    if (typeof b.username !== "string" || !/^[a-z0-9._-]{3,20}$/.test(b.username)) return "username";
    if (b.plan !== undefined && !cleanPlan(b.plan)) return "plan";
  } else if (b.action === "save_plan") {
    if (!UUID.test(String(b.client_id || ""))) return "client_id";
    return cleanPlan(b.plan) ? null : "plan";
  } else if (b.action === "set_password") {
    if (!UUID.test(String(b.client_id || ""))) return "client_id";
  } else {
    return "action";
  }
  if (typeof b.password !== "string" || b.password.length < 8 || b.password.length > 72) return "password";
  return null;
}

/* הקוד לבדו נותן גישה לנתוני הלקוח, ולכן הוא ארוך ואקראי. אף אחד לא
   מקליד אותו. 32 תווים בדיוק, כך ש-5 ביטים נותנים בחירה אחידה. */
const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
export function newCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => ALPHABET[n & 31]).join("");
}

/* ---------- קריאות ל-Supabase ---------- */

function server(method: string, path: string, body?: unknown, prefer = "return=representation"): Promise<Response> {
  return fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "apikey": SECRET_KEY,
      "Authorization": "Bearer " + SECRET_KEY,
      "Prefer": prefer,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/* מזהה המלווה של הקורא, רק אם הוא מנהל. Supabase Auth קובע אם הטוקן
   אמיתי, והטבלה קובעת אם האדם מנהל. **401 ו-403 הן תשובות שונות:**
   על 401 הדף מחדש את הטוקן ושולח שוב, ועל 403 אין מה לנסות. */
const SIGNED_OUT: Answer = [401, { status: "signed-out" }];
const NOT_ADMIN: Answer = [403, { status: "not-allowed" }];

async function adminCoachId(req: Request): Promise<string | Answer> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return SIGNED_OUT;
  const who = await fetch(BASE + "/auth/v1/user", {
    headers: { "Authorization": "Bearer " + token, "apikey": PUBLIC_KEY || SECRET_KEY },
  });
  if (who.status >= 500 || who.status === 429) throw new Error("auth");
  if (!who.ok) return SIGNED_OUT;
  const uid = (await who.json()).id;
  if (typeof uid !== "string" || !uid) return SIGNED_OUT;

  const res = await server("GET", "/rest/v1/coaches?select=id,is_admin&user_id=eq." + encodeURIComponent(uid));
  if (!res.ok) throw new Error("coaches");
  const me = (await res.json())[0];
  return me && me.is_admin === true ? me.id : NOT_ADMIN;
}

/* ---------- שתי הפעולות ---------- */

type Answer = [number, Record<string, unknown>];
const FAILED: Answer = [500, { status: "failed" }];
const bad = (field: string): Answer => [400, { status: "bad-request", field }];

async function createClient(b: Record<string, any>, coachId: string): Promise<Answer> {
  const made = await server("POST", "/auth/v1/admin/users", {
    email: b.username + USER_DOMAIN,
    password: b.password,
    email_confirm: true,          // הדומיין לא מקבל דואר, אין מי שיאשר
  });
  const user = await made.json().catch(() => ({}));
  if (!made.ok || !user.id) {
    const why = user.error_code || user.code;
    if (why === "email_exists" || why === "user_already_exists") return [409, { status: "username-taken" }];
    if (why === "weak_password") return bad("password");
    return FAILED;
  }

  const c = b.client;
  let row: any = null;
  try {
    const res = await server("POST", "/rest/v1/clients", {
      first_name: text(c.first_name),
      habit_name: text(c.habit_name),
      weekly_target: c.weekly_target,
      program_weeks: c.program_weeks,
      start_date: c.start_date,
      identity_sentence: text(c.identity_sentence) || null,
      destination: text(c.destination) || null,
      code: newCode(),
      coach_id: coachId,
      user_id: user.id,
      login_name: b.username,
    });
    if (res.ok) row = (await res.json())[0];
    if (row && b.plan && !(await storePlan(row.id, cleanPlan(b.plan)!))) row = null;
  } catch { /* מטופל למטה, יחד עם תשובת שגיאה */ }

  if (!row) {
    return await undo(user.id);
  }
  return [200, { status: "ok", client_id: row.id }];
}

function storePlan(clientId: string, data: unknown): Promise<boolean> {
  return server("POST", "/rest/v1/answers?on_conflict=client_id,task_key",
    { client_id: clientId, task_key: "habit:main", data }, "resolution=merge-duplicates")
    .then((r) => r.ok);
}

async function savePlan(b: Record<string, any>): Promise<Answer> {
  const res = await server("GET", "/rest/v1/answers?select=data&task_key=eq.habit:main&client_id=eq." + b.client_id);
  if (!res.ok) return FAILED;
  // באותה שורה יושבים גם הבונוסים של הלקוח, ואסור לדרוס אותם
  const now = (await res.json())[0];
  return (await storePlan(b.client_id, { ...(now && now.data), ...cleanPlan(b.plan) })) ? [200, { status: "ok" }] : FAILED;
}

/* מבטל יצירה שנכשלה. השורה נמחקת ראשונה: ייתכן שהיא נכתבה ורק התשובה
   אבדה, ואז מחיקת המשתמש לבדו הייתה משאירה לקוח בלי כניסה. */
async function undo(userId: string): Promise<Answer> {
  const gone = (path: string) => server("DELETE", path).then((r) => r.ok, () => false);
  if (!(await gone("/rest/v1/clients?user_id=eq." + userId))) return [500, { status: "unknown" }];
  const user = "/auth/v1/admin/users/" + userId;
  if ((await gone(user)) || (await gone(user))) return FAILED;
  return [500, { status: "name-stuck" }];
}

async function setPassword(b: Record<string, any>): Promise<Answer> {
  const res = await server("GET", "/rest/v1/clients?select=user_id&id=eq." + b.client_id);
  if (!res.ok) return FAILED;
  const c = (await res.json())[0];
  if (!c || !c.user_id) return bad("client_id");

  const done = await server("PUT", "/auth/v1/admin/users/" + c.user_id, { password: b.password });
  if (done.ok) return [200, { status: "ok" }];
  const why = await done.json().catch(() => ({}));
  return (why.error_code || why.code) === "weak_password" ? bad("password") : FAILED;
}

/* ---------- השער ---------- */

export async function handler(req: Request): Promise<Response> {
  const origin = req.headers.get("origin") || "";
  const headers: Record<string, string> = { "Content-Type": "application/json", "Vary": "Origin" };
  if (ORIGINS.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] = "authorization, apikey, content-type";
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
  }
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const say = ([status, body]: Answer) => new Response(JSON.stringify(body), { status, headers });

  try {
    if (!BASE || !SECRET_KEY) return say(FAILED);
    const coachId = await adminCoachId(req);
    if (typeof coachId !== "string") return say(coachId);

    const body = (await req.json().catch(() => null)) || {};
    const field = checkInput(body);
    if (field) return say(bad(field));

    return say(
      body.action === "create_client" ? await createClient(body, coachId)
      : body.action === "save_plan" ? await savePlan(body)
      : await setPassword(body));
  } catch {
    return say(FAILED);
  }
}

// נרשם רק כשרצים באמת על Deno, כדי שהקובץ יהיה גם בר-ייבוא לבדיקה
const D = (globalThis as Record<string, any>).Deno;
if (D && typeof D.serve === "function") D.serve(handler);
