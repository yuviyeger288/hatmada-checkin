/* בונים התמדה — צ'ק-אין יומי
   דף אחד, חמישה מסכים, בלי התחברות. */

(function () {
  "use strict";

  var KEY_CODE    = "bh.code";
  var KEY_PENDING = "bh.pending";
  var KEY_WELCOME = "bh.welcome.done";
  var KEY_BOARD   = "bh.board";
  var KEY_ANSWERS = "bh.answers";

  /* "יצאתי בכוונה". האייקון שבמסך הבית נשמר עם הכתובת שממנה הוסיפו
     אותו, ואם היה בה ?c= הוא נושא אותה לנצח — כך שכל פתיחה מחדש
     מחברת שוב את אותו לקוח, גם אחרי יציאה מהחשבון. הדגל הזה הוא מה
     שמבדיל בין קישור שנפתח עכשיו לבין שארית באייקון. */
  var KEY_OUT     = "bh.out";
  var KEY_LINK    = "bh.link";     // ה-?c= האחרון שכבר טופל

  /* האחסון המקומי נפרד לכל קוד לקוח. בלי זה מכשיר אחד שפתח שני קודים
     מערבב ביניהם — ומה שלקוח אחד כתב מופיע אצל אחר. */
  function mine(base) { return base + "." + (state.code || "-"); }

  var el = function (id) { return document.getElementById(id); };
  var screens = ["welcome", "gate", "login", "admin", "adminone", "adminnew", "home", "days", "q1", "q2", "q3",
                 "tasks", "habits", "board", "loop", "stack", "env", "bundle", "twomin", "track",
                 "rem", "hab", "plan", "plandone", "planview", "deck", "loading"];

  var STEP = { q1: 1, q2: 2, q3: 3 };
  var STEPS_TOTAL = 3;

  // מסך שהוא מקום מקבל סרגל טאבים. מסך שהוא שלב לא מקבל, כדי שלא
  // יהיה אפשר לברוח באמצע שאלה ולהשאיר דיווח חצי.
  var TABBED = { home: true, tasks: true, habits: true };

  function show(id) {
    screens.forEach(function (s) {
      var n = el(s);
      if (n) n.hidden = (s !== id);
    });

    var step = STEP[id];
    var head = el("qhead");
    if (step) {
      el("step-text").textContent = "שאלה " + step + " מתוך " + STEPS_TOTAL;
      el("progress-fill").style.width = (step / STEPS_TOTAL * 100) + "%";
      el("back").hidden = false;
      head.hidden = false;
    } else {
      head.hidden = true;
    }

    var tabbed = TABBED[id] === true;
    el("tabs").hidden = !tabbed;
    document.body.classList.toggle("has-tabs", tabbed);
    if (tabbed) {
      Array.prototype.slice.call(document.querySelectorAll(".tab")).forEach(function (t) {
        t.setAttribute("aria-current", t.getAttribute("data-tab") === id ? "true" : "false");
      });
    }

    window.scrollTo(0, 0);
  }

  // משאלה 2 ו-3 החזרה היא צעד אחורה. משאלה 1 היא יציאה — אל רשימת
  // הימים אם הדיווח נפתח משם, ואחרת אל הקו.
  el("back").addEventListener("click", function () {
    if (window.voiceStop) window.voiceStop();
    if (!el("q3").hidden) show("q2");
    else if (!el("q2").hidden) show("q1");
    else if (state.from === "days") { renderDays(); show("days"); }
    else renderHome(false, false);
  });

  Array.prototype.slice.call(document.querySelectorAll(".tab")).forEach(function (t) {
    t.addEventListener("click", function () {
      var target = t.getAttribute("data-tab");
      if (target === "home") renderHome(false, false);
      else if (target === "habits") { renderHabitsTab(); show("habits"); }
      /* דף ישן במטמון מחזיק טאב שכבר אינו קיים (כמו ``tools``). בלי
         הבדיקה הזאת show() היה מסתיר את כל המסכים וגם את סרגל
         הטאבים — דף לבן בלי דרך חזרה, בלי שגיאה בקונסול. */
      else if (el(target)) { renderTasks(); show(target); }
      else renderHome(false, false);
    });
  });

  /* ---------- אחסון מקומי, שלא יפיל את הדף ---------- */
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  /* ---------- "היום" לפי שעון המכשיר, לא UTC ---------- */
  function today() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  /* ---------- קריאה ל-Supabase ---------- */
  function rpc(fn, args) {
    var cfg = window.CONFIG || {};
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
      return Promise.reject(new Error("no-config"));
    }
    return fetch(cfg.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/rpc/" + fn, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": cfg.SUPABASE_ANON_KEY,
        "Authorization": "Bearer " + cfg.SUPABASE_ANON_KEY
      },
      body: JSON.stringify(args)
    }).then(function (r) {
      if (r.ok) return r.status === 204 ? null : r.json();
      /* המסד מחזיר את הסיבה בגוף (``too-many``, ``no-name``). בלעדיה
         כל כישלון נראה כמו רשת שנפלה, והמסך אומר ``תנסה שוב``
         על משהו שלעולם לא יצליח. */
      return r.text().then(function (body) {
        var why = "";
        try { why = (JSON.parse(body) || {}).message || ""; } catch (e) {}
        var err = new Error("http-" + r.status);
        err.why = why;
        throw err;
      });
    });
  }

  /* הכתובת נקראת פעם אחת בטעינה, לפני שהקוד מנקה אותה */
  var initialParams = (function () {
    try { return new URLSearchParams(location.search); }
    catch (e) { return { get: function () { return null; } }; }
  })();

  /* ---------- מצב ---------- */
  var state = {
    code: null,
    client: null,
    checkins: [],
    // היום שמדווחים עליו. בדרך כלל היום, אבל אפשר להשלים יום שפספסת.
    day: null,
    from: "home",
    answers: { attended: null, blockers: [], decided: "" }
  };

  /* ================= הנוסחים לפי ההרגל =================
     לקוח שההרגל הראשוני שלו הוא אימון (או ריק) רואה בדיוק את מה
     שכתוב ב-index.html. לכל הרגל אחר הנוסח הכללי. שני הטורים יושבים
     זה ליד זה, כדי שטקסט חדש לא ייכנס רק לאחד מהם.
     הבדיקה חותכת את הקטע בין הסימונים, ולכן הוא לא נשען על כלום. */
  /* ==words-start== */
  function habitWords(raw) {
    var name = String(raw == null ? "" : raw).trim();
    var training = !name || name === "אימון";
    var T = {
      q1:           ["הגעת היום לאימון?", "ביצעת היום?"],
      yes:          ["כן, הגעתי", "כן, ביצעתי"],
      no:           ["לא הגעתי", "לא ביצעתי"],
      none:         ["לא היה אימון מתוכנן", "לא היה מתוכנן היום"],
      q2:           ["מה היה קשה היום בלהגיע לאימון?", "מה היה קשה היום?"],
      q3:           ["מה גרם לך ללכת, או לא ללכת?", "מה גרם לך לבצע, או לא לבצע?"],
      dayYes:       ["הגעת", "ביצעת"],
      dayNo:        ["לא הגעת", "לא ביצעת"],
      dayNone:      ["לא היה אימון", "לא היה מתוכנן"],
      logYes:       ["הגיע", "ביצע"],
      logNo:        ["לא הגיע", "לא ביצע"],
      logNone:      ["אין אימון", "לא היה מתוכנן"],
      weaveQ:       ["מה אתה יכול להכניס לתוך האימון עצמו?", "מה אתה יכול להכניס לתוך ההרגל עצמו?"],
      weavePh:      ["משהו שאתה אוהב, שקורה בזמן האימון", "משהו שאתה אוהב, שקורה בזמן ההרגל"],
      weaveDone:    ["שזור בתוך האימון.", "שזור בתוך ההרגל."],
      weaveLog:     ["שזר לתוך האימון", "שזר לתוך ההרגל"],
      startQ:       ["מה הפעולה שמתחילה את האימון?", "מה הפעולה שמתחילה את ההרגל?"],
      startPh:      ["לא האימון עצמו — מה שקורה רגע לפניו", "לא ההרגל עצמו — מה שקורה רגע לפניו"],
      versionsNote: ["הפעולה שמתחילה את האימון, ואז הגרסאות מהקל לקשה.", "הפעולה שמתחילה את ההרגל, ואז הגרסאות מהקל לקשה."],
      trackPh:      ["הרגע שבו האימון נגמר", "הרגע שבו ההרגל נגמר"],
      trackEx:      ["לדוגמה: אחרי שאני מבצע את האימון, אני מדווח באפליקציה.", "לדוגמה: אחרי שאני מבצע את ההרגל, אני מדווח באפליקציה."],
      remPh:        ["מעקב אימונים", "מעקב"]
    };
    var out = {
      training: training,
      name: training ? "" : name,
      stackReady: function (n) { return n + (training ? " אימונים מוכנים." : " מוכנים."); }
    };
    Object.keys(T).forEach(function (k) { out[k] = T[k][training ? 0 : 1]; });
    return out;
  }
  /* ==words-end== */

  // הנוסחים של הלקוח שהאפליקציה פתוחה עליו. בניהול לא משתמשים בזה:
  // שם הנוסח הוא של הלקוח שמוצג.
  function myWords() { return habitWords(state.client && state.client.habit_name); }

  function applyWords(root, w) {
    Array.prototype.slice.call(root.querySelectorAll("[data-w]")).forEach(function (n) {
      n.textContent = w[n.getAttribute("data-w")];
    });
    Array.prototype.slice.call(root.querySelectorAll("[data-w-ph]")).forEach(function (n) {
      n.placeholder = w[n.getAttribute("data-w-ph")];
    });
    var h = el("q1-habit");
    if (h) { h.textContent = w.name; h.hidden = !w.name; }
  }

  /* ================= כניסה עם שם משתמש =================
     הכניסה לא מחליפה את הקוד — היא מסתיימת בו. מי שנכנס עם שם משתמש
     מקבל את הקוד שלו מהשרת, ומשם האפליקציה עובדת בדיוק כמו תמיד:
     אותן פונקציות, אותו אחסון, אותם נתונים. ולכן גם מי שכבר באמצע
     התוכנית ממשיך מאיפה שהוא, בלי שום העברה.

     שם משתמש ולא מייל: Supabase דורש כתובת, ולכן שם משתמש נשמר אצלו
     כ-<שם>@hatmada.local — דומיין שלא קיים. המייל האמיתי של הלקוח
     לא נכנס למערכת. */

  var USER_DOMAIN = "@hatmada.local";

  function loginMsg(text) {
    var m = el("login-msg");
    if (text) { m.textContent = text; m.hidden = false; }
    else { m.hidden = true; }
  }

  /* retry: קוד שמור שהטעינה שלו נפלה על רשת. בלי הכפתור, מי שנכנס
     פעם עם קישור ואין לו סיסמה היה נתקע במסך הזה. */
  function openLogin(message, retry) {
    loginMsg(message || null);
    if (el("login-retry")) {
      el("login-retry").hidden = !retry;
      el("login-retry").onclick = function () { tryCode(retry); };
    }
    show("login");
    el("login-user").focus();
  }

  function base() {
    return (window.CONFIG || {}).SUPABASE_URL.replace(/\/+$/, "");
  }

  function signIn(user, pass) {
    var cfg = window.CONFIG || {};
    return fetch(base() + "/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": cfg.SUPABASE_ANON_KEY },
      body: JSON.stringify({ email: user + USER_DOMAIN, password: pass })
    }).then(function (r) {
      return r.json().then(function (b) {
        if (!r.ok || !b.access_token) throw new Error("bad-login");
        return b;
      });
    });
  }

  // קריאה בשם המשתמש המחובר, ולא עם המפתח הציבורי
  function asUser(fn, token) {
    var cfg = window.CONFIG || {};
    return fetch(base() + "/rest/v1/rpc/" + fn, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": cfg.SUPABASE_ANON_KEY,
        "Authorization": "Bearer " + token
      },
      body: "{}"
    }).then(function (r) {
      if (!r.ok) throw new Error("http-" + r.status);
      return r.json();
    });
  }

  /* מסך הקוד ירד (יובל, 29-12): נכנסים עם שם משתמש וסיסמה. הקוד עצמו
     ממשיך לעבוד מאחור — קישור ?c= ומכשיר שכבר מחובר לא מושפעים. */
  if (el("login-to-gate")) el("login-to-gate").hidden = true;

  el("login-pass").addEventListener("keydown", function (e) {
    if (e.key === "Enter") el("login-go").click();
  });

  el("login-go").addEventListener("click", function () {
    var user = el("login-user").value.trim().toLowerCase();
    var pass = el("login-pass").value;
    if (!user || !pass) return;

    loginMsg(null);
    show("loading");

    signIn(user, pass)
      .then(function (sess) {
        el("login-pass").value = "";
        return enterWithSession(sess);
      })
      .catch(function (e) {
        el("login-pass").value = "";
        var why = e && e.message;
        openLogin(
          why === "no-client" ? "המשתמש הזה עוד לא מחובר למסלול. תשאל את יובל." :
                                "שם המשתמש או הסיסמה לא נכונים."
        );
      });
  });

  function tryCode(code) {
    show("loading");
    rpc("app_get_client", { p_code: code })
      .then(function (rows) {
        if (!rows || !rows.length) {
          openLogin("הקישור הזה לא מוכר לי. תיכנס עם שם המשתמש והסיסמה, או תשאל את יובל.");
          return;
        }
        state.code = code;
        state.client = rows[0];
        lsSet(KEY_CODE, code);
        lsDel(KEY_OUT);          // קוד שנכנס עכשיו הוא בקשה, לא שארית
        pinCodeToUrl(code);
        return loadCheckins().then(loadTasks).then(loadBoard).then(loadAnswers)
          .then(loadReminders).then(loadHabits).then(start)
          // רק עכשיו ידוע מי מחובר, ולכן רק עכשיו רושמים את המכשיר
          .then(function () { if (window.pushSync) window.pushSync(); });
      })
      .catch(function (err) {
        if (err && err.message === "no-config") {
          openLogin("האתר עוד לא חובר לנתונים.");
        } else {
          openLogin("אין חיבור כרגע. תנסה שוב בעוד רגע.", code);
        }
      });
  }

  function loadCheckins() {
    return rpc("app_get_checkins", { p_code: state.code })
      .then(function (rows) { state.checkins = rows || []; })
      .catch(function () { state.checkins = []; });
  }

  /* ================= שלוש השאלות ================= */

  Array.prototype.slice.call(document.querySelectorAll("#q1 .choice")).forEach(function (b) {
    b.addEventListener("click", function () {
      Array.prototype.slice.call(document.querySelectorAll("#q1 .choice")).forEach(function (o) {
        o.setAttribute("aria-pressed", o === b ? "true" : "false");
      });
      state.answers.attended = b.getAttribute("data-v");
      if (state.answers.attended === "none") {
        state.answers.blockers = [];
        state.answers.decided = "";
        send();
      } else {
        show("q2");
      }
    });
  });

  // הקלטה שרצה נשמרת לפני המעבר, ולא נזרקת.
  el("q2-next").addEventListener("click", function () {
    if (window.voiceStop) window.voiceStop();
    state.answers.blockers = hardText();
    show("q3");
  });

  el("q3-send").addEventListener("click", function () {
    if (window.voiceStop) window.voiceStop();
    state.answers.decided = el("decided").value.trim();
    send();
  });

  // הטור במסד הוא מערך טקסט, אז משפט חופשי נשמר כאיבר יחיד
  function hardText() {
    var v = el("hard").value.trim();
    return v ? [v] : [];
  }

  /* ================= שליחה ================= */

  function payload() {
    return {
      p_code: state.code,
      p_day: state.day || today(),
      p_attended: state.answers.attended,
      p_blockers: state.answers.blockers,
      p_decided: state.answers.decided
    };
  }

  function applyLocally(p) {
    var found = false;
    state.checkins = state.checkins.map(function (c) {
      if (c.day === p.p_day) {
        found = true;
        return { day: p.p_day, attended: p.p_attended, blockers: p.p_blockers, decided: p.p_decided };
      }
      return c;
    });
    if (!found) {
      state.checkins.push({ day: p.p_day, attended: p.p_attended, blockers: p.p_blockers, decided: p.p_decided });
    }
  }

  function send() {
    var p = payload();
    show("loading");
    applyLocally(p);
    rpc("app_save_checkin", p)
      .then(function () {
        lsDel(KEY_PENDING);
        renderHome(false, true);
      })
      .catch(function () {
        lsSet(KEY_PENDING, JSON.stringify(p));
        renderHome(true, true);
      });
  }

  function flushPending() {
    var raw = lsGet(KEY_PENDING);
    if (!raw) return Promise.resolve();
    var p;
    try { p = JSON.parse(raw); } catch (e) { lsDel(KEY_PENDING); return Promise.resolve(); }
    return rpc("app_save_checkin", p)
      .then(function () { lsDel(KEY_PENDING); })
      .catch(function () {});
  }

  /* ================= המסלול ================= */

  function renderHome(pending, justSent) {
    var c = state.client;
    var weeks = c.program_weeks || 8;
    var perWeek = c.weekly_target || 5;
    var total = weeks * perWeek;

    var filled = state.checkins.filter(function (k) { return k.attended === "yes"; }).length;
    if (filled > total) filled = total;

    // הקו מטפס מהפינה הימנית־תחתונה אל היעד שבשמאל־עליון
    var X0 = 298, Y0 = 174, X1 = 42, Y1 = 30;
    var t = total ? (filled / total) : 0;

    var fill = el("climb-fill");
    fill.setAttribute("x2", String(X0 + (X1 - X0) * t));
    fill.setAttribute("y2", String(Y0 + (Y1 - Y0) * t));

    // קווי שבוע חוצים את המסילה, כמו הסימונים בקו הישר
    var dx = X1 - X0, dy = Y1 - Y0;
    var len = Math.sqrt(dx * dx + dy * dy);
    var nx = (-dy / len) * 9, ny = (dx / len) * 9;
    var marks = el("climb-weeks");
    marks.innerHTML = "";
    for (var w = 1; w < weeks; w++) {
      var tw = w / weeks;
      var cx = X0 + dx * tw, cy = Y0 + dy * tw;
      var seg = document.createElementNS("http://www.w3.org/2000/svg", "line");
      seg.setAttribute("x1", String(cx - nx)); seg.setAttribute("y1", String(cy - ny));
      seg.setAttribute("x2", String(cx + nx)); seg.setAttribute("y2", String(cy + ny));
      seg.setAttribute("class", "climb-week");
      marks.appendChild(seg);
    }

    el("climb-goal").classList.toggle("reached", total > 0 && filled >= total);

    el("count-filled").textContent = String(filled);
    el("count-total").textContent = String(total);
    el("destination").textContent = c.destination || c.identity_sentence || "";
    if (el("main-open")) el("main-open").textContent = myWords().name || "אימון";
    el("pending").hidden = !pending;

    var reported = reportedToday();

    el("home-eyebrow").textContent = justSent ? "נרשם. הנה הדרך שלך." : "הדרך שלך";
    el("home-note").textContent = reported
      ? "דיווחת היום. אפשר לשנות את מה שכתבת."
      : "עוד לא דיווחת היום.";

    var btn = el("report-btn");
    btn.textContent = reported ? "לשנות את מה שדיווחתי" : "לדווח על היום";
    // כבר דיווח: הפעולה נשארת זמינה אבל יורדת דרגה, ולא הופכת לטקסט
    btn.className = reported ? "btn soft" : "btn";

    dayTool = null;
    renderRemList();
    redrawDay();
    show("home");
  }

  function reportedToday() {
    return state.checkins.some(function (k) { return k.day === today(); });
  }

  /* ================= לאיזה יום הדיווח שייך =================
     עד כאן הדיווח היה תמיד על היום. מי שפספס ערב אחד לא יכול היה
     להשלים אותו, והמשבצת נשארה ריקה בלי קשר למה שבאמת קרה. */

  var DAYS_BACK = 14;

  function dayKeyOf(d) {
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function shiftDay(n) {
    var d = new Date();
    d.setDate(d.getDate() + n);
    return dayKeyOf(d);
  }

  function dayLabel(key) {
    var p = String(key).split("-");
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return d.toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "long" });
  }

  function checkinOf(key) {
    for (var i = 0; i < state.checkins.length; i++) {
      if (state.checkins[i].day === key) return state.checkins[i];
    }
    return null;
  }

  // אחורה עד שבועיים, ולא לפני תחילת הליווי — אין על מה לדווח שם.
  function renderDays() {
    var list = el("day-list");
    list.innerHTML = "";
    var startDate = (state.client && state.client.start_date) || "";
    var w = myWords();
    var att = { yes: w.dayYes, no: w.dayNo, none: w.dayNone };

    for (var i = 0; i < DAYS_BACK; i++) {
      var key = shiftDay(-i);
      if (startDate && key < startDate) break;

      var rep = checkinOf(key);
      var b = document.createElement("button");
      b.type = "button";
      b.className = "choice day";

      var name = document.createElement("span");
      name.className = "day-name";
      name.textContent = (i === 0 ? "היום · " : i === 1 ? "אתמול · " : "") + dayLabel(key);

      var tag = document.createElement("span");
      tag.className = "day-tag" + (rep ? " on" : "");
      tag.textContent = rep ? (att[rep.attended] || "דיווחת") : "לא דיווחת";

      b.appendChild(name);
      b.appendChild(tag);
      b.addEventListener("click", (function (k) {
        return function () { openQuestions(k, "days"); };
      })(key));

      list.appendChild(b);
    }
  }

  /* פותח את שלוש השאלות ליום מסוים. מה שכבר נרשם לאותו יום נטען
     לשדות — "לשנות את מה שדיווחתי" צריך להראות מה נרשם, ולא דף ריק. */
  function openQuestions(day, from) {
    state.day  = day;
    state.from = from || "home";

    var rep = checkinOf(day);

    state.answers = {
      attended: rep ? rep.attended : null,
      blockers: rep ? (rep.blockers || []) : [],
      decided:  rep ? (rep.decided || "") : ""
    };

    el("hard").value    = (state.answers.blockers || []).join(", ");
    el("decided").value = state.answers.decided || "";

    Array.prototype.slice.call(document.querySelectorAll("#q1 .choice")).forEach(function (o) {
      o.setAttribute("aria-pressed",
        rep && o.getAttribute("data-v") === rep.attended ? "true" : "false");
    });

    // השורה מתחת לשאלה הראשונה אומרת על איזה יום מדובר. ביום שעבר
    // זה ההבדל בין דיווח נכון לדיווח שנרשם על התאריך הלא נכון.
    var isToday = day === today();
    Array.prototype.slice.call(document.querySelectorAll(".today")).forEach(function (n) {
      n.textContent = (isToday ? "" : "דיווח על ") + dayLabel(day);
    });

    el("again").textContent = isToday
      ? "כבר דיווחת היום. מה שתענה עכשיו יחליף את מה שרשמת."
      : "כבר דיווחת על היום הזה. מה שתענה עכשיו יחליף את מה שרשמת.";
    el("again").hidden = !rep;
    if (el("rep-del")) { el("rep-del").hidden = !rep; el("rep-del").disabled = false; el("rep-note").textContent = ""; }

    if (window.voiceSync) window.voiceSync(day);
    show("q1");
  }

  if (el("main-open")) {
    el("main-open").addEventListener("click", function () { openHabitDetail("main", "home"); });
  }

  /* דיווח שנרשם בטעות: נמחק, והיום חוזר להיות בלי דיווח. גם עותק
     שמחכה לרשת נמחק, אחרת הוא היה נשלח אחר כך ומחזיר אותו. */
  if (el("rep-del")) {
    el("rep-del").addEventListener("click", function () {
      if (!window.confirm("למחוק את הדיווח? גם ההקלטות של היום הזה יימחקו.")) return;
      var day = state.day, btn = el("rep-del");
      if (window.voiceStop) window.voiceStop();
      btn.disabled = true;
      rpc("app_delete_checkin", { p_code: state.code, p_day: day }).then(function () {
        try { if (JSON.parse(lsGet(KEY_PENDING) || "{}").p_day === day) lsDel(KEY_PENDING); } catch (e) {}
        state.checkins = state.checkins.filter(function (k) { return k.day !== day; });
        if (state.from === "days") { renderDays(); show("days"); } else renderHome(false, false);
      }, function () {
        btn.disabled = false;
        el("rep-note").textContent = "לא נמחק. תנסה שוב בעוד רגע.";
      });
    });
  }

  // מהקו אל השאלות
  el("report-btn").addEventListener("click", function () {
    openQuestions(today(), "home");
  });

  el("days-btn").addEventListener("click", function () {
    renderDays();
    show("days");
  });

  /* ================= יציאה מהחשבון =================
     עד עכשיו לא היתה דרך חוץ: מי שנכנס פעם אחת נשאר הלקוח הזה
     לתמיד, וכל דיווח מהמכשיר נרשם על שמו. זה בסדר ללקוח עצמו,
     ולא בסדר למי שנכנס רגע לראות מה הלקוח רואה.

     לפני שמוחקים, מנסים לשלוח דיווח שממתין לרשת. אם השליחה
     נכשלת משאירים אותו במכוון ולא מוחקים: הוא נושא את הקוד
     שלו בתוכו, אז בפתיחה הבאה הוא יישלח ללקוח הנכון. למחוק
     אותו היה אומר לאבד דיווח של מישהו אחר.

     כשהתזכורות יעלו באוויר, כאן יהיה גם המקום לבטל את מנוי המכשיר,
     אחרת הטלפון ימשיך לקבל את התזכורת של הלקוח שיצא. */

  function logOut() {
    var board   = mine(KEY_BOARD);
    var answers = mine(KEY_ANSWERS);
    show("loading");
    flushPending()
      // מנוי המכשיר מתבטל לפני שהקוד נמחק, אחרת הטלפון ימשיך לקבל את
      // התזכורות של הלקוח שיצא. כשלון כאן לא עוצר את היציאה.
      .then(function () { return window.pushForget ? window.pushForget() : null; })
      .then(function () {
      lsDel(KEY_CODE);
      lsDel(board);
      lsDel(answers);
      /* גם הטוקן וגם דגל היציאה. בלי הטוקן יציאה הייתה מחזירה את
         אותו חשבון בפתיחה הבאה דרך נתיב הכניסה, ובלי הדגל דרך
         ה-?c= שנצרב באייקון — שתי דרכים חזרה לאותו מקום. */
      lsDel(KEY_REFRESH);
      session.token = null;
      lsSet(KEY_OUT, "1");
      try { document.cookie = "bhc=;path=/;max-age=0;samesite=lax"; } catch (e) {}
      try { history.replaceState(null, "", location.pathname); } catch (e) {}
      state.code = null;
      state.client = null;
      state.checkins = [];
      reminders = [];
      remEdit = null;
      state.day = null;
      state.from = "home";
      state.answers = { attended: null, blockers: [], decided: "" };
      openLogin(lsGet(KEY_PENDING) ? "יצאת. דיווח אחד עוד ממתין לרשת ויישלח לבד." : null);
    });
  }

  el("logout-btn").addEventListener("click", function () {
    if (!window.confirm("לצאת מהחשבון? כדי לחזור תצטרך שם משתמש וסיסמה.")) return;
    logOut();
  });

  el("days-back").addEventListener("click", function () {
    renderHome(false, false);
  });

  /* ================= תזכורות =================
     לכל תזכורת שעה, אילו ימים, מה להזכיר ולמה. הרשימה יושבת בתוך
     "היום", מתחת לכפתור ההתראות, ומסך העריכה נפתח ממנה.

     שלוש החלטות שכדאי לדעת עליהן:
     1. **מערך ימים ריק = כל יום.** אין "כל יום" ככפתור נפרד, ולכן אין
        שני מצבים שיכולים לסתור, והמסך תמיד מתאר את מה שבמסד. שבעה
        ימים שנבחרו נשמרים גם הם כמערך ריק, מאותה סיבה.
     2. **הלקוח יכול לכבות ולמחוק גם תזכורת שהמלווה רשם.** זאת לא
        הקלה אלא הגנה: תזכורת מציקה שאי אפשר לכבות באפליקציה נגמרת
        בכיבוי ההתראות בהגדרות המכשיר — וזה בלתי הפיך מהאתר.
     3. **הרשימה מופיעה גם לפני שההתראות חוברו**, עם שורה שאומרת את
        זה. כאן זה שונה מהכפתור של push.js, שמסתיר את עצמו בלי מפתח:
        כפתור מת לא עושה כלום, אבל תזכורת שנרשמה כן נשמרת. */

  var reminders = [];
  // התזכורת שבעריכה, כעותק. id ריק = חדשה.
  var remEdit = null;

  var DAY_NAMES = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
  var DAY_SHORT = ["א", "ב", "ג", "ד", "ה", "ו", "ש"];
  var REM_MAX = 10;

  // מה שכתוב מעל הרשימה כשהטלפון עוד לא מקבל התראות. המצב מגיע
  // מ-push.js, שהוא היחיד שיודע מה חוסם.
  var REM_OFF = {
    nokey:             "התזכורות נשמרות. ההתראות עצמן עוד לא חוברו באתר.",
    off:               "התזכורות נשמרות. כדי שהטלפון יצלצל צריך להפעיל התראות.",
    dismissed:         "התזכורות נשמרות. כדי שהטלפון יצלצל צריך להפעיל התראות.",
    denied:            "התזכורות נשמרות, אבל ההתראות חסומות למכשיר הזה.",
    "ios-home-screen": "התזכורות נשמרות. באייפון הן מצלצלות רק מהאפליקציה שבמסך הבית.",
    unsupported:       "התזכורות נשמרות, אבל הדפדפן הזה לא יודע לקבל התראות.",
    insecure:          "התזכורות נשמרות. ההתראות עובדות רק בחיבור מאובטח."
  };

  function loadReminders() {
    return rpc("app_get_reminders", { p_code: state.code })
      .then(function (rows) { reminders = Array.isArray(rows) ? rows : []; })
      .catch(function () { reminders = []; });
  }

  // המסד מחזיר "21:00:00", ו-input מסוג time רוצה "21:00"
  function remClock(t) { return String(t || "").slice(0, 5); }

  function remDays(r) { return Array.isArray(r.days) ? r.days : []; }

  function remWhen(r) {
    var d = remDays(r);
    var when = (!d.length || d.length === 7)
      ? "כל יום"
      : d.map(function (i) { return DAY_NAMES[i]; }).join(", ");
    return remClock(r.at_time) + " · " + when;
  }

  function remRow(r) {
    var wrap = document.createElement("div");
    wrap.className = "rem" + (r.active === false ? " off" : "");

    var main = document.createElement("button");
    main.className = "rem-main";
    main.type = "button";

    var add = function (cls, text) {
      if (!text) return;
      var s = document.createElement("span");
      s.className = cls;
      s.textContent = text;
      main.appendChild(s);
    };

    add("rem-when", remWhen(r));
    add("rem-what", r.what || "");
    add("rem-why", String(r.why || "").trim());
    if (r.by_coach) add("rem-coach", "המלווה רשם");

    main.addEventListener("click", function () { openRem(r.id); });
    wrap.appendChild(main);

    var on = r.active !== false;
    var sw = document.createElement("button");
    sw.className = "rem-sw";
    sw.type = "button";
    sw.setAttribute("aria-pressed", on ? "true" : "false");
    sw.textContent = on ? "מופעלת" : "כבויה";
    sw.addEventListener("click", function () { toggleRem(r, sw); });
    wrap.appendChild(sw);

    return wrap;
  }

  function renderRemList() {
    var host = el("rem-list");
    if (!host) return;

    host.innerHTML = "";
    reminders.forEach(function (r) { host.appendChild(remRow(r)); });

    el("rem-empty").hidden = reminders.length > 0;
    // התקרה היא במסד. הכפתור נעלם לפניה, כדי שלא תהיה שגיאה במקום הסבר.
    el("rem-add").hidden = reminders.length >= REM_MAX;

    var box = el("rem-off");
    var st = window.pushState ? window.pushState() : "";
    var text = (reminders.length && st && st !== "on") ? (REM_OFF[st] || "") : "";
    box.textContent = text;
    box.hidden = !text;
  }

  function remBlank() {
    return { id: null, what: "", why: "", at_time: "21:00", days: [],
             skip_if_done: false, active: true, by_coach: false };
  }

  function openRem(id) {
    var found = null;
    reminders.forEach(function (r) { if (r.id === id) found = r; });

    // עותק, ולא השורה עצמה: ביטול באמצע לא אמור לשנות את הרשימה
    remEdit = found
      ? { id: found.id,
          what: found.what || "",
          why: found.why || "",
          at_time: remClock(found.at_time) || "21:00",
          days: remDays(found).slice(),
          skip_if_done: !!found.skip_if_done,
          active: found.active !== false,
          by_coach: !!found.by_coach }
      : remBlank();

    show("rem");
    renderRem();
  }

  /* השדות נקראים לתוך העותק לפני כל רינדור מחדש. בלי זה לחיצה על יום
     באמצע הקלדה הייתה מוחקת את מה שנכתב, כי renderRem כותב את הערכים
     מהעותק בחזרה לשדות. */
  function readRem() {
    if (!remEdit) return;
    remEdit.at_time = el("rem-time").value || "";
    remEdit.what    = el("rem-what").value;
    remEdit.why     = el("rem-why").value;
  }

  function renderRemNote() {
    var what = String(el("rem-what").value || "").trim();
    var time = String(el("rem-time").value || "").trim();
    el("rem-note").textContent = !time ? "צריך שעה."
      : !what ? "צריך לכתוב מה להזכיר."
      : "";
    el("rem-save").disabled = !what || !time;
  }

  function renderRem() {
    var r = remEdit;
    if (!r) return;

    el("rem-eyebrow").textContent = r.id ? "תזכורת" : "תזכורת חדשה";
    el("rem-coach").hidden = !r.by_coach;
    el("rem-time").value = r.at_time || "21:00";
    el("rem-what").value = r.what || "";
    el("rem-why").value  = r.why || "";
    el("rem-skip").setAttribute("aria-pressed", r.skip_if_done ? "true" : "false");
    el("rem-del").hidden = !r.id;

    var host = el("rem-days");
    host.innerHTML = "";
    DAY_SHORT.forEach(function (short, i) {
      var b = document.createElement("button");
      b.className = "mark";
      b.type = "button";
      b.textContent = short;
      b.setAttribute("aria-label", DAY_NAMES[i]);
      b.setAttribute("aria-pressed", r.days.indexOf(i) !== -1 ? "true" : "false");
      b.addEventListener("click", function () {
        readRem();
        var at = r.days.indexOf(i);
        if (at === -1) r.days.push(i); else r.days.splice(at, 1);
        r.days.sort(function (x, y) { return x - y; });
        renderRem();
      });
      host.appendChild(b);
    });

    el("rem-days-note").textContent = (!r.days.length || r.days.length === 7)
      ? "אם לא תבחר יום, התזכורת תגיע כל יום."
      : "תגיע ב" + (r.days.length === 1 ? "יום " : "ימים ") +
        r.days.map(function (i) { return DAY_NAMES[i]; }).join(", ") + ".";

    renderRemNote();
  }

  function saveRem() {
    readRem();
    var r = remEdit;
    if (!r) return;

    var what = String(r.what || "").trim();
    if (!what || !r.at_time) { renderRemNote(); return; }

    // שבעה ימים שנבחרו הם "כל יום", ונשמרים כמערך ריק — אחרת היו שתי
    // דרכים לכתוב את אותו דבר, והמסך היה צריך להכיר את שתיהן.
    var days = r.days.slice().sort(function (x, y) { return x - y; });
    if (days.length === 7) days = [];

    el("rem-save").disabled = true;
    el("rem-note").textContent = "שומר…";

    rpc("app_save_reminder", {
      p_code: state.code,
      p_id:   r.id,
      p_what: what,
      p_why:  String(r.why || "").trim(),
      p_time: r.at_time,
      p_days: days,
      p_skip: !!r.skip_if_done,
      p_active: r.active !== false
    })
      .then(loadReminders)
      .then(function () { remEdit = null; renderHome(false, false); })
      .catch(function () {
        el("rem-save").disabled = false;
        el("rem-note").textContent = "לא נשמר. תנסה שוב בעוד רגע.";
      });
  }

  function delRem() {
    if (!remEdit || !remEdit.id) return;
    if (!window.confirm("למחוק את התזכורת?")) return;

    var btn = el("rem-del");
    btn.disabled = true;
    rpc("app_delete_reminder", { p_code: state.code, p_id: remEdit.id })
      .then(loadReminders)
      .then(function () { btn.disabled = false; remEdit = null; renderHome(false, false); })
      .catch(function () {
        btn.disabled = false;
        el("rem-note").textContent = "לא נמחק. תנסה שוב בעוד רגע.";
      });
  }

  /* כיבוי והדלקה מהרשימה, בלי לפתוח את מסך העריכה. נשלח כעדכון מלא
     של אותה שורה, כדי שתהיה פונקציית שמירה אחת ולא שתיים. */
  function toggleRem(r, sw) {
    var next = (r.active === false);
    sw.disabled = true;
    rpc("app_save_reminder", {
      p_code: state.code,
      p_id:   r.id,
      p_what: r.what,
      p_why:  r.why || "",
      p_time: remClock(r.at_time),
      p_days: remDays(r),
      p_skip: !!r.skip_if_done,
      p_active: next
    })
      .then(function () { r.active = next; })
      .catch(function () {})
      .then(function () { sw.disabled = false; renderRemList(); });
  }

  // push.js קורא לזה אחרי כל שינוי מצב התראות, כדי שהשורה מעל הרשימה
  // תתעדכן ברגע שהלקוח אישר ולא רק בכניסה הבאה ל"היום".
  window.onPushState = function () { renderRemList(); };

  el("rem-add").addEventListener("click", function () { openRem(null); });
  el("rem-back").addEventListener("click", function () { remEdit = null; renderHome(false, false); });
  el("rem-save").addEventListener("click", saveRem);
  el("rem-del").addEventListener("click", delRem);

  el("rem-skip").addEventListener("click", function () {
    if (!remEdit) return;
    remEdit.skip_if_done = !remEdit.skip_if_done;
    el("rem-skip").setAttribute("aria-pressed", remEdit.skip_if_done ? "true" : "false");
  });

  ["rem-what", "rem-why", "rem-time"].forEach(function (id) {
    el(id).addEventListener("input", renderRemNote);
  });

  /* ---------- הרגלים נוספים ----------
     האימון נשאר הקו שמטפס במסך הבית, ולא נגענו בו. מה שכאן יושב
     לידו: כל הרגל שורה אחת, מונה חזרות משלו, וסימון יומי אחד.

     **אין כאן "מה היה קשה" ו"מה הכריע"** (יובל, 19-12: "רק לרשום אם
     בוצע או לא, בלי למה"). הערב חייב להישאר קצר — ברגע שהדיווח מרגיש
     כמו טופס, מפסיקים לדווח, ואז אין מעקב בכלל. */
  var HAB_MAX = 3;
  var habits = [];
  var habEdit = null;

  function loadHabits() {
    return rpc("app_get_habits", { p_code: state.code, p_day: today() })
      .then(function (rows) { habits = Array.isArray(rows) ? rows : []; })
      .catch(function () { habits = []; });
  }

  function habDays(h) { return Array.isArray(h.days) ? h.days : []; }

  /* 56 חזרות לכל הרגל חדש, בלי קשר לכמה ימים בשבוע (יובל, 30-12).
     קודם זה היה ימים כפול שמונה, והרגל של חמישה ימים קיבל 40. */
  function habTarget() {
    return 56;
  }

  function habWhen(h) {
    var d = habDays(h);
    return (!d.length || d.length === 7)
      ? "כל יום"
      : d.map(function (i) { return DAY_NAMES[i]; }).join(", ");
  }

  /* יום שההרגל לא תוכנן בו אינו פספוס — הוא פשוט לא יום שלו, ולכן
     אין בו מה לסמן. בלי זה הלקוח רואה "לא בוצע" בימים שמעולם לא היה
     אמור לעשות בהם כלום. */
  function habDueToday(h) {
    var d = habDays(h);
    if (!d.length || d.length === 7) return true;
    return d.indexOf(new Date().getDay()) !== -1;
  }

  /* ⚠️ מוצג בדיוק כמו שנכתב, בלי להוסיף פתיח.
     בגרסה הראשונה השדה ביקש את ההמשך ("אני מישהו ש...") והקוד הדביק
     את הפתיח בעצמו — ומי שהקליד את ה-ש׳ קיבל "אני מישהו ששמאמין".
     אי אפשר לנחש: ב"שומר" ה-ש׳ היא חלק מהמילה, וב"שמאמין" היא לא.
     לכן השדה נפתח עם "אני מישהו ש" כבר בתוכו, והלקוח ממשיך אותו. */
  var HAB_ID_LEAD = "אני מישהו ש";

  function habIdentityLine(txt) {
    return String(txt || "").trim();
  }

  // פתיח שנשאר לבדו אינו תשובה, והוא נשמר כריק
  function habIdentityClean(txt) {
    var t = String(txt || "").trim();
    return (t === HAB_ID_LEAD || t === HAB_ID_LEAD.trim() || t === "אני מישהו") ? "" : t;
  }

  /* מעל שם ההרגל מופיעה הזהות (יובל, 30-12). צימוד ההרגלים ושאר
     התוכנית מופיעים בלחיצה על ההרגל. */
  /* הרגל שהגיע ליעד שלו — המספר שהתדירות שבתוכנית קבעה,
     56 חזרות. */
  function habIsDone(h) {
    var target = h.target || habTarget(habDays(h));
    return target > 0 && (h.done_count || 0) >= target;
  }

  /* כל השדות של ההרגל כמו שהם, ומעליהם מה שמשתנה.
     אנחנו שולחים את **כל** ה-12 בכל עדכון, ולא רק את מה שזז:
     קריאה חלקית היא בדיוק הבאג שמחק תוכניות ב-23-12. */
  function habParams(h, over) {
    var p = {
      p_code:        state.code,
      p_id:          h.id,
      p_name:        h.name,
      p_identity:    h.identity || "",
      p_kind:        h.kind || "add",
      p_days:        habDays(h),
      p_target:      h.target || habTarget(habDays(h)),
      p_active:      h.active !== false,
      p_when_where:  h.when_where || "",
      p_anchor:      h.anchor || "",
      p_environment: h.environment || "",
      p_starter:     h.starter || ""
    };
    if (over) Object.keys(over).forEach(function (k) { p[k] = over[k]; });
    return p;
  }

  function habLine(h) {
    return String(h.identity || "").trim();
  }

  /* כרטיס אחד, שני מצבים:
     mark: true  — ב״היום״, עם כפתור סימון בתוכו.
     mark: false — בטאב ההרגלים, בלי כפתור.
     בשניהם לחיצה על השם פותחת את ההרגל. */
  function habCard(h, opts) {
    opts = opts || {};
    var marking = opts.mark !== false;

    var target = h.target || habTarget(habDays(h));
    var done   = h.done_count || 0;
    var pct    = target ? Math.min(100, Math.round(done / target * 100)) : 0;

    var card = document.createElement("div");
    card.className = "card habit";

    var head = document.createElement("button");
    head.className = "hab-open";
    head.type = "button";
    head.addEventListener("click", function () { openHabitDetail(h.id, marking ? "home" : "habits"); });

    var line = habLine(h);
    if (line) {
      var lineEl = document.createElement("span");
      lineEl.className = "hab-id";
      lineEl.textContent = line;
      head.appendChild(lineEl);
    }

    var nameEl = document.createElement("span");
    nameEl.className = "hab-name";
    nameEl.textContent = h.name || "";
    head.appendChild(nameEl);

    card.appendChild(head);

    var bar = document.createElement("div");
    bar.className = "hab-bar";
    var fill = document.createElement("i");
    fill.style.width = pct + "%";
    bar.appendChild(fill);
    card.appendChild(bar);

    var foot = document.createElement("div");
    foot.className = "hab-foot";

    var count = document.createElement("p");
    count.className = "hab-count";
    var big = document.createElement("b");
    big.textContent = String(done);
    count.appendChild(big);
    count.appendChild(document.createTextNode(" מתוך " + target));
    foot.appendChild(count);

    var when = document.createElement("p");
    when.className = "hab-when";
    when.textContent = (h.kind === "stop" ? "מוריד · " : "") + habWhen(h);
    foot.appendChild(when);

    card.appendChild(foot);

    /* ״יכולת" נשאר ״יכול": האפליקציה מציעה, הלקוח מחליט.
       הרגל שהגיע ליעד לא זז לבד, והוא ממשיך לתפוס מקום עד שמעבירים. */
    if (opts.finish && habIsDone(h)) {
      var fin = document.createElement("button");
      fin.className = "btn soft";
      fin.type = "button";
      fin.textContent = "להעביר למה שסיימת";
      fin.addEventListener("click", function () { archiveHab(h, fin); });
      card.appendChild(fin);
    }

    if (!marking) return card;

    var act = document.createElement("button");
    act.type = "button";

    // הרגל שעבר להיום פתוח לסימון גם אם זה לא היום הקבוע שלו
    var mv = moveState(toolData(h).moved, today());
    if (!habDueToday(h) && mv !== "today") {
      act.className = "hab-do none";
      act.disabled = true;
      act.textContent = "לא יום של ההרגל הזה";
      card.className = "card habit off";
    } else {
      var isDone = !!h.done_today;
      act.className = "hab-do";
      act.setAttribute("aria-pressed", isDone ? "true" : "false");
      act.textContent = isDone
        ? "בוצע היום"
        : (h.kind === "stop" ? "עמדתי בזה היום" : "לסמן שביצעתי היום");
      act.addEventListener("click", function () { markHab(h, act); });
    }

    card.appendChild(act);
    // לחיצה נוספת תמיד ביטלה סימון, אבל שום דבר לא אמר את זה
    if (h.done_today) {
      var undo = mk("button", "day-undo", "ביטול");
      undo.addEventListener("click", function () { markHab(h, undo); });
      card.appendChild(undo);
    }
    // תמיד, גם אחרי סימון: כפתור שנעלם נראה כאילו נמחק
    if (h.kind !== "stop") card.appendChild(dayTools(h));
    return card;
  }

  /* נקודת הכניסה להרגל אחד מהטאב: התוכנית, ולא מסך העריכה.
     מה שהלקוח בנה הוא הדבר שרוצים לחזור אליו, ולא טופס. */
  function openHabitDetail(id, from) {
    planFrom = from;
    if (el("planview-back")) el("planview-back").textContent = from === "home" ? "← לדרך שלך" : "← להרגלים";
    openPlanView(id);
  }

  /* ---------- מסלול בניית ההרגל ----------
     שש השאלות הן נתונים, והמסך מצייר את השלב הנוכחי. `hint` הוא
     ההסבר הקצר ו-`more` המלא. **שניהם מהסרטונים של יובל או מהספר,
     ולא ניסוח חדש** (יובל, 30-12). */
  var PLAN_STEPS = [
    {
      key: "identity", tool: "זהות", required: true,
      q: "מי האדם שאתה רוצה להיות?",
      prefill: "אני מישהו ש",
      hint: "הדרך היעילה ביותר לשנות את ההרגלים שלכם היא להתמקד לא במה שאתם רוצים להשיג, אלא במי שאתם מעוניינים להיות.",
      more: "קיימות שלוש רמות של שינוי: שינוי תוצאה, שינוי תהליך ושינוי זהות. רוב האנשים מתחילים מבחוץ, מהתוצאה. אנחנו מתחילים מבפנים, מהזהות. כל אימון מחזק את הזהות שלך."
    },
    {
      key: "name", tool: "ההרגל", required: true,
      q: "מה ההרגל? כמה שיותר מדויק",
      placeholder: "לקרוא עשר דקות לפני השינה",
      hint: "כמה שיותר מדויק, ככה הסיכוי שההרגל יקרה יותר ברור.",
      more: "אנו אומרים לעצמנו ״אני אוכל מזון בריא יותר״ או ״אני מתכוון לכתוב יותר״, אך לא מציינים במפורש היכן ומתי ההרגלים החדשים האלו אמורים להתרחש בפועל. אנו משאירים זאת ליד המקרה."
    },
    {
      key: "when_where", tool: "הצהרה יישומית", days: true,
      q: "הזמן והמקום",
      placeholder: "ב-22:00, במיטה",
      hint: "תוכנית פעולה שמכינים מבעוד מועד, בנוגע למועד ולמקום שבהם מתכוונים לפעול.",
      more: "שני הגירויים הנפוצים ביותר הם זמן ומקום, והצהרה יישומית משתמשת בשניהם. בניסוי, 91 אחוזים ממי שהשלימו משפט כזה עשו לפחות פעילות גופנית אחת באותו שבוע. מי שמכין תוכנית ברורה לזמן ולמקום, יש לו סיכוי גבוה יותר להתמיד."
    },
    {
      key: "anchor", tool: "צימוד הרגלים",
      q: "אחרי שאני אעשה את ההרגל הקיים, אני אעשה את ההרגל החדש",
      placeholder: "אחרי שאני אוכל צהריים ואשים את הצלחת בכיור, אני אקרא 10 דקות בסלון",
      hint: "להשתמש בהרגלים שכבר יש לנו ולהצמיד להם הרגלים חדשים.",
      more: "כל התנהגות היא בעצם הגירוי המניע להתנהגות שתבוא אחריה. לדוגמה: אחרי שאני אוכל צהריים ואשים את הצלחת בכיור, אני אקרא 10 דקות בסלון. אחר כך אפשר להצמיד עוד הרגלים, כשכל הרגל משמש גירוי לבא אחריו.",
      source: "video2"
    },
    {
      key: "environment", tool: "עיצוב הסביבה",
      q: "גירויים בסביבה שלי שמרמזים לי לעשות את ההרגל",
      placeholder: "התיק לאימון, הבגדים לאימון, הנעליים לאימון",
      hint: "אם אנחנו רוצים שהרגל מסוים יתפוס נתח משמעותי מהחיים שלנו, אנחנו רוצים שהגירוי להרגל הזה יתפוס נתח משמעותי מהסביבה שלנו.",
      more: "עשו ניסוי בקפיטריה של בית חולים: פיזרו שם סלסלות של מים, והקנייה של המים עלתה ב-25 אחוז, כי זה היה זמין ונוח. ככל שיש בסביבה יותר גירויים שמרמזים לי על הפעולה שאני רוצה לעשות, ככה הסיכויים שאעשה אותה יותר גדולים.",
      source: "video2"
    },
    {
      key: "starter", tool: "כלל שתי הדקות",
      q: "הרגל פתיחה וכלל שתי הדקות",
      placeholder: "לנעול נעלי ריצה",
      hint: "כשאנחנו מתחילים הרגל חדש, אנחנו לא רוצים שהוא ייקח יותר משתי דקות.",
      more: "אם אני רוצה לקרוא שעה, אני הולך לקרוא עמוד אחד. אם אני רוצה לרוץ חמישה קילומטר, אני הולך לנעול נעלי ריצה. לפעולה הזאת אנחנו קוראים הרגל פתיחה. זה עובד כי לנו הרבה יותר קל להמשיך לעשות משהו שאנחנו כבר עושים, מאשר לעצור ולשנות כיוון.",
      source: "video4"
    }
  ];

  var planDraft = null;
  var planAt = 0;

  function planBlank() {
    return {
      identity: PLAN_STEPS[0].prefill || "",
      name: "", when_where: "", anchor: "", environment: "", starter: "",
      days: [], slots: []
    };
  }

  /* ================= שעה, מקום וצימוד לכל יום =================
     הרגל יכול להיות בשעה אחרת בכל יום (יובל, 01-01). שורה היא
     { d, from, to, where, after }, כש-d הוא היום, או 1- לכל הימים.
     נשמר ב-answers של ההרגל; הטקסט בשדות הישנים הוא גיבוי בלבד. */
  /* ==slots-start== */
  function cleanSlots(slots) {
    var t = function (v) { return String(v || "").trim(); };
    return (slots || []).map(function (s) {
      return { d: s.d, from: t(s.from), to: t(s.to), where: t(s.where), after: t(s.after) };
    }).filter(function (s) { return s.from || s.to || s.where || s.after; })
      .sort(function (a, b) { return a.d - b.d; });
  }

  function slotTime(s) { return s.from && s.to ? s.from + "–" + s.to : s.from || s.to; }

  // מה שמוצג: שורה ליום. ימים זהים לגמרי מתאחדים לשורה אחת.
  function weekRows(slots) {
    var rows = [];
    cleanSlots(slots).forEach(function (s) {
      var key = [s.from, s.to, s.where, s.after].join("|");
      rows.push({ key: key, days: [s.d], time: slotTime(s), where: s.where, after: s.after });
    });
    if (rows.length > 1 && rows.every(function (r) { return r.key === rows[0].key; })) {
      rows[0].days = rows.map(function (r) { return r.days[0]; });
      rows.length = 1;
    }
    rows.forEach(function (r) {
      r.label = r.days[0] === -1 || r.days.length === 7 ? "כל יום"
        : r.days.map(function (d) { return DAY_NAMES[d]; }).join(", ");
    });
    return rows;
  }

  function slotsText(slots, what) {
    return weekRows(slots).map(function (r) {
      return what === "after" ? r.after && r.label + ": " + r.after
        : (r.time || r.where) && [r.label, r.time, r.where].filter(Boolean).join(" ");
    }).filter(Boolean).join("\n");
  }
  /* ==slots-end== */

  var WEEK_TOOL = "הצהרה יישומית וצימוד הרגלים";

  function weekTable(slots, main) {
    var box = mk("div", "week"), now = new Date().getDay();
    weekRows(slots).forEach(function (r) {
      var row = mk("div", "week-row" + (r.days.indexOf(now) !== -1 ? " now" : ""));
      var label = main && r.days[0] === -1 ? "" : r.label;
      if (label) row.appendChild(mk("b", null, label));
      var body = mk("div");
      // בשורה עברית טווח שעות מתהפך. הסימונים שומרים ההתחלה משמאל.
      var top = [r.time && "\u2066" + r.time + "\u2069", r.where].filter(Boolean).join(" · ");
      if (top) body.appendChild(mk("span", "week-when", top));
      if (r.after) body.appendChild(mk("span", "week-after", r.after));
      row.appendChild(body);
      box.appendChild(row);
    });
    return box;
  }

  // השורות לעריכה. slots משתנה במקום, כך שציור מחדש לא מוחק הקלדה.
  function slotEditor(host, slots, parts, main) {
    host.innerHTML = "";
    slots.forEach(function (s) {
      var row = mk("div", "slot");
      var label = s.d === -1 ? (main ? "" : "כל יום") : DAY_NAMES[s.d];
      if (label) row.appendChild(mk("b", null, label));
      var add = function (key, type, ph, max) {
        var f = mk("input", "field slot-" + key), cell = f;
        f.type = type; f.value = s[key] || "";
        if (ph) f.placeholder = ph;
        if (max) f.maxLength = max;
        f.setAttribute("aria-label", [label, ph || (key === "from" ? "משעה" : "עד שעה")].join(" ").trim());
        f.addEventListener("input", function () { s[key] = f.value; });
        if (type === "time") {
          cell = mk("label", "slot-time", key === "from" ? "משעה" : "עד שעה");
          cell.appendChild(f);
        }
        row.appendChild(cell);
      };
      if (parts.when) { add("from", "time"); add("to", "time"); add("where", "text", "איפה", 80); }
      if (parts.after) add("after", "text", "אחרי ש...", 200);
      host.appendChild(row);
    });
    if (slots.length > 1) {
      var same = mk("button", "lnk", "אותו דבר בכל הימים");
      same.addEventListener("click", function () {
        slots.slice(1).forEach(function (s) {
          (parts.when ? ["from", "to", "where"] : []).concat(parts.after ? ["after"] : [])
            .forEach(function (k) { s[k] = slots[0][k]; });
        });
        slotEditor(host, slots, parts, main);
      });
      host.appendChild(same);
    }
  }

  // שורה לכל יום שנבחר, עם מה שכבר נכתב בו
  function slotsForDays(days, have) {
    var ds = days.length ? days : [-1], any = (have || []).filter(function (s) { return s.d === -1; })[0];
    return ds.map(function (d) {
      var s = (have || []).filter(function (x) { return x.d === d; })[0];
      return s || Object.assign({ from: "", to: "", where: "", after: "" }, any, { d: d });
    });
  }

  function draftSlots() {
    var now = slotsForDays(planDraft.days, planDraft.slots);
    // ימים שבוטלו נשמרים בצד, שלא יימחקו למי שמחליף ומתחרט
    planDraft.slots = now.concat(planDraft.slots.filter(function (s) { return now.indexOf(s) === -1; }));
    return now;
  }

  /* לפני שמירה: השורות של הימים שנבחרו, והטקסט שנגזר מהן */
  function settleSlots() {
    var s = cleanSlots(draftSlots());
    planDraft.slots = s;
    if (slotsText(s, "when")) planDraft.when_where = slotsText(s, "when");
    if (s.length > 1 || s[0] && s[0].d !== -1) planDraft.anchor = slotsText(s, "after");
  }

  /* המסלול מדף הניהול, להרגל הראשון של לקוח: אותן שאלות, ובסוף
     התשובות חוזרות לטופס. כאן לא נשמר כלום. */
  var planAdmin = null;
  function routeFor(start, done) {
    var screen = el("adminnew").hidden ? "adminone" : "adminnew";
    planAdmin = { leave: function () { planDraft = null; planAdmin = null; show(screen); }, done: done };
    planDraft = planBlank();
    Object.keys(start).forEach(function (k) { if (start[k]) planDraft[k] = start[k]; });
    planDraft.days = (start.days || []).slice();
    planDraft.slots = JSON.parse(JSON.stringify(start.slots || []));
    if (planDraft.slots.length === 1) planDraft.anchor = planDraft.slots[0].after;
    planAt = 0;
    show("plan");
    renderPlanStep();
  }

  function openPlan() {
    planAdmin = null;
    var live = habits.filter(function (h) { return h.active !== false; });
    if (live.length >= HAB_MAX) { renderHabitsTab(); show("habits"); return; }
    planDraft = planBlank();
    planAt = 0;
    show("plan");
    renderPlanStep();
  }

  /* השדה נקרא לתוך הטיוטה לפני כל רינדור מחדש — אחרת לחיצה על יום או
     על ״להיזכר״ הייתה מוחקת את מה שהוקלד. אותו לקח כמו בתזכורות. */
  function planRead() {
    if (!planDraft) return;
    if (el("plan-field").hidden) return;      // השורות לפי יום נשמרות תוך כדי
    var key = PLAN_STEPS[planAt].key;
    planDraft[key] = el("plan-field").value;
    if (key === "anchor") draftSlots()[0].after = planDraft.anchor;
  }

  // תיבת הטקסט גדלה עם מה שנכתב, במקום לחתוך תשובה ארוכה
  function growField(f) {
    if (f.tagName !== "TEXTAREA") return;
    f.style.height = "auto";
    if (f.scrollHeight) f.style.height = (f.scrollHeight + 2) + "px";
  }

  function planDaysNow() {
    var d = planDraft.days.slice();
    return d.length === 7 ? [] : d;
  }

  function renderPlanDays() {
    var host = el("plan-days");
    host.innerHTML = "";
    DAY_SHORT.forEach(function (short, i) {
      var b = document.createElement("button");
      b.className = "mark";
      b.type = "button";
      b.textContent = short;
      b.setAttribute("aria-label", DAY_NAMES[i]);
      b.setAttribute("aria-pressed", planDraft.days.indexOf(i) !== -1 ? "true" : "false");
      b.addEventListener("click", function () {
        planRead();
        var at = planDraft.days.indexOf(i);
        if (at === -1) planDraft.days.push(i); else planDraft.days.splice(at, 1);
        planDraft.days.sort(function (x, y) { return x - y; });
        renderPlanStep();
      });
      host.appendChild(b);
    });

    var days = planDaysNow();
    // בהרגל הראשון היעד ומספר הפעמים נקבעים בטופס של המנהל
    var goal = planAdmin ? "" : " היעד: " + habTarget(days) + " חזרות.";
    el("plan-days-note").textContent = planAdmin && !days.length ? "" : days.length
      ? "ייספר ב" + (days.length === 1 ? "יום " : "ימים ") +
        days.map(function (i) { return DAY_NAMES[i]; }).join(", ") +
        "." + goal
      : "אם לא תבחר יום, זה הרגל של כל יום." + goal;
  }

  function renderPlanNote() {
    var st = PLAN_STEPS[planAt];
    // הפתיח לבדו אינו תשובה: ״אני מישהו ש״ בלי המשך הוא שדה ריק
    var val = String(el("plan-field").value || "").trim();
    if (st.prefill) val = habIdentityClean(val);
    var empty = !val;
    var blocked = !!st.required && empty;
    el("plan-note").textContent = blocked
      ? (st.key === "identity" ? "צריך לכתוב מי אתה רוצה להיות." : "צריך לכתוב מה ההרגל.")
      : "";
    el("plan-next").disabled = blocked;
  }

  function renderPlanStep() {
    if (!planDraft) return;
    var st = PLAN_STEPS[planAt];
    var last = planAt === PLAN_STEPS.length - 1;

    el("plan-step").textContent = "שאלה " + (planAt + 1) + " מתוך " + PLAN_STEPS.length;
    el("plan-fill").style.width = ((planAt + 1) / PLAN_STEPS.length * 100) + "%";
    el("plan-tool").textContent = st.tool;
    el("plan-q").textContent = st.q;

    var f = el("plan-field");
    f.value = planDraft[st.key] || "";
    f.placeholder = st.placeholder || "";
    growField(f);

    el("plan-days-box").hidden = !st.days;
    var host = el("plan-slots");
    if (host) {
      var rows = draftSlots();
      var byDay = !!st.days || (st.key === "anchor" && rows.length > 1);
      f.hidden = byDay;
      host.hidden = !byDay;
      // מה שנכתב לפני שהיו שורות, כדי שאפשר יהיה להעביר אותו
      var old = byDay && !cleanSlots(rows).length ? String(planDraft[st.key] || "").trim() : "";
      el("plan-old").textContent = old;
      el("plan-old").hidden = !old;
      if (byDay) slotEditor(host, rows, { when: !!st.days, after: !st.days }, !!planAdmin);
    }
    if (st.days) renderPlanDays();

    // ״להיזכר״ נסגר בכל מעבר, כדי שכל שאלה תתחיל נקייה
    el("plan-hint").hidden = true;
    el("plan-recall").textContent = "להיזכר ↓";
    el("plan-hint-text").textContent = st.hint;
    if (el("plan-more")) {
      el("plan-more").textContent = st.more;
      el("plan-more").hidden = true;
      el("plan-more-btn").textContent = "להסבר מלא ↓";
    }

    var link = el("plan-hint-link");
    var url = st.source ? (((window.CONFIG || {}).LINKS || {})[st.source] || "") : "";
    link.hidden = !url;
    if (url) link.href = url;

    el("plan-next").textContent = last && !planAdmin ? "לראות את התוכנית" : "המשך";
    el("plan-skip").hidden = !!st.required || last;
    el("plan-back").textContent = planAt === 0 ? "← ביטול" : "← השאלה הקודמת";

    renderPlanNote();
  }

  function planNext() {
    planRead();
    var st = PLAN_STEPS[planAt];
    if (st.required && !String(planDraft[st.key] || "").trim()) { renderPlanNote(); return; }
    if (planAt === PLAN_STEPS.length - 1) { planFinish(); return; }
    planAt += 1;
    renderPlanStep();
  }

  function planSkip() {
    planRead();
    planDraft[PLAN_STEPS[planAt].key] = "";
    var k = PLAN_STEPS[planAt].key;
    draftSlots().forEach(function (s) {
      if (k === "when_where") s.from = s.to = s.where = "";
      if (k === "anchor") s.after = "";
    });
    if (planAt === PLAN_STEPS.length - 1) { planFinish(); return; }
    planAt += 1;
    renderPlanStep();
  }

  function planBack() {
    if (planAt === 0 && planAdmin) { planAdmin.leave(); return; }
    if (planAt === 0) { planDraft = null; renderHabitsTab(); show("habits"); return; }
    planRead();
    planAt -= 1;
    renderPlanStep();
  }

  /* שום שלב במסלול לא כותב לשרת. השאלה האחרונה מוליכה לכרטיס,
     והכתיבה היחידה היא בלחיצה על מתחילים. מי שיוצא באמצע לא משאיר
     שורה חצי-בנויה במסד, כי לא נולדה שום שורה מלכתחילה. */
  function planFinish() {
    settleSlots();
    if (planAdmin) {
      var back = planAdmin, d = planDraft;
      d.identity = habIdentityClean(d.identity);
      // לפני הקיצור: כל שבעת הימים נשמרים כרשימה ריקה, אבל הם 7 פעמים
      d.times = d.days.length;
      d.days = planDaysNow();
      back.leave();
      back.done(d);
      return;
    }
    show("plandone");
    renderPlanDone();
  }

  function planDoneRow(tool, value) {
    var row = document.createElement("div");
    row.className = "plan-row";

    var t = document.createElement("span");
    t.className = "plan-row-tool";
    t.textContent = tool;
    row.appendChild(t);

    var v = document.createElement("span");
    v.className = "plan-row-val";
    v.textContent = value;
    row.appendChild(v);

    return row;
  }

  /* שורת ההצהרה היישומית נושאת גם את התדירות ואת היעד, כי הימים
     נבחרים באותה שאלה. מי שדילג עליה בכל זאת מקבל כאן מספר — אחרת
     היעד היה מופיע לראשונה רק אחרי שההרגל כבר קיים. */
  function planWhenLine() {
    var days = planDaysNow();
    var when = days.length
      ? "ב" + (days.length === 1 ? "יום " : "ימים ") +
        days.map(function (i) { return DAY_NAMES[i]; }).join(", ")
      : "כל יום";
    var goal = ". היעד: " + habTarget(days) + " חזרות.";
    var txt = planDraft.slots.length ? "" : String(planDraft.when_where || "").trim();
    return txt ? txt + " — " + when + goal : when + goal;
  }

  /* שורה לכל תשובה שנענתה, ושורה שלא נענתה לא מוצגת: תוכנית
     עם שלוש שורות היא תוכנית, ושורה ריקה לידה אומרת רק שלא סיימת. */
  function renderPlanDone() {
    if (!planDraft) return;

    var card = el("plandone-card");
    card.innerHTML = "";

    var ident = habIdentityClean(planDraft.identity);
    if (ident) {
      var idEl = document.createElement("p");
      idEl.className = "plan-card-id";
      idEl.textContent = ident;
      card.appendChild(idEl);
    }

    var nameEl = document.createElement("p");
    nameEl.className = "plan-card-name";
    nameEl.textContent = String(planDraft.name || "").trim();
    card.appendChild(nameEl);

    PLAN_STEPS.forEach(function (st) {
      if (st.key === "identity" || st.key === "name") return;
      var has = planDraft.slots.length;
      if (st.key === "when_where") {
        if (has) {
          card.appendChild(mk("span", "plan-row-tool", WEEK_TOOL));
          card.appendChild(weekTable(planDraft.slots));
        }
        card.appendChild(planDoneRow(has ? "מעקב הרגלים" : st.tool, planWhenLine()));
        return;
      }
      if (st.key === "anchor" && has) return;
      var val = String(planDraft[st.key] || "").trim();
      if (val) card.appendChild(planDoneRow(st.tool, val));
    });

    el("plandone-note").textContent = "";
    el("plandone-go").disabled = false;
  }

  /* בכישלון הכרטיס נשאר על המסך עם כל התשובות והכפתור חוזר להיות
     לחיץ: שש שאלות שנמחקו בגלל רשת חלשה הן מסלול שלא עושים פעם שנייה. */
  function savePlan() {
    if (!planDraft) return;

    var name = String(planDraft.name || "").trim();
    if (!name) return;

    var days = planDaysNow().slice().sort(function (x, y) { return x - y; });

    var btn = el("plandone-go");
    btn.disabled = true;
    el("plandone-note").textContent = "שומר…";

    rpc("app_save_habit", {
      p_code:        state.code,
      p_id:          null,
      p_name:        name,
      p_identity:    habIdentityClean(planDraft.identity),
      p_kind:        "add",
      p_days:        days,
      p_target:      habTarget(days),
      p_active:      true,
      p_when_where:  String(planDraft.when_where || "").trim(),
      p_anchor:      String(planDraft.anchor || "").trim(),
      p_environment: String(planDraft.environment || "").trim(),
      p_starter:     String(planDraft.starter || "").trim()
    })
      .then(function (id) {
        // ההרגל כבר נשמר. אם השורות לא, הטקסט שנגזר מהן עדיין שם.
        if (id && planDraft.slots.length) return saveTools({ id: id }, { slots: planDraft.slots }).catch(function () {});
      })
      .then(loadHabits)
      .then(function () {
        planDraft = null;
        planAt = 0;
        renderHabitsTab();
        show("habits");
      })
      .catch(function (err) {
        btn.disabled = false;
        /* התקרה נאכפת במסד, והבדיקה שלפני המסלול עובדת על
           רשימה שיכולה להיות ריקה אם הטעינה נפלה. שם החזרה
           על השליחה לעולם לא תצליח, ואסור להגיד ללקוח לנסות. */
        el("plandone-note").textContent = (err && err.why === "too-many")
          ? "עד שלושה הרגלים."
          : "לא נשמר. תנסה שוב בעוד רגע.";
      });
  }

  if (el("plan-next") && el("plan-back") && el("plan-skip") &&
      el("plan-recall") && el("plan-field")) {

    el("plan-next").addEventListener("click", planNext);
    el("plan-back").addEventListener("click", planBack);
    el("plan-skip").addEventListener("click", planSkip);
    el("plan-field").addEventListener("input", function () {
      growField(el("plan-field"));
      renderPlanNote();
    });
    if (el("plan-more-btn") && el("plan-more")) {
      el("plan-more-btn").addEventListener("click", function () {
        var m = el("plan-more");
        m.hidden = !m.hidden;
        el("plan-more-btn").textContent = m.hidden ? "להסבר מלא ↓" : "פחות ↑";
      });
    }

    el("plan-recall").addEventListener("click", function () {
      var box = el("plan-hint");
      box.hidden = !box.hidden;
      el("plan-recall").textContent = box.hidden ? "להיזכר ↓" : "לסגור ↑";
    });
  }

  // אותה עטיפה כמו כל בלוק האזנות כאן — דף ישן עם קוד חדש לא נופל
  if (el("plandone-go") && el("plandone-back")) {
    el("plandone-go").addEventListener("click", savePlan);
    el("plandone-back").addEventListener("click", function () {
      if (!planDraft) { renderHabitsTab(); show("habits"); return; }
      planAt = PLAN_STEPS.length - 1;
      show("plan");
      renderPlanStep();
    });
  }

  /* ================= כלים שמגיעים כשצריך אותם =================
     בניית ההרגל נשארת שש שאלות (יובל, 30-12: ״שזה לא יהיה מעייף מידי״).
     כל השאר יושב כאן: שני כפתורים ביום עצמו, ובונוסים בדף ההרגל.

     נשמר ב-answers במפתח habit:<id>, ולאימון habit:main:
     { friction, weave, versions:[...], small:{day,t}, moved:{day,at,where} } */
  /* ==tools-start== */
  function lines(v) {
    return (Array.isArray(v) ? v : String(v || "").split("\n"))
      .map(function (x) { return String((x && x.t) || (typeof x === "string" ? x : "")).trim(); })
      .filter(Boolean);
  }

  // הגרסאות להיום, מהקל לקשה: הפעולה שמתחילה, ואחריה מה שנוסף
  function versionsOf(first, more) {
    return lines([first]).concat(lines(more)).filter(function (v, i, all) { return all.indexOf(v) === i; });
  }

  // הזזה שייכת ליום שבו נקבעה או ליום שאליו זזו. מה שעבר לא מוצג.
  function moveState(moved, now) {
    if (!moved || !moved.day || moved.day < now) return "";
    return moved.day === now ? "today" : "later";
  }

  /* התזכורת על הזזה יוצאת חצי שעה לפני (יובל, 30-12). רגע אחרי חצות
     זה כבר היום הקודם: אם זזו למחר זה בסדר, ואם להיום — מחצות.
     אם נשארה פחות מחצי שעה, השולח משלים ומוציא אותה מיד. */
  function remindAt(at, tomorrow) {
    var p = at.split(":"), m = Number(p[0]) * 60 + Number(p[1]) - 30, shift = 0;
    if (m < 0) { if (tomorrow) { m += 1440; shift = -1; } else m = 0; }
    var two = function (n) { return (n < 10 ? "0" : "") + n; };
    return { at: two(Math.floor(m / 60)) + ":" + two(m % 60), shift: shift };
  }
  /* ==tools-end== */

  function toolKey(h) { return "habit:" + (h ? h.id : "main"); }
  function toolData(h) { return (answers[toolKey(h)] && answers[toolKey(h)].data) || {}; }

  /* קודם קוראים מה שבשרת ורק אז ממזגים. אם הטעינה בפתיחה נפלה, מה
     שבזיכרון ריק, ושמירה ישר ממנו הייתה מוחקת את שאר הכלים. */
  function saveTools(h, over) {
    var key = toolKey(h), data;
    return rpc("app_get_answers", { p_code: state.code }).then(function (rows) {
      var now = (rows || []).filter(function (r) { return r.task_key === key; })[0];
      data = Object.assign({}, now && now.data, over);
      return rpc("app_save_answer", { p_code: state.code, p_task: key, p_data: data, p_done: false });
    }).then(function () { answers[key] = { data: data, done: false }; });
  }

  function versionsFor(h) {
    var more = toolData(h).versions;
    if (h) return versionsOf(h.starter, more);
    var two = (answers.twomin && answers.twomin.data) || {};
    return versionsOf(toolData(null).starter, lines([two.startHabit]).concat(lines(two.versions), lines(more)));
  }

  var dayTool = null;      // { key, kind } של התיבה הפתוחה

  function mk(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    if (tag === "button") n.type = "button";
    return n;
  }

  function redrawDay() {
    renderHabList("hab-list", { mark: true });
    renderMainTools();
  }

  function whereLine(m) { return m.at + (m.where ? ", " + m.where : ""); }

  function toolName(h) { return h ? h.name : (myWords().name || "אימון"); }

  // מה שנבחר להיום, ולידו ביטול למי שלחץ בטעות
  function dayLine(text, undo) {
    var line = mk("div", "day-line");
    line.appendChild(mk("span", null, text));
    var b = mk("button", "day-undo", "ביטול");
    b.addEventListener("click", function () {
      b.disabled = true;
      undo().then(redrawDay, function () { b.disabled = false; b.textContent = "לא בוטל. ללחוץ שוב"; });
    });
    line.appendChild(b);
    return line;
  }

  /* שני הכפתורים של היום, ומעליהם מה שנבחר. h ריק = האימון. */
  function dayTools(h) {
    var box = mk("div", "day-tools");
    var d = toolData(h), now = today(), key = toolKey(h);

    if (d.small && d.small.day === now) {
      box.appendChild(dayLine("הגרסה להיום: " + d.small.t, function () { return saveTools(h, { small: null }); }));
    }
    var mv = moveState(d.moved, now);
    if (mv) {
      box.appendChild(dayLine((mv === "today" ? "היום ב-" : "עבר למחר ב-") + whereLine(d.moved), function () {
        // אין פונקציה שמוחקת הזזה. במקומה באה תזכורת לחצות שכבר עברה,
        // שמחליפה אותה ולא יוצאת לעולם, ונמחקת בהזזה הבאה.
        return rpc("app_move_reminder", {
          p_code: state.code, p_what: toolName(h), p_why: "", p_time: "00:00", p_day: now
        }).then(function () { return saveTools(h, { moved: null }); });
      }));
    }

    var row = mk("div", "day-pair");
    [["small", "אין לי כוח"], ["move", "הזמן השתנה"]].forEach(function (t) {
      var b = mk("button", "day-btn", t[1]);
      var open = dayTool && dayTool.key === key && dayTool.kind === t[0];
      b.setAttribute("aria-expanded", open ? "true" : "false");
      b.addEventListener("click", function () {
        dayTool = open ? null : { key: key, kind: t[0] };
        redrawDay();
      });
      row.appendChild(b);
    });
    box.appendChild(row);

    if (dayTool && dayTool.key === key) {
      box.appendChild(dayTool.kind === "small" ? smallPanel(h) : movePanel(h));
    }
    return box;
  }

  function panelSave(p, btn, note) {
    btn.disabled = true;
    return p.then(function () { dayTool = null; redrawDay(); }, function () {
      btn.disabled = false;
      note.textContent = "לא נשמר. תנסה שוב בעוד רגע.";
    });
  }

  function smallPanel(h) {
    var box = mk("div", "day-panel");
    var note = mk("p", "sub");
    var pick = function (t, btn, extra) {
      panelSave(saveTools(h, Object.assign({ small: { day: today(), t: t } }, extra)), btn, note);
    };
    box.appendChild(mk("p", "q-head", "איזו גרסה מתאימה להיום?"));
    versionsFor(h).forEach(function (v) {
      var b = mk("button", "choice", v);
      b.addEventListener("click", function () { pick(v, b); });
      box.appendChild(b);
    });
    var f = mk("input", "field");
    f.type = "text"; f.maxLength = 120;
    f.placeholder = "גרסה אחרת, של עד שתי דקות";
    box.appendChild(f);
    var add = mk("button", "btn soft", "להוסיף ולבחור");
    add.addEventListener("click", function () {
      var v = f.value.trim();
      if (!v) { f.focus(); return; }
      pick(v, add, { versions: versionsOf("", lines(toolData(h).versions).concat([v])) });
    });
    box.appendChild(add);
    box.appendChild(note);
    return box;
  }

  function movePanel(h) {
    var box = mk("div", "day-panel");
    var note = mk("p", "sub");
    var tomorrow = false;
    box.appendChild(mk("p", "q-head", "הצהרה יישומית חדשה: מתי ואיפה?"));

    var days = mk("div", "day-btns");
    ["היום", "מחר"].forEach(function (t, i) {
      var b = mk("button", "mark day-pick", t);
      b.setAttribute("aria-pressed", i ? "false" : "true");
      b.addEventListener("click", function () {
        tomorrow = !!i;
        Array.prototype.forEach.call(days.children, function (x) {
          x.setAttribute("aria-pressed", x === b ? "true" : "false");
        });
      });
      days.appendChild(b);
    });
    box.appendChild(days);

    var at = mk("input", "field"); at.type = "time"; at.setAttribute("aria-label", "שעה");
    var where = mk("input", "field"); where.type = "text"; where.maxLength = 80; where.placeholder = "איפה";
    box.appendChild(at); box.appendChild(where);

    var ok = mk("button", "btn soft", "לשמור");
    ok.addEventListener("click", function () {
      var t = new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; };
      if (!at.value) { note.textContent = "צריך שעה."; at.focus(); return; }
      if (!tomorrow && at.value <= p(t.getHours()) + ":" + p(t.getMinutes())) {
        note.textContent = "השעה הזאת כבר עברה."; return;
      }
      var m = { day: tomorrow ? shiftDay(1) : today(), at: at.value, where: where.value.trim() };
      var r = remindAt(at.value, tomorrow);
      panelSave(rpc("app_move_reminder", {
        p_code: state.code, p_what: toolName(h), p_why: "ב-" + whereLine(m), p_time: r.at,
        p_day: r.shift ? today() : m.day
      }).then(function () { return saveTools(h, { moved: m }); }), ok, note);
    });
    box.appendChild(ok);
    box.appendChild(mk("p", "sub", window.Notification && Notification.permission === "granted"
      ? "תגיע תזכורת חצי שעה לפני."
      : "ההתראות כבויות במכשיר הזה, ולכן לא תגיע תזכורת."));
    box.appendChild(note);
    return box;
  }

  function renderMainTools() {
    var host = el("main-tools");
    if (!host) return;
    host.innerHTML = "";
    host.appendChild(dayTools(null));
  }

  /* הבונוסים בדף ההרגל. כלי נוסף = שורה כאן. */
  var BONUS = [
    { key: "friction", tool: "הפחתת התנגדות", q: "הכינו מראש",
      hint: "יש דרכים רבות להכין את הסביבה מראש, כך שתהיה מוכנה לשימוש הבא. רוצים לבצע פעילות גופנית? הכינו מראש את בגדי האימון, את נעלי הריצה ואת בקבוק המים, והניחו אותם במקום זמין." },
    { key: "weave", tool: "שזירת פיתויים", q: "פעולה שאני רוצה לעשות",
      hint: "פעולה שאתה רוצה לעשות, מחוברת לפעולה שאתה צריך לעשות." },
    { key: "versions", tool: "גרסאות להרגל", q: "גרסה בכל שורה, מהקל לקשה", list: true,
      hint: "מתוך הגרסאות האלה בוחרים כשלוחצים על ״אין לי כוח״." }
  ];
  var bonusOpen = false, bonusKey = null;

  function renderBonus(h) {
    var host = el("planview-bonus");
    if (!host) return;
    host.innerHTML = "";
    var d = toolData(h);
    var text = function (b) { return b.list ? lines(d[b.key]).join("\n") : String(d[b.key] || ""); };
    var rows = mk("div", "plan-rows");

    BONUS.forEach(function (b) {
      var val = text(b);
      if (!val && !bonusOpen && bonusKey !== b.key) return;
      var row = mk("div", "plan-line"), head = mk("div", "plan-line-head");
      head.appendChild(mk("span", "plan-line-tool", b.tool));
      row.appendChild(head);
      rows.appendChild(row);

      if (bonusKey !== b.key) {
        var e = mk("button", "plan-line-edit", val ? "לשנות" : "להוסיף");
        e.addEventListener("click", function () { bonusKey = b.key; renderBonus(h); });
        head.appendChild(e);
        row.appendChild(mk("p", "plan-line-val" + (val ? "" : " plan-line-ask"), val || b.q));
        return;
      }
      row.appendChild(mk("p", "sub", b.hint));
      var f = mk("textarea", "field area");
      f.rows = b.list ? 3 : 1; f.maxLength = 400; f.value = val; f.placeholder = b.q;
      f.addEventListener("input", function () { growField(f); });
      row.appendChild(f);
      var note = mk("p", "sub"), acts = mk("div", "plan-line-acts");
      var ok = mk("button", "btn soft", "לשמור");
      ok.addEventListener("click", function () {
        var over = {};
        over[b.key] = b.list ? lines(f.value) : f.value.trim();
        ok.disabled = true;
        saveTools(h, over).then(function () { bonusKey = null; bonusOpen = false; renderBonus(h); }, function () {
          ok.disabled = false; note.textContent = "לא נשמר. תנסה שוב בעוד רגע.";
        });
      });
      var no = mk("button", "btn quiet", "ביטול");
      no.addEventListener("click", function () { bonusKey = null; renderBonus(h); });
      acts.appendChild(ok); acts.appendChild(no);
      row.appendChild(acts); row.appendChild(note);
      setTimeout(function () { growField(f); }, 0);
    });
    if (rows.children.length) host.appendChild(rows);

    if (!bonusOpen && BONUS.some(function (b) { return !text(b); })) {
      var add = mk("button", "lnk", "+ להוסיף כלי");
      add.addEventListener("click", function () { bonusOpen = true; renderBonus(h); });
      host.appendChild(add);
    }
  }

  function renderHabList(hostId, opts) {
    var host = el(hostId);
    if (!host) return;
    opts = opts || {};

    host.innerHTML = "";
    var live = habits.filter(function (h) { return h.active !== false; });
    live.forEach(function (h) { host.appendChild(habCard(h, opts)); });

    var empty = opts.emptyId ? el(opts.emptyId) : null;
    if (empty) empty.hidden = live.length > 0;

    // התקרה היא במסד. הכפתור נעלם לפניה, ובמקומו שורה שמסבירה למה.
    var full = live.length >= HAB_MAX;
    var add = opts.addId ? el(opts.addId) : null;
    if (add) add.hidden = full;
    var fullNote = el("habits-full");
    if (fullNote) fullNote.hidden = !(full && opts.addId);
  }

  /* הסימון שולח את היום של המכשיר, כמו הצ'ק-אין. המסד מחזיר את
     הספירה המעודכנת, ולכן המונה אף פעם לא מתפצל ממה שבאמת רשום. */
  function markHab(h, sw) {
    var next = !h.done_today;
    sw.disabled = true;
    rpc("app_mark_habit", {
      p_code: state.code, p_id: h.id, p_day: today(), p_done: next
    })
      .then(function (count) {
        h.done_today = next;
        if (typeof count === "number") h.done_count = count;
      })
      .catch(function () {})
      .then(function () { sw.disabled = false; renderHabList("hab-list", { mark: true }); });
  }

  function archiveHab(h, btn) {
    btn.disabled = true;
    var note = el("habits-note");
    if (note) { note.textContent = ""; note.hidden = true; }

    rpc("app_save_habit", habParams(h, { p_active: false }))
      .then(loadHabits)
      .then(function () { renderHabitsTab(); })
      .catch(function () {
        btn.disabled = false;
        if (note) { note.textContent = "לא נשמר. תנסה שוב בעוד רגע."; note.hidden = false; }
      });
  }

  function habBlank() {
    return { id: null, name: "", identity: HAB_ID_LEAD, kind: "add", days: [] };
  }

  // מאיפה נפתח מסך העריכה — ולשם כפתור החזרה מחזיר
  var habBackTo = "home";

  function openHab(id) {
    var found = null;
    habits.forEach(function (h) { if (h.id === id) found = h; });

    habEdit = found
      ? { id: found.id,
          name: found.name || "",
          identity: found.identity || "",
          kind: found.kind || "add",
          days: habDays(found).slice() }
      : habBlank();

    show("hab");
    renderHab();
  }

  function readHab() {
    if (!habEdit) return;
    habEdit.name     = el("hab-name").value;
    habEdit.identity = el("hab-identity").value;
  }

  function renderHabNote() {
    var name = String(el("hab-name").value || "").trim();
    el("hab-note").textContent = name ? "" : "צריך לכתוב מה ההרגל.";
    el("hab-save").disabled = !name;
  }

  function renderHab() {
    var h = habEdit;
    if (!h) return;

    el("hab-eyebrow").textContent = h.id ? "הרגל" : "הרגל חדש";

    /* התווית נכתבת לפי מאיפה נכנסו, כמו setBackLabels במשימות.
       כפתור שאומר דבר אחד ועושה אחר הוא בדיוק מה שתוקן ב-28-11. */
    el("hab-back").textContent =
      habBackTo === "planview" ? "← לתוכנית"
      : habBackTo === "habits" ? "← להרגלים"
      : "← לדרך שלך";
    el("hab-name").value     = h.name || "";
    el("hab-identity").value = h.identity || "";
    el("hab-del").hidden     = !h.id;

    var host = el("hab-days");
    host.innerHTML = "";
    DAY_SHORT.forEach(function (short, i) {
      var b = document.createElement("button");
      b.className = "mark";
      b.type = "button";
      b.textContent = short;
      b.setAttribute("aria-label", DAY_NAMES[i]);
      b.setAttribute("aria-pressed", h.days.indexOf(i) !== -1 ? "true" : "false");
      b.addEventListener("click", function () {
        readHab();
        var at = h.days.indexOf(i);
        if (at === -1) h.days.push(i); else h.days.splice(at, 1);
        h.days.sort(function (x, y) { return x - y; });
        renderHab();
      });
      host.appendChild(b);
    });

    var days = h.days.slice();
    if (days.length === 7) days = [];

    el("hab-days-note").textContent = days.length
      ? "ייספר ב" + (days.length === 1 ? "יום " : "ימים ") +
        days.map(function (i) { return DAY_NAMES[i]; }).join(", ") +
        ". יום אחר אינו פספוס."
      : "אם לא תבחר יום, זה הרגל של כל יום.";

    el("hab-goal").textContent = "היעד: " + habTarget(days) + " חזרות — " +
      (days.length ? days.length + " פעמים בשבוע" : "כל יום") + ".";

    var kinds = document.querySelectorAll(".hab-kind");
    for (var k = 0; k < kinds.length; k++) {
      kinds[k].setAttribute("aria-pressed",
        kinds[k].getAttribute("data-kind") === h.kind ? "true" : "false");
    }

    renderHabNote();
  }

  function saveHab() {
    readHab();
    var h = habEdit;
    if (!h) return;

    var name = String(h.name || "").trim();
    if (!name) { renderHabNote(); return; }

    var days = h.days.slice().sort(function (x, y) { return x - y; });
    if (days.length === 7) days = [];

    el("hab-save").disabled = true;
    el("hab-note").textContent = "שומר…";

    rpc("app_save_habit", {
      p_code:     state.code,
      p_id:       h.id,
      p_name:     name,
      p_identity: habIdentityClean(h.identity),
      p_kind:     h.kind === "stop" ? "stop" : "add",
      p_days:     days,
      p_target:   habTarget(days),
      p_active:   true
    })
      .then(loadHabits)
      .then(function () { habEdit = null; leaveHab(); })
      .catch(function () {
        el("hab-save").disabled = false;
        el("hab-note").textContent = "לא נשמר. תנסה שוב בעוד רגע.";
      });
  }

  function delHab() {
    if (!habEdit || !habEdit.id) return;
    if (!window.confirm("למחוק את ההרגל? גם הימים שסימנת יימחקו.")) return;

    var btn = el("hab-del");
    btn.disabled = true;
    rpc("app_delete_habit", { p_code: state.code, p_id: habEdit.id })
      .then(loadHabits)
      .then(function () { btn.disabled = false; habEdit = null; habBackTo = "habits"; leaveHab(); })
      .catch(function () {
        btn.disabled = false;
        el("hab-note").textContent = "לא נמחק. תנסה שוב בעוד רגע.";
      });
  }

  /* ⚠️ ההאזנות נתלות רק אם האלמנטים באמת בדף, וזה לא זהירות יתר.
     מכשיר שמחזיק index.html ישן במטמון ומקבל app.js חדש מגיע לכאן
     בלי הכפתורים — ושגיאה אחת כאן עוצרת את כל הסקריפט, כלומר
     האפליקציה נתקעת על "רגע…" ולא נפתחת בכלל. זה קרה בבדיקה החיה
     של 19-12, ולא בתיאוריה. ככה החלק החדש פשוט לא מופיע, והשאר חי.
     כל בלוק חדש שמוסיפים כאן צריך את אותה עטיפה. */
  if (el("habits-add") && el("hab-back") && el("hab-save") && el("hab-del") &&
      el("hab-name") && el("hab-identity")) {

    el("habits-add").addEventListener("click", function () {
      if (taskOpen("plan")) { openPlan(); return; }
      habBackTo = "habits";
      openHab(null);
    });
    el("hab-back").addEventListener("click", function () { habEdit = null; leaveHab(); });
    el("hab-save").addEventListener("click", saveHab);
    el("hab-del").addEventListener("click", delHab);

    Array.prototype.forEach.call(document.querySelectorAll(".hab-kind"), function (b) {
      b.addEventListener("click", function () {
        if (!habEdit) return;
        readHab();
        habEdit.kind = b.getAttribute("data-kind");
        renderHab();
      });
    });

    ["hab-name", "hab-identity"].forEach(function (id) {
      el(id).addEventListener("input", renderHabNote);
    });
  }

  function leaveHab() {
    if (habBackTo === "planview" && planView) { openPlanView(planView); return; }
    if (habBackTo === "habits") { habBackTo = "home"; renderHabitsTab(); show("habits"); return; }
    renderHome(false, false);
  }

  /* ---------- דף התוכנית ----------
     מה שהלקוח בנה במסלול, שורה לכל כלי, וכל שורה ניתנת
     לשינוי במקום. שורה שלא נענתה מציגה את השאלה עצמה — כלי
     שעוד לא השתמשו בו הוא הזמנה, לא חור בתוכנית. */
  var PLAN_LINES = PLAN_STEPS.filter(function (st) {
    return st.key !== "identity" && st.key !== "name";
  });

  var planView = null;
  var planFrom = "habits";       // מאיפה נפתח ההרגל, ולשם חוזרים

  function leavePlanView() {
    planView = null;
    if (planFrom === "home") { renderHome(false, false); return; }
    renderHabitsTab();
    show("habits");
  }

  var planLineKey = null;

  /* ההרגל הראשון בצורה של הרגל רגיל, כדי שדף התוכנית יהיה אותו דף.
     השם והזהות יושבים על הלקוח ונערכים בניהול; השאר ב-habit:main. */
  function mainHabit() {
    var c = state.client, d = toolData(null);
    var per = c.weekly_target || 5;
    return {
      id: "main", main: true, kind: "add",
      name: myWords().name || "אימון", identity: c.identity_sentence || "",
      days: d.days || [], target: per * (c.program_weeks || 8), when: per + " פעמים בשבוע",
      done_count: state.checkins.filter(function (k) { return k.attended === "yes"; }).length,
      when_where: d.when_where, anchor: d.anchor, environment: d.environment, starter: d.starter
    };
  }

  function planViewHabit() {
    if (planView === "main") return state.client ? mainHabit() : null;
    var found = null;
    habits.forEach(function (h) { if (h.id === planView) found = h; });
    return found;
  }

  function openPlanView(id) {
    planView = id;
    planLineKey = null;
    bonusKey = null; bonusOpen = false;
    if (!planViewHabit()) { renderHabitsTab(); show("habits"); return; }
    show("planview");
    renderPlanView();
  }

  function planLine(st, h) {
    var row = document.createElement("div");
    row.className = "plan-line";

    var head = document.createElement("div");
    head.className = "plan-line-head";

    var tool = document.createElement("span");
    tool.className = "plan-line-tool";
    tool.textContent = st.tool;
    head.appendChild(tool);

    var val = String(h[st.key] || "").trim();

    if (planLineKey !== st.key) {
      var edit = document.createElement("button");
      edit.className = "plan-line-edit";
      edit.type = "button";
      edit.textContent = val ? "לשנות" : "למלא";
      edit.addEventListener("click", function () { planLineKey = st.key; renderPlanView(); });
      head.appendChild(edit);
    }

    row.appendChild(head);

    if (planLineKey === st.key) {
      var f = document.createElement("textarea");
      f.className = "field area";
      f.rows = 1;
      f.maxLength = 300;
      f.value = val;
      f.placeholder = st.placeholder || "";
      f.addEventListener("input", function () { growField(f); });
      row.appendChild(f);

      var acts = document.createElement("div");
      acts.className = "plan-line-acts";

      var ok = document.createElement("button");
      ok.className = "btn soft";
      ok.type = "button";
      ok.textContent = "לשמור";
      ok.addEventListener("click", function () { savePlanLine(st.key, f.value); });
      acts.appendChild(ok);

      var no = document.createElement("button");
      no.className = "btn quiet";
      no.type = "button";
      no.textContent = "ביטול";
      no.addEventListener("click", function () { planLineKey = null; renderPlanView(); });
      acts.appendChild(no);

      row.appendChild(acts);
      setTimeout(function () { growField(f); f.focus(); }, 0);
      return row;
    }

    var p = document.createElement("p");
    p.className = "plan-line-val" + (val ? "" : " plan-line-ask");
    p.textContent = val || st.q;
    row.appendChild(p);

    return row;
  }

  /* השעות והצימוד ביחד, שורה ליום. תוכנית ישנה מוצגת כמו שנכתבה,
     עד שממלאים אותה לפי ימים. */
  function weekLine(h) {
    var row = mk("div", "plan-line"), head = mk("div", "plan-line-head");
    var slots = toolData(h).slots || [], has = cleanSlots(slots).length;
    head.appendChild(mk("span", "plan-line-tool", WEEK_TOOL));
    row.appendChild(head);
    var old = [h.when_where, h.anchor].map(function (v) { return String(v || "").trim(); }).filter(Boolean).join("\n\n");

    if (planLineKey !== "week") {
      var edit = mk("button", "plan-line-edit", has || old ? "לשנות" : "למלא");
      edit.addEventListener("click", function () { planLineKey = "week"; renderPlanView(); });
      head.appendChild(edit);
      row.appendChild(has ? weekTable(slots, h.main)
        : mk("p", "plan-line-val" + (old ? "" : " plan-line-ask"), old || PLAN_LINES[0].q));
      return row;
    }

    if (!has && old) row.appendChild(mk("p", "plan-line-val plan-line-ask", old));
    var mine = JSON.parse(JSON.stringify(slotsForDays(habDays(h), slots)));
    var host = mk("div", "slots");
    slotEditor(host, mine, { when: true, after: true }, h.main);
    row.appendChild(host);

    var acts = mk("div", "plan-line-acts");
    var ok = mk("button", "btn soft", "לשמור");
    ok.addEventListener("click", function () {
      var s = cleanSlots(mine);
      // טופס ריק מעל תוכנית ישנה: לא מוחקים את מה שנכתב
      if (!s.length && !has) { planLineKey = null; renderPlanView(); return; }
      ok.disabled = true;
      el("planview-note").textContent = "שומר…";
      var txt = { when_where: slotsText(s, "when"), anchor: slotsText(s, "after") };
      saveTools(h, h.main ? Object.assign({ slots: s }, txt) : { slots: s })
        .then(function () {
          if (h.main) return;
          return rpc("app_save_habit", habParams(h, { p_when_where: txt.when_where, p_anchor: txt.anchor })).then(loadHabits);
        })
        .then(function () { planLineKey = null; renderPlanView(); }, function () {
          ok.disabled = false;
          el("planview-note").textContent = "לא נשמר. תנסה שוב בעוד רגע.";
        });
    });
    acts.appendChild(ok);
    var no = mk("button", "btn quiet", "ביטול");
    no.addEventListener("click", function () { planLineKey = null; renderPlanView(); });
    acts.appendChild(no);
    row.appendChild(acts);
    return row;
  }

  function renderPlanView() {
    var h = planViewHabit();
    if (!h) { renderHabitsTab(); show("habits"); return; }

    var ident = String(h.identity || "").trim();
    el("planview-identity").textContent = ident;
    el("planview-identity").hidden = !ident;
    el("planview-name").textContent = h.name || "";

    var target = h.target || habTarget(habDays(h));
    var done = h.done_count || 0;
    el("planview-fill").style.width =
      (target ? Math.min(100, Math.round(done / target * 100)) : 0) + "%";
    el("planview-count").textContent =
      done + " מתוך " + target + " · " + (h.when || habWhen(h));
    el("planview-edit").hidden = el("planview-del").hidden = !!h.main;

    var host = el("planview-rows");
    host.innerHTML = "";
    host.appendChild(weekLine(h));
    PLAN_LINES.forEach(function (st) {
      if (st.key !== "when_where" && st.key !== "anchor") host.appendChild(planLine(st, h));
    });
    renderBonus(h);

    el("planview-note").textContent = "";
  }

  /* עריכת שורה שולחת את כל ההרגל ולא רק את השדה, כי זו אותה
     פונקציה ששומרת הרגל חדש. השאר נשלח כמו שהוא. */
  function savePlanLine(key, value) {
    var h = planViewHabit();
    if (!h) return;

    el("planview-note").textContent = "שומר…";

    var over = {};
    over[(h.main ? "" : "p_") + key] = String(value || "").trim();

    (h.main ? saveTools(null, over) : rpc("app_save_habit", habParams(h, over)).then(loadHabits))
      .then(function () { planLineKey = null; renderPlanView(); })
      .catch(function () {
        el("planview-note").textContent = "לא נשמר. תנסה שוב בעוד רגע.";
      });
  }

  function delPlanHabit() {
    var h = planViewHabit();
    if (!h) return;
    if (!window.confirm("למחוק את ההרגל? גם הימים שסימנת יימחקו.")) return;

    var btn = el("planview-del");
    btn.disabled = true;
    rpc("app_delete_habit", { p_code: state.code, p_id: h.id })
      .then(loadHabits)
      .then(function () {
        btn.disabled = false;
        leavePlanView();
      })
      .catch(function () {
        btn.disabled = false;
        el("planview-note").textContent = "לא נמחק. תנסה שוב בעוד רגע.";
      });
  }

  // אותה עטיפה כמו כל בלוק האזנות כאן
  if (el("planview-back") && el("planview-edit") && el("planview-del")) {
    el("planview-back").addEventListener("click", function () {
      leavePlanView();
    });
    el("planview-edit").addEventListener("click", function () {
      if (!planView) return;
      habBackTo = "planview";
      openHab(planView);
    });
    el("planview-del").addEventListener("click", delPlanHabit);
  }

  /* ================= משימות ================= */

  // המשימות שהמלווה פתח ללקוח. ריק = הכול נעול.
  var openTasks = [];

  function loadTasks() {
    return rpc("app_get_tasks", { p_code: state.code })
      .then(function (rows) { openTasks = Array.isArray(rows) ? rows : []; })
      .catch(function () {
        // אם אי אפשר לברר — נעול. ברירת המחדל הבטוחה היא סגור,
        // כדי ששגיאת רשת לא תפתח משימה לפני הזמן.
        openTasks = [];
      });
  }

  function taskOpen(key) { return openTasks.indexOf(key) !== -1; }

  /* תרגיל אפשר לפתוח משני מקומות — מהשיעור שלו ומהכלים — ולכן
     "חזרה" חייבת לדעת מאיפה הגיעו. בלי זה מי שפתח כלי מהכלים נזרק
     לשיעורים, שזה לא המקום שבו היה. */
  var taskFrom = "tasks";

  // התרגילים נפתחים רק מהשיעורים, ולכן זו התשובה היחידה
  function backLabel() {
    return "לשיעורים";
  }

  function setBackLabels() {
    var txt = "← " + backLabel();
    ["board-back", "loop-back", "stack-back", "env-back",
     "bundle-back", "twomin-back", "track-back"].forEach(function (id) {
      var b = el(id);
      if (b) b.textContent = txt;
    });
  }

  function backToList() {
    renderTasks();
    show("tasks");
  }

  /* ---- שיעורים ----
     המסלול לפי הסדר. כל שיעור נושא את החומר שלו — הסרטון והמצגת —
     ואת התרגיל שיצא ממנו. קודם החומר היה קבור בתוך התרגיל, וזה אמר
     ללקוח שהתרגיל הוא העיקר והסרטון תוספת. כאן השיעור הוא היחידה.

     לא כל שיעור הוא סרטון: לוח ההרגלים הגיע משיחה, ולכן אין לו קישורים
     והוא עדיין עומד בשורה כשיעור בפני עצמו. */

  var LESSONS = [
    { name: "שיעור 1", video: "video1", deck: "deck1", tasks: ["loop"] },
    { name: "שיחה 2",  video: null,     deck: null,    tasks: ["board"] },
    { name: "שיעור 2", video: "video2", deck: "deck2", tasks: ["stack", "env"] },
    { name: "שיעור 3", video: "video3", deck: "deck3", tasks: ["bundle"] },
    { name: "שיעור 4", video: "video4", deck: "deck4", tasks: ["twomin"] },
    { name: "שיעור 5", video: "video5", deck: "deck5", tasks: ["track"] }
  ];

  // כל המפתחות, לפי הסדר. רשימה אחת, כדי שמשימה חדשה לא תיפתח בשיעורים
  // ותישכח בכלים.
  var TASK_KEYS = ["loop", "board", "stack", "env", "bundle", "twomin", "track"];

  function cardFor(key) {
    if (key === "loop")  return loopCard();
    if (key === "board") return boardCard();
    if (key === "stack") return stackCard();
    if (key === "env")    return envCard();
    if (key === "bundle") return bundleCard();
    if (key === "twomin") return twominCard();
    return trackCard();
  }

  function lessonLinks(lesson) {
    var L   = (window.CONFIG && window.CONFIG.LINKS) || {};
    var vid = lesson.video ? L[lesson.video] : "";
    var dek = lesson.deck  ? L[lesson.deck]  : "";
    if (!vid && !dek) return null;

    var row = document.createElement("div");
    row.className = "lesson-links";

    if (vid) {
      // יוטיוב נפתח בלשונית נפרדת בכוונה: מתוך אפליקציה מותקנת אין
      // דרך חזרה מניווט באותו חלון.
      var a = document.createElement("a");
      a.className = "lesson-link";
      a.href = vid;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = "לצפות בסרטון ↗";
      row.appendChild(a);
    }
    if (dek) {
      var b = document.createElement("button");
      b.className = "lesson-link";
      b.type = "button";
      b.textContent = "לפתוח את המצגת";
      b.addEventListener("click", function () { openDeck(dek, lesson.name, "tasks"); });
      row.appendChild(b);
    }
    return row;
  }

  function renderTasks() {
    taskFrom = "tasks";
    setBackLabels();
    var any = TASK_KEYS.some(taskOpen);
    el("tasks-title").textContent = any ? "המסלול שלך" : "השיעור הראשון ייפתח בקרוב";

    var list = el("task-list");
    list.innerHTML = "";

    LESSONS.forEach(function (lesson) {
      var box = document.createElement("div");
      box.className = "lesson";

      var head = document.createElement("h2");
      head.className = "lesson-name";
      head.textContent = lesson.name;
      box.appendChild(head);

      // שיעור שכל התרגילים שלו עדיין נעולים לא חושף את החומר שלו.
      // אחרת הנעילה היא תפאורה: הכרטיס אומר "תיפתח בהמשך" והסרטון
      // פתוח לצפייה לידו.
      var links = lesson.tasks.some(taskOpen) ? lessonLinks(lesson) : null;
      if (links) box.appendChild(links);

      lesson.tasks.forEach(function (key) { box.appendChild(cardFor(key)); });
      list.appendChild(box);
    });
  }

  /* ---- כלים ----
     אותם תוצרים, בלי חלוקה לשבועות. מוצגים רק אלה שכבר נפתחו: כלי
     נעול הוא לא כלי, והוא כבר מופיע בשיעורים עם התווית שלו. */
  /* הטאב ״הרגלים״: מה שרץ עכשיו למעלה, ומה שנבנה בדרך מתחת לקו.
     כאן הכרטיס בלי כפתור סימון — הסימון הוא ב״היום״, וכאן לחיצה
     פותחת את ההרגל עצמו. */
  /* למעלה מה שרץ עכשיו, ומתחת לקו מה שכבר נגמר. הכלים של
     השיעורים ישבו כאן וירדו (יובל, 23-12) — הם בטאב השיעורים,
     ומה ששייך לטאב ההרגלים הוא ההרגלים עצמם. */
  function renderHabitsTab() {
    renderHabList("habits-list", {
      mark: false,
      finish: true,
      emptyId: "habits-empty",
      addId: "habits-add"
    });

    var done = habits.filter(function (h) { return h.active === false; });
    el("habits-built-title").textContent = "מה שסיימת";

    var list = el("habits-built-list");
    list.innerHTML = "";

    if (!done.length) {
      var p = document.createElement("p");
      p.className = "sub center";
      p.textContent = "כאן יישבו ההרגלים שתסיים.";
      list.appendChild(p);
      return;
    }
    done.forEach(function (h) { list.appendChild(habCard(h, { mark: false })); });
  }

  function stackCard() {
    var open = taskOpen("stack");
    if (!open) {
      return taskCard({ open: false, title: "צימוד הרגלים", tag: "נעול",
                        note: "תיפתח בהמשך." });
    }
    var a = answers.stack || { data: {}, done: false };
    var n = (a.data.rows || []).filter(function (r) {
      return String(r.after || "").trim() && String(r.then || "").trim();
    }).length;
    if (a.done) {
      return taskCard({ open: true, title: "צימוד הרגלים", tag: "הושלם", tagClass: "ok",
                        note: n + " משפטים של ״אחרי ש..., אני...״", onOpen: openStack });
    }
    if (n) {
      return taskCard({ open: true, title: "צימוד הרגלים", tag: "באמצע", tagClass: "mid",
                        note: n + " מוכנים.", onOpen: openStack });
    }
    return taskCard({ open: true, title: "צימוד הרגלים", tag: "לא התחיל",
                      note: "משפט ״אחרי ש..., אני...״ לכל תרגול השבוע.",
                      onOpen: openStack });
  }

  function envCard() {
    var open = taskOpen("env");
    if (!open) {
      return taskCard({ open: false, title: "עיצוב הסביבה", tag: "נעול",
                        note: "תיפתח בהמשך." });
    }
    var a = answers.env || { data: {}, done: false };
    var n = (a.data.adds || []).filter(function (r) {
      return String(r.what || "").trim();
    }).length;
    if (a.done) {
      return taskCard({ open: true, title: "עיצוב הסביבה", tag: "הושלם", tagClass: "ok",
                        note: n + " גירויים נבנו" +
                              (String(a.data.rm || "").trim() ? ", ואחד ירד" : ""),
                        onOpen: openEnv });
    }
    if (n || String(a.data.rm || "").trim()) {
      return taskCard({ open: true, title: "עיצוב הסביבה", tag: "באמצע", tagClass: "mid",
                        note: n ? n + " גירויים עד כה." : "התחלת למלא.",
                        onOpen: openEnv });
    }
    return taskCard({ open: true, title: "עיצוב הסביבה", tag: "לא התחיל",
                      note: "לבנות גירויים שמושכים להרגל, ולהוריד אחד שמושך ממנו.",
                      onOpen: openEnv });
  }

  function twominCard() {
    if (!taskOpen("twomin")) {
      return taskCard({ open: false, title: "סרטון 4: שיהיה קל", tag: "נעול",
                        note: "תיפתח בהמשך." });
    }
    var a = answers.twomin || { data: {}, done: false };
    var open = String(a.data.startHabit || "").trim();
    var n = twominVersionCount(a.data);

    if (a.done) {
      return taskCard({ open: true, title: "סרטון 4: שיהיה קל", tag: "הושלם", tagClass: "ok",
                        note: open + (n ? " · " + n + " גרסאות" : ""),
                        onOpen: openTwomin });
    }
    if (open) {
      return taskCard({ open: true, title: "סרטון 4: שיהיה קל", tag: "באמצע", tagClass: "mid",
                        note: "יש הרגל פתיחה. אפשר לסיים.", onOpen: openTwomin });
    }
    return taskCard({ open: true, title: "סרטון 4: שיהיה קל", tag: "לא התחיל",
                      note: myWords().versionsNote,
                      onOpen: openTwomin });
  }

  function trackCard() {
    var title = "סרטון 5: שיהיה מספק";
    if (!taskOpen("track")) {
      return taskCard({ open: false, title: title, tag: "נעול", note: "תיפתח בהמשך." });
    }
    var a = answers.track || { data: {}, done: false };
    var after = String((a.data && a.data.after) || "").trim();

    if (a.done) {
      return taskCard({ open: true, title: title, tag: "הושלם", tagClass: "ok",
                        note: "אחרי ש" + after + ", אני מדווח.", onOpen: openTrack });
    }
    if (after) {
      return taskCard({ open: true, title: title, tag: "באמצע", tagClass: "mid",
                        note: "יש משפט. אפשר לסיים.", onOpen: openTrack });
    }
    return taskCard({ open: true, title: title, tag: "לא התחיל",
                      note: "משפט אחד: אחרי ש..., אני מדווח.", onOpen: openTrack });
  }

  function bundleCard() {
    if (!taskOpen("bundle")) {
      return taskCard({ open: false, title: "סרטון 3: חשק — שיהיה אטרקטיבי", tag: "נעול",
                        note: "תיפתח בהמשך." });
    }
    var a = answers.bundle || { data: {}, done: false };
    var woven = String(a.data.weave || "").trim();
    var n = bundleRowCount(a.data);

    if (a.done) {
      return taskCard({ open: true, title: "סרטון 3: חשק — שיהיה אטרקטיבי", tag: "הושלם", tagClass: "ok",
                        note: woven ? myWords().weaveDone : n + " מוצמדים אחרי.",
                        onOpen: openBundle });
    }
    if (woven || n) {
      return taskCard({ open: true, title: "סרטון 3: חשק — שיהיה אטרקטיבי", tag: "באמצע", tagClass: "mid",
                        note: woven ? "יש לך שזירה." : n + " מוכנים.",
                        onOpen: openBundle });
    }
    return taskCard({ open: true, title: "סרטון 3: חשק — שיהיה אטרקטיבי", tag: "לא התחיל",
                      note: "מה שאתה צריך לעשות, מחובר למה שאתה רוצה לעשות.",
                      onOpen: openBundle });
  }

  // ‏withFrom נמחקה כשהשיעורים קיבלו כותרת משלהם: המקור של התרגיל
  // כתוב עכשיו מעל הקבוצה, ולא שוב על כל כרטיס בתוכה.

  /* כרטיס משימה — אותו מבנה לכל המשימות. מחזיר כפתור מושבת כשהיא נעולה. */
  function taskCard(opts) {
    var card = document.createElement("button");
    card.type = "button";
    card.className = opts.open ? "task" : "task locked";

    var top = document.createElement("div");
    top.className = "task-top";

    var name = document.createElement("span");
    name.className = "task-name";
    name.textContent = opts.title;

    var tag = document.createElement("span");
    tag.className = "task-tag" + (opts.tagClass ? " " + opts.tagClass : "");
    tag.textContent = opts.tag;

    var note = document.createElement("p");
    note.className = "task-note";
    note.textContent = opts.note;

    top.appendChild(name);
    top.appendChild(tag);
    card.appendChild(top);
    card.appendChild(note);

    if (opts.open && opts.onOpen) card.addEventListener("click", opts.onOpen);
    else card.disabled = true;

    return card;
  }

  function loopCard() {
    var open = taskOpen("loop");
    var a = answers.loop || { data: {}, done: false };
    var filled = LOOP_FIELDS.filter(function (k) {
      return String(a.data[k] || "").trim();
    }).length;

    if (!open) {
      return taskCard({ open: false, title: "לולאת ההרגל", tag: "נעול",
                        note: "תיפתח בהמשך." });
    }
    if (a.done) {
      return taskCard({ open: true, title: "לולאת ההרגל", tag: "הושלם", tagClass: "ok",
                        note: "השלב השבור: " + (a.data.broken || "—"), onOpen: openLoop });
    }
    if (filled || a.data.broken) {
      return taskCard({ open: true, title: "לולאת ההרגל", tag: "באמצע", tagClass: "mid",
                        note: "ענית על " + filled + " מתוך 4.", onOpen: openLoop });
    }
    return taskCard({ open: true, title: "לולאת ההרגל", tag: "לא התחיל",
                      note: "ארבע שאלות על ההרגל שלך, ומשפט אחד על מה שבור.",
                      onOpen: openLoop });
  }

  function boardCard() {
    var open = taskOpen("board");
    var n = board.items.length;
    var marked = board.items.filter(function (i) { return !!i.m; }).length;

    var card = document.createElement("button");
    card.type = "button";
    card.className = open ? "task" : "task locked";

    var top = document.createElement("div");
    top.className = "task-top";

    var name = document.createElement("span");
    name.className = "task-name";
    name.textContent = "לוח ההרגלים";

    var tag = document.createElement("span");
    tag.className = "task-tag";

    var note = document.createElement("p");
    note.className = "task-note";

    if (!open) {
      card.disabled = true;
      tag.textContent = "נעול";
      note.textContent = "תיפתח אחרי השיחה הקרובה.";
    } else if (board.phase === "done") {
      tag.className += " ok";
      tag.textContent = "הושלם";
      note.textContent = n + " שורות, כולן מסומנות.";
    } else if (board.phase === "mark") {
      tag.className += " mid";
      tag.textContent = "באמצע";
      note.textContent = "סימנת " + marked + " מתוך " + n + ".";
    } else if (n > 0) {
      tag.className += " mid";
      tag.textContent = "באמצע";
      note.textContent = n + " שורות עד עכשיו. אפשר להמשיך מתי שתרצה.";
    } else {
      tag.textContent = "לא התחיל";
      note.textContent = "יום אחד, שורה לכל פעולה, ואז סימן אחד לכל שורה.";
    }

    top.appendChild(name);
    top.appendChild(tag);
    card.appendChild(top);
    card.appendChild(note);
    if (open) card.addEventListener("click", openBoard);
    return card;
  }

  /* ================= לוח ההרגלים =================
     שני שלבים בכוונה. בשלב הכתיבה אין סימן אחד על המסך, כי מי שמסמן
     תוך כדי כתיבה מתחיל לכתוב את מה שנשמע טוב במקום את מה שקרה. */

  var board = { items: [], phase: "write", loaded: false };
  var boardTimer = null;

  function loadBoard() {
    return rpc("app_get_board", { p_code: state.code })
      .then(function (rows) {
        var r = rows && rows[0];
        if (r) {
          board.items = Array.isArray(r.items) ? r.items : [];
          board.phase = r.phase || "write";
        }
        board.loaded = true;
        el("board-offline").hidden = true;
      })
      .catch(function () {
        // אין רשת, או שהטבלה עוד לא הורצה: ממשיכים ממה ששמור במכשיר
        var raw = lsGet(mine(KEY_BOARD));
        if (raw) {
          try {
            var o = JSON.parse(raw);
            board.items = o.items || [];
            board.phase = o.phase || "write";
          } catch (e) {}
        }
        board.loaded = true;
      });
  }

  // נשמר במכשיר מיד, ועולה לשרת רגע אחרי — שהקלדה לא תייצר בקשה לכל תו
  function saveBoard() {
    lsSet(mine(KEY_BOARD), JSON.stringify({ items: board.items, phase: board.phase }));
    if (boardTimer) clearTimeout(boardTimer);
    boardTimer = setTimeout(function () {
      rpc("app_save_board", { p_code: state.code, p_items: board.items, p_phase: board.phase })
        .then(function () { el("board-offline").hidden = true; })
        .catch(function () { el("board-offline").hidden = false; });
    }, 500);
  }

  // ההסבר מופיע רק למי שעוד לא התחיל. מי שחוזר לאמצע ממשיך מאיפה שהפסיק.
  var boardIntro = false;

  function openBoard() {
    boardIntro = (board.items.length === 0 && board.phase === "write");
    show("board");
    renderBoard();
  }

  function renderBoard() {
    var writing = board.phase === "write";
    el("board-intro").hidden = !boardIntro;
    el("board-write").hidden = boardIntro || !writing;
    el("board-mark").hidden  = boardIntro || writing;
    if (boardIntro) return;
    if (writing) renderWrite(); else renderMark();
  }

  el("board-start").addEventListener("click", function () {
    boardIntro = false;
    renderBoard();
    el("board-input").focus();
  });

  function renderWrite() {
    var n = board.items.length;

    var ol = el("board-written");
    ol.innerHTML = "";
    board.items.forEach(function (it, i) {
      var li = document.createElement("li");

      var span = document.createElement("span");
      span.textContent = it.t;

      var del = document.createElement("button");
      del.type = "button";
      del.className = "row-del";
      del.setAttribute("aria-label", "מחיקת השורה");
      del.textContent = "×";
      del.addEventListener("click", function () {
        board.items.splice(i, 1);
        saveBoard();
        renderWrite();
      });

      li.appendChild(span);
      li.appendChild(del);
      ol.appendChild(li);
    });

    el("board-prompt").textContent = n === 0
      ? "מהרגע שקמת — מה הדבר הראשון שעשית?"
      : "ואז?";

    el("board-count").textContent = n === 0
      ? ""
      : n + " שורות. ברוב הימים יוצאות 25 ומעלה — הדברים הקטנים הם העיקר כאן.";

    el("board-to-mark").hidden = n < 3;
  }

  function renderMark() {
    var n = board.items.length;
    var marked = board.items.filter(function (i) { return !!i.m; }).length;
    var done = board.phase === "done";

    el("mark-title").textContent = done ? "הלוח שלך" : "עכשיו תסמן";
    el("mark-sub").innerHTML = done
      ? "אפשר לשנות מתי שתרצה."
      : "<b>+</b> מקדם אותך למי שאתה רוצה להיות · <b>−</b> מרחיק · <b>=</b> לא משנה";

    var box = el("board-rows");
    box.innerHTML = "";
    board.items.forEach(function (it) {
      var row = document.createElement("div");
      row.className = "board-row";

      var txt = document.createElement("span");
      txt.className = "board-text";
      txt.textContent = it.t;
      row.appendChild(txt);

      var marks = document.createElement("div");
      marks.className = "marks";
      // הסימן לבדו על הכפתור. מה שכל סימן אומר מוסבר במסך הפתיחה.
      // המילה נשארת כ-aria-label בלבד, בשביל מי שמשתמש בקורא מסך.
      [["+", "מקדמת"], ["=", "לא משנה"], ["−", "מרחיקה"]].forEach(function (pair) {
        var sym = pair[0];
        var b = document.createElement("button");
        b.type = "button";
        b.className = "mark " + (sym === "+" ? "plus" : sym === "=" ? "eq" : "minus");
        b.textContent = sym;
        b.setAttribute("aria-label", pair[1]);
        b.setAttribute("aria-pressed", it.m === sym ? "true" : "false");
        b.addEventListener("click", function () {
          it.m = (it.m === sym) ? null : sym;
          saveBoard();
          renderMark();
        });
        marks.appendChild(b);
      });
      row.appendChild(marks);
      box.appendChild(row);
    });

    el("mark-count").textContent = marked >= n
      ? "כל השורות מסומנות."
      : "נשארו " + (n - marked) + " שורות בלי סימן.";

    var btn = el("board-done");
    btn.textContent = done ? "לסגור" : "סיימתי";
    btn.className = done ? "btn ghost" : "btn";
    btn.disabled = !done && marked < n;
  }

  el("board-add").addEventListener("click", addBoardRow);

  el("board-input").addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); addBoardRow(); }
  });

  function addBoardRow() {
    var v = el("board-input").value.trim();
    if (!v) return;
    board.items.push({ t: v, m: null });
    el("board-input").value = "";
    saveBoard();
    renderWrite();
    el("board-input").focus();
  }

  el("board-to-mark").addEventListener("click", function () {
    board.phase = "mark";
    saveBoard();
    renderBoard();
  });

  el("board-more").addEventListener("click", function () {
    board.phase = "write";
    saveBoard();
    renderBoard();
    el("board-input").focus();
  });

  el("board-done").addEventListener("click", function () {
    if (board.phase === "done") { backToList(); return; }
    board.phase = "done";
    saveBoard();
    renderBoard();
  });

  el("board-back").addEventListener("click", function () {
    backToList();
  });

  /* ================= לולאת ההרגל =================
     ארבע שאלות על ההרגל שהוא בונה, ואז שלב אחד שבור ולמה. המשפט על
     השלב השבור הוא התוצר של המשימה — בלעדיו "סיימתי" לא נפתח. */

  var answers = {};
  var LOOP_FIELDS = ["cue", "crave", "response", "reward"];
  var loopIntro = false;
  var loopTimer = null;

  function loadAnswers() {
    return rpc("app_get_answers", { p_code: state.code })
      .then(function (rows) {
        answers = {};
        (rows || []).forEach(function (r) {
          answers[r.task_key] = { data: r.data || {}, done: !!r.done };
        });
      })
      .catch(function () {
        var raw = lsGet(mine(KEY_ANSWERS));
        if (raw) { try { answers = JSON.parse(raw) || {}; } catch (e) { answers = {}; } }
      });
  }

  function loopData() {
    if (!answers.loop) answers.loop = { data: {}, done: false };
    if (!answers.loop.data) answers.loop.data = {};
    return answers.loop;
  }

  function saveLoop(done) {
    var a = loopData();
    a.data = {
      cue:      el("loop-cue").value.trim(),
      crave:    el("loop-crave").value.trim(),
      response: el("loop-response").value.trim(),
      reward:   el("loop-reward").value.trim(),
      broken:   a.data.broken || "",
      why:      el("loop-why").value.trim()
    };
    if (typeof done === "boolean") a.done = done;

    lsSet(mine(KEY_ANSWERS), JSON.stringify(answers));
    if (loopTimer) clearTimeout(loopTimer);
    loopTimer = setTimeout(function () {
      rpc("app_save_answer", {
        p_code: state.code, p_task: "loop", p_data: a.data, p_done: a.done
      })
        .then(function () { el("loop-offline").hidden = true; })
        .catch(function () { el("loop-offline").hidden = false; });
    }, 600);
  }

  /* ---------- מסך המצגת ---------- */

  // המצגת נקראת בתוך האפליקציה, כטקסט. היא לא PDF ולא מסגרת: שקף
  // 1920×1080 יוצא בטלפון קטן מכדי לקרוא, ואייפון לא מצייר PDF בתוך הדף
  // בכלל — ולכן הגרסה הקודמת מסרה אותו לצופה של המכשיר, והלקוח יצא
  // מהאפליקציה בלי דרך חזרה. זה היה הבאג.
  var deckCache = {};
  var deckReturn = "loop";
  var deckCount = 0;
  var deckIdx = 0;

  /* שקף אחד לכל מסך, ולא גלילה אחת ארוכה (יובל, 24-11). כל השקפים
     נבנים פעם אחת ורק אחד גלוי — חמישה־עשר כרטיסים הם כלום לדפדפן,
     ומעבר בין שקפים לא נוגע ברשת ולא בונה כלום מחדש. */
  function renderDeck(doc) {
    var body = el("deck-body");
    body.innerHTML = "";
    var slides = doc.slides || [];
    deckCount = slides.length;

    slides.forEach(function (s, i) {
      var card = document.createElement("article");
      card.className = "deck-slide";
      card.hidden = i !== 0;

      if (s.eyebrow) {
        var e = document.createElement("p");
        e.className = "eyebrow";
        e.textContent = s.eyebrow;
        card.appendChild(e);
      }

      var h = document.createElement("h2");
      h.textContent = s.title || "";
      card.appendChild(h);

      (s.body || []).forEach(function (b) {
        var p = document.createElement("p");
        p.className = b.k || "note";
        p.textContent = b.t;
        card.appendChild(p);
      });

      body.appendChild(card);
    });

    var many = deckCount > 1;
    el("deck-nav").hidden   = !many;
    el("deck-track").hidden = !many;
    showSlide(0);
  }

  function showSlide(i) {
    if (!deckCount) return;
    if (i < 0) i = 0;
    if (i > deckCount - 1) i = deckCount - 1;
    deckIdx = i;

    var cards = el("deck-body").children;
    for (var k = 0; k < cards.length; k++) cards[k].hidden = (k !== i);

    // "3 / 15" מתהפך בשורה בעברית ונקרא "15 / 3". המילים מפרידות
    // בין המספרים ופותרות את זה, וזה גם הניסוח שכבר יש בשאלות.
    el("deck-pos").textContent = "שקף " + (i + 1) + " מתוך " + deckCount;
    el("deck-fill").style.width = ((i + 1) / deckCount * 100) + "%";
    el("deck-prev").disabled = (i === 0);
    el("deck-next").disabled = (i === deckCount - 1);
    window.scrollTo(0, 0);
  }

  el("deck-prev").addEventListener("click", function () { showSlide(deckIdx - 1); });
  el("deck-next").addEventListener("click", function () { showSlide(deckIdx + 1); });

  /* החלקה. בעברית השקף הבא נמצא משמאל — כמו דף בספר עברי שמושכים
     ימינה כדי להתקדם — ולכן תנועה ימינה היא "הבא".
     גלילה אנכית בשקף ארוך לא נחשבת החלקה, ולכן נדרשת תנועה אופקית
     גדולה יותר מהאנכית. */
  (function () {
    var x0 = 0, y0 = 0, live = false;
    var body = el("deck-body");

    body.addEventListener("touchstart", function (e) {
      if (!e.touches || e.touches.length !== 1) { live = false; return; }
      live = true;
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    }, { passive: true });

    body.addEventListener("touchend", function (e) {
      if (!live) return;
      live = false;
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      var dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dx) < 45) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.5) return;
      showSlide(deckIdx + (dx > 0 ? 1 : -1));
    }, { passive: true });
  })();

  // מקלדת, למי שפותח את המצגת במחשב
  document.addEventListener("keydown", function (e) {
    if (el("deck").hidden) return;
    if (e.key === "ArrowLeft") showSlide(deckIdx + 1);
    else if (e.key === "ArrowRight") showSlide(deckIdx - 1);
  });

  function openDeck(url, name, back) {
    if (!url) return;
    deckReturn = back || "loop";
    el("deck-name").textContent = name || "";
    el("deck-error").hidden = true;
    el("deck-body").innerHTML = "";
    el("deck-pos").textContent = "";
    el("deck-nav").hidden = true;
    el("deck-track").hidden = true;
    deckCount = 0;
    deckIdx = 0;
    show("deck");
    window.scrollTo(0, 0);

    if (deckCache[url]) { renderDeck(deckCache[url]); return; }
    fetch(url, { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (doc) { deckCache[url] = doc; renderDeck(doc); })
      .catch(function () { el("deck-error").hidden = false; });
  }

  el("deck-back").addEventListener("click", function () {
    // מצגת שנפתחה מרמת השיעור חוזרת לשיעורים, לא לתוך התרגיל.
    if (deckReturn === "tasks") { renderTasks(); show("tasks"); return; }
    if (deckReturn === "track") { show("track"); renderTrack(); return; }
    if (deckReturn === "twomin") { show("twomin"); renderTwomin(); return; }
    if (deckReturn === "bundle") { show("bundle"); renderBundle(); return; }
    if (deckReturn === "stack") { show("stack"); renderStack(); return; }
    if (deckReturn === "env") { show("env"); renderEnv(); return; }
    show("loop");
    renderLoop();
  });

  function openLoop() {
    var a = loopData();
    var started = LOOP_FIELDS.some(function (k) { return String(a.data[k] || "").trim(); })
                  || !!a.data.broken;
    loopIntro = !started;
    show("loop");
    renderLoop();
  }

  // הקישורים של המשימה מגיעים מ-config.js. ריק = לא מוצג בכלל,
  // כדי שלא יהיה כפתור שמוביל לשום מקום.
  function setLoopLinks() {
    var L = (window.CONFIG && window.CONFIG.LINKS) || {};
    [["lnk-video", L.video1, true], ["lnk-deck", L.deck1, false]].forEach(function (pair) {
      Array.prototype.slice.call(document.querySelectorAll("." + pair[0])).forEach(function (a) {
        if (pair[1]) { a.href = pair[1]; a.hidden = false; }
        else { a.removeAttribute("href"); a.hidden = true; }
        // לשונית נפרדת רק לכתובת חיצונית. דף שלנו נפתח במקום, אחרת
        // אין היסטוריה ואין דרך לחזור מהאפליקציה שבמסך הבית.
        // הסרטון הוא אתר חיצוני ונפתח בחלון משלו. המצגת שלנו, והיא
        // נפתחת כמסך בתוך האפליקציה — בלי ניווט ובלי מלכודת.
        if (pair[2]) a.setAttribute("target", "_blank");
        else a.onclick = function () {
          openDeck(pair[1], "משימה 1 · לולאת ההרגל", "loop");
        };
      });
    });
  }

  function renderLoop() {
    setLoopLinks();
    el("loop-intro").hidden = !loopIntro;
    el("loop-form").hidden = loopIntro;
    if (loopIntro) return;

    var a = loopData();
    el("loop-cue").value      = a.data.cue || "";
    el("loop-crave").value    = a.data.crave || "";
    el("loop-response").value = a.data.response || "";
    el("loop-reward").value   = a.data.reward || "";
    el("loop-why").value      = a.data.why || "";

    Array.prototype.slice.call(document.querySelectorAll("#loop-broken .choice")).forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-v") === a.data.broken ? "true" : "false");
    });

    refreshLoopDone();
  }

  // נקראת בכל הקלדה. לא נוגעת בערכי השדות, כדי שהסמן לא יקפוץ.
  function refreshLoopDone() {
    var a = loopData();
    var ready = !!a.data.broken && !!String(a.data.why || "").trim();
    el("loop-note").textContent = a.done
      ? "נשלח אליי. אפשר לשנות מתי שתרצה."
      : (ready ? "" : "כדי לסיים צריך לבחור שלב אחד ולכתוב למה דווקא הוא.");
    var btn = el("loop-done");
    btn.textContent = a.done ? "לסגור" : "סיימתי";
    btn.className = a.done ? "btn ghost" : "btn";
    btn.disabled = !a.done && !ready;
  }

  ["loop-cue", "loop-crave", "loop-response", "loop-reward", "loop-why"].forEach(function (id) {
    el(id).addEventListener("input", function () { saveLoop(); refreshLoopDone(); });
  });

  Array.prototype.slice.call(document.querySelectorAll("#loop-broken .choice")).forEach(function (b) {
    b.addEventListener("click", function () {
      var a = loopData();
      var v = b.getAttribute("data-v");
      a.data.broken = (a.data.broken === v) ? "" : v;
      Array.prototype.slice.call(document.querySelectorAll("#loop-broken .choice")).forEach(function (o) {
        o.setAttribute("aria-pressed", o.getAttribute("data-v") === a.data.broken ? "true" : "false");
      });
      saveLoop();
      refreshLoopDone();
    });
  });

  el("loop-start").addEventListener("click", function () {
    loopIntro = false;
    renderLoop();
    el("loop-cue").focus();
  });

  el("loop-done").addEventListener("click", function () {
    var a = loopData();
    if (a.done) { backToList(); return; }
    saveLoop(true);
    renderLoop();
  });

  el("loop-back").addEventListener("click", function () {
    backToList();
  });

  /* ================= משימה 3 · צימוד הרגלים =================
     שורה לכל פעם שההרגל אמור לקרות השבוע: "אחרי ש..." ו"אני...".
     שורה נחשבת רק כששני הצדדים מלאים — עוגן בלי הרגל, או הרגל בלי
     עוגן, זה בדיוק מה שהסרטון בא למנוע. */

  var stackIntro = false;
  var stackTimer = null;

  function stackData() {
    if (!answers.stack) answers.stack = { data: {}, done: false };
    if (!answers.stack.data) answers.stack.data = {};
    var d = answers.stack.data;
    if (!Array.isArray(d.rows) || !d.rows.length) {
      d.rows = [{ after: "", then: "" }, { after: "", then: "" }, { after: "", then: "" }];
    }
    return answers.stack;
  }

  function stackFull(d) {
    return (d.rows || []).filter(function (r) {
      return String(r.after || "").trim() && String(r.then || "").trim();
    }).length;
  }

  function saveStack(done) {
    var a = stackData();
    a.data.rows = readStackRows();
    if (typeof done === "boolean") a.done = done;
    lsSet(mine(KEY_ANSWERS), JSON.stringify(answers));
    if (stackTimer) clearTimeout(stackTimer);
    stackTimer = setTimeout(function () {
      rpc("app_save_answer", {
        p_code: state.code, p_task: "stack", p_data: a.data, p_done: a.done
      })
        .then(function () { el("stack-offline").hidden = true; })
        .catch(function () { el("stack-offline").hidden = false; });
    }, 600);
  }

  function readStackRows() {
    return Array.prototype.slice
      .call(document.querySelectorAll("#stack-rows .stack-row"))
      .map(function (row) {
        return {
          after: row.querySelector(".s-after").value.trim(),
          then: row.querySelector(".s-then").value.trim()
        };
      });
  }

  function stackRow(r, i) {
    var wrap = document.createElement("div");
    wrap.className = "q stack-row";

    var head = document.createElement("p");
    head.className = "q-head";
    head.innerHTML = "<b>תרגול " + (i + 1) + "</b>";
    wrap.appendChild(head);

    [["s-after", "אחרי ש...", "פעולה שאני עושה ממילא, ברגע מדויק"],
     ["s-then", "אני...", "ההרגל עצמו"]].forEach(function (f) {
      var lab = document.createElement("p");
      lab.className = "q-head";
      lab.textContent = f[1];
      var ta = document.createElement("textarea");
      ta.className = "field area " + f[0];
      ta.rows = 2;
      ta.placeholder = f[2];
      ta.value = (f[0] === "s-after" ? r.after : r.then) || "";
      ta.addEventListener("input", function () { saveStack(); renderStackNote(); });
      wrap.appendChild(lab);
      wrap.appendChild(ta);
    });
    return wrap;
  }

  function renderStackNote() {
    var a = stackData();
    var n = stackFull({ rows: readStackRows() });
    el("stack-note").textContent = a.done
      ? "נשלח למלווה."
      : (n ? myWords().stackReady(n) : "משפט אחד לפחות, ואפשר לסיים.");
    var btn = el("stack-done");
    btn.textContent = a.done ? "חזרה " + backLabel() : "סיימתי";
    btn.disabled = !a.done && !n;
  }

  function renderStack() {
    setDeck2Links();
    el("stack-intro").hidden = !stackIntro;
    el("stack-form").hidden = stackIntro;
    if (stackIntro) return;
    var a = stackData();
    var host = el("stack-rows");
    host.innerHTML = "";
    a.data.rows.forEach(function (r, i) { host.appendChild(stackRow(r, i)); });
    renderStackNote();
  }

  function openStack() {
    var a = stackData();
    stackIntro = !stackFull(a.data);
    show("stack");
    renderStack();
  }

  el("stack-start").addEventListener("click", function () {
    stackIntro = false;
    renderStack();
    var first = document.querySelector("#stack-rows .s-after");
    if (first) first.focus();
  });

  el("stack-add").addEventListener("click", function () {
    var a = stackData();
    a.data.rows = readStackRows();
    a.data.rows.push({ after: "", then: "" });
    renderStack();
  });

  el("stack-done").addEventListener("click", function () {
    var a = stackData();
    if (a.done) { backToList(); return; }
    saveStack(true);
    renderStack();
  });

  el("stack-back").addEventListener("click", function () {
    backToList();
  });

  /* ================= משימה 5 · סרטון 3: חשק — שיהיה אטרקטיבי =================
     שתי דרגות, כמו בסרטון. השזירה בתוך האימון היא הגרסה החזקה —
     ברן דיווש כדי שהסדרה תמשיך לרוץ, ולא כדי לקבל אותה אחר כך —
     ולכן די בה לבדה כדי לסיים. ההצמדה אחרי היא מה שעושים כשאי אפשר.

     זה גם למה השדה של השזירה ראשון ולא אחרון: מי שקורא מלמעלה
     נתקל קודם במה שעובד יותר טוב. */

  var bundleIntro = false;
  var bundleTimer = null;

  function bundleData() {
    if (!answers.bundle) answers.bundle = { data: {}, done: false };
    if (!answers.bundle.data) answers.bundle.data = {};
    var d = answers.bundle.data;
    if (typeof d.weave !== "string") d.weave = "";
    if (!Array.isArray(d.rows) || !d.rows.length) {
      d.rows = [{ need: "", want: "" }];
    }
    return answers.bundle;
  }

  function bundleRowCount(d) {
    return (((d && d.rows) || [])).filter(function (r) {
      return String(r.need || "").trim() && String(r.want || "").trim();
    }).length;
  }

  function bundleReady(d) {
    return !!String((d && d.weave) || "").trim() || bundleRowCount(d) > 0;
  }

  function readBundleRows() {
    return Array.prototype.slice
      .call(document.querySelectorAll("#bundle-rows .bundle-row"))
      .map(function (row) {
        return {
          need: row.querySelector(".b-need").value.trim(),
          want: row.querySelector(".b-want").value.trim()
        };
      });
  }

  function saveBundle(done) {
    var a = bundleData();
    a.data.weave = el("bundle-weave").value.trim();
    a.data.rows = readBundleRows();
    if (typeof done === "boolean") a.done = done;
    lsSet(mine(KEY_ANSWERS), JSON.stringify(answers));
    if (bundleTimer) clearTimeout(bundleTimer);
    bundleTimer = setTimeout(function () {
      rpc("app_save_answer", {
        p_code: state.code, p_task: "bundle", p_data: a.data, p_done: a.done
      })
        .then(function () { el("bundle-offline").hidden = true; })
        .catch(function () { el("bundle-offline").hidden = false; });
    }, 600);
  }

  function bundleRow(r, i) {
    var wrap = document.createElement("div");
    wrap.className = "q bundle-row";

    var head = document.createElement("p");
    head.className = "q-head";
    head.innerHTML = "<b>תרגול " + (i + 1) + "</b>";
    wrap.appendChild(head);

    [["b-need", "אחרי ש...", "הפעולה שאני צריך לעשות"],
     ["b-want", "אני...", "הפעולה שאני רוצה לעשות"]].forEach(function (f) {
      var lab = document.createElement("p");
      lab.className = "q-head";
      lab.textContent = f[1];
      var ta = document.createElement("textarea");
      ta.className = "field area " + f[0];
      ta.rows = 2;
      ta.placeholder = f[2];
      ta.value = (f[0] === "b-need" ? r.need : r.want) || "";
      ta.addEventListener("input", function () { saveBundle(); renderBundleNote(); });
      wrap.appendChild(lab);
      wrap.appendChild(ta);
    });
    return wrap;
  }

  function renderBundleNote() {
    var a = bundleData();
    var live = { weave: el("bundle-weave").value, rows: readBundleRows() };
    var woven = !!String(live.weave || "").trim();
    var n = bundleRowCount(live);

    el("bundle-note").textContent = a.done
      ? "נשלח למלווה."
      : woven ? "יש לך שזירה. זה מספיק."
      : n ? n + " מוצמדים אחרי."
      : "שזירה אחת, או הצמדה אחת, ואפשר לסיים.";

    var btn = el("bundle-done");
    btn.textContent = a.done ? "חזרה " + backLabel() : "סיימתי";
    btn.disabled = !a.done && !woven && !n;
  }

  function renderBundle() {
    setDeck3Links();
    el("bundle-intro").hidden = !bundleIntro;
    el("bundle-form").hidden = bundleIntro;
    if (bundleIntro) return;
    var a = bundleData();
    el("bundle-weave").value = a.data.weave || "";
    var host = el("bundle-rows");
    host.innerHTML = "";
    a.data.rows.forEach(function (r, i) { host.appendChild(bundleRow(r, i)); });
    renderBundleNote();
  }

  function openBundle() {
    var a = bundleData();
    bundleIntro = !bundleReady(a.data);
    show("bundle");
    renderBundle();
  }

  function setDeck3Links() {
    var L = (window.CONFIG && window.CONFIG.LINKS) || {};
    [["lnk-video3", L.video3, true], ["lnk-deck3", L.deck3, false]].forEach(function (pair) {
      Array.prototype.slice.call(document.querySelectorAll("." + pair[0])).forEach(function (a) {
        if (pair[1]) { a.href = pair[1]; a.hidden = false; }
        else { a.removeAttribute("href"); a.hidden = true; }
        if (pair[2]) a.setAttribute("target", "_blank");
        else a.onclick = function () {
          openDeck(pair[1], "שבוע 3 · שיהיה אטרקטיבי", "bundle");
        };
      });
    });
  }

  el("bundle-weave").addEventListener("input", function () {
    saveBundle();
    renderBundleNote();
  });

  el("bundle-start").addEventListener("click", function () {
    bundleIntro = false;
    renderBundle();
    var first = el("bundle-weave");
    if (first) first.focus();
  });

  el("bundle-add").addEventListener("click", function () {
    var a = bundleData();
    a.data.weave = el("bundle-weave").value.trim();
    a.data.rows = readBundleRows();
    a.data.rows.push({ need: "", want: "" });
    renderBundle();
  });

  el("bundle-done").addEventListener("click", function () {
    var a = bundleData();
    if (a.done) { backToList(); return; }
    saveBundle(true);
    renderBundle();
  });

  el("bundle-back").addEventListener("click", function () {
    backToList();
  });

  /* ================= משימה 6 · סרטון 4: שיהיה קל =================
     שני חלקים, כמו בסרטון: הרגל הפתיחה, ואז הגרסאות מהקל לקשה.
     הפתיחה היא מה שמסיים את המשימה, והגרסאות הן תוכנית להמשך —
     כי הסרטון אומר במפורש שמטמיעים את הפתיחה לפני שמשפרים.

     התוכנית ביקשה "גרסת שתי הדקות והתיק מוכן בערב לפני", אבל הכלי
     של התיק לא נכנס לסרטון שהוקלט. יובל, 5-12: "תתאים את המשימה
     לסרטון", ואז: "יש שם כלל ה-2 דקות ומשימה של גרסאות מהקל לקשה
     והרגלי פתיחה". */

  var twominIntro = false;
  var twominTimer = null;

  function twominData() {
    if (!answers.twomin) answers.twomin = { data: {}, done: false };
    if (!answers.twomin.data) answers.twomin.data = {};
    var d = answers.twomin.data;
    if (typeof d.startHabit !== "string") d.startHabit = "";
    if (!Array.isArray(d.versions) || !d.versions.length) {
      d.versions = [{ t: "" }, { t: "" }];
    }
    return answers.twomin;
  }

  function twominVersionCount(d) {
    return (((d && d.versions) || [])).filter(function (v) {
      return String(v.t || "").trim();
    }).length;
  }

  function readTwominVersions() {
    return Array.prototype.slice
      .call(document.querySelectorAll("#twomin-rows .twomin-row textarea"))
      .map(function (ta) { return { t: ta.value.trim() }; });
  }

  function saveTwomin(done) {
    var a = twominData();
    a.data.startHabit = el("twomin-start-habit").value.trim();
    a.data.versions = readTwominVersions();
    if (typeof done === "boolean") a.done = done;
    lsSet(mine(KEY_ANSWERS), JSON.stringify(answers));
    if (twominTimer) clearTimeout(twominTimer);
    twominTimer = setTimeout(function () {
      rpc("app_save_answer", {
        p_code: state.code, p_task: "twomin", p_data: a.data, p_done: a.done
      })
        .then(function () { el("twomin-offline").hidden = true; })
        .catch(function () { el("twomin-offline").hidden = false; });
    }, 600);
  }

  function twominRow(v, i) {
    var wrap = document.createElement("div");
    wrap.className = "q twomin-row";

    var head = document.createElement("p");
    head.className = "q-head";
    head.innerHTML = "<b>גרסה " + (i + 1) + "</b>";
    wrap.appendChild(head);

    var ta = document.createElement("textarea");
    ta.className = "field area";
    ta.rows = 2;
    ta.placeholder = i === 0
      ? "מעט יותר מהפתיחה"
      : "מכילה את הגרסה שלפניה, ועוד קצת";
    ta.value = v.t || "";
    ta.addEventListener("input", function () { saveTwomin(); renderTwominNote(); });
    wrap.appendChild(ta);
    return wrap;
  }

  function renderTwominNote() {
    var a = twominData();
    var open = !!String(el("twomin-start-habit").value || "").trim();
    var n = twominVersionCount({ versions: readTwominVersions() });

    el("twomin-note").textContent = a.done
      ? "נשלח למלווה."
      : !open ? "הרגל פתיחה אחד, ואפשר לסיים."
      : n ? n + " גרסאות אחריו."
      : "יש פתיחה. הגרסאות הן לשבועות הבאים, ואפשר לסיים גם בלעדיהן.";

    var btn = el("twomin-done");
    btn.textContent = a.done ? "חזרה " + backLabel() : "סיימתי";
    btn.disabled = !a.done && !open;
  }

  function renderTwomin() {
    setDeck4Links();
    el("twomin-intro").hidden = !twominIntro;
    el("twomin-form").hidden = twominIntro;
    if (twominIntro) return;
    var a = twominData();
    el("twomin-start-habit").value = a.data.startHabit || "";
    var host = el("twomin-rows");
    host.innerHTML = "";
    a.data.versions.forEach(function (v, i) { host.appendChild(twominRow(v, i)); });
    renderTwominNote();
  }

  function openTwomin() {
    var a = twominData();
    twominIntro = !String(a.data.startHabit || "").trim();
    show("twomin");
    renderTwomin();
  }

  function setDeck4Links() {
    var L = (window.CONFIG && window.CONFIG.LINKS) || {};
    [["lnk-video4", L.video4, true], ["lnk-deck4", L.deck4, false]].forEach(function (pair) {
      Array.prototype.slice.call(document.querySelectorAll("." + pair[0])).forEach(function (a) {
        if (pair[1]) { a.href = pair[1]; a.hidden = false; }
        else { a.removeAttribute("href"); a.hidden = true; }
        if (pair[2]) a.setAttribute("target", "_blank");
        else a.onclick = function () {
          openDeck(pair[1], "שבוע 4 · שיהיה קל", "twomin");
        };
      });
    });
  }

  el("twomin-start-habit").addEventListener("input", function () {
    saveTwomin();
    renderTwominNote();
  });

  el("twomin-start").addEventListener("click", function () {
    twominIntro = false;
    renderTwomin();
    el("twomin-start-habit").focus();
  });

  el("twomin-add").addEventListener("click", function () {
    var a = twominData();
    a.data.startHabit = el("twomin-start-habit").value.trim();
    a.data.versions = readTwominVersions();
    a.data.versions.push({ t: "" });
    renderTwomin();
  });

  el("twomin-done").addEventListener("click", function () {
    var a = twominData();
    if (a.done) { backToList(); return; }
    saveTwomin(true);
    renderTwomin();
  });

  el("twomin-back").addEventListener("click", function () {
    backToList();
  });

  /* ================= משימה 7 · סרטון 5: שיהיה מספק =================
     משפט אחד, ״אחרי ש..., אני מדווח באפליקציה״. זאת הנוסחה של צימוד
     הרגלים שהסרטון מציע כדי להקל על הרגל המעקב, והחצי השני שלה קבוע —
     ולכן יש רק שדה אחד. יובל בסרטון: ״המשימה קצרה מאוד״.

     החלק השני שהיה בתסריט, ״ואם פספסת, מה האימון הבא?״, עבר למשימה של
     שיחה 5 יחד עם כל החלק על הפספוסים (יובל, 13-12), ולכן הוא לא כאן. */

  var trackIntro = false;
  var trackTimer = null;

  function trackData() {
    if (!answers.track) answers.track = { data: {}, done: false };
    if (!answers.track.data) answers.track.data = {};
    if (typeof answers.track.data.after !== "string") answers.track.data.after = "";
    return answers.track;
  }

  function saveTrack(done) {
    var a = trackData();
    a.data.after = el("track-after").value.trim();
    if (typeof done === "boolean") a.done = done;
    lsSet(mine(KEY_ANSWERS), JSON.stringify(answers));
    if (trackTimer) clearTimeout(trackTimer);
    trackTimer = setTimeout(function () {
      rpc("app_save_answer", {
        p_code: state.code, p_task: "track", p_data: a.data, p_done: a.done
      })
        .then(function () { el("track-offline").hidden = true; })
        .catch(function () { el("track-offline").hidden = false; });
    }, 600);
  }

  function renderTrackNote() {
    var a = trackData();
    var has = !!String(el("track-after").value || "").trim();
    el("track-note").textContent = a.done
      ? "נשלח למלווה."
      : has ? "זה כל המשימה. אפשר לסיים."
      : "משפט אחד, ואפשר לסיים.";
    var btn = el("track-done");
    btn.textContent = a.done ? "חזרה " + backLabel() : "סיימתי";
    btn.disabled = !a.done && !has;
  }

  function renderTrack() {
    setDeck5Links();
    el("track-intro").hidden = !trackIntro;
    el("track-form").hidden = trackIntro;
    if (trackIntro) return;
    el("track-after").value = trackData().data.after || "";
    renderTrackNote();
  }

  function openTrack() {
    trackIntro = !String(trackData().data.after || "").trim();
    show("track");
    renderTrack();
  }

  function setDeck5Links() {
    var L = (window.CONFIG && window.CONFIG.LINKS) || {};
    [["lnk-video5", L.video5, true], ["lnk-deck5", L.deck5, false]].forEach(function (pair) {
      Array.prototype.slice.call(document.querySelectorAll("." + pair[0])).forEach(function (a) {
        if (pair[1]) { a.href = pair[1]; a.hidden = false; }
        else { a.removeAttribute("href"); a.hidden = true; }
        if (pair[2]) a.setAttribute("target", "_blank");
        else a.onclick = function () {
          openDeck(pair[1], "שבוע 5 · שיהיה מספק", "track");
        };
      });
    });
  }

  el("track-after").addEventListener("input", function () {
    saveTrack();
    renderTrackNote();
  });

  el("track-start").addEventListener("click", function () {
    trackIntro = false;
    renderTrack();
    el("track-after").focus();
  });

  el("track-done").addEventListener("click", function () {
    var a = trackData();
    if (a.done) { backToList(); return; }
    saveTrack(true);
    renderTrack();
  });

  el("track-back").addEventListener("click", function () {
    backToList();
  });

  /* ================= משימה 4 · עיצוב הסביבה =================
     שני שדות עיקריים ולא רשימה: הסרטון מבקש גירוי אחד להוסיף ואחד
     להוריד. השדה השלישי, על מקום שמשמש לשני דברים, הוא רשות. */

  var envIntro = false;
  var envTimer = null;

  function envData() {
    if (!answers.env) answers.env = { data: {}, done: false };
    if (!answers.env.data) answers.env.data = {};
    var d = answers.env.data;
    if (!Array.isArray(d.adds) || !d.adds.length) {
      d.adds = [{ what: "", where: "" }, { what: "", where: "" },
                { what: "", where: "" }];
    }
    return answers.env;
  }

  function envAddCount(d) {
    return (d.adds || []).filter(function (r) {
      return String(r.what || "").trim();
    }).length;
  }

  function envStarted(d) {
    return !!(envAddCount(d) || String(d.rm || "").trim() ||
              String(d.place || "").trim());
  }

  // הרשימה היא העיקר כאן, ולכן גירוי אחד שנבנה מספיק כדי לסיים:
  // הסרטון מבקש כמה שיותר, לא מספר קבוע.
  function envReady(d) {
    return envAddCount(d) > 0;
  }

  function readEnvRows() {
    return Array.prototype.slice
      .call(document.querySelectorAll("#env-rows .env-row"))
      .map(function (row) {
        return {
          what: row.querySelector(".e-what").value.trim(),
          where: row.querySelector(".e-where").value.trim()
        };
      });
  }

  function saveEnv(done) {
    var a = envData();
    a.data = {
      adds:     readEnvRows(),
      rm:       el("env-rm").value.trim(),
      rmWhere:  el("env-rm-where").value.trim(),
      place:    el("env-place").value.trim(),
      purpose:  el("env-purpose").value.trim()
    };
    if (typeof done === "boolean") a.done = done;
    lsSet(mine(KEY_ANSWERS), JSON.stringify(answers));
    if (envTimer) clearTimeout(envTimer);
    envTimer = setTimeout(function () {
      rpc("app_save_answer", {
        p_code: state.code, p_task: "env", p_data: a.data, p_done: a.done
      })
        .then(function () { el("env-offline").hidden = true; })
        .catch(function () { el("env-offline").hidden = false; });
    }, 600);
  }

  function envRow(r, i) {
    var wrap = document.createElement("div");
    wrap.className = "q env-row";
    [["e-what", "גירוי " + (i + 1), "הציוד, התיק, הבגדים, הנעליים, פתק"],
     ["e-where", "איפה בדיוק", "המקום שבו אני בטוח שאראה אותו"]].forEach(function (f) {
      var lab = document.createElement("p");
      lab.className = "q-head";
      lab.textContent = f[1];
      var ta = document.createElement("textarea");
      ta.className = "field area " + f[0];
      ta.rows = 2;
      ta.placeholder = f[2];
      ta.value = (f[0] === "e-what" ? r.what : r.where) || "";
      ta.addEventListener("input", function () { saveEnv(); renderEnvNote(); });
      wrap.appendChild(lab);
      wrap.appendChild(ta);
    });
    return wrap;
  }

  function renderEnvNote() {
    var a = envData();
    var n = envAddCount({ adds: readEnvRows() });
    el("env-note").textContent = a.done
      ? "נשלח למלווה."
      : (n ? n + " גירויים שבנית. כמה שיותר." : "גירוי אחד לפחות, ואפשר לסיים.");
    var btn = el("env-done");
    btn.textContent = a.done ? "חזרה " + backLabel() : "סיימתי";
    btn.disabled = !a.done && !n;
  }

  function renderEnv() {
    setDeck2Links();
    el("env-intro").hidden = !envIntro;
    el("env-form").hidden = envIntro;
    if (envIntro) return;
    var a = envData();
    var host = el("env-rows");
    host.innerHTML = "";
    a.data.adds.forEach(function (r, i) { host.appendChild(envRow(r, i)); });
    el("env-rm").value = a.data.rm || "";
    el("env-rm-where").value = a.data.rmWhere || "";
    el("env-place").value = a.data.place || "";
    el("env-purpose").value = a.data.purpose || "";
    renderEnvNote();
  }

  ["env-rm", "env-rm-where", "env-place", "env-purpose"].forEach(function (id) {
    el(id).addEventListener("input", function () { saveEnv(); renderEnvNote(); });
  });

  el("env-add-row").addEventListener("click", function () {
    var a = envData();
    a.data.adds = readEnvRows();
    a.data.adds.push({ what: "", where: "" });
    renderEnv();
  });

  function openEnv() {
    var a = envData();
    envIntro = !envStarted(a.data);
    show("env");
    renderEnv();
  }

  el("env-start").addEventListener("click", function () {
    envIntro = false;
    renderEnv();
    var first = document.querySelector("#env-rows .e-what");
    if (first) first.focus();
  });

  el("env-done").addEventListener("click", function () {
    var a = envData();
    if (a.done) { backToList(); return; }
    saveEnv(true);
    renderEnv();
  });

  el("env-back").addEventListener("click", function () {
    backToList();
  });

  /* הקישורים של שבוע 2 — אותו כלל כמו בשבוע 1: ריק = לא מוצג כלל,
     כדי שלא יהיה כפתור שמוביל לשום מקום. הסרטון הוא אתר חיצוני
     ונפתח בלשונית; המצגת היא שלנו ונפתחת כמסך בתוך האפליקציה. */
  function setDeck2Links() {
    var L = (window.CONFIG && window.CONFIG.LINKS) || {};
    var here = el("stack").hidden ? "env" : "stack";
    [["lnk-video2", L.video2, true], ["lnk-deck2", L.deck2, false]].forEach(function (pair) {
      Array.prototype.slice.call(document.querySelectorAll("." + pair[0])).forEach(function (a) {
        if (pair[1]) { a.href = pair[1]; a.hidden = false; }
        else { a.removeAttribute("href"); a.hidden = true; }
        if (pair[2]) a.setAttribute("target", "_blank");
        else a.onclick = function () {
          openDeck(pair[1], "שבוע 2 · שיהיה ברור", here);
        };
      });
    });
  }

  /* ================= הקוד שורד את ההתקנה ================= */

  /* האייפון שומר את הכתובת שבמסך ברגע ההוספה, ואנדרואיד שומר את
     start_url שבמניפסט. שניהם חייבים לשאת את הקוד, אחרת האפליקציה
     במסך הבית נפתחת בלי לדעת מי זה — ובאייפון האחסון שלה נפרד מספארי. */

  function pinCodeToUrl(code) {
    try {
      history.replaceState(null, "", location.pathname + "?c=" + encodeURIComponent(code));
    } catch (e) {}
    try {
      // גיבוי לאנדרואיד: עוגייה נשמרת גם כשהאפליקציה נפתחת מהאייקון
      document.cookie = "bhc=" + encodeURIComponent(code) + ";path=/;max-age=31536000;samesite=lax";
    } catch (e) {}
  }

  function codeFromCookie() {
    try {
      var m = document.cookie.match(/(?:^|;\s*)bhc=([^;]+)/);
      return m ? decodeURIComponent(m[1]) : "";
    } catch (e) { return ""; }
  }

  /* ================= הוספה למסך הבית ================= */

  var deferredPrompt = null;

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredPrompt = e;
    renderInstall();
  });

  window.addEventListener("appinstalled", function () {
    deferredPrompt = null;
    if (!el("welcome").hidden) leaveWelcome();
  });

  function isStandalone() {
    try {
      return window.matchMedia("(display-mode: standalone)").matches ||
             window.navigator.standalone === true;
    } catch (e) { return false; }
  }

  // ההסבר מוצג לשתי המערכות תמיד, כדי שזיהוי שגוי לא יבלבל אף אחד.
  // כפתור ההתקנה מופיע רק כשהדפדפן עצמו מציע אותו.
  function renderInstall() {
    el("install-btn").hidden = !deferredPrompt;
  }

  // מסך ההתקנה מופיע בכל פתיחה כל עוד האתר לא רץ מהאייקון.
  // ברגע שהוא מותקן — הוא לא יופיע שוב לעולם.
  function needsWelcome() {
    return !isStandalone();
  }

  function leaveWelcome() {
    goHome();
  }

  el("welcome-next").addEventListener("click", leaveWelcome);

  el("install-btn").addEventListener("click", function () {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(function () {
      deferredPrompt = null;
      leaveWelcome();
    });
  });

  /* ================= הפעלה ================= */

  function start() {
    applyWords(document, myWords());
    var t = new Date();
    Array.prototype.slice.call(document.querySelectorAll(".today")).forEach(function (n) {
      n.textContent = t.toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "long" });
    });

    if (needsWelcome()) {
      renderInstall();
      show("welcome");
      return;
    }
    goHome();
  }

  // "היום" הוא מסך הנחיתה: קודם ההתקנה, ואז הקו — והשאלות נפתחות ממנו.
  function goHome() {
    var back = null;
    try {
      back = sessionStorage.getItem("bh.resume");
      sessionStorage.removeItem("bh.resume");
    } catch (e) {}

    if (back === "loop" && taskOpen("loop")) { renderTasks(); openLoop(); return; }
    renderHome(false, false);
  }

  /* ================= מסך הניהול =================
     מה שדף הצוות מראה, בתוך האפליקציה עצמה, כדי שלא יהיו שתי כתובות
     ושתי כניסות לאותו אדם.

     הביטחון כאן הוא לא המסך אלא השרת: הקריאות נעשות עם הטוקן של
     המשתמש המחובר ולא עם המפתח הציבורי, ו-RLS היא שמחליטה מה חוזר.
     לקוח שיגיע לכאן יקבל רשימה ריקה, ולא מסך חסום שאפשר לעקוף.

     v1: מי הלקוחות, המספרים, ומה הם כתבו והקליטו. פתיחת משימות,
     לוח ההרגלים ולולאת ההרגל נשארו בינתיים בדף הצוות. */

  var KEY_REFRESH = "bh.refresh";
  var session = { token: null, isAdmin: false };

  // התווית היא שם השאלה עצמה, ולא "הקלטה 1" ו"הקלטה 2": כששומעים
  // הקלטה צריך לדעת על מה היא עונה.
  var A_SLOT  = { hard: "מה היה קשה", decided: "מה הכריע" };
  var A_SLOTS = ["hard", "decided"];
  var A_ATT = {
    yes:  { cls: "yes",  word: "logYes" },
    no:   { cls: "no",   word: "logNo" },
    none: { cls: "none", word: "logNone" }
  };

  /* הטוקן פג אחרי שעה. 401 מחדש אותו פעם אחת ושולח שוב, כדי שטופס
     שנשאר פתוח לא יאבד את מה שהוקלד בו. בקשות שנכשלו יחד חולקות
     חידוש אחד: Supabase מחליף את טוקן הרענון בכל שימוש. */
  var renewing = null;
  function renew() {
    if (!renewing) {
      var rt = lsGet(KEY_REFRESH);
      renewing = refreshSession(rt).then(function (b) {
        // יצאו מהניהול בזמן החידוש: לא מחזירים את הכניסה
        if (lsGet(KEY_REFRESH) !== rt) throw new Error("signed-out");
        session.token = b.access_token;
        if (b.refresh_token) lsSet(KEY_REFRESH, b.refresh_token);
      });
      var done = function () { renewing = null; };
      renewing.then(done, done);
    }
    return renewing;
  }

  function authed(path, method, body, extra) {
    var cfg = window.CONFIG || {};
    function go() {
      var h = { "apikey": cfg.SUPABASE_ANON_KEY, "Authorization": "Bearer " + session.token };
      if (body) h["Content-Type"] = "application/json";
      Object.keys(extra || {}).forEach(function (k) { h[k] = extra[k]; });
      return fetch(base() + path, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined });
    }
    return go().then(function (r) {
      if (r.status !== 401 || !lsGet(KEY_REFRESH)) return r;
      return renew().then(go, function () { return r; });
    });
  }

  function apiGet(path) {
    return authed("/rest/v1/" + path, "GET").then(function (r) {
      if (!r.ok) throw new Error("http-" + r.status);
      return r.json();
    });
  }

  /* פונקציית שרת. מחזירה את גוף התשובה גם כשהיא סירוב, כי שם כתובה
     הסיבה. נכשלת רק כשאין תשובה, כלומר כשלא ידוע מה קרה בשרת. */
  function apiFn(name, body) {
    return authed("/functions/v1/" + name, "POST", body).then(function (r) {
      return r.status === 401 ? { status: "signed-out" } : r.json();
    });
  }

  /* כתיבה מדף הניהול. בלי פונקציה חדשה במסד: הטוקן של המחובר נשלח
     ישירות ל-PostgREST, ומדיניות reminders_coach היא שמחליטה אם
     הלקוח הזה שלו. לקוח שאינו מלווה מקבל כאן 403, לא מסך חסום
     שאפשר לעקוף. */
  function apiSend(method, path, body) {
    return authed("/rest/v1/" + path, method, body, { "Prefer": "return=representation" })
      .then(function (r) {
        if (!r.ok) throw new Error("http-" + r.status);
        return r.status === 204 ? null : r.json();
      });
  }

  function node(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function aStat(k, v, warn) {
    var box = node("div", "a-stat" + (warn ? " warn" : ""));
    box.appendChild(node("span", "a-k", k));
    box.appendChild(node("span", "a-v", v));
    return box;
  }

  function aGap(last) {
    if (!last) return "עוד לא";
    var d = Math.round((Date.parse(today()) - Date.parse(String(last))) / 86400000);
    return d <= 0 ? "היום" : d === 1 ? "אתמול" : "לפני " + d + " ימים";
  }

  function aSaid(label, text) {
    var p = node("p", "a-said");
    p.appendChild(node("b", null, label + ": "));
    p.appendChild(document.createTextNode(text));
    return p;
  }

  function b64ToBlob(b64, mime) {
    var bin = atob(b64), n = bin.length, arr = new Uint8Array(n);
    for (var i = 0; i < n; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime || "audio/mp4" });
  }

  function secsLabel(s) {
    s = Math.max(0, Math.round(s || 0));
    var r = s % 60;
    return Math.floor(s / 60) + ":" + (r < 10 ? "0" : "") + r;
  }

  /* האודיו עצמו נשלף רק בלחיצה. היומן טוען רשימה בלבד, אחרת כל פתיחה
     של כרטיס לקוח היתה מורידה את כל ההקלטות שלו בבת אחת. */
  function aVoice(clientId, day, slot, secs) {
    var wrap  = node("div");
    var label = A_SLOT[slot] || slot;
    var btn   = node("button", "a-toggle", "\u25b6 " + label + " \u00b7 הקלטה " + secsLabel(secs));
    btn.type = "button";

    btn.addEventListener("click", function () {
      btn.disabled = true;
      btn.textContent = "טוען\u2026";
      apiGet("checkin_voice?select=b64,mime&client_id=eq." + encodeURIComponent(clientId) +
             "&day=eq." + encodeURIComponent(day) +
             "&slot=eq." + encodeURIComponent(slot))
        .then(function (rows) {
          var r = rows && rows[0];
          if (!r || !r.b64) throw new Error("empty");
          var audio = node("audio", "a-audio");
          audio.controls = true;
          audio.preload  = "metadata";
          audio.src = URL.createObjectURL(b64ToBlob(r.b64, r.mime));
          wrap.innerHTML = "";
          wrap.appendChild(node("p", "a-said", label + " \u00b7 הקלטה:"));
          wrap.appendChild(audio);
        })
        .catch(function () {
          btn.disabled = false;
          btn.textContent = "לא הצלחתי לטעון. ללחוץ שוב";
        });
    });

    wrap.appendChild(btn);
    return wrap;
  }

  /* יום שיש בו הקלטה אבל הדיווח לא נשלח מופיע בכל זאת. בלי זה ההקלטה
     יושבת במסד ואף אחד לא יודע שהיא שם. */
  function aLog(box, rows, voice, clientId, words) {
    box.innerHTML = "";
    voice = voice || [];

    var seen = {};
    rows.forEach(function (r) { seen[String(r.day)] = true; });

    var all = rows.slice();
    voice.forEach(function (v) {
      var d = String(v.day);
      if (seen[d]) return;
      seen[d] = true;
      all.push({ day: d, attended: null, blockers: [], decided: "", partial: true });
    });
    all.sort(function (x, y) {
      return String(x.day) < String(y.day) ? 1 : String(x.day) > String(y.day) ? -1 : 0;
    });

    if (!all.length) {
      box.appendChild(node("p", "a-empty", "עוד אין דיווחים."));
      return;
    }

    all.forEach(function (r) {
      var row = node("div", "a-row");
      var top = node("div", "a-row-top");
      top.appendChild(node("span", "a-day", dayLabel(r.day)));

      if (r.partial) {
        top.appendChild(node("span", "a-tag none", "לא נשלח"));
      } else {
        var a = A_ATT[r.attended] || A_ATT.none;
        top.appendChild(node("span", "a-tag " + a.cls, words[a.word]));
      }
      row.appendChild(top);

      var hard = (r.blockers || []).join(", ");
      if (hard) row.appendChild(aSaid("מה היה קשה", hard));
      if (r.decided) row.appendChild(aSaid("מה הכריע", r.decided));

      A_SLOTS.forEach(function (slot) {
        for (var i = 0; i < voice.length; i++) {
          if (String(voice[i].day) === String(r.day) && voice[i].slot === slot) {
            row.appendChild(aVoice(clientId, r.day, slot, voice[i].secs));
            return;
          }
        }
      });

      box.appendChild(row);
    });
  }

  /* ---- מה הוא עשה בשיעורים ----
     התרגילים נשמרים ב-answers לפי task_key, חוץ מלוח ההרגלים שיושב
     בטבלה משלו. כל בלוק מראה קודם את התוצר של התרגיל ורק אחר כך את
     הדרך אליו, כי התוצר הוא מה שמדברים עליו בשיחה. */

  var A_TASK_NAME = {
    loop:   "לולאת ההרגל",
    stack:  "צימוד הרגלים",
    env:    "עיצוב הסביבה",
    bundle: "סרטון 3: חשק — שיהיה אטרקטיבי",
    twomin: "סרטון 4: שיהיה קל",
    track:  "סרטון 5: שיהיה מספק"
  };

  var A_LOOP_Q = [
    ["cue",      "גירוי · מה מזכיר לו"],
    ["crave",    "חשק · למה זה חשוב לו"],
    ["response", "תגובה · הפעולה עצמה"],
    ["reward",   "תגמול · מה הוא מקבל אחרי"]
  ];

  function aTaskHead(title, done) {
    var top = node("div", "a-row-top");
    top.appendChild(node("span", "a-day", title));
    top.appendChild(node("span", "a-tag " + (done ? "yes" : "none"), done ? "הושלם" : "באמצע"));
    return top;
  }

  function aUntouched(box) {
    box.appendChild(node("p", "a-empty", "עוד לא נגע בזה."));
    return box;
  }

  function aLoopBlock(row) {
    var box = node("div", "a-row");
    box.appendChild(aTaskHead(A_TASK_NAME.loop, row && row.done));
    var d = (row && row.data) || {};
    var any = A_LOOP_Q.some(function (q) { return d[q[0]]; }) || d.broken;
    if (!any) return aUntouched(box);

    // השלב השבור הוא התוצר של המשימה, ולכן הוא ראשון ולא אחרון.
    if (d.broken) {
      var hit = A_LOOP_Q.filter(function (q) { return q[0] === d.broken; })[0];
      box.appendChild(aSaid("השלב השבור", hit ? hit[1].split(" · ")[0] : String(d.broken)));
    }
    if (d.why) box.appendChild(aSaid("למה דווקא הוא", d.why));
    A_LOOP_Q.forEach(function (q) {
      if (d[q[0]]) box.appendChild(aSaid(q[1], d[q[0]]));
    });
    return box;
  }

  function aStackBlock(row) {
    var box = node("div", "a-row");
    box.appendChild(aTaskHead(A_TASK_NAME.stack, row && row.done));
    var rows = (((row && row.data) || {}).rows || []).filter(function (r) {
      return String(r.after || "").trim() || String(r.then || "").trim();
    });
    if (!rows.length) return aUntouched(box);
    // המשפט מורכב בחזרה בדיוק כפי שהלקוח בנה אותו במסך שלו,
    // "אחרי ש..., אני...", ולא מפורק לתווית וערך.
    rows.forEach(function (r) {
      box.appendChild(node("p", "a-said",
        "אחרי ש" + (r.after || "—") + ", אני " + (r.then || "—")));
    });
    return box;
  }

  function aEnvBlock(row) {
    var box = node("div", "a-row");
    box.appendChild(aTaskHead(A_TASK_NAME.env, row && row.done));
    var d = (row && row.data) || {};
    var adds = (d.adds || []).filter(function (r) { return String(r.what || "").trim(); });
    var rm = String(d.rm || "").trim();
    if (!adds.length && !rm) return aUntouched(box);
    adds.forEach(function (r) {
      box.appendChild(aSaid("להוסיף", r.what + (r.where ? " · " + r.where : "")));
    });
    if (rm) box.appendChild(aSaid("להוריד", rm + (d.rmWhere ? " · " + d.rmWhere : "")));
    return box;
  }

  function aBoardBlock(row) {
    var box = node("div", "a-row");
    box.appendChild(aTaskHead("לוח ההרגלים", row && row.phase === "done"));
    var items = (row && row.items) || [];
    if (!items.length) return aUntouched(box);

    var count = function (sym) {
      return items.filter(function (i) { return i.m === sym; }).length;
    };
    box.appendChild(node("p", "a-empty",
      items.length + " שורות \u00b7 " + count("+") + " \u05e4\u05dc\u05d5\u05e1 \u00b7 " +
      count("=") + " \u05e0\u05d9\u05d8\u05e8\u05dc\u05d9 \u00b7 " + count("\u2212") + " \u05de\u05d9\u05e0\u05d5\u05e1"));

    items.forEach(function (it) {
      var line = node("div", "a-row-top");
      line.appendChild(node("span", "a-said", it.t));
      line.appendChild(node("span",
        "a-tag " + (it.m === "+" ? "yes" : it.m === "\u2212" ? "no" : "none"), it.m || "\u2014"));
      box.appendChild(line);
    });
    return box;
  }

  /* השזירה ראשונה ולא ההצמדה: היא הגרסה שהסרטון מבקש, ואם היא שם
     ההצמדה היא כבר גיבוי ולא התשובה. */
  function aBundleBlock(row, words) {
    var box = node("div", "a-row");
    box.appendChild(aTaskHead(A_TASK_NAME.bundle, row && row.done));
    var d = (row && row.data) || {};
    var woven = String(d.weave || "").trim();
    var rows = (d.rows || []).filter(function (r) {
      return String(r.need || "").trim() || String(r.want || "").trim();
    });
    if (!woven && !rows.length) return aUntouched(box);

    if (woven) box.appendChild(aSaid(words.weaveLog, woven));
    rows.forEach(function (r) {
      box.appendChild(node("p", "a-said",
        "אחרי ש" + (r.need || "—") + ", אני " + (r.want || "—")));
    });
    return box;
  }

  function aTwominBlock(row) {
    var box = node("div", "a-row");
    box.appendChild(aTaskHead(A_TASK_NAME.twomin, row && row.done));
    var d = (row && row.data) || {};
    var open = String(d.startHabit || "").trim();
    var vs = (d.versions || []).filter(function (v) { return String(v.t || "").trim(); });
    if (!open && !vs.length) return aUntouched(box);

    if (open) box.appendChild(aSaid("הרגל הפתיחה", open));
    vs.forEach(function (v, i) {
      box.appendChild(aSaid("גרסה " + (i + 1), v.t));
    });
    return box;
  }

  /* המשפט מורכב בחזרה כמו שהלקוח רואה אותו, כמו בצימוד ההרגלים. */
  function aTrackBlock(row) {
    var box = node("div", "a-row");
    box.appendChild(aTaskHead(A_TASK_NAME.track, row && row.done));
    var after = String((((row && row.data) || {}).after) || "").trim();
    if (!after) return aUntouched(box);
    box.appendChild(node("p", "a-said", "אחרי ש" + after + ", אני מדווח באפליקציה"));
    return box;
  }

  function aTasks(box, answers, board, words) {
    box.innerHTML = "";
    var by = {};
    (answers || []).forEach(function (r) { by[r.task_key] = r; });
    box.appendChild(aLoopBlock(by.loop));
    box.appendChild(aStackBlock(by.stack));
    box.appendChild(aEnvBlock(by.env));
    box.appendChild(aBundleBlock(by.bundle, words));
    box.appendChild(aTwominBlock(by.twomin));
    box.appendChild(aTrackBlock(by.track));
    box.appendChild(aBoardBlock(board));
  }

  /* התזכורות של לקוח אחד, בדף הניהול: לראות, לכבות, למחוק ולהוסיף.
     התזכורת שהמלווה מוסיף מסומנת by_coach, וזה כל מה שהסימון עושה —
     הלקוח יכול לכבות ולמחוק אותה כמו כל אחרת, ובדיוק בשביל זה המסך
     הזה מראה את מצבה. אם היא כבויה, הוא כיבה אותה, וזאת שיחה. */
  function aRemBlock(box, clientId) {
    var draft = { at_time: "21:00", days: [] };

    function reload() {
      box.innerHTML = "";
      box.appendChild(node("p", "a-empty", "טוען…"));
      return apiGet("reminders?select=id,what,why,at_time,days,skip_if_done,active,by_coach" +
                    "&only_on=is.null&client_id=eq." + encodeURIComponent(clientId) + "&order=at_time.asc")
        .then(function (rows) { draw(rows || []); })
        .catch(function () {
          box.innerHTML = "";
          box.appendChild(node("p", "a-empty", "לא הצלחתי לטעון."));
        });
    }

    function remLine(r) {
      var wrap = node("div", "rem" + (r.active === false ? " off" : ""));

      var main = node("div", "rem-main");
      main.appendChild(node("span", "rem-when", remWhen(r)));
      main.appendChild(node("span", "rem-what", r.what || ""));
      if (String(r.why || "").trim()) main.appendChild(node("span", "rem-why", r.why));
      main.appendChild(node("span", "rem-coach", r.by_coach ? "רשמת אתה" : "הוא רשם"));
      if (r.skip_if_done) main.appendChild(node("span", "rem-coach", "רק אם לא דיווח"));
      wrap.appendChild(main);

      var on = r.active !== false;
      var sw = node("button", "rem-sw", on ? "מופעלת" : "כבויה");
      sw.type = "button";
      sw.setAttribute("aria-pressed", on ? "true" : "false");
      sw.addEventListener("click", function () {
        sw.disabled = true;
        apiSend("PATCH", "reminders?id=eq." + encodeURIComponent(r.id), { active: !on })
          .then(reload)
          .catch(function () { sw.disabled = false; });
      });
      wrap.appendChild(sw);

      var del = node("button", "row-del", "×");
      del.type = "button";
      del.setAttribute("aria-label", "למחוק");
      del.addEventListener("click", function () {
        if (!window.confirm("למחוק את התזכורת „" + (r.what || "") + "”?")) return;
        del.disabled = true;
        apiSend("DELETE", "reminders?id=eq." + encodeURIComponent(r.id))
          .then(reload)
          .catch(function () { del.disabled = false; });
      });
      wrap.appendChild(del);

      return wrap;
    }

    function draw(rows) {
      box.innerHTML = "";

      if (!rows.length) box.appendChild(node("p", "a-empty", "אין לו תזכורות."));
      var list = node("div", "rem-list");
      rows.forEach(function (r) { list.appendChild(remLine(r)); });
      box.appendChild(list);

      var form = node("div", "a-remform");
      form.appendChild(node("p", "a-k", "להוסיף תזכורת"));

      var time = document.createElement("input");
      time.type = "time";
      time.className = "field";
      time.value = draft.at_time;
      time.addEventListener("input", function () { draft.at_time = time.value; });
      form.appendChild(time);

      var dayHost = node("div", "marks rem-days");
      DAY_SHORT.forEach(function (short, i) {
        var b = node("button", "mark", short);
        b.type = "button";
        b.setAttribute("aria-label", DAY_NAMES[i]);
        b.setAttribute("aria-pressed", draft.days.indexOf(i) !== -1 ? "true" : "false");
        b.addEventListener("click", function () {
          var at = draft.days.indexOf(i);
          if (at === -1) draft.days.push(i); else draft.days.splice(at, 1);
          b.setAttribute("aria-pressed", draft.days.indexOf(i) !== -1 ? "true" : "false");
        });
        dayHost.appendChild(b);
      });
      form.appendChild(dayHost);
      form.appendChild(node("p", "a-empty", "אף יום שלא נבחר = כל יום."));

      var what = document.createElement("input");
      what.type = "text";
      what.className = "field";
      what.maxLength = 60;
      what.placeholder = "מה להזכיר";
      form.appendChild(what);

      var why = document.createElement("input");
      why.type = "text";
      why.className = "field";
      why.maxLength = 120;
      why.placeholder = "למה · רשות";
      form.appendChild(why);

      var msg = node("p", "a-empty", "");
      var add = node("button", "a-toggle", "להוסיף");
      add.type = "button";
      add.addEventListener("click", function () {
        var w = what.value.trim();
        if (!w) { msg.textContent = "צריך לכתוב מה להזכיר."; return; }
        if (!draft.at_time) { msg.textContent = "צריך שעה."; return; }
        if (rows.length >= REM_MAX) { msg.textContent = "יש לו כבר " + REM_MAX + " תזכורות."; return; }

        var days = draft.days.slice().sort(function (x, y) { return x - y; });
        if (days.length === 7) days = [];

        add.disabled = true;
        msg.textContent = "שומר…";
        apiSend("POST", "reminders", {
          client_id: clientId,
          what: w,
          why: why.value.trim(),
          at_time: draft.at_time,
          days: days,
          by_coach: true,
          active: true
        })
          .then(function () { draft = { at_time: "21:00", days: [] }; return reload(); })
          .catch(function () { add.disabled = false; msg.textContent = "לא נשמר."; });
      });
      form.appendChild(add);
      form.appendChild(msg);
      box.appendChild(form);
    }

    reload();
  }

  /* ההרגלים הנוספים של הלקוח, לקריאה. הם שלו, והוא עורך אותם. */
  function aHabits(box, c) {
    var id = encodeURIComponent(c.id), bonus = {};
    return Promise.all([
      apiGet("habits?select=*&client_id=eq." + id + "&order=created_at.asc"),
      apiGet("answers?select=task_key,data&client_id=eq." + id + "&task_key=like.habit:*").catch(function () { return []; })
    ])
      .then(function (got) {
        var list = got[0];
        got[1].forEach(function (r) { bonus[r.task_key] = r.data || {}; });
        var main = bonus["habit:main"] || {};
        if (PLAN_STEPS.concat(BONUS).some(function (st) { return lines(main[st.key]).length; })) {
          list = [Object.assign({}, main, { id: "main", main: true, name: habitWords(c.habit_name).name || "אימון",
                                            identity: c.identity_sentence })].concat(list);
        }
        var extra = list.filter(function (h) { return !h.main; });
        if (!extra.length) return [list, []];
        return apiGet("habit_days?select=habit_id&habit_id=in.(" +
                      extra.map(function (h) { return h.id; }).join(",") + ")")
          .then(function (days) { return [list, days]; });
      })
      .then(function (res) {
        return function () {
          box.innerHTML = "";
          if (!res[0].length) {
            box.appendChild(node("p", "a-empty", "עוד אין הרגלים נוספים."));
            return;
          }
          res[0].forEach(function (h) {
            var n = res[1].filter(function (d) { return d.habit_id === h.id; }).length;
            var row = node("div", "a-row");
            var top = node("div", "a-row-top");
            top.appendChild(node("span", "a-day", h.name));
            top.appendChild(node("span", "a-tag " + (h.active === false ? "yes" : "none"),
              h.active === false ? "סיים" : h.kind === "stop" ? "מוריד אותו" : "בונה אותו"));
            row.appendChild(top);
            if (!h.main) row.appendChild(node("p", "a-said",
              n + " מתוך " + (h.target || habTarget(habDays(h))) + " \u00b7 " + habWhen(h)));
            PLAN_STEPS.forEach(function (st) {
              var v = String(h[st.key] || "").trim();
              var s = h.main ? h.slots : (bonus[toolKey(h)] || {}).slots;
              if (st.key === "when_where" && cleanSlots(s).length) {
                row.appendChild(node("span", "plan-row-tool", WEEK_TOOL));
                row.appendChild(weekTable(s, h.main));
                return;
              }
              if (st.key === "anchor" && cleanSlots(s).length) return;
              if (st.key !== "name" && v) row.appendChild(aSaid(st.tool, v));
            });
            BONUS.forEach(function (b) {
              var v = lines((bonus[toolKey(h)] || {})[b.key]).join(" · ");
              if (v) row.appendChild(aSaid(b.tool, v));
            });
            box.appendChild(row);
          });
        };
      });
  }

  var A_STALE = "צריך לסגור ולפתוח את האפליקציה.";

  function aLate(last) {
    var gap = aGap(last);
    return gap !== "היום" && gap !== "אתמול";
  }

  function aStats(c) {
    var stats = node("div", "a-stats");
    stats.appendChild(aStat("השבוע \u00b7 מראשון", c.attended_week + " / " + (c.weekly_target || 5)));
    stats.appendChild(aStat("בסך הכול", c.attended_total + " / " + (c.weekly_target || 5) * (c.program_weeks || 8)));
    stats.appendChild(aStat("דיווחים השבוע", String(c.reported_week)));
    stats.appendChild(aStat("דיווח אחרון", aGap(c.last_day), aLate(c.last_day)));
    return stats;
  }

  /* מה כל לשונית טוענת. כל אחת מחזירה פונקציה שמציירת, ולא מציירת
     בעצמה: בין הבקשה לתשובה אפשר כבר לעבור ללקוח אחר, ואז מה שחזר
     נזרק במקום להיכתב בדף של מישהו אחר. */
  var A_TABS = {
    log: function (box, c) {
      var id = encodeURIComponent(c.id);
      return Promise.all([
        apiGet("checkins?select=day,attended,blockers,decided&client_id=eq." + id +
               "&order=day.desc&limit=400"),
        // אם טבלת ההקלטות לא נגישה, היומן נטען בכל זאת, רק בלי השמעה.
        apiGet("checkin_voice?select=day,slot,secs&client_id=eq." + id)
          .catch(function () { return []; })
      ]).then(function (res) {
        return function () {
          var log = node("div");
          aLog(log, res[0] || [], res[1] || [], c.id, habitWords(c.habit_name));
          box.innerHTML = "";
          box.appendChild(aStats(c));
          box.appendChild(log);
        };
      });
    },
    tasks: function (box, c) {
      var id = encodeURIComponent(c.id);
      return Promise.all([
        apiGet("answers?select=task_key,data,done&client_id=eq." + id),
        // לוח ההרגלים בטבלה נפרדת. אם היא לא נגישה, השאר עדיין נטען.
        apiGet("boards?select=items,phase&client_id=eq." + id)
          .catch(function () { return []; })
      ]).then(function (res) {
        return function () {
          aTasks(box, res[0] || [], (res[1] || [])[0] || null, habitWords(c.habit_name));
        };
      });
    },
    habits: function (box, c) { return aHabits(box, c); },
    rems: function (box, c) {
      return Promise.resolve(function () { aRemBlock(box, c.id); });
    },
    info: function (box, c) {
      return Promise.resolve(function () {
        box.innerHTML = "";
        if (!window.adminUI) { box.appendChild(node("p", "a-empty", A_STALE)); return; }
        var turn = aPane.turn;
        window.adminUI.details(box, c, adminDeps(function () {
          if (turn !== aPane.turn) return;      // כבר פתוח לקוח אחר
          el("adminone-name").textContent = c.first_name;
          // היומן מראה את היעד ואת הנוסח לפי ההרגל, ולכן נטען מחדש
          aPane.loaded = { info: true };
        }));
      });
    }
  };

  var aPane = { turn: 0, client: null, loaded: {} };

  function adminDeps(onSaved) {
    return {
      node: node, today: today, isAdmin: session.isAdmin, get: apiGet, send: apiSend,
      call: function (body) { return apiFn("admin-client", body); },
      onSaved: onSaved, route: routeFor,
      onLate: function () { if (!el("admin").hidden) renderAdmin(); }
    };
  }

  function openTab(key) {
    Array.prototype.slice.call(el("adminone-tabs").children).forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-atab") === key ? "true" : "false");
    });
    Object.keys(A_TABS).forEach(function (k) { el("atab-" + k).hidden = k !== key; });

    if (aPane.loaded[key]) return;
    aPane.loaded[key] = true;
    /* כל פתיחה מציירת לתוך תיבה משלה. מה שנטען מאוחר מדי, כולל טעינות
       שהלשונית עושה בעצמה כמו בתזכורות, נכתב לתיבה שכבר לא בדף. */
    var turn = aPane.turn, box = node("div");
    el("atab-" + key).innerHTML = "";
    el("atab-" + key).appendChild(box);
    box.appendChild(node("p", "a-empty", "טוען\u2026"));
    A_TABS[key](box, aPane.client).then(function (draw) {
      if (turn === aPane.turn) draw();
    }).catch(function () {
      if (turn !== aPane.turn) return;
      aPane.loaded[key] = false;      // לחיצה נוספת על הלשונית מנסה שוב
      box.innerHTML = "";
      box.appendChild(node("p", "a-empty", "לא הצלחתי לטעון."));
    });
  }

  // גם תשובות שבדרך וגם סיסמה שהוצגה לא נשארות אחרי שיוצאים מהלקוח
  function leaveClient() {
    aPane = { turn: aPane.turn + 1, client: null, loaded: {} };
    Object.keys(A_TABS).forEach(function (k) {
      if (el("atab-" + k)) el("atab-" + k).innerHTML = "";
    });
  }

  function openClient(client, tab) {
    leaveClient();
    aPane.client = client;
    el("adminone-name").textContent = client.first_name;
    show("adminone");
    openTab(tab || "log");
  }

  function adminItem(c) {
    var b = node("button", "a-item");
    b.type = "button";
    var main = node("span", "a-item-main");
    main.appendChild(node("span", "a-name", c.first_name));
    main.appendChild(node("span", "a-item-sub",
      (habitWords(c.habit_name).name || "אימון") + " \u00b7 " + c.attended_week +
      " מתוך " + (c.weekly_target || 5) + " השבוע"));
    b.appendChild(main);
    b.appendChild(node("span", "a-item-gap" + (aLate(c.last_day) ? " warn" : ""), aGap(c.last_day)));
    b.addEventListener("click", function () { openClient(c); });
    return b;
  }

  function renderAdmin() {
    var box = el("admin-list");
    box.innerHTML = "";
    if (!el("adminone")) { box.appendChild(node("p", "a-empty", A_STALE)); return; }
    el("admin-add").hidden = !session.isAdmin;
    box.appendChild(node("p", "a-empty", "טוען\u2026"));

    Promise.all([
      apiGet("client_summary?select=*"),
      apiGet("clients?select=id,habit_name,login_name,start_date,identity_sentence,user_id")
    ]).then(function (res) {
      var more = {};
      res[1].forEach(function (r) { more[r.id] = r; });
      var rows = res[0].map(function (r) { return Object.assign({}, r, more[r.id]); });

      box.innerHTML = "";
      if (!rows.length) {
        box.appendChild(node("p", "a-empty", "עוד אין לקוחות."));
        return;
      }
      rows.sort(function (x, y) {
        return String(x.first_name || "").localeCompare(String(y.first_name || ""), "he");
      });
      rows.forEach(function (c) { box.appendChild(adminItem(c)); });
    }).catch(function () {
      box.innerHTML = "";
      box.appendChild(node("p", "a-empty", "לא הצלחתי לטעון את הלקוחות."));
    });
  }

  function backToClients() {
    leaveClient();
    show("admin");
    renderAdmin();
  }

  if (el("adminone") && el("adminnew") && el("admin-add")) {
    el("adminone-back").addEventListener("click", backToClients);
    Array.prototype.slice.call(el("adminone-tabs").children).forEach(function (b) {
      b.addEventListener("click", function () { openTab(b.getAttribute("data-atab")); });
    });
    el("adminnew-back").addEventListener("click", function () {
      el("adminnew-body").innerHTML = "";      // הסיסמה לא נשארת בדף
      backToClients();
    });
    el("admin-add").addEventListener("click", function () {
      var box = node("div");
      el("adminnew-body").innerHTML = "";
      el("adminnew-body").appendChild(box);
      if (window.adminUI) {
        window.adminUI.create(box, adminDeps(function () { el("adminnew-back").click(); }));
      } else box.appendChild(node("p", "a-empty", A_STALE));
      show("adminnew");
    });
  }

  // push.js שואל כאן מי הלקוח הפתוח, במקום לנחש מהכתובת
  window.bhCode = function () { return state.code || ""; };

  function openAdmin(sess) {
    // מכשיר של מנהל אינו מכשיר של לקוח, ולא אמור לקבל תזכורות של אף אחד
    state.code = null;
    if (window.pushForget) window.pushForget();
    session.token = sess.access_token;
    if (sess.refresh_token) lsSet(KEY_REFRESH, sess.refresh_token);
    lsDel(KEY_OUT);
    el("admin-who").textContent = "ניהול";
    show("admin");
    // המסך רק מסתיר. מי שאינו מנהל נעצר במסד ובפונקציה.
    return asUser("me_is_admin", session.token)
      .catch(function () { return false; })
      .then(function (yes) { session.isAdmin = yes === true; renderAdmin(); });
  }

  /* מה עושים עם טוקן של מי שמחובר: לקוח הולך למסלול שלו, מלווה
     לניהול. אותה שאלה בדיוק נשאלת בכפתור הכניסה וגם בפתיחת
     האפליקציה, ולכן היא יושבת כאן פעם אחת — שני עותקים שלה היו
     נפרדים זה מזה בתיקון הראשון שיגע רק באחד מהם. */
  function enterWithSession(sess) {
    var token = sess.access_token;
    return asUser("app_my_code", token).then(function (code) {
      if (code) { lsDel(KEY_OUT); tryCode(String(code)); return; }
      // מלווה אין לו מסלול, ולכן הוא הולך לניהול ולא מקבל "סיסמה
      // שגויה". השאלה היא "האם אתה מלווה" ולא "האם אתה מנהל", כך
      // שגם מלווה רגיל נכנס — ו-RLS מגבילה אותו ללקוחות שלו בלבד.
      return asUser("me_coach_id", token).then(function (coach) {
        if (!coach) throw new Error("no-client");
        openAdmin(sess);
      });
    });
  }

  /* הטוקן של Supabase פג אחרי שעה, ולכן מה שנשמר הוא טוקן הרענון.
     בלעדיו היה צריך להקליד סיסמה בכל פתיחה. Supabase מחליף אותו בכל
     רענון, ולכן שומרים את החדש ולא משאירים את הישן. */
  function refreshSession(rt) {
    var cfg = window.CONFIG || {};
    return fetch(base() + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": cfg.SUPABASE_ANON_KEY },
      body: JSON.stringify({ refresh_token: rt })
    }).then(function (r) {
      if (!r.ok) throw new Error("refresh");
      return r.json();
    }).then(function (b) {
      if (!b.access_token) throw new Error("refresh");
      return b;
    });
  }

  el("admin-out").addEventListener("click", function () {
    if (!window.confirm("לצאת מהניהול? כדי לחזור תצטרך שם משתמש וסיסמה.")) return;
    session.token = null;
    session.isAdmin = false;
    lsDel(KEY_REFRESH);
    lsSet(KEY_OUT, "1");     // שה-?c= שבאייקון לא יחבר לקוח במקום הניהול
    el("admin-list").innerHTML = "";
    openLogin();
  });

  /* האייקון שבמסך הבית נושא לנצח את ה-?c= שממנו נוסף. אם הוא היה מנצח
     תמיד, מי שנכנס לחשבון אחר היה חוזר ללקוח של האייקון בכל פתיחה,
     וגם ההתראות של המכשיר היו נרשמות עליו (קרה ליובל, 30-12).
     לכן קישור נחשב בקשה רק בפעם הראשונה שרואים אותו. */
  /* ==pick-start== */
  function pickCode(url, seen, saved) {
    return url && (url !== seen || !saved) ? url : saved || url || "";
  }
  /* ==pick-end== */

  function boot() {
    lsDel(KEY_BOARD); lsDel(KEY_ANSWERS);   // שאריות מלפני ההפרדה לפי קוד

    // ?c= נספר רק כשלא יצאו מהחשבון בכוונה. אחרי יציאה הוא שארית
    // שנצרבה באייקון ולא בקשה של מי שפותח עכשיו.
    var fromUrl = lsGet(KEY_OUT) ? "" : (initialParams.get("c") || "");
    var norm = function (v) { return String(v || "").trim().toLowerCase(); };
    fromUrl = norm(fromUrl);
    var code = pickCode(fromUrl, norm(lsGet(KEY_LINK)), norm(lsGet(KEY_CODE) || codeFromCookie()));
    if (fromUrl) lsSet(KEY_LINK, fromUrl);

    /* כניסה מפורשת מנצחת כל קוד שמור, וזה הפוך מהסדר שהיה כאן.
       בסדר הקודם מי שנכנס עם שם משתמש וסיסמה נחת בכל פתיחה מחדש
       במסלול של הלקוח שהקוד שלו שמור במכשיר — כלומר הכניסה שלו
       נבלעה. מי שאין לו טוקן לא מושפע: הוא ממשיך בקוד כמו קודם. */
    var rt = lsGet(KEY_REFRESH);
    if (rt) {
      show("loading");
      refreshSession(rt)
        .then(enterWithSession)
        .catch(function () {
          // טוקן שפג או משתמש שאינו מחובר למסלול — נופלים אחורה
          // לקוד השמור, ורק אם גם הוא אין מגיעים למסך הכניסה.
          lsDel(KEY_REFRESH);
          if (code) { flushPending().then(function () { tryCode(code); }); return; }
          openLogin();
        });
      return;
    }

    // מי שאין לו קוד שמור מגיע למסך הכניסה
    if (code) { flushPending().then(function () { tryCode(code); }); return; }
    openLogin();
  }

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      // updateViaCache:"none" — שגם קובץ ה-sw עצמו לא יישלף מהמטמון של הדפדפן
      // updateViaCache:"none" — שגם קובץ ה-sw עצמו לא יישלף מהמטמון של הדפדפן.
      // אין כאן רענון אוטומטי בכוונה: כל בקשה כבר עוקפת את המטמון,
      // ורענון שמופעל מאירוע השתלטות יוצר לולאה.
      navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
        .then(function (reg) { reg.update(); })
        .catch(function () {});
    });
  }

  boot();
})();
