/* שרת מזויף לבדיקת האפליקציה בדפדפן, בלי לגעת במסד האמיתי.
 *
 * לטעון בעותק מקומי, לפני הכניסה:
 *   await import("/supabase/tests/fake-admin.js"); fakeAdmin({ isAdmin: true });
 * ואז להיכנס עם כל שם וסיסמה. לכניסה כלקוח: fakeAdmin({ as: "client", habit: "קריאה" }).
 *
 * כל השמות והנתונים מומצאים. כל בקשה נשמרת ב-fakeAdmin.calls. */
(function () {
  "use strict";
  var real = window.fetch.bind(window);

  window.fakeAdmin = function (opts) {
    opts = Object.assign({ isAdmin: true, as: "coach", habit: "", delay: {}, expireOnce: false,
                           failNet: false, denyPatch: false, taken: ["taken"] }, opts || {});
    fakeAdmin.opts = opts;
    fakeAdmin.calls = [];
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    var day = function (back) {
      var d = new Date(); d.setDate(d.getDate() - back);
      return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    };
    var base = { coach_id: "co1", program_weeks: 8, start_date: day(30), destination: null,
                 identity_sentence: "אני מישהו שמתמיד" };
    var db = fakeAdmin.db = { saved: {}, plans: {},
      clients: [
        Object.assign({}, base, { id: "aaa", first_name: "אלון", habit_name: "", login_name: "alon",
          user_id: "u1", weekly_target: 5, open_tasks: ["loop", "board"] }),
        Object.assign({}, base, { id: "bbb", first_name: "ברק", habit_name: "קריאה", login_name: "barak",
          user_id: "u2", weekly_target: 7, open_tasks: ["loop"] })
      ],
      checkins: {
        aaa: [{ day: day(0), attended: "yes", blockers: ["רק של אלון"], decided: "" },
              { day: day(1), attended: "none", blockers: [], decided: "" }],
        bbb: [{ day: day(4), attended: "yes", blockers: ["רק של ברק"], decided: "ככה" },
              { day: day(5), attended: "no", blockers: [], decided: "" }]
      }
    };
    var expired = false;

    function reply(status, body) {
      return new Response(status === 204 ? null : JSON.stringify(body), { status: status });
    }
    function answer(url, method, body) {
      var u = new URL(url), p = u.pathname, q = u.searchParams;
      var cid = (q.get("client_id") || q.get("id") || "").replace(/^eq\./, "");

      if (p.indexOf("/auth/v1/token") > -1) return reply(200, { access_token: "t", refresh_token: "r" });
      if (p.indexOf("/rpc/") > -1) {
        var fn = p.split("/rpc/")[1];
        if (fn === "app_my_code") return reply(200, opts.as === "client" ? "fakecode" : null);
        if (fn === "me_coach_id") return reply(200, "co1");
        if (fn === "me_is_admin") return reply(200, opts.isAdmin);
        if (fn === "app_get_client") return reply(200, [Object.assign({}, base, { first_name: "אלון", weekly_target: 5, habit_name: opts.habit })]);
        if (fn === "app_get_checkins") return reply(200, db.checkins.aaa);
        if (fn === "app_get_tasks") return reply(200, ["loop", "board", "stack", "env", "bundle", "twomin", "track", "plan"]);
        if (fn === "app_get_board") return reply(200, []);
        if (fn === "app_get_answers") return reply(200, Object.keys(db.saved).map(function (k) { return { task_key: k, data: db.saved[k], done: false }; }));
        if (fn === "app_save_answer" && !opts.failNet) { db.saved[body.p_task] = body.p_data; return reply(200, null); }
        if (fn === "app_save_habit") {
          var list = opts.habits = opts.habits || [], was = list.filter(function (x) { return x.id === body.p_id; })[0];
          if (!was) { was = { id: "n" + (list.length + 1), done_count: 0, done_today: false }; list.push(was); }
          Object.keys(body).forEach(function (k) { if (k !== "p_id" && k !== "p_code") was[k.slice(2)] = body[k]; });
          return reply(200, was.id);
        }
        if (fn === "app_delete_checkin") { if (opts.failNet) return reply(500, {}); db.checkins.aaa = db.checkins.aaa.filter(function (k) { return k.day !== body.p_day; }); return reply(204); }
        if (fn === "app_get_habits") return reply(200, opts.habits || []);
        if (opts.failNet && /save_answer|move_reminder/.test(fn)) return reply(500, {});
        return reply(200, []);
      }
      if (opts.expireOnce && !expired) { expired = true; return reply(401, { message: "JWT expired" }); }
      if (p.indexOf("/functions/v1/admin-client") > -1) {
        if (opts.failNet) throw new TypeError("network");
        if (!opts.isAdmin) return reply(403, { status: "not-allowed" });
        if (body.action === "set_password") return reply(200, { status: "ok" });
        if (opts.taken.indexOf(body.username) > -1) return reply(409, { status: "username-taken" });
        if (body.action === "save_plan") { db.plans[body.client_id] = Object.assign({}, db.plans[body.client_id], body.plan); return reply(200, { status: "ok" }); }
        db.clients.push(Object.assign({}, base, body.client, { id: "new" + db.clients.length,
          login_name: body.username, user_id: "u9", open_tasks: [] }));
        db.plans[db.clients[db.clients.length - 1].id] = body.plan;
        return reply(200, { status: "ok", client_id: db.clients[db.clients.length - 1].id });
      }
      if (p.indexOf("/client_summary") > -1) return reply(200, db.clients.map(function (c) {
        var k = db.checkins[c.id] || [];
        return { id: c.id, first_name: c.first_name, weekly_target: c.weekly_target, program_weeks: c.program_weeks,
                 destination: c.destination, open_tasks: c.open_tasks, attended_total: k.length ? 1 : 0,
                 attended_week: k.length ? 1 : 0, reported_week: k.length, last_day: k.length ? k[0].day : null };
      }));
      if (p.indexOf("/clients") > -1) {
        var rows = db.clients.filter(function (c) { return !cid || c.id === cid; });
        if (method === "PATCH") {
          if (opts.denyPatch) return reply(200, []);
          rows.forEach(function (c) { Object.assign(c, body); });
        }
        return reply(200, rows);
      }
      if (p.indexOf("/checkins") > -1) return reply(200, db.checkins[cid] || []);
      if (p.indexOf("/answers") > -1 && /habit:/.test(u.search)) return reply(200, db.plans[cid] ? [{ task_key: "habit:main", data: db.plans[cid] }] : []);
      if (p.indexOf("/answers") > -1) return reply(200, [{ task_key: "bundle", data: { weave: "פודקאסט" }, done: true }]);
      if (p.indexOf("/habit_days") > -1) return reply(200, [{ habit_id: "h1" }, { habit_id: "h1" }]);
      if (p.indexOf("/habits") > -1) return reply(200, cid !== "aaa" ? [] : [{ id: "h1", name: "לקרוא עשר דקות", kind: "add",
        days: [], target: 56, active: true, identity: "אני מישהו שקורא", anchor: "אחרי שאצחצח שיניים", when_where: "", environment: "", starter: "" }]);
      return reply(200, []);
    }

    window.fetch = function (input, init) {
      var url = String(typeof input === "string" ? input : input.url);
      if (url.indexOf("supabase.co") === -1) return real(input, init);
      init = init || {};
      var body = init.body ? JSON.parse(init.body) : null;
      fakeAdmin.calls.push({ method: init.method || "GET", url: url.split(".co")[1], body: body });
      var wait = 0;
      if (url.indexOf("/functions/") > -1) wait = opts.fnDelay || 0;
      Object.keys(opts.delay).forEach(function (k) { if (url.indexOf("eq." + k) > -1) wait = opts.delay[k]; });
      return new Promise(function (res, rej) {
        setTimeout(function () { try { res(answer(url, init.method || "GET", body)); } catch (e) { rej(e); } }, wait);
      });
    };
  };
})();
