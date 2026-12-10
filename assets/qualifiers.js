(function () {
  var POLL_MS = 60000, RETRY_MS = 5000, JITTER_MS = 5000;
  // view：還沒有人比完時先開時段表，有成績後自動切到排名（使用者自己點過分頁就照他選的）
  var data = null, busy = false, timer = null, view = null, picked = false, day = null;
  var $ = function (id) { return document.getElementById(id); };
  // 台灣今天，例如 12/17，用來決定時段表預設打開哪一天
  var todayMd = new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit' });

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fmt(n) { return n == null ? '—' : n.toLocaleString('en-US'); }
  function names(t) { return t.p1 + ' / ' + t.p2; }


  function fetchJson(url) {
    return fetch(url, { credentials: 'omit', cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) { if (d && d.error) throw new Error(d.error); return d; });
  }

  function matches(t, q) {
    if (!q) return true;
    if (/^#?\d+$/.test(q)) return String(t.order) === q.replace('#', '');
    return names(t).toLowerCase().indexOf(q) >= 0;
  }

  function query() { return $('search').value.trim().toLowerCase(); }

  // ---- 排名 ----
  function renderRank() {
    var q = query(), adv = data.advance;
    var ranked = data.teams.filter(function (t) { return t.rank; }).sort(function (a, b) { return a.rank - b.rank || a.order - b.order; });
    var waiting = data.teams.filter(function (t) { return !t.rank; });
    var body = $('rankRows');
    body.replaceChildren();

    var cutDone = false, shown = 0;
    ranked.concat(waiting).forEach(function (t) {
      // 晉級線：畫在最後一個名次 ≤ 晉級名額的隊伍後面（搜尋時不畫）
      if (!q && !cutDone && t.rank && t.rank > adv) { body.append(cutRow(adv)); cutDone = true; }
      if (!q && !cutDone && !t.rank && ranked.length) { cutDone = true; }
      if (!matches(t, q)) return;
      shown++;
      var tr = el('tr', t.rank ? (t.rank <= 3 ? 'top3' : t.rank > adv ? 'out' : '') : 'wait');
      if (q) tr.className += ' hit';
      var c1 = el('td'); c1.append(el('span', 'rankno', t.rank ? String(t.rank) : '—'));
      var c2 = el('td', 'team');
      var line = el('b'); line.append(el('span', 'tno', '#' + t.order), document.createTextNode(names(t)));
      c2.append(line, el('span', 'when', t.date + ' ' + t.time + ' · ' + t.seat));
      var c3 = el('td', 'num ps', t.total == null ? '' : fmt(t.s1) + ' + ' + fmt(t.s2));
      var c4 = el('td', 'num total', t.total == null ? '尚未比賽 Not yet' : fmt(t.total));
      tr.append(c1, c2, c3, c4);
      body.append(tr);
    });

    if (!shown) {
      var tr = el('tr'), td = el('td', 'empty', q ? '找不到符合的隊伍 No match' : '目前沒有資料 No data');
      td.colSpan = 4; tr.append(td); body.append(tr);
    }
  }

  function cutRow(adv) {
    var tr = el('tr', 'cut'), td = el('td', null, '▲ 以上前 ' + adv + ' 隊晉級 Top ' + adv + ' advance');
    td.colSpan = 4; tr.append(td); return tr;
  }

  // ---- 時段表 ----
  function dayList() {
    var seen = {}, list = [];
    data.teams.forEach(function (t) { if (!seen[t.date]) { seen[t.date] = true; list.push(t.date); } });
    return list;
  }

  function pickDay(list) {
    if (day && list.indexOf(day) >= 0) return day;
    // 今天有比賽就開今天，否則開下一個比賽日，都過了就開第一天
    var md = function (d) { return d.slice(0, 5); };
    for (var i = 0; i < list.length; i++) if (md(list[i]) >= todayMd) return list[i];
    return list[0];
  }

  function renderSlots() {
    var q = query(), list = dayList();
    day = pickDay(list);

    var days = $('days');
    days.replaceChildren();
    list.forEach(function (d) {
      var b = el('button'), n = data.teams.filter(function (t) { return t.date === d; }).length;
      b.setAttribute('aria-pressed', String(!q && d === day));
      b.append(el('b', null, d), el('small', null, n + ' 隊 teams'));
      b.onclick = function () { day = d; $('search').value = ''; renderSlots(); };
      days.append(b);
    });

    // 搜尋時跨所有日期，只列出有符合隊伍的時段
    var teams = data.teams.filter(function (t) { return q ? matches(t, q) : t.date === day; });
    var keys = [], bySlot = {};
    teams.forEach(function (t) {
      var k = t.date + ' ' + t.time;
      if (!bySlot[k]) { bySlot[k] = []; keys.push(k); }
    });
    // 同一時段的四隊都要顯示（搜尋時也是），才看得出同場是誰
    data.teams.forEach(function (t) { var k = t.date + ' ' + t.time; if (bySlot[k]) bySlot[k].push(t); });

    var box = $('slots');
    box.replaceChildren();
    keys.forEach(function (k) {
      var group = bySlot[k], first = group[0];
      var row = el('div', 'slot');
      var time = el('div', 'time', first.time);
      time.append(el('small', null, q ? first.date : first.date.slice(0, 5)));
      row.append(time);
      ['A', 'B'].forEach(function (f) {
        var box2 = el('div', 'field');
        box2.append(el('h4', null, f + ' 場 Field ' + f));
        group.filter(function (t) { return t.field === f; }).forEach(function (t) {
          var s = el('div', 'seat' + (q && matches(t, q) ? ' hit' : ''));
          var who = el('div', 'who');
          var top = el('div'); top.append(el('span', 'tno', '#' + t.order), document.createTextNode(names(t)));
          who.append(top, el('small', null, t.seat));
          s.append(who, el('div', 'sc', t.total == null ? '' : fmt(t.total)));
          box2.append(s);
        });
        row.append(box2);
      });
      box.append(row);
    });
    if (!keys.length) box.append(el('div', 'empty', q ? '找不到符合的隊伍 No match' : '這天沒有比賽 No matches'));
  }

  function render() {
    var total = data.teams.length, done = data.teams.filter(function (t) { return t.total != null; }).length;
    var adv = data.advance;
    if (!picked) view = done ? 'rank' : 'slots';
    $('advanceText').textContent = adv;
    $('teamCount').textContent = total;
    $('doneCount').textContent = done;
    $('doneOf').textContent = '/ ' + total + ' 隊 teams';
    var ranked = data.teams.filter(function (t) { return t.rank; }).sort(function (a, b) { return a.rank - b.rank; });
    var cut = ranked.length >= adv ? ranked[adv - 1].total : null;
    $('cutoff').textContent = cut == null ? '—' : fmt(cut);
    $('cutoffNote').textContent = cut == null ? '滿 ' + adv + ' 隊有成績後顯示 Shown after ' + adv + ' teams play' : '目前第 ' + adv + ' 名的分數 Score of #' + adv;

    $('viewRank').hidden = view !== 'rank';
    $('viewSlots').hidden = view !== 'slots';
    $('tabRank').setAttribute('aria-selected', String(view === 'rank'));
    $('tabSlots').setAttribute('aria-selected', String(view === 'slots'));
    if (view === 'rank') renderRank(); else renderSlots();
  }

  function schedule(ms) { clearTimeout(timer); timer = setTimeout(refresh, ms + Math.random() * JITTER_MS); }

  function refresh() {
    if (busy) return;
    if (document.hidden) { schedule(POLL_MS); return; }
    busy = true;
    $('refresh').disabled = true;
    fetchJson(API_URL + '?api=qualifiers').then(function (d) {
      busy = false; $('refresh').disabled = false;
      data = d; render();
      $('message').style.display = 'none';
      $('sync').textContent = '● 已同步 Synced ' + new Date(d.checkedAt).toLocaleTimeString('zh-TW', { hour12: false });
      schedule(POLL_MS);
    }).catch(function (e) {
      busy = false; $('refresh').disabled = false;
      $('message').textContent = '更新失敗，稍後會自動重試 Update failed, retrying soon（' + e.message + '）';
      $('message').style.display = 'block';
      $('sync').textContent = data ? '連線中斷，保留上次資料 Offline, showing last data' : '尚未取得資料 No data yet';
      schedule(RETRY_MS);
    });
  }

  $('tabRank').onclick = function () { view = 'rank'; picked = true; if (data) render(); };
  $('tabSlots').onclick = function () { view = 'slots'; picked = true; if (data) render(); };
  $('search').oninput = function () { if (data) render(); };
  $('refresh').onclick = refresh;
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  refresh();
})();
