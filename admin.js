/* בונים התמדה — הטפסים של דף הניהול: פרטי לקוח ולקוח חדש
 *
 * הקובץ לא קורא לשרת בעצמו. app.js מעביר לו deps:
 *   node(tag, class, text) · today() · isAdmin · get(path) ·
 *   send(method, path, body) · call(body) לפונקציה admin-client ·
 *   route(התחלה, בסיום) פותח את שש השאלות · onSaved() · onLate() כשלקוח נוצר אחרי שכבר יצאו מהטופס
 *
 * מה שמוסתר כאן ממי שאינו מנהל נאכף במסד (clients_guard) ובפונקציה.
 * הסיסמה חיה בשדה ובמסך הסיום בלבד. לא נשמרת בשום מקום במכשיר. */

(function () {
  "use strict";

  var APP_URL = "https://yuviyeger288.github.io/hatmada-checkin/";
  var ID_LEAD = "אני מישהו ש";

  /* ---------- בדיקות. אותם כללים כמו checkInput בפונקציה ---------- */

  function trim(v) { return String(v == null ? "" : v).trim(); }

  function whole(v, lo, hi) {
    var s = trim(v), n = Number(s);
    return /^\d+$/.test(s) && n >= lo && n <= hi ? n : null;
  }

  function checkClient(f) {
    var no = function (field, text) { return { field: field, text: text }; };
    var perWeek = whole(f.weekly_target, 1, 7), weeks = whole(f.program_weeks, 1, 52);
    var ident = trim(f.identity_sentence);

    if (!trim(f.first_name)) return no("first_name", "צריך שם.");
    if (trim(f.habit_name).length > 40) return no("habit_name", "עד 40 תווים.");
    if (perWeek === null) return no("weekly_target", "מספר בין 1 ל-7.");
    if (weeks === null) return no("program_weeks", "מספר בין 1 ל-52.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trim(f.start_date))) return no("start_date", "צריך תאריך.");

    return { row: {
      first_name: trim(f.first_name),
      habit_name: trim(f.habit_name),
      weekly_target: perWeek,
      program_weeks: weeks,
      start_date: trim(f.start_date),
      // פתיח שנשאר לבדו אינו תשובה
      identity_sentence: ident === trim(ID_LEAD) ? null : ident || null,
      destination: trim(f.destination) || null
    } };
  }

  function checkLogin(username, password) {
    if (!/^[a-z0-9._-]{3,20}$/.test(username)) {
      return { field: "username", text: "3 עד 20 תווים: אותיות באנגלית, ספרות, נקודה או מקף." };
    }
    if (String(password).length < 8) return { field: "password", text: "לפחות 8 תווים." };
    if (String(password).length > 72) return { field: "password", text: "עד 72 תווים." };
    return null;
  }

  // בלי תווים שמתבלבלים זה בזה, כי מישהו יקליד את זה מהודעה
  function suggestPassword() {
    var abc = "abcdefghijkmnpqrstuvwxyz23456789", out = "";
    var r = window.crypto.getRandomValues(new Uint8Array(10));
    for (var i = 0; i < r.length; i++) out += abc.charAt(r[i] & 31);
    return out;
  }

  var SAY = {
    "username-taken": "שם המשתמש הזה תפוס.",
    "not-allowed":    "רק מנהל יכול לעשות את זה.",
    "signed-out":     "הכניסה פגה. צריך לצאת ולהיכנס שוב.",
    "name-stuck":     "הלקוח לא נוצר, ושם המשתמש הזה נתפס. תבחר שם אחר.",
    failed:           "לא נשמר. אפשר לנסות שוב."
  };
  // תשובה שלא מוכרת (תקלה בדרך, למשל) לא אומרת שזה נכשל
  function say(status) {
    return SAY[status] || "לא ברור אם נשמר. תבדוק ברשימת הלקוחות לפני שתנסה שוב.";
  }

  var UNCLEAR_PW = "לא ברור אם נשמר. אפשר ללחוץ שוב.";

  function message(username, password) {
    return APP_URL + "\nשם משתמש: " + username + "\nסיסמה: " + password;
  }

  /* ---------- שדות ---------- */

  function field(deps, label, attrs, value) {
    var wrap = deps.node("label", "a-f");
    wrap.appendChild(deps.node("span", null, label));
    var input = deps.node("input", "field");
    Object.keys(attrs).forEach(function (k) { input.setAttribute(k, attrs[k]); });
    input.value = value == null ? "" : value;
    wrap.appendChild(input);
    var err = deps.node("span", "a-err");
    wrap.appendChild(err);
    input.addEventListener("input", function () { err.textContent = ""; });
    return { wrap: wrap, input: input, err: err };
  }

  function button(deps, cls, text, onClick) {
    var b = deps.node("button", cls, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  function fail(f, text) { f.err.textContent = text; f.input.focus(); }

  /* שבעת השדות של לקוח, משותפים לעריכה וללקוח חדש */
  function clientFields(host, values, deps, loadPlan) {
    var num = function (max) { return { type: "number", inputmode: "numeric", min: "1", max: String(max) }; };
    var f = {
      first_name:        field(deps, "שם פרטי", { type: "text", maxlength: "40", autocomplete: "off" }, values.first_name),
      habit_name:        field(deps, "ההרגל הראשוני", { type: "text", maxlength: "40", placeholder: "אימון", autocomplete: "off" }, values.habit_name),
      weekly_target:     field(deps, "כמה פעמים בשבוע", num(7), values.weekly_target),
      program_weeks:     field(deps, "כמה שבועות", num(52), values.program_weeks),
      start_date:        field(deps, "תאריך התחלה", { type: "date" }, values.start_date),
      identity_sentence: field(deps, "משפט הזהות · רשות", { type: "text", maxlength: "200", placeholder: ID_LEAD + "..." }, values.identity_sentence),
      destination:       field(deps, "לאן הקו מטפס · רשות", { type: "text", maxlength: "120" }, values.destination)
    };
    var goal = deps.node("p", "a-hint");
    function paint() {
      var a = whole(f.weekly_target.input.value, 1, 7), b = whole(f.program_weeks.input.value, 1, 52);
      goal.textContent = a && b ? "היעד: " + a * b + " חזרות" : "";
    }
    f.weekly_target.input.addEventListener("input", paint);
    f.program_weeks.input.addEventListener("input", paint);
    paint();

    host.appendChild(f.first_name.wrap);
    f.habit_name.wrap.appendChild(deps.node("span", "a-hint",
      "הרגל שבונים. הרגל שמורידים מוסיפים כהרגל נוסף."));
    /* שש השאלות להרגל הראשון. התשובות חוזרות לשדות, והשאר נשמר
       ב-plan ונשלח רק עם השמירה של הטופס. */
    var plan = null;
    var routeNote = deps.node("span", "a-hint");
    var routeBtn = button(deps, "btn soft", "לעבור על שש השאלות", function () {
      routeBtn.disabled = true;
      (plan ? Promise.resolve(plan) : loadPlan()).then(function (now) {
        routeBtn.disabled = false;
        routeNote.textContent = "";
        deps.route(Object.assign({}, now, { name: f.habit_name.input.value, identity: f.identity_sentence.input.value }), function (d) {
          f.habit_name.input.value = trim(d.name);
          f.identity_sentence.input.value = trim(d.identity);
          if (d.times) f.weekly_target.input.value = d.times;
          plan = { when_where: d.when_where, anchor: d.anchor, environment: d.environment, starter: d.starter, days: d.days, slots: d.slots };
          [f.habit_name, f.identity_sentence, f.weekly_target].forEach(function (x) { x.err.textContent = ""; });
          paint();
        });
      }, function () { routeBtn.disabled = false; routeNote.textContent = "לא הצלחתי לטעון."; });
    });
    host.appendChild(routeBtn);
    host.appendChild(routeNote);
    host.appendChild(f.habit_name.wrap);
    var two = deps.node("div", "a-two");
    two.appendChild(f.weekly_target.wrap);
    two.appendChild(f.program_weeks.wrap);
    host.appendChild(two);
    host.appendChild(goal);
    host.appendChild(f.start_date.wrap);
    host.appendChild(f.identity_sentence.wrap);
    host.appendChild(f.destination.wrap);
    f.destination.wrap.appendChild(deps.node("span", "a-hint", "כשזה ריק, הלקוח רואה שם את משפט הזהות."));

    return {
      plan: function () { return plan; },
      read: function () {
        var out = {};
        Object.keys(f).forEach(function (k) { out[k] = f[k].input.value; });
        return out;
      },
      fail: function (key, text) { if (f[key]) fail(f[key], text); return !!f[key]; }
    };
  }

  /* הודעה להעתקה. אם הדפדפן חוסם העתקה, הטקסט נבחר ואפשר להעתיק ביד. */
  function shareBox(host, text, deps) {
    var pre = deps.node("pre", "a-share", text);
    host.appendChild(pre);
    var b = button(deps, "btn", "להעתיק", function () {
      var pick = function () {
        var r = document.createRange();
        r.selectNodeContents(pre);
        var s = window.getSelection();
        s.removeAllRanges(); s.addRange(r);
        b.textContent = "הטקסט מסומן, אפשר להעתיק";
      };
      try {
        navigator.clipboard.writeText(text).then(function () { b.textContent = "הועתק"; }, pick);
      } catch (e) { pick(); }
    });
    host.appendChild(b);
  }

  /* ---------- לשונית "פרטים" ---------- */

  function editForm(box, client, deps) {
    var form = deps.node("div", "a-form");
    form.appendChild(deps.node("h2", null, "ההרגל והמסלול"));
    var fields = clientFields(form, client, deps, function () {
      return deps.get("answers?select=data&task_key=eq.habit:main&client_id=eq." + encodeURIComponent(client.id))
        .then(function (rows) { return (rows[0] && rows[0].data) || {}; });
    });
    var note = deps.node("p", "a-hint");
    var save = button(deps, "btn", "לשמור", function () {
      var got = checkClient(fields.read());
      note.textContent = "";
      if (!got.row) { fields.fail(got.field, got.text); return; }
      save.disabled = true;
      note.textContent = "שומר\u2026";
      deps.send("PATCH", "clients?id=eq." + encodeURIComponent(client.id), got.row)
        .then(function (rows) {
          // רשימה ריקה היא סירוב: ההרשאות סיננו את השורה, בלי שגיאה
          if (!rows || !rows.length) throw new Error("denied");
          Object.assign(client, got.row);
          var plan = fields.plan();
          return plan && deps.call({ action: "save_plan", client_id: client.id, plan: plan })
            .then(function (r) { if (r.status !== "ok") throw new Error("plan"); });
        })
        .then(function () {
          note.textContent = "נשמר.";
          deps.onSaved();
        })
        .catch(function () { note.textContent = say("failed"); })
        .then(function () { save.disabled = false; });
    });
    form.appendChild(save);
    form.appendChild(note);
    box.appendChild(form);
  }

  /* משימה חדשה נכנסת ל-TASK_KEYS ב-app.js וגם לכאן */
  var LOCKS = [
    ["loop",   "לולאת ההרגל"],
    ["board",  "לוח ההרגלים"],
    ["stack",  "צימוד הרגלים"],
    ["env",    "עיצוב הסביבה"],
    ["bundle", "סרטון 3: חשק — שיהיה אטרקטיבי"],
    ["twomin", "סרטון 4: שיהיה קל"],
    ["track",  "סרטון 5: שיהיה מספק"],
    ["plan",   "תוכנית להרגל חדש"]
  ];

  function lockForm(box, client, deps) {
    var form = deps.node("div", "a-form");
    form.appendChild(deps.node("h2", null, "שיעורים פתוחים"));
    var list = deps.node("div");
    var note = deps.node("p", "a-hint");
    var path = "clients?id=eq." + encodeURIComponent(client.id);
    // כל המתגים כותבים לאותה עמודה, ולכן שמירה אחת בכל פעם
    var busy = false;

    var paints = LOCKS.map(function (l) {
      var b = button(deps, "a-lock", null, function () {
        if (busy) return;
        busy = true;
        note.textContent = "שומר\u2026";
        // הרשימה נקראת עכשיו מהמסד, כדי לא לדרוס פתיחה ממסך אחר
        deps.get(path + "&select=open_tasks").then(function (rows) {
          var cur = rows[0].open_tasks || [];
          var next = isOpen()
            ? cur.filter(function (k) { return k !== l[0]; })
            : cur.filter(function (k) { return k !== l[0]; }).concat([l[0]]);
          return deps.send("PATCH", path, { open_tasks: next }).then(function (done) {
            if (!done || !done.length) throw new Error("denied");
            client.open_tasks = next;
            note.textContent = "";
          });
        }).catch(function () { note.textContent = say("failed"); })
          .then(function () { busy = false; paints.forEach(function (p) { p(); }); });
      });
      b.appendChild(deps.node("span", null, l[1]));
      var tag = deps.node("span", "a-tag");
      b.appendChild(tag);
      list.appendChild(b);

      function isOpen() { return (client.open_tasks || []).indexOf(l[0]) !== -1; }
      function paint() {
        b.setAttribute("aria-pressed", isOpen() ? "true" : "false");
        tag.className = "a-tag " + (isOpen() ? "yes" : "none");
        tag.textContent = isOpen() ? "פתוח" : "נעול";
      }
      paint();
      return paint;
    });

    form.appendChild(list);
    form.appendChild(note);
    box.appendChild(form);
  }

  function loginForm(box, client, deps) {
    var form = deps.node("div", "a-form");
    form.appendChild(deps.node("h2", null, "כניסה"));
    box.appendChild(form);
    if (!client.user_id) {
      form.appendChild(deps.node("p", "a-hint", "אין ללקוח הזה כניסה עם סיסמה."));
      return;
    }
    form.appendChild(deps.node("p", null, "שם משתמש: " + (client.login_name || "—")));

    var area = deps.node("div", "a-form");
    form.appendChild(area);

    function closed() {
      area.innerHTML = "";
      area.appendChild(button(deps, "btn soft", "לקבוע סיסמה חדשה", opened));
    }

    function opened() {
      area.innerHTML = "";
      var pw = field(deps, "סיסמה חדשה", { type: "text", dir: "ltr", autocomplete: "off", autocapitalize: "off", spellcheck: "false" }, suggestPassword());
      area.appendChild(pw.wrap);
      var save = button(deps, "btn", "לשמור", function () {
        var value = pw.input.value;
        var bad = checkLogin("okay", value);
        if (bad) { fail(pw, bad.text); return; }
        save.disabled = true;
        deps.call({ action: "set_password", client_id: client.id, password: value })
          .then(function (r) {
            if (r.status !== "ok") {
              save.disabled = false;
              pw.err.textContent = r.field === "password" ? "הסיסמה הזאת חלשה מדי." : SAY[r.status] || UNCLEAR_PW;
              return;
            }
            area.innerHTML = "";
            area.appendChild(deps.node("p", null, "הסיסמה הוחלפה. היא לא תוצג שוב."));
            shareBox(area, message(client.login_name || "—", value), deps);
          })
          .catch(function () {
            save.disabled = false;
            pw.err.textContent = UNCLEAR_PW;
          });
      });
      area.appendChild(save);
    }
    closed();
  }

  function details(box, client, deps) {
    if (deps.isAdmin) editForm(box, client, deps);
    lockForm(box, client, deps);
    if (deps.isAdmin) loginForm(box, client, deps);
  }

  /* ---------- לקוח חדש ---------- */

  function create(box, deps) {
    var form = deps.node("div", "a-form");
    var fields = clientFields(form, { weekly_target: 5, program_weeks: 8, start_date: deps.today() }, deps,
      function () { return Promise.resolve({}); });
    var ltr = { type: "text", dir: "ltr", autocomplete: "off", autocapitalize: "off", spellcheck: "false" };
    var user = field(deps, "שם משתמש, באנגלית", Object.assign({ maxlength: "20" }, ltr), "");
    var pw   = field(deps, "סיסמה", ltr, suggestPassword());
    user.input.addEventListener("input", function () { user.input.value = user.input.value.toLowerCase(); });
    form.appendChild(user.wrap);
    form.appendChild(pw.wrap);

    var note = deps.node("p", "a-hint");
    var go = button(deps, "btn", "ליצור לקוח", function () {
      note.textContent = "";
      var got = checkClient(fields.read());
      if (!got.row) { fields.fail(got.field, got.text); return; }
      var name = trim(user.input.value), pass = pw.input.value;
      var bad = checkLogin(name, pass);
      if (bad) { fail(bad.field === "username" ? user : pw, bad.text); return; }

      go.disabled = true;
      note.textContent = "יוצר\u2026";
      var body = { action: "create_client", client: got.row, username: name, password: pass };
      if (fields.plan()) body.plan = fields.plan();
      deps.call(body)
        .then(function (r) {
          if (r.status === "ok") {
            // יצאו מהטופס לפני שהגיעה תשובה: לא מציגים סיסמה במסך אחר.
            // הלקוח ברשימה, ואפשר לקבוע לו סיסמה חדשה בפרטים.
            if (!box.isConnected) deps.onLate(); else done(name, pass);
            return;
          }
          go.disabled = false;
          note.textContent = "";
          if (r.status === "username-taken" || r.status === "name-stuck") fail(user, say(r.status));
          else if (r.field === "password") fail(pw, "הסיסמה הזאת חלשה מדי.");
          else if (r.field === "username") fail(user, checkLogin("", "").text);
          else if (!(r.field && fields.fail(r.field, "הערך הזה לא התקבל."))) note.textContent = say(r.status);
        })
        .catch(function () {
          // אין תשובה, ולכן אולי הלקוח כבר נוצר
          go.disabled = false;
          note.textContent = say();
        });
    });
    form.appendChild(go);
    form.appendChild(note);
    box.appendChild(form);

    function done(name, pass) {
      box.innerHTML = "";
      var end = deps.node("div", "a-form");
      end.appendChild(deps.node("h2", null, "הלקוח נוצר"));
      end.appendChild(deps.node("p", "a-hint", "את זה שולחים לו. הסיסמה לא תוצג שוב."));
      shareBox(end, message(name, pass), deps);
      end.appendChild(button(deps, "btn ghost", "חזרה ללקוחות", deps.onSaved));
      box.appendChild(end);
      window.scrollTo(0, 0);
    }
  }

  window.adminUI = {
    checkClient: checkClient, checkLogin: checkLogin, suggestPassword: suggestPassword,
    say: say, message: message, details: details, create: create
  };
})();
