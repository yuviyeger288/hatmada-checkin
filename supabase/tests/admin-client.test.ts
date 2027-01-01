/* הפונקציה שפותחת לקוח ומחליפה סיסמה, מול Supabase מזויף.
 *
 *   node supabase/tests/admin-client.test.ts
 */
let failures = 0;
function check(name: string, got: unknown, want: unknown): void {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) return console.log("  ok   " + name);
  failures++; console.log("  FAIL " + name + "\n       got:  " + g + "\n       want: " + w);
}

const SECRET = "sb_secret_test_only", PASS = "pass-word-77";
process.env.SUPABASE_URL = "https://project.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = SECRET;
process.env.SUPABASE_ANON_KEY = "sb_publishable_test";

interface Call { m: string; p: string; body: any; auth: string }
let calls: Call[] = [];
let coach: any[] = [], userOk = 200, cleanOk = true, createStatus = 200, createBody: any = {}, insertOk = true, deleteOk = true, linked: any[] = [], planOk = true, planNow: any[] = [];

globalThis.fetch = (async (url: any, init: any = {}) => {
  const p = String(url).replace("https://project.supabase.co", "");
  const m = init.method || "GET";
  calls.push({ m, p, body: init.body ? JSON.parse(init.body) : null, auth: new Headers(init.headers).get("authorization") || "" });
  const r = (s: number, b: unknown) => new Response(s === 204 ? null : JSON.stringify(b), { status: s });
  if (p === "/auth/v1/user") return r(userOk, { id: "uid-1" });
  if (p.startsWith("/rest/v1/coaches")) return r(200, coach);
  if (p === "/auth/v1/admin/users") return r(createStatus, createBody);
  if (p.startsWith("/auth/v1/admin/users/")) return m === "DELETE" ? r(deleteOk ? 200 : 500, {}) : r(200, {});
  if (p.startsWith("/rest/v1/answers")) return m === "GET" ? r(200, planNow) : r(planOk ? 201 : 500, [{}]);
  if (p.startsWith("/rest/v1/clients")) return m === "DELETE" ? r(cleanOk ? 200 : 500, []) : m === "POST" ? (insertOk ? r(201, [{ id: "client-9" }]) : r(409, { message: "x" })) : r(200, linked);
  return r(404, {});
}) as any;

const logged: string[] = [];
for (const k of ["log", "warn", "error", "info"] as const) {
  const real = console[k].bind(console);
  (console as any)[k] = (...a: unknown[]) => { logged.push(a.join(" ")); real(...a); };
}

const { handler, newCode } = await import("../functions/admin-client/index.ts");

function reset(): void {
  calls = []; coach = [{ id: "coach-1", is_admin: true }]; userOk = 200; cleanOk = true; insertOk = true; deleteOk = true;
  createStatus = 200; createBody = { id: "user-9" }; linked = [{ user_id: "user-7" }]; planOk = true; planNow = [];
}
const SITE = "https://yuviyeger288.github.io";
let bodies = "";
async function ask(body: unknown, over: Record<string, string | null> = {}, method = "POST") {
  const h: Record<string, string> = { authorization: "Bearer tok", origin: SITE };
  for (const [k, v] of Object.entries(over)) { if (v === null) delete h[k]; else h[k] = v; }
  const res = await handler(new Request("https://x/", { method, headers: h, body: method === "POST" ? JSON.stringify(body) : undefined }));
  const text = await res.text(); bodies += text;
  return { s: res.status, b: text ? JSON.parse(text) : null, h: res.headers };
}
const writes = () => calls.filter((c) => c.m !== "GET").map((c) => c.m + " " + c.p);

const CLIENT = { first_name: "דנה", habit_name: "קריאה", weekly_target: 7, program_weeks: 8, start_date: "2027-01-03", identity_sentence: null, destination: null };
const create = (c: any = {}, o: any = {}) => ({ action: "create_client", client: { ...CLIENT, ...c }, username: "dana", password: PASS, ...o });
const setPw = { action: "set_password", client_id: "22222222-2222-2222-2222-222222222222", password: PASS };

console.log("CORS");
for (const o of [SITE, "http://localhost:8777"]) {
  reset(); const r = await ask(null, { origin: o }, "OPTIONS");
  check(o, [r.s, r.h.get("access-control-allow-origin")], [204, o]);
  check("הכותרות", ["authorization", "apikey", "content-type"].every((x) => r.h.get("access-control-allow-headers")!.includes(x)), true);
}
reset(); check("מקור אחר", (await ask(null, { origin: "https://evil.example" }, "OPTIONS")).h.get("access-control-allow-origin"), null);
reset(); check("גם תשובה רגילה נושאת", (await ask(create())).h.get("access-control-allow-origin"), SITE);

console.log("מי מורשה");
for (const [name, set, over, http] of [
  ["בלי טוקן", () => {}, { authorization: null }, 401], ["טוקן שנדחה", () => { userOk = 401; }, {}, 401],
  ["מלווה רגיל", () => { coach = [{ id: "c", is_admin: false }]; }, {}, 403], ["לא מלווה", () => { coach = []; }, {}, 403],
] as Array<[string, () => void, any, number]>)
  for (const b of [create(), setPw]) {
    reset(); set(); const r = await ask(b, over);
    check(name + " · " + b.action, [r.s, r.b.status, writes()], [http, http === 401 ? "signed-out" : "not-allowed", []]);
  }
reset(); userOk = 503; check("Auth למטה אינו סירוב", [(await ask(create())).s, writes()], [500, []]);

console.log("יצירה");
reset(); let r = await ask(create());
check("התשובה", [r.s, r.b], [200, { status: "ok", client_id: "client-9" }]);
check("הסדר", writes(), ["POST /auth/v1/admin/users", "POST /rest/v1/clients"]);
const w = calls.filter((c) => c.m === "POST");
check("המשתמש", w[0].body, { email: "dana@hatmada.local", password: PASS, email_confirm: true });
check("המפתח הסודי", w[0].auth, "Bearer " + SECRET);
const { code, ...row } = w[1].body;
check("השורה", row, { ...CLIENT, coach_id: "coach-1", user_id: "user-9", login_name: "dana" });
check("הקוד", /^[a-km-np-z2-9]{12}$/.test(code), true);
reset(); await ask(create({ code: "mine", coach_id: "other", user_id: "steal" }));
check("שדות זרים לא עוברים", [calls.at(-1)!.body.coach_id, calls.at(-1)!.body.user_id, calls.at(-1)!.body.code !== "mine"], ["coach-1", "user-9", true]);

reset(); createStatus = 422; createBody = { error_code: "email_exists" }; r = await ask(create());
check("שם תפוס", [r.s, r.b.status, writes().length], [409, "username-taken", 1]);
reset(); createStatus = 422; createBody = { error_code: "weak_password" }; r = await ask(create());
check("סיסמה חלשה", [r.s, r.b], [400, { status: "bad-request", field: "password" }]);
reset(); createStatus = 500; r = await ask(create()); check("תקלה ביצירה", [r.s, r.b.status, writes().length], [500, "failed", 1]);
reset(); insertOk = false; r = await ask(create());
check("הלקוח נכשל, הכול נמחק", [r.s, r.b.status, writes().slice(2)],
  [500, "failed", ["DELETE /rest/v1/clients?user_id=eq.user-9", "DELETE /auth/v1/admin/users/user-9"]]);
reset(); insertOk = false; deleteOk = false; r = await ask(create());
check("גם המחיקה נכשלה: ניסיון שני ואמת", [r.s, r.b.status, writes().filter((x) => x.startsWith("DELETE /auth")).length], [500, "name-stuck", 2]);
reset(); insertOk = false; cleanOk = false; r = await ask(create());
check("לא ידוע אם השורה קיימת: המשתמש נשאר", [r.s, r.b.status, writes().some((x) => x.startsWith("DELETE /auth"))], [500, "unknown", false]);

console.log("התוכנית של ההרגל הראשון");
const PLAN = { when_where: " ב-22:00 ", anchor: "אחרי שאצחצח", environment: "", starter: "עמוד אחד", days: [4, 0, 0, 2] };
const SLOT = { d: 0, from: "14:00", to: "15:00", where: "בבית", after: "אחרי ש" };
const CLEAN = { when_where: "ב-22:00", anchor: "אחרי שאצחצח", environment: "", starter: "עמוד אחד", days: [0, 2, 4] };
reset(); r = await ask(create({}, { plan: { ...PLAN, evil: 1 } }));
check("נשמרת עם הלקוח", [r.s, calls.at(-1)!.m + " " + calls.at(-1)!.p.split("?")[0], calls.at(-1)!.body],
  [200, "POST /rest/v1/answers", { client_id: "client-9", task_key: "habit:main", data: CLEAN }]);
reset(); planOk = false; r = await ask(create({}, { plan: PLAN }));
check("נכשלה: הכול נמחק", [r.s, r.b.status, writes().slice(-2)], [500, "failed", ["DELETE /rest/v1/clients?user_id=eq.user-9", "DELETE /auth/v1/admin/users/user-9"]]);
const CID = "22222222-2222-2222-2222-222222222222";
reset(); planNow = [{ data: { friction: "תיק", starter: "ישן" } }]; r = await ask({ action: "save_plan", client_id: CID, plan: PLAN });
check("לקוח קיים: הבונוסים נשמרים", [r.s, calls.at(-1)!.body.data], [200, { friction: "תיק", starter: "", ...CLEAN }]);
reset(); r = await ask({ action: "save_plan", client_id: CID, plan: { ...PLAN, slots: [{ ...SLOT, evil: 1 }] } });
check("שעות לכל יום", [r.s, calls.at(-1)!.body.data.slots], [200, [SLOT]]);
for (const plan of [{ ...PLAN, slots: [{ ...SLOT, d: 9 }] }, { ...PLAN, slots: [{ ...SLOT, from: "25:00" }] }, { ...PLAN, slots: Array(8).fill(SLOT) }, { ...PLAN, anchor: "x".repeat(1501) }, { ...PLAN, days: [7] }, "x"]) {
  reset(); r = await ask({ action: "save_plan", client_id: CID, plan }); check("תוכנית פסולה", [r.s, r.b.field, writes()], [400, "plan", []]);
}
reset(); coach = []; r = await ask({ action: "save_plan", client_id: CID, plan: PLAN }); check("לא מנהל", [r.s, writes()], [403, []]);

console.log("שדות פסולים");
for (const [f, b] of [
  ["first_name", create({ first_name: " " })], ["habit_name", create({ habit_name: "א".repeat(41) })],
  ["weekly_target", create({ weekly_target: 0 })], ["weekly_target", create({ weekly_target: 8 })], ["weekly_target", create({ weekly_target: 2.5 })],
  ["program_weeks", create({ program_weeks: 0 })], ["program_weeks", create({ program_weeks: 53 })],
  ["start_date", create({ start_date: "2027-02-31" })], ["start_date", create({ start_date: "" })],
  ["username", create({}, { username: "ab" })], ["username", create({}, { username: "Dana" })], ["username", create({}, { username: "דנה" })],
  ["password", create({}, { password: "1234567" })], ["password", create({}, { password: "x".repeat(73) })], ["password", { ...setPw, password: "1234567" }],
  ["client_id", { ...setPw, client_id: "x&select=*" }], ["action", { action: "nope" }],
] as Array<[string, any]>) {
  reset(); r = await ask(b); check(f, [r.s, r.b, writes()], [400, { status: "bad-request", field: f }, []]);
}

console.log("סיסמה חדשה");
reset(); r = await ask(setPw);
check("נשלחת סיסמה בלבד", [r.s, writes(), calls.at(-1)!.body], [200, ["PUT /auth/v1/admin/users/user-7"], { password: PASS }]);
reset(); linked = [{ user_id: null }]; r = await ask(setPw);
check("בלי משתמש", [r.s, r.b.field, writes()], [400, "client_id", []]);

console.log("סודות");
check("הסיסמה לא חוזרת ולא נרשמת", (bodies + logged.join()).includes(PASS), false);
check("המפתח לא חוזר", bodies.includes(SECRET), false);
const codes = new Set(Array.from({ length: 1000 }, newCode));
check("1000 קודים שונים ותקינים", [codes.size, [...codes].every((c) => /^[a-km-np-z2-9]{12}$/.test(c))], [1000, true]);

console.log(failures ? "\n" + failures + " נכשלו" : "\nהכל עבר");
process.exit(failures ? 1 : 0);
