/* הנוסחים לפי ההרגל. ההבטחה החשובה: מי שההרגל שלו הוא אימון רואה
 * בדיוק את מה שכתוב ב-index.html, מילה במילה.
 *
 * app.js אינו מודול, ולכן הפונקציה נחתכת ממנו בין שני סימונים.
 *
 *   node supabase/tests/words.test.ts
 */
import fs from "node:fs";
import vm from "node:vm";

const read = (f: string) => fs.readFileSync(new URL("../../" + f, import.meta.url), "utf8");
const app = read("app.js"), html = read("index.html");
let failures = 0;
function check(name: string, got: unknown, want: unknown): void {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) return console.log("  ok   " + name);
  failures++; console.log("  FAIL " + name + "\n       got:  " + g + "\n       want: " + w);
}
const ok = (name: string, c: boolean) => check(name, c, true);

const m = app.match(/\/\* ==words-start== \*\/([\s\S]*?)\/\* ==words-end== \*\//);
ok("הסימונים קיימים ב-app.js", !!m);
if (m) {
  const habitWords = vm.runInNewContext("(function(){" + m[1] + "; return habitWords;})()");
  for (const n of ["", "  ", "אימון", " אימון ", undefined, null]) check("אימון: " + JSON.stringify(n), habitWords(n).training, true);
  const t = habitWords(""), r = habitWords("  קריאה ");
  check("שם", [t.name, r.name, r.training], ["", "קריאה", false]);
  const KEYS = ["q1", "yes", "no", "none", "q2", "q3", "weaveQ", "weavePh", "startQ", "startPh", "trackPh", "trackEx", "remPh"];
  for (const k of KEYS) {
    ok("ב-index.html: " + k, html.includes(t[k]));
    const ph = k.endsWith("Ph");
    const re = new RegExp("data-w" + (ph ? "-ph" : "") + '="' + k + '"[^>]*' + (ph ? "" : ">([^<]*)<"));
    const hit = html.match(re);
    ok("מסומן בדף: " + k, !!hit && (ph || hit[1] === t[k]));
  }
  check("שאלות ההרגל", [r.q1, r.yes, r.no, r.none, r.q2, r.q3],
    ["ביצעת היום?", "כן, ביצעתי", "לא ביצעתי", "לא היה מתוכנן היום", "מה היה קשה היום?", "מה גרם לך לבצע, או לא לבצע?"]);
  check("מפתחות זהים", Object.keys(t).sort(), Object.keys(r).sort());
  ok("הרגל אחר לא מזכיר אימון", !JSON.stringify(Object.values(r)).includes("אימון"));
  check("מונה", [t.stackReady(3), r.stackReady(3)], ["3 אימונים מוכנים.", "3 מוכנים."]);
}
console.log(failures ? "\n" + failures + " נכשלו" : "\nהכל עבר");
process.exit(failures ? 1 : 0);
