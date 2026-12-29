/* מה ש-admin.js בודק לפני ששולחים, ומה שהמנהל קורא.
 *
 *   node supabase/tests/admin-ui.test.ts
 */
import fs from "node:fs";
import vm from "node:vm";
import { checkInput } from "../functions/admin-client/index.ts";

let failures = 0;
function check(name: string, got: unknown, want: unknown): void {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) return console.log("  ok   " + name);
  failures++; console.log("  FAIL " + name + "\n       got:  " + g + "\n       want: " + w);
}

const box: Record<string, any> = { crypto };
box.window = box;
vm.createContext(box);
vm.runInContext(fs.readFileSync(new URL("../../admin.js", import.meta.url), "utf8"), box);
const ui = box.adminUI;

const good = { first_name: " דנה ", habit_name: " קריאה ", weekly_target: "7", program_weeks: "8",
               start_date: "2027-01-03", identity_sentence: "אני מישהו ש", destination: "" };
const ROW = { first_name: "דנה", habit_name: "קריאה", weekly_target: 7, program_weeks: 8,
              start_date: "2027-01-03", identity_sentence: null, destination: null };
check("שורה", ui.checkClient(good).row, ROW);
check("הזהות נשמרת", ui.checkClient({ ...good, identity_sentence: "אני מישהו שקורא " }).row.identity_sentence, "אני מישהו שקורא");
for (const [k, v] of [["first_name", " "], ["habit_name", "א".repeat(41)], ["weekly_target", "0"], ["weekly_target", "8"],
  ["weekly_target", "2.5"], ["weekly_target", ""], ["program_weeks", "53"], ["start_date", ""]]) {
  const r = ui.checkClient({ ...good, [k]: v });
  check(k + "=" + v, [r.field, !!r.text, r.row === undefined], [k, true, true]);
}
check("שם משתמש", ["ab", "דנה", "a b c"].map((u) => ui.checkLogin(u, "12345678").field), ["username", "username", "username"]);
check("סיסמה קצרה", ui.checkLogin("dana", "1234567").field, "password");
check("סיסמה ארוכה", ui.checkLogin("dana", "x".repeat(73)).field, "password");
check("תקין", ui.checkLogin("dana", "12345678"), null);
check("סיסמה מוצעת", [ui.checkLogin("dana", ui.suggestPassword()), ui.suggestPassword() !== ui.suggestPassword()], [null, true]);
check("הדף והשרת מסכימים", checkInput({ action: "create_client", client: ui.checkClient(good).row, username: "dana", password: ui.suggestPassword() }), null);
check("סירובים", ["username-taken", "not-allowed", "failed"].map((s) => ui.say(s)),
  ["שם המשתמש הזה תפוס.", "רק מנהל יכול לעשות את זה.", "לא נשמר. אפשר לנסות שוב."]);
check("תשובה לא מוכרת אינה ״לא נשמר״", [ui.say(undefined), ui.say("unknown")].every((t) => t.startsWith("לא ברור אם נשמר")), true);
check("ההודעה ללקוח", ui.message("dana", "abcd2345"),
  "https://yuviyeger288.github.io/hatmada-checkin/\nשם משתמש: dana\nסיסמה: abcd2345");

console.log(failures ? "\n" + failures + " נכשלו" : "\nהכל עבר");
process.exit(failures ? 1 : 0);
