// פרויקט Supabase: hatmada
// המפתח הזה נועד להיות גלוי בדפדפן. הטבלאות סגורות בפניו,
// והגישה היחידה אליהן היא דרך שלוש הפונקציות שב-schema.sql.

// המפתח הציבורי של VAPID נועד גם הוא להיות גלוי — הדפדפן שולח אותו
// לשירות ההתראות בכל הרשמה. המפתח הפרטי שלו לא נכנס למאגר בשום צורה:
// הוא סוד ב-Supabase. ההוראות ב-PUSH-SETUP.md.
// כל עוד השורה ריקה, כפתור התזכורת פשוט לא מופיע.

window.CONFIG = {
  SUPABASE_URL: "https://kzwmerqvzxfbkpslriud.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_4V5e3TlLzrWet8JI5OepCg_w4zAbS61",
  VAPID_PUBLIC_KEY: "BK-dW--6AzFlJlnZSHjedGgkCIMle9gOUv1LyQIbIW_zYtkCZjap1LNtfZdW9gZRnLm57aDGEt9Hv4viSuvn2Cc",

  // קישורים שהלקוח רואה בתוך המשימות. ריק = הקישור פשוט לא מוצג.
  LINKS: {
    video1: "https://youtu.be/qth77HmSi10",
    // המצגת מוגשת מהאתר עצמו ולא כארטיפקט של קלוד: ארטיפקט פרטי נפתח
    // רק לבעלים, והלקוח מקבל דף שבור בלי שאף אחד יידע.
    //
    // וכקובץ תוכן ולא כ-PDF: האפליקציה מציירת את המצגת בעצמה, בגדלים
    // של טלפון. PDF אילץ את אייפון לפתוח אותה מחוץ לאפליקציה, ומשם לא
    // הייתה דרך חזרה.
    deck1:  "deck-week1.json",

    // שבוע 2 — יוטיוב לא רשום. המצגת עדיין נבנית, וכל עוד השורה
    // ריקה הכפתור שלה פשוט לא מופיע ללקוח.
    video2: "https://youtu.be/4lchsR43izk",
    // כמו שבוע 1: קובץ תוכן ולא PDF ולא קישור חיצוני. האפליקציה מציירת
    // את המצגת בעצמה, בגדלים של טלפון, ובלי לצאת ממנה.
    // נבנה מהשקפים ב-program/week-2-deck/ עם build_deck2.py.
    deck2:  "deck-week2.json",

    // שבוע 3 — הכלל השני, שיהיה אטרקטיבי. המצגת נבנתה מהתמלול של
    // הסרטון עצמו, ב-build_deck3.py, ולכן היא אומרת בדיוק מה שנאמר בו.
    video3: "https://youtu.be/atBhs0iHpUU",
    deck3:  "deck-week3.json",

    // שבוע 4 — הכלל השלישי, שיהיה קל. המצגת נבנתה מהתמלול, ב-build_deck4.py.
    video4: "https://youtu.be/LhtIRb42jP8",
    deck4:  "deck-week4.json",

    // שבוע 5 — הכלל הרביעי, שיהיה מספק. המצגת נבנתה מהכתוביות המתוקנות
    // של הסרטון, ב-build_deck5.py.
    video5: "https://youtu.be/T98WMI5QmuM",
    deck5:  "deck-week5.json"
  }
};
