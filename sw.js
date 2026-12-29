/* מטמין את המעטפת בלבד. הנתונים תמיד מהרשת. */
var CACHE = "bh-shell-v56";
var SHELL = [
  "./",
  "index.html",
  "deck.html",
  "styles.css",
  "app.js",
  "admin.js",
  "voice.js",
  "push.js",
  "config.js",
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png",
  "coach.html",
  "coach.js"
];

/* GitHub Pages מגיש כל קובץ עם max-age=600, אז בקשה רגילה עלולה לחזור
   מהמטמון של הדפדפן ולא מהרשת. כל בקשה כאן עוקפת אותו במפורש. */
function fresh(req) {
  return new Request(req, { cache: "reload" });
}

/* תשובה ריקה אינה תשובה.
   ב-13-12, בזמן הפריסה, שרת מטמון של GitHub תפס עותק **באורך אפס** של
   כתובת השורש והגיש אותו עם 200 ועם סוג תוכן תקין. מי שהגיע דרך אותו
   שרת קיבל דף לבן לגמרי — בלי שגיאה בקונסול, כי מבחינת הדפדפן הכול
   הצליח — ומי שהגיע דרך שרת אחר ראה אתר תקין. זה נמשך יומיים.
   אותה תקלה בדיוק פגעה גם ב-deck-week5.json באותה פריסה.

   לכן: 200 ריק נחשב כאן כישלון. הוא לא נכנס למטמון, ואם יש עותק שמור
   הוא זה שיוגש. בלי שתי השורות האלה מספיק רגע אחד כזה בזמן פריסה כדי
   שהמטמון של המכשיר יישאר עם דף ריק גם אחרי שהרשת כבר תקינה. */
function usable(res) {
  if (!res || !res.ok) return false;
  var len = res.headers.get("content-length");
  return !(len !== null && Number(len) === 0);
}

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) {
      return fetch(u, { cache: "reload" }).then(function (r) {
        // התקנה שנכשלת עדיפה על התקנה שמצליחה עם קובץ ריק: הגרסה
        // הקודמת ממשיכה להגיש, והדפדפן ינסה להתקין שוב מאוחר יותר.
        if (!usable(r)) throw new Error("empty " + u);
        return c.put(u, r);
      });
    }));
  }).then(function () {
    return self.skipWaiting();
  }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) { return k === CACHE ? null : caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;                 // שמירות הולכות תמיד לרשת
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;       // גופנים ו-Supabase לא נוגעים במטמון

  e.respondWith(
    fetch(fresh(req))
      .then(function (res) {
        if (!usable(res)) {
          // העותק השמור מנצח תשובה ריקה. אם אין עותק, מוטב להחזיר את
          // מה שהרשת נתנה מאשר כלום — אבל לא לשמור אותו.
          return caches.match(req, { ignoreSearch: true }).then(function (hit) {
            return hit || res;
          });
        }
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return res;
      })
      .catch(function () { return caches.match(req, { ignoreSearch: true }); })
  );
});

/* ---------- התזכורת היומית ----------
   רק שני המאזינים האלה נוספו כאן. כל שאר ההיגיון של התזכורת יושב
   ב-push.js ובפונקציה שבצד השרת. */

self.addEventListener("push", function (e) {
  var d = {};
  try { if (e.data) d = e.data.json() || {}; } catch (x) { d = {}; }

  var title = d.title || "בונים התמדה";
  // שורת ה"למה" של התזכורת. ריקה היא מצב תקין לגמרי — תזכורת יכולה
  // להיות כותרת בלבד — ולכן אין כאן נוסח ברירת מחדל שיידחף לתוכה.
  var body  = d.body || "";

  e.waitUntil(self.registration.showNotification(title, {
    body: body,
    icon: "icon-192.png",
    badge: "icon-192.png",
    lang: "he",
    dir: "rtl",
    /* תג לכל תזכורת בנפרד.
       תג קבוע לכולן — מה שהיה כאן עד עכשיו, כשהייתה תזכורת אחת —
       גורם לשתי תזכורות לאותה שעה להחליף אחת את השנייה, ורק אחת
       מהן נראית. מה שהתג כן בא לתת נשמר: אותה תזכורת שנשלחה
       פעמיים מחליפה את עצמה ולא נערמת. */
    tag: d.tag || "bh-daily"
  }));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if ("focus" in list[i]) return list[i].focus();
      }
      // "./" נפתח בתוך ה-scope, והקוד של הלקוח כבר שמור אצלו
      return self.clients.openWindow("./");
    })
  );
});
