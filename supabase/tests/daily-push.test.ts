/* בדיקת הפונקציה ששולחת, בלי מפתחות אמיתיים ובלי מכשיר.
 *
 * ה-fetch הגלובלי מוחלף בבדל שמחזיר תשובות במקום שירות ההתראות
 * ובמקום המסד, ולכן אפשר לבדוק את ההיגיון כולו: מי נחסם, מה קורה
 * למנוי מת, ומה נרשם אחרי שליחה מוצלחת.
 * ההצפנה עצמה רצה כאן באמת — היא נבדקת מול ה-RFC ב-webpush.test.ts.
 *
 * **מה שהשתנה כשהתזכורות קיבלו שעה וטקסט משל עצמן:** אין יותר בדיקת
 * שעה בפונקציה, המסד מחזיר שורה לכל צירוף של תזכורת בשלה ומכשיר,
 * והסימון "נשלח" הוא לכל תזכורת ולא לכל מכשיר. שלוש ההבטחות החדשות
 * נעולות כאן: שתי תזכורות לאותה שעה שתיהן יוצאות, מכשיר שמת לא נוסה
 * שוב באותה הרצה, ותזכורת שמכשיר אחד קיבל מסומנת פעם אחת בלבד.
 *
 * להרצה:
 *   node supabase/tests/daily-push.test.ts
 */

let failures = 0;

function check(name: string, got: unknown, want: unknown): void {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("  ok   " + name);
  else {
    failures++;
    console.log("  FAIL " + name);
    console.log("       got:  " + g);
    console.log("       want: " + w);
  }
}

function ok(name: string, cond: boolean): void {
  if (cond) console.log("  ok   " + name);
  else { failures++; console.log("  FAIL " + name); }
}

function bytesToB64url(b: Uint8Array | ArrayBuffer): string {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/* מנוי תקין: המפתחות של המכשיר מדוגמת הבדיקה של RFC 8291, כדי
   שההצפנה האמיתית תרוץ על נתונים חוקיים */
const SUB = {
  endpoint: "https://push.example.net/push/abc123",
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};

/* מכשיר שני לאותו לקוח, לבדיקת הסימון */
const EP2 = "https://push.example.net/push/second-device";

const RID  = "aaaaaaaa-1111-1111-1111-111111111111";
const RID2 = "bbbbbbbb-2222-2222-2222-222222222222";

const SECRET = "sb_secret_test_only_not_a_real_key";

/* שורה אחת כמו ש-push_due_now מחזירה: מנוי + התזכורת שבשלה בשבילו */
interface Due {
  endpoint: string; p256dh: string; auth: string;
  reminder_id: string; what: string; why: string;
}

function dueRow(id: string, what: string, why = "", endpoint = SUB.endpoint): Due {
  return { ...SUB, endpoint, reminder_id: id, what, why };
}

/* ---------- סביבה מזויפת, נקבעת לפני הייבוא ---------- */

const pair = await crypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"],
) as CryptoKeyPair;
const vapidPub = bytesToB64url(await crypto.subtle.exportKey("raw", pair.publicKey));
const vapidPriv = String((await crypto.subtle.exportKey("jwk", pair.privateKey) as JsonWebKey).d);

process.env.SUPABASE_URL = "https://project.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = SECRET;
process.env.VAPID_PUBLIC_KEY = vapidPub;
process.env.VAPID_PRIVATE_KEY = vapidPriv;
process.env.VAPID_SUBJECT = "mailto:a@b.co";
process.env.SUPABASE_ANON_KEY = "sb_publishable_test";

/* ---------- בדל ל-fetch ---------- */

interface Call { kind: string; endpoint?: string; reminder?: string }

let calls: Call[] = [];
let due: Due[] = [];
let pushStatus = 201;
// כתובות שיכשלו, כדי לבדוק מכשיר אחד שנכשל מתוך שניים
let pushFail = new Set<string>();

// מסלול הבדיקה מדף הצוות
const COACH_TOKEN = "coach-jwt-not-a-real-one";
const COACH_UID = "11111111-1111-1111-1111-111111111111";
const CLIENT_ID = "22222222-2222-2222-2222-222222222222";
let targets: typeof SUB[] = [];
let mayTest = true;
let sample: Array<{ what: string; why: string }> = [];

const realFetch = globalThis.fetch;

globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(typeof input === "string" ? input : input.url);
  const body = init && init.body ? init.body : null;

  // קריאות למסד
  if (url.indexOf("/rest/v1/rpc/") > -1) {
    const fn = url.split("/rest/v1/rpc/")[1];
    const args = typeof body === "string" ? JSON.parse(body) : {};
    calls.push({ kind: fn, endpoint: args.p_endpoint, reminder: args.p_reminder });

    const headers = (init && init.headers) || {};
    if (headers["apikey"] !== SECRET) {
      return new Response("bad key", { status: 401 });
    }
    if (fn === "push_due_now") {
      return new Response(JSON.stringify(due), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }
    if (fn === "push_may_test") {
      ok("ההרשאה נבדקת על המשתמש והלקוח שנשלחו", args.p_user === COACH_UID && args.p_client === CLIENT_ID);
      return new Response(JSON.stringify(mayTest), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }
    if (fn === "push_targets_for") {
      return new Response(JSON.stringify(targets), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }
    if (fn === "push_sample_for") {
      return new Response(JSON.stringify(sample), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(null, { status: 204 });
  }

  // אימות הטוקן של המלווה מול Supabase Auth
  if (url.indexOf("/auth/v1/user") > -1) {
    const h = (init && init.headers) || {};
    calls.push({ kind: "auth" });
    // המפתח הציבורי, לא הסודי — אין שום סיבה לשלוח את הסודי לכאן
    ok("אימות הטוקן נעשה עם המפתח הציבורי", h["apikey"] === "sb_publishable_test");
    if (String(h["Authorization"] || "") !== "Bearer " + COACH_TOKEN) {
      return new Response("bad token", { status: 401 });
    }
    return new Response(JSON.stringify({ id: COACH_UID }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
  }

  // שירות ההתראות
  calls.push({ kind: "push", endpoint: url });
  const h = (init && init.headers) || {};
  ok("כותרת ההצפנה נשלחה", h["Content-Encoding"] === "aes128gcm");
  ok("כותרת VAPID נשלחה", String(h["Authorization"] || "").indexOf("vapid t=") === 0);
  ok("גוף בינארי נשלח", init.body instanceof Uint8Array && init.body.length > 100);
  ok("TTL נשלח", String(h["TTL"] || "") === "3600");
  return new Response("", { status: pushFail.has(url) ? 500 : pushStatus });
}) as typeof fetch;

const mod = await import("../functions/daily-push/index.ts");

function post(body: unknown, auth = true): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth) headers["Authorization"] = "Bearer " + SECRET;
  return new Request("https://project.supabase.co/functions/v1/daily-push", {
    method: "POST", headers, body: JSON.stringify(body),
  });
}

/* ---------- 1. השעה בישראל, משני צדי שעון הקיץ ----------
   היא כבר לא שער לשליחה, אבל היא נרשמת ביומן ההרצה, ולכן נשארת
   נכונה בחורף ובקיץ. */

console.log("השעה בישראל");
check("חורף: 18:00 UTC הוא 20 בישראל",
  mod.israelHour(new Date("2026-01-15T18:00:00Z")), 20);
check("קיץ: 17:00 UTC הוא 20 בישראל",
  mod.israelHour(new Date("2026-07-15T17:00:00Z")), 20);
ok("ולכן אותה שעה מקומית היא שעת UTC אחרת בקיץ ובחורף",
  mod.israelHour(new Date("2026-01-15T17:00:00Z")) !==
  mod.israelHour(new Date("2026-07-15T17:00:00Z")));
check("חצות מוחזר כ-0 ולא כ-24",
  mod.israelHour(new Date("2026-01-15T22:00:00Z")), 0);

/* ---------- 2. השוואת הסוד ---------- */

console.log("אימות הקורא");
ok("סוד זהה עובר", mod.sameSecret("abc", "abc"));
ok("סוד שונה נדחה", !mod.sameSecret("abc", "abd"));
ok("אורך שונה נדחה", !mod.sameSecret("abc", "abcd"));
ok("ריק נדחה", !mod.sameSecret("", ""));

/* ---------- 2ב. הדרך השנייה: טוקן service_role ----------
   נוספה אחרי שהתברר שהפרויקט עבר למפתחות החדשים: הסביבה מחזיקה
   sb_secret_ בן 41 תווים וה-cron שולח JWT בן 219, ושני אלה לעולם לא
   יהיו שווים. הבדיקה הזאת נועלת את מה שכן מתקבל ומה שלא.

   החתימה כאן לא נבדקת בכוונה — זה תפקידו של שער הפלטפורמה, שמקובע
   ב-config.toml. הפונקציה בודקת את התביעה בלבד. */

function fakeJwt(payload: Record<string, unknown>, parts = 3): string {
  const b64 = (o: unknown) =>
    Buffer.from(JSON.stringify(o)).toString("base64")
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64(payload);
  return parts === 3 ? head + "." + body + ".sig" : head + "." + body;
}

console.log("טוקן service_role");
ok("service_role מתקבל", mod.serviceRoleJwt(fakeJwt({ role: "service_role" })));
ok("anon נדחה", !mod.serviceRoleJwt(fakeJwt({ role: "anon" })));
ok("authenticated נדחה", !mod.serviceRoleJwt(fakeJwt({ role: "authenticated" })));
ok("בלי role נדחה", !mod.serviceRoleJwt(fakeJwt({ sub: "123" })));
ok("טוקן בן שני חלקים נדחה", !mod.serviceRoleJwt(fakeJwt({ role: "service_role" }, 2)));
ok("מחרוזת שאינה טוקן נדחית", !mod.serviceRoleJwt("sb_secret_not_a_jwt"));
ok("ריק נדחה", !mod.serviceRoleJwt(""));
ok("גוף שאינו JSON נדחה", !mod.serviceRoleJwt("aaa.bbb.ccc"));

/* ---------- 3. מה שרואים על המסך של הטלפון ---------- */

console.log("הטקסט של ההתראה");
check("הכותרת היא מה שנכתב בתזכורת",
  mod.reminderText({ reminder_id: "x", what: "כושר קרבי", why: "" }).title, "כושר קרבי");
check("הגוף הוא ה„למה”",
  mod.reminderText({ reminder_id: "x", what: "כושר קרבי", why: "כדי לישון טוב" }).body,
  "כדי לישון טוב");
check("בלי „למה” הגוף ריק, ולא נוסח ברירת מחדל",
  mod.reminderText({ reminder_id: "x", what: "כושר קרבי" }).body, "");
check("תזכורת בלי טקסט בכלל מקבלת כותרת גיבוי",
  mod.reminderText({ reminder_id: "x", what: "   " }).title, "בונים התמדה");
check("התג הוא של התזכורת", mod.reminderText({ reminder_id: "abc", what: "x" }).tag, "bh-abc");
ok("ולכן שתי תזכורות שונות לא מחליפות אחת את השנייה על המסך",
  mod.reminderText({ reminder_id: "a", what: "x" }).tag !==
  mod.reminderText({ reminder_id: "b", what: "x" }).tag);

/* ---------- 4. בלי מפתח — נדחה ---------- */

console.log("בקשה בלי הרשאה");
calls = [];
let res = await mod.handler(post({}, false));
check("401", res.status, 401);
check("ולא נגענו במסד בכלל", calls.length, 0);

res = await mod.handler(new Request("https://x/y", {
  method: "POST", headers: { "Authorization": "Bearer wrong" }, body: "{}",
}));
check("מפתח שגוי גם הוא 401", res.status, 401);

/* ---------- 5. אין יותר בדיקת שעה ----------
   זה מה שהשתנה: הפונקציה לא שואלת מה השעה, היא שואלת את המסד מה בשל. */

console.log("אין יותר בדיקת שעה");
calls = [];
due = [];
res = await mod.handler(post({}));
let out = await res.json();
check("200 בכל שעה", res.status, 200);
ok("ואין יותר תשובת „not the hour”", out.skipped === undefined);
check("השאלה היחידה היא מה בשל", calls.map((c) => c.kind), ["push_due_now"]);

calls = [];
res = await mod.handler(post({ force: true }));
check("force עדיין מקובל ולא מפיל", res.status, 200);
check("ולא משנה כלום — אותה שאילתה", calls.map((c) => c.kind), ["push_due_now"]);

/* ---------- 6. שליחה מוצלחת ---------- */

console.log("שליחה מוצלחת");
calls = [];
due = [dueRow(RID, "מעקב אימונים")];
pushStatus = 201;
res = await mod.handler(post({}));
out = await res.json();
check("200", res.status, 200);
check("אחד היה צריך לקבל", out.due, 1);
check("אחד נשלח", out.sent, 1);
check("אף אחד לא נמחק", out.dropped, 0);
check("אף אחד לא נכשל", out.failed, 0);
check("הסדר: שאילתה, שליחה, סימון",
  calls.map((c) => c.kind), ["push_due_now", "push", "push_mark_reminder_sent"]);
check("הסימון הוא על אותה תזכורת", calls[2].reminder, RID);

/* ---------- 7. אין תזכורת בשלה ---------- */

console.log("אין תזכורת בשלה");
calls = [];
due = [];
res = await mod.handler(post({}));
out = await res.json();
check("לא נשלח כלום", out.sent, 0);
check("ולא נקראה שום שליחה", calls.map((c) => c.kind), ["push_due_now"]);

/* ---------- 8. שתי תזכורות לאותה שעה ----------
   זאת ההבטחה שהחליפה את "תזכורת אחת ליום": שתיהן יוצאות, ושתיהן
   מסומנות בנפרד. */

console.log("שתי תזכורות לאותה שעה");
calls = [];
due = [dueRow(RID, "מעקב אימונים"), dueRow(RID2, "כושר קרבי", "כדי לישון טוב")];
pushStatus = 201;
res = await mod.handler(post({}));
out = await res.json();
check("שתיהן נשלחו", out.sent, 2);
check("ושתיהן סומנו, כל אחת בנפרד",
  calls.filter((c) => c.kind === "push_mark_reminder_sent")
       .map((c) => c.reminder).sort(), [RID, RID2].sort());

/* ---------- 9. מנוי מת ---------- */

console.log("מנוי שמת");
calls = [];
due = [dueRow(RID, "מעקב אימונים")];
pushStatus = 410;
res = await mod.handler(post({}));
out = await res.json();
check("לא נחשב כנשלח", out.sent, 0);
check("נמחק", out.dropped, 1);
check("נקרא push_forget ולא סימון",
  calls.map((c) => c.kind), ["push_due_now", "push", "push_forget"]);

/* ---------- 10. מכשיר מת לא נוסה שוב באותה הרצה ----------
   בלי זה כל תזכורת בשלה הייתה פונה אליו מחדש ומוחקת שוב. */

console.log("מכשיר מת, ושתי תזכורות בשלות");
calls = [];
due = [dueRow(RID, "אחת"), dueRow(RID2, "שתיים")];
pushStatus = 410;
res = await mod.handler(post({}));
out = await res.json();
check("שתי שורות היו בשלות", out.due, 2);
check("אבל פנייה אחת בלבד לשירות", calls.filter((c) => c.kind === "push").length, 1);
check("ונמחק פעם אחת", out.dropped, 1);
ok("ושום תזכורת לא סומנה", calls.every((c) => c.kind !== "push_mark_reminder_sent"));

/* ---------- 11. שני מכשירים לאותה תזכורת, אחד נכשל ----------
   הסימון הוא לכל תזכורת ולא לכל מכשיר, ולכן היא נרשמת כנשלחה.
   זה מכוון: עדיף שמכשיר שנכשל לא יקבל היום מאשר שמכשיר שקיבל
   יקבל פעמיים. */

console.log("שני מכשירים לאותה תזכורת, אחד נכשל");
calls = [];
due = [dueRow(RID, "מעקב אימונים"), dueRow(RID, "מעקב אימונים", "", EP2)];
pushStatus = 201;
pushFail = new Set([EP2]);
res = await mod.handler(post({}));
out = await res.json();
check("אחד קיבל", out.sent, 1);
check("ואחד נכשל", out.failed, 1);
check("והתזכורת סומנה פעם אחת בלבד",
  calls.filter((c) => c.kind === "push_mark_reminder_sent").length, 1);
pushFail = new Set();

/* ---------- 12. כשל זמני ---------- */

console.log("כשל זמני בשירות ההתראות");
calls = [];
due = [dueRow(RID, "מעקב אימונים")];
pushStatus = 500;
res = await mod.handler(post({}));
out = await res.json();
check("נחשב ככשל", out.failed, 1);
check("לא נמחק ולא סומן", calls.map((c) => c.kind), ["push_due_now", "push"]);
ok("היומן מזכיר את שירות ההתראות",
  out.problems.length === 1 && out.problems[0].indexOf("push.example.net") === 0);
ok("והיומן לא מכיל את כתובת המכשיר",
  out.problems[0].indexOf("/push/abc123") === -1);

/* ================= תזכורת בדיקה מדף הצוות ================= */

function postTest(clientId: string | null, token: string | null = COACH_TOKEN): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = "Bearer " + token;
  const payload: Record<string, unknown> = { test: true };
  if (clientId) payload.client_id = clientId;
  return new Request("https://project.supabase.co/functions/v1/daily-push", {
    method: "POST", headers, body: JSON.stringify(payload),
  });
}

/* ---------- 13. נשלח — ובלי לסמן את התזכורת ---------- */

console.log("בדיקה מדף הצוות: נשלחת");
calls = []; targets = [SUB]; mayTest = true; pushStatus = 201;
sample = [{ what: "כושר קרבי", why: "כדי לישון טוב" }];
res = await mod.handler(postTest(CLIENT_ID));
out = await res.json();
check("200", res.status, 200);
check("נשלח", out.status, "sent");
check("מכשיר אחד", out.devices, 1);
check("אחד נשלח", out.sent, 1);
check("הסדר: אימות הטוקן, הרשאה, מכשירים, טקסט, שליחה",
  calls.map((c) => c.kind),
  ["auth", "push_may_test", "push_targets_for", "push_sample_for", "push"]);

// אלה הבדיקות המרכזיות של כל המסלול הזה
ok("שום תזכורת לא סומנה — זאת של היום לא בוטלה",
  calls.every((c) => c.kind !== "push_mark_reminder_sent"));
ok("ולא push_due_now — בדיקה נשלחת בכל שעה וגם למי שכבר דיווח",
  calls.every((c) => c.kind !== "push_due_now"));

/* ---------- 14. אין מכשיר רשום ---------- */

console.log("בדיקה כשאין מכשיר רשום ללקוח");
calls = []; targets = []; mayTest = true;
res = await mod.handler(postTest(CLIENT_ID));
out = await res.json();
check("no-device", out.status, "no-device");
check("אפס מכשירים", out.devices, 0);
ok("ולא נשלחה שום התראה", calls.every((c) => c.kind !== "push"));
ok("וגם לא נשלף טקסט — אין למי לשלוח",
  calls.every((c) => c.kind !== "push_sample_for"));

/* ---------- 15. לקוח בלי תזכורות — הבדיקה עדיין נשלחת ---------- */

console.log("בדיקה ללקוח שאין לו תזכורות");
calls = []; targets = [SUB]; mayTest = true; pushStatus = 201; sample = [];
res = await mod.handler(postTest(CLIENT_ID));
out = await res.json();
check("נשלח בכל זאת", out.status, "sent");
check("אחד נשלח", out.sent, 1);

/* ---------- 16. לקוח של מלווה אחר ---------- */

console.log("בדיקה על לקוח שאינו שלו");
calls = []; targets = [SUB]; mayTest = false;
res = await mod.handler(postTest(CLIENT_ID));
out = await res.json();
check("403", res.status, 403);
check("not-allowed", out.status, "not-allowed");
ok("לא נשלפו מכשירים ולא נשלח כלום",
  calls.every((c) => c.kind !== "push_targets_for" && c.kind !== "push"));

/* ---------- 17. בלי טוקן, ועם טוקן שגוי ---------- */

console.log("בדיקה בלי טוקן תקף");
calls = []; mayTest = true;
res = await mod.handler(postTest(CLIENT_ID, null));
check("401", res.status, 401);
ok("ולא נגענו במסד בכלל", calls.every((c) => c.kind !== "push_may_test"));

res = await mod.handler(postTest(CLIENT_ID, "some-other-token"));
check("טוקן שגוי גם הוא 401", res.status, 401);

calls = [];
res = await mod.handler(postTest(null));
check("בלי מזהה לקוח — 400", res.status, 400);
ok("ובלי לפנות לשום מקום", calls.length === 0);

/* ---------- 18. מסלול הבדיקה לא פתח את מסלול ה-cron ---------- */

console.log("המסלול הרגיל עדיין דורש את המפתח הסודי");
calls = []; due = [dueRow(RID, "מעקב אימונים")];
res = await mod.handler(new Request("https://x/y", {
  method: "POST",
  headers: { "Content-Type": "application/json", "Authorization": "Bearer " + COACH_TOKEN },
  body: JSON.stringify({}),
}));
check("טוקן של מלווה לא מפעיל שליחה לכולם", res.status, 401);
ok("ולא נשלח כלום", calls.every((c) => c.kind !== "push"));

/* ---------- 19. לפני שיובל הגדיר מפתחות ---------- */

console.log("בדיקה לפני שהוגדרו מפתחות VAPID");
const keptPub = process.env.VAPID_PUBLIC_KEY;
const keptPriv = process.env.VAPID_PRIVATE_KEY;
process.env.VAPID_PUBLIC_KEY = "";
process.env.VAPID_PRIVATE_KEY = "";
const nokey = await import("../functions/daily-push/index.ts?nokey");
calls = []; targets = [SUB]; mayTest = true;
res = await nokey.handler(postTest(CLIENT_ID));
out = await res.json();
check("200 — זאת תשובה ולא תקלה", res.status, 200);
check("no-key", out.status, "no-key");
ok("ולא נשלחה שום התראה", calls.every((c) => c.kind !== "push"));
process.env.VAPID_PUBLIC_KEY = keptPub;
process.env.VAPID_PRIVATE_KEY = keptPriv;

/* ---------- סיום ---------- */

globalThis.fetch = realFetch;

console.log("");
if (failures) {
  console.log(failures + " בדיקות נכשלו");
  process.exitCode = 1;
} else {
  console.log("כל הבדיקות עברו");
}
