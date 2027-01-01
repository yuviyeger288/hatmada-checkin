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
check("המשפטים שנפסלו ירדו", ["עם מצלמה", "לא שכנעו", "הגודל הנכון", "מול העיניים", "שמתחילה את זה", "הספר על הכרית"].filter((x) => JSON.stringify(steps).includes(x)), []);
// display:flex גובר על hidden, ולכן ״להיזכר״ היה פתוח תמיד
check("hidden תמיד מסתיר", /\n\[hidden\]\{display:none !important\}/.test(css), true);
check("יש כפתור להסבר מלא", ["plan-more-btn", "plan-more"].every((id) => html.includes('id="' + id + '"')), true);
const m = app.match(/\/\* ==tools-start== \*\/([\s\S]*?)\/\* ==tools-end== \*\//)![1];
const t = vm.runInNewContext("(function(){" + m + "; return { versionsOf, moveState, lines, remindAt: typeof remindAt === 'function' ? remindAt : () => 0 };})()");
check("גרסאות מהקל לקשה, בלי כפולות", t.versionsOf("נעליים", ["נעליים", " ", "עמוד", { t: "פרק" }]), ["נעליים", "עמוד", "פרק"]);
check("אין גרסאות", t.versionsOf(undefined, undefined), []);
check("שורות", t.lines("א\n\n ב "), ["א", "ב"]);
check("הזזה", ["2026-12-29", "2026-12-30", "2026-12-31"].map((day) => t.moveState({ day }, "2026-12-30")).concat(t.moveState(undefined, "x")), ["", "today", "later", ""]);
check("חצי שעה לפני", [["18:30", true], ["09:05", false], ["00:10", true], ["00:10", false]].map(([a, t]) => t2(a, t)),
  [["18:00", 0], ["08:35", 0], ["23:40", -1], ["00:00", 0]]);
function t2(at: any, tomorrow: any) { const r = t.remindAt(at, tomorrow); return [r.at, r.shift]; }
const pick = app.match(/\/\* ==pick-start== \*\/([\s\S]*?)\/\* ==pick-end== \*\//);
const pc = pick ? vm.runInNewContext("(function(){" + pick[1] + "; return pickCode;})()") : () => 0;
check("קישור חדש מנצח", [pc("a", "", ""), pc("b", "a", "a")], ["a", "b"]);
check("הקישור שצרוב באייקון לא מחזיר לקוח ישן", pc("a", "a", "b"), "b");
check("אייקון בלי חשבון שמור, ובלי קישור", [pc("a", "a", ""), pc("", "a", "b"), pc("", "", "")], ["a", "b", ""]);
const hl = vm.runInNewContext("(function(){" + app.match(/function habLine\(h\) \{[\s\S]*?\n  \}/)![0] + "; return habLine;})()");
check("מעל ההרגל: הזהות, ולא הצימוד", [hl({ identity: " אני מישהו שקורא ", anchor: "אחרי ש", when_where: "ב-22" }), hl({ anchor: "אחרי ש" })], ["אני מישהו שקורא", ""]);
const ht = vm.runInNewContext("(function(){" + app.match(/function habTarget\([^)]*\) \{[\s\S]*?\n  \}/)![0] + "; return habTarget;})()");
check("כל הרגל חדש הוא 56 חזרות", [ht([]), ht([0, 1, 2, 3, 4]), ht([2])], [56, 56, 56]);
const sm = app.match(/\/\* ==slots-start== \*\/([\s\S]*?)\/\* ==slots-end== \*\//);
const S = sm ? vm.runInNewContext("(function(){var DAY_NAMES=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];" + sm[1] + "; return {cleanSlots,weekRows,slotsText};})()")
  : { cleanSlots: () => 0, weekRows: () => 0, slotsText: () => 0 };
const A = { d: 0, from: "14:00", to: "15:00", where: " בבית ", after: "אחרי ש" }, B = { d: 2, from: "17:00", to: "", where: "", after: "" };
check("ניקוי ומיון", S.cleanSlots([B, { d: 1, from: "", to: "", where: " ", after: "" }, A]), [{ ...A, where: "בבית" }, B]);
check("שורה לכל יום", S.weekRows([A, B]).map((r: any) => [r.label, r.time, r.days]), [["ראשון", "14:00–15:00", [0]], ["שלישי", "17:00", [2]]]);
check("ימים זהים מתאחדים", S.weekRows([A, { ...A, d: 3 }]).map((r: any) => r.label), ["ראשון, רביעי"]);
check("כל השבוע, או בלי ימים", [S.weekRows([0, 1, 2, 3, 4, 5, 6].map((d) => ({ ...A, d })))[0].label, S.weekRows([{ ...A, d: -1 }])[0].label], ["כל יום", "כל יום"]);
check("טקסט גיבוי", [S.slotsText([A, B], "when"), S.slotsText([A, B], "after")], ["ראשון 14:00–15:00 בבית\nשלישי 17:00", "ראשון: אחרי ש"]);
// יובל, 30-12: הכפתורים נעלמו אחרי סימון וזה נראה כאילו נמחקו
check("כפתורי היום לא תלויים בסימון או בדיווח", [/done_today[^\n]*dayTools\(h\)/.test(app), /reportedToday\(\)[^\n]*dayTools\(null\)/.test(app)], [false, false]);
console.log(failures ? "\n" + failures + " נכשלו" : "\nהכל עבר");
process.exit(failures ? 1 : 0);
