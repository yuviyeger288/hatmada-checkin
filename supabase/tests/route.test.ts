/* מסלול ההרגל: שש שאלות, ולכל אחת הסבר קצר והסבר מלא שנפתחים.
 *   node supabase/tests/route.test.ts
 */
import fs from "node:fs";
import vm from "node:vm";
const read = (f: string) => fs.readFileSync(new URL("../../" + f, import.meta.url), "utf8");
const app = read("app.js"), css = read("styles.css"), html = read("index.html");
let failures = 0;
function check(name: string, got: unknown, want: unknown): void {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) return console.log("  ok   " + name);
  failures++; console.log("  FAIL " + name + "\n       got:  " + g + "\n       want: " + w);
}
const steps = vm.runInNewContext("(" + app.match(/var PLAN_STEPS = (\[[\s\S]*?\n  \]);/)![1] + ")");
check("שש שאלות", steps.map((s: any) => s.key), ["identity", "name", "when_where", "anchor", "environment", "starter"]);
check("עיצוב הסביבה לבדו", steps[4].tool, "עיצוב הסביבה");
check("לכל אחת הסבר מלא, ארוך מהקצר", steps.every((s: any) => s.more && s.more.length > s.hint.length), true);
check("המשפטים שנפסלו ירדו", ["עם מצלמה", "לא שכנעו", "הגודל הנכון"].filter((x) => JSON.stringify(steps).includes(x)), []);
// display:flex גובר על hidden, ולכן ״להיזכר״ היה פתוח תמיד
check("הסבר סגור באמת סגור", /\.plan-hint\[hidden\]\{display:none\}/.test(css), true);
check("יש כפתור להסבר מלא", ["plan-more-btn", "plan-more"].every((id) => html.includes('id="' + id + '"')), true);
console.log(failures ? "\n" + failures + " נכשלו" : "\nהכל עבר");
process.exit(failures ? 1 : 0);
