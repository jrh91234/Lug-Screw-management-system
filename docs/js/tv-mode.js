/**
 * TV Mode — full-screen production board for a shop-floor TV.
 *
 * Opens from the "TV" button on the Dashboard, or straight away with
 * pages/dashboard.html?tv=1 (bookmark that on the TV). It shows today's work day
 * (08:00 - 07:59), all shifts, all products, and re-reads the data every 5 minutes.
 *
 * It reuses the Dashboard's own loader: dashboard.html calls TvMode.onData() once
 * loadDashboard() has the dashboard payload (dashboardData) and the production log
 * rows (productionData), so the TV and the normal page always show the same numbers.
 *
 * Keys: Esc = exit, F = full screen, R = refresh now.
 */
(function (global) {
  'use strict';

  var REFRESH_MS = 5 * 60 * 1000;
  var STALE_MS = 11 * 60 * 1000; // two missed refreshes in a row -> warn on screen
  var HOUR_ORDER = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6, 7];
  var MACHINE_COLORS = ['#3b9cff', '#2ee59d', '#ffb020', '#b07cff', '#ff6b9a', '#22d3ee', '#a3e635', '#ff8a4c',
    '#f472b6', '#60a5fa', '#34d399', '#facc15'];
  var TH_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  // ?date=YYYY-MM-DD shows that past work day (whole day elapsed) instead of today,
  // e.g. pages/dashboard.html?tv=1&date=2026-12-12. Without it nothing changes.
  var fixedDay = (function () {
    var m = /[?&]date=(\d{4}-\d{2}-\d{2})\b/.exec(location.search);
    return m ? m[1] : null;
  })();
  // Rotation: every refresh slot (5 min) alternates between this board and the
  // Shift A/B board (shift-compare.js, team view only). ?rotate=0 / ?rotate=1 in the
  // URL, or the button / S key on screen, turns it off/on; the choice is remembered.
  var ROTATE_KEY = 'tv_rotate';
  var rotateParam = (function () { var m = /[?&]rotate=([01])\b/.exec(location.search); return m ? m[1] : null; })();
  if (rotateParam !== null) { try { localStorage.setItem(ROTATE_KEY, rotateParam); } catch (e) {} }
  function rotateOn() {
    var v = null; try { v = localStorage.getItem(ROTATE_KEY); } catch (e) {}
    return v !== '0' && !!global.ShiftCompare;
  }
  function boardRange() { return fixedDay ? { from: fixedDay, to: fixedDay } : 'today'; }
  var TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

  var state = {
    active: false,
    root: null,
    chart: null,
    machines: null,      // from getMachines (installed machines, also ones idle today)
    saved: null,         // dashboard filters to restore on exit
    nextRefreshAt: 0,
    lastOkAt: 0,
    tickTimer: null,
    idleTimer: null,
    wakeLock: null,
    refreshing: false,
    lastTotal: null,
    view: 'board'        // 'board' (this production board) or 'shift' (Shift A/B board)
  };

  // ---------- small helpers ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
  function bkkNow() {
    // Bangkok wall-clock fields regardless of the TV's own timezone setting
    var d = new Date(Date.now() + 7 * 3600 * 1000);
    return { h: d.getUTCHours(), m: d.getUTCMinutes(), s: d.getUTCSeconds(), day: d.getUTCDay(), date: d.getUTCDate(), month: d.getUTCMonth(), year: d.getUTCFullYear() };
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function vh(n) { return Math.max(9, Math.round(window.innerHeight * n / 100)); }

  /** Count a number up/down to its new value. */
  function animateNumber(el, to, opts) {
    if (!el) return;
    opts = opts || {};
    var decimals = opts.decimals || 0;
    var suffix = opts.suffix || '';
    var from = (typeof el._tvVal === 'number') ? el._tvVal : 0;
    to = Number(to) || 0;
    el._tvVal = to;
    if (el._tvRaf) cancelAnimationFrame(el._tvRaf);
    var t0 = performance.now();
    var dur = opts.duration || 1400;
    function show(v) {
      el.innerHTML = (decimals ? v.toFixed(decimals) : fmt(v)) + suffix;
    }
    if (from === to) { show(to); return; }
    function step(t) {
      var p = Math.min(1, (t - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      show(from + (to - from) * e);
      if (p < 1) el._tvRaf = requestAnimationFrame(step);
    }
    el._tvRaf = requestAnimationFrame(step);
  }

  // ---------- DOM ----------
  function build() {
    if (state.root) return state.root;
    var root = document.createElement('div');
    root.id = 'tvRoot';
    root.className = 'tv-root notranslate';
    root.innerHTML =
      '<div class="tv-bg"></div>' +
      '<div class="tv-flash" id="tvFlash"></div>' +
      '<div class="tv-exit">' +
        '<button type="button" onclick="TvMode.toggleFullscreen()"><i class="bi bi-arrows-fullscreen"></i> เต็มจอ (F)</button>' +
        '<button type="button" onclick="TvMode.refresh()"><i class="bi bi-arrow-clockwise"></i> รีเฟรช (R)</button>' +
        '<button type="button" id="tvRotateBtn" onclick="TvMode.toggleRotate()" title="ทุก 5 นาที สลับไปหน้าเทียบกะ A/B แล้วกลับมาหน้ายอด"><i class="bi bi-arrow-left-right"></i> สลับหน้า (S)</button>' +
        '<button type="button" onclick="TvMode.exit()"><i class="bi bi-x-lg"></i> ออก (Esc)</button>' +
      '</div>' +
      '<div class="tv-hint" id="tvHint" onclick="TvMode.toggleFullscreen(true)"><div><i class="bi bi-arrows-fullscreen"></i> แตะหน้าจอเพื่อแสดงเต็มจอ</div></div>' +

      // Header
      '<div class="tv-header">' +
        '<div class="tv-brand">' +
          '<div class="tv-brand-logo"><i class="bi bi-gear-wide-connected"></i></div>' +
          '<div><div class="tv-title"><span>H1 Lug&amp;Screw</span> · Production Live</div>' +
          '<div class="tv-subtitle" id="tvSubtitle">วันทำงาน -</div></div>' +
        '</div>' +
        '<div class="tv-live" id="tvLive">LIVE</div>' +
        '<div class="tv-header-spacer"></div>' +
        '<button type="button" class="tv-rotate-chip" id="tvRotateChip" onclick="TvMode.toggleRotate()" title="เปิด/ปิดการสลับไปหน้าเทียบกะ A/B ทุก 5 นาที (ปุ่ม S)"></button>' +
        '<div class="tv-shift-chip" id="tvShift">-</div>' +
        '<div class="tv-refresh">' +
          '<div class="tv-ring">' +
            '<svg viewBox="0 0 44 44"><defs><linearGradient id="tvRingGrad" x1="0" y1="0" x2="1" y2="1">' +
              '<stop offset="0" stop-color="#3b9cff"/><stop offset="1" stop-color="#3dffb4"/></linearGradient></defs>' +
              '<circle class="tv-ring-bg" cx="22" cy="22" r="19"/>' +
              '<circle class="tv-ring-fg" id="tvRingFg" cx="22" cy="22" r="19" stroke-dasharray="119.38" stroke-dashoffset="0"/></svg>' +
            '<div class="tv-ring-text" id="tvRingText">5:00</div>' +
          '</div>' +
          '<div class="tv-refresh-meta">รีเฟรชอัตโนมัติทุก 5 นาที<br>อัปเดตล่าสุด <b id="tvUpdated">-</b></div>' +
        '</div>' +
        '<div class="tv-clock"><div class="tv-clock-time" id="tvClock">--:--</div><div class="tv-clock-date" id="tvDate">-</div></div>' +
      '</div>' +

      // Hero: total output + KPIs
      '<div class="tv-hero">' +
        '<div class="tv-panel tv-output">' +
          '<div class="tv-output-top"><div class="tv-label">ยอดผลิตวันนี้ <small>Total Output (FG)</small></div>' +
          '<div class="tv-status-badge idle" id="tvStatus">รอข้อมูล</div></div>' +
          '<div class="tv-big-number"><span id="tvTotal">0</span><small>pcs</small></div>' +
          '<div class="tv-progress-wrap">' +
            '<div class="tv-progress"><div class="tv-progress-fill" id="tvProgFill"></div><div class="tv-progress-marker" id="tvProgMarker" style="left:0"></div></div>' +
            '<div class="tv-progress-text">' +
              '<span>แผนทั้งวัน <b id="tvPlan">0</b> · สำเร็จ <b id="tvPlanPct">0%</b></span>' +
              '<span class="tv-gold">▮ เป้าสะสม ณ ตอนนี้ <b class="tv-gold" id="tvExpected">0</b></span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="tv-kpis">' +
          '<div class="tv-panel tv-kpi"><i class="bi bi-lightning-charge-fill tv-kpi-icon tv-c-cyan"></i>' +
            '<div class="tv-label">ชั่วโมงนี้</div><div class="tv-kpi-value tv-c-cyan" id="tvHourOut">0</div>' +
            '<div class="tv-kpi-sub" id="tvHourSub">-</div></div>' +
          '<div class="tv-panel tv-kpi"><i class="bi bi-speedometer2 tv-kpi-icon tv-c-green"></i>' +
            '<div class="tv-label">OEE</div><div class="tv-kpi-value tv-c-green" id="tvOee">0</div>' +
            '<div class="tv-kpi-sub">ประสิทธิภาพเทียบกำลังผลิต</div></div>' +
          '<div class="tv-panel tv-kpi"><i class="bi bi-cpu-fill tv-kpi-icon tv-c-violet"></i>' +
            '<div class="tv-label">เครื่องที่เดิน</div><div class="tv-kpi-value tv-c-violet" id="tvRunning">0</div>' +
            '<div class="tv-kpi-sub" id="tvRunningSub">ลงยอดใน 2 ชม.ล่าสุด</div></div>' +
          '<div class="tv-panel tv-kpi"><i class="bi bi-exclamation-octagon-fill tv-kpi-icon tv-c-red"></i>' +
            '<div class="tv-label">% NG</div><div class="tv-kpi-value tv-c-red" id="tvNg">0</div>' +
            '<div class="tv-kpi-sub" id="tvNgSub">-</div></div>' +
        '</div>' +
      '</div>' +

      // Hourly output chart (the centrepiece)
      '<div class="tv-panel tv-chart-panel">' +
        '<div class="tv-chart-head">' +
          '<div class="tv-chart-title"><i class="bi bi-bar-chart-line-fill"></i>ยอดลงรายชั่วโมง <span class="tv-label" style="font-size:1.8vh;margin-left:.6vw;">Hourly Output by Machine</span></div>' +
          '<div class="tv-chart-stat" id="tvChartStat"></div>' +
          '<div class="tv-legend" id="tvLegend"></div>' +
        '</div>' +
        '<div class="tv-chart-box"><canvas id="tvHourlyChart"></canvas></div>' +
      '</div>' +

      // Machines
      '<div class="tv-machines" id="tvMachines"></div>' +

      // Ticker
      '<div class="tv-ticker"><div class="tv-ticker-tag"><i class="bi bi-broadcast"></i> UPDATE</div>' +
        '<div class="tv-ticker-track"><div class="tv-ticker-inner" id="tvTicker">กำลังโหลดข้อมูล...</div></div></div>';
    document.body.appendChild(root);
    state.root = root;

    root.addEventListener('mousemove', wakeUi);
    root.addEventListener('touchstart', wakeUi, { passive: true });
    return root;
  }

  function wakeUi() {
    if (!state.root) return;
    state.root.classList.remove('tv-idle');
    clearTimeout(state.idleTimer);
    state.idleTimer = setTimeout(function () { if (state.root) state.root.classList.add('tv-idle'); }, 3000);
  }

  // ---------- enter / exit ----------
  function enter(opts) {
    opts = opts || {};
    if (state.active) return;
    if (typeof loadDashboard !== 'function') return;
    build();
    state.active = true;
    document.body.classList.add('tv-active');
    state.root.classList.add('tv-on');
    wakeUi();

    // The board always shows today's whole work day: every shift, product and job.
    state.saved = {
      range: (typeof lastRangeArg !== 'undefined') ? lastRangeArg : 'today',
      ab: currentShiftAB, dn: currentShiftDN, product: currentProductFilter, job: currentJobOrderFilter
    };
    currentShiftAB = 'all'; currentShiftDN = 'all'; currentProductFilter = 'all'; currentJobOrderFilter = 'all';
    syncFilterSelects();
    if (autoRefreshTimer) { clearInterval(autoRefreshTimer); autoRefreshTimer = null; }

    if (opts.fullscreen !== false) requestFullscreen();
    if (opts.auto && !document.fullscreenElement) $('tvHint').classList.add('show');
    requestWakeLock();

    // Start on the production board; the first switch comes one full slot later.
    state.view = 'board';
    state.nextRefreshAt = Date.now() + REFRESH_MS;
    tick();
    state.tickTimer = setInterval(tick, 1000);
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', onResize);

    if (dashboardData) render(); // show what we already have while the fresh read runs
    refresh(true);
  }

  function exit() {
    if (!state.active) return;
    if (state.view === 'shift') { state.view = 'board'; if (global.ShiftCompare) ShiftCompare.hideTv(); }
    state.active = false;
    clearInterval(state.tickTimer);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('resize', onResize);
    state.root.classList.remove('tv-on');
    document.body.classList.remove('tv-active');
    $('tvHint').classList.remove('show');
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
    if (state.wakeLock) { try { state.wakeLock.release(); } catch (e) {} state.wakeLock = null; }
    if (/[?&]tv=1/.test(location.search) && history.replaceState) {
      history.replaceState(null, '', location.pathname);
    }

    var s = state.saved || {};
    currentShiftAB = s.ab || 'all'; currentShiftDN = s.dn || 'all';
    currentProductFilter = s.product || 'all'; currentJobOrderFilter = s.job || 'all';
    syncFilterSelects();
    loadDashboard(s.range || 'today');
    startAutoRefresh();
  }

  function syncFilterSelects() {
    var map = { shiftAB: currentShiftAB, shiftDN: currentShiftDN, productFilter: currentProductFilter, jobOrderFilter: currentJobOrderFilter };
    Object.keys(map).forEach(function (id) { var el = $(id); if (el) el.value = map[id]; });
  }

  function requestFullscreen() {
    var el = document.documentElement;
    if (document.fullscreenElement || !el.requestFullscreen) return;
    el.requestFullscreen().then(function () {
      var h = $('tvHint'); if (h) h.classList.remove('show');
    }).catch(function () {});
  }
  function toggleFullscreen(forceOn) {
    if (forceOn || !document.fullscreenElement) requestFullscreen();
    else if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
    var h = $('tvHint'); if (h) h.classList.remove('show');
  }

  function requestWakeLock() {
    // Keep the TV / mini-PC from dimming or sleeping while the board is up.
    if (!('wakeLock' in navigator) || state.wakeLock) return;
    navigator.wakeLock.request('screen').then(function (lock) {
      state.wakeLock = lock;
      lock.addEventListener('release', function () { state.wakeLock = null; });
    }).catch(function () {});
  }

  function onVisibility() {
    if (document.visibilityState !== 'visible') return;
    requestWakeLock();
    if (state.view === 'board' && Date.now() - state.lastOkAt > REFRESH_MS) refresh();
  }
  function onKey(e) {
    if (e.key === 'Escape') { exit(); }
    else if (e.key === 'f' || e.key === 'F') { toggleFullscreen(); }
    else if (e.key === 'r' || e.key === 'R') { refresh(); }
    else if (e.key === 's' || e.key === 'S') { toggleRotate(); }
  }
  function onResize() {
    if (state.chart) { applyChartFonts(state.chart); state.chart.resize(); }
  }

  // ---------- refresh loop ----------
  async function refresh(first) {
    if (!state.active || state.refreshing) return;
    state.refreshing = true;
    state.nextRefreshAt = Date.now() + REFRESH_MS;
    try {
      // One request at a time: overlapping Apps Script calls are what makes them fail.
      try {
        var ms = await API.get('getMachines', {}, { retries: 1 });
        if (Array.isArray(ms)) state.machines = ms;
      } catch (e) {}
      if (!state.active) return;
      await loadDashboard(boardRange(), { silent: !first });
    } finally {
      state.refreshing = false;
    }
  }

  function tick() {
    var n = bkkNow();
    var clock = $('tvClock');
    if (clock) clock.innerHTML = pad(n.h) + ':' + pad(n.m) + '<span class="tv-sec">:' + pad(n.s) + '</span>';
    var dateEl = $('tvDate');
    if (dateEl) dateEl.textContent = TH_DAYS[n.day] + ' ' + n.date + ' ' + TH_MONTHS[n.month] + ' ' + (n.year + 543);
    var day = n.h >= 8 && n.h < 20;
    var shift = $('tvShift');
    if (shift) {
      shift.className = 'tv-shift-chip' + (day ? '' : ' night');
      shift.innerHTML = day ? '<i class="bi bi-sun-fill"></i> กะกลางวัน 08:00-20:00' : '<i class="bi bi-moon-stars-fill"></i> กะกลางคืน 20:00-08:00';
    }

    var left = Math.max(0, state.nextRefreshAt - Date.now());
    var ring = $('tvRingFg');
    if (ring) ring.style.strokeDashoffset = String(119.38 * (1 - left / REFRESH_MS));
    var rt = $('tvRingText');
    if (rt) { var sec = Math.ceil(left / 1000); rt.textContent = Math.floor(sec / 60) + ':' + pad(sec % 60); }
    if (state.active && left <= 0 && !state.refreshing) slotEnd();
    var rc = $('tvRotateChip');
    if (rc) {
      var onNow = rotateOn();
      rc.classList.toggle('on', onNow);
      rc.style.display = global.ShiftCompare ? '' : 'none';
      rc.innerHTML = onNow ? '<i class="bi bi-pause-circle-fill"></i> ปิดการสลับ' : '<i class="bi bi-arrow-left-right"></i> เปิดการสลับหน้า';
    }
    var rb = $('tvRotateBtn');
    if (rb) { var on = rotateOn(); rb.classList.toggle('on', on); rb.innerHTML = '<i class="bi bi-arrow-left-right"></i> สลับหน้า: ' + (on ? 'เปิด' : 'ปิด') + ' (S)'; }

    var live = $('tvLive');
    if (live) {
      var stale = state.lastOkAt && (Date.now() - state.lastOkAt > STALE_MS);
      live.classList.toggle('tv-stale', !!stale);
      live.textContent = stale ? 'ข้อมูลไม่อัปเดต' : 'LIVE';
    }
  }

  // ---------- rotation ----------
  function slotEnd() {
    if (state.view === 'board' && rotateOn()) showShift();
    else showBoard();
  }
  function showShift() {
    state.view = 'shift';
    state.nextRefreshAt = Date.now() + REFRESH_MS;
    ShiftCompare.showTv();
  }
  function showBoard() {
    var wasShift = state.view === 'shift';
    state.view = 'board';
    if (wasShift && global.ShiftCompare) ShiftCompare.hideTv();
    refresh();
  }
  function toggleRotate() {
    var on = !rotateOn();
    try { localStorage.setItem(ROTATE_KEY, on ? '1' : '0'); } catch (e) {}
    if (!on && (state.view === 'shift' || (global.ShiftCompare && ShiftCompare._state.tv))) { state.view = 'shift'; showBoard(); }
    tick();
  }

  /** Called by dashboard.html whenever loadDashboard() has fresh data. */
  function onData() {
    if (!state.active) return;
    state.lastOkAt = Date.now();
    var n = bkkNow();
    var up = $('tvUpdated'); if (up) up.textContent = pad(n.h) + ':' + pad(n.m);
    render();
    var flash = $('tvFlash');
    if (flash) { flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go'); }
  }

  // ---------- data shaping ----------
  function hourOf(row) {
    var tp = String(row.TimePeriod || '');
    var h = parseInt(tp.slice(0, 2), 10);
    if (!isNaN(h)) return h;
    var ts = String(row.Timestamp || '').split(' ')[1] || '';
    h = parseInt(ts.slice(0, 2), 10);
    return isNaN(h) ? null : h;
  }

  function machineList(d) {
    var ids = [];
    var seen = {};
    (state.machines || []).forEach(function (m) {
      if (!m || !m.machineId || m.installed === false) return;
      var id = String(m.machineId);
      if (!seen[id]) { seen[id] = true; ids.push(id); }
    });
    Object.keys((d && d.byMachine) || {}).forEach(function (id) { if (!seen[id]) { seen[id] = true; ids.push(id); } });
    return ids.sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
  }

  function shape() {
    var d = dashboardData;
    var dateKey = d.dateRange && d.dateRange.to;
    var rows = (typeof productionData !== 'undefined' && Array.isArray(productionData)) ? productionData : [];
    rows = rows.filter(function (r) { return r && r.Status !== 'cancelled' && (!r.Date || String(r.Date) === dateKey); });

    var ids = machineList(d);
    var hourly = {};   // machineId -> [24 by HOUR_ORDER]
    var hourlyNg = new Array(24).fill(0);
    ids.forEach(function (id) { hourly[id] = new Array(24).fill(0); });
    var lastEntry = {}; // machineId -> latest timestamp
    rows.forEach(function (r) {
      var h = hourOf(r); if (h == null) return;
      var idx = HOUR_ORDER.indexOf(h); if (idx < 0) return;
      var id = String(r.MachineID || '-');
      if (!hourly[id]) { hourly[id] = new Array(24).fill(0); ids.push(id); }
      hourly[id][idx] += Number(r.ActualQty) || 0;
      hourlyNg[idx] += Number(r.DefectQty) || 0;
      var ts = String(r.Timestamp || '');
      if (!lastEntry[id] || ts > lastEntry[id]) lastEntry[id] = ts;
    });

    var n = bkkNow();
    var curIdx = fixedDay ? HOUR_ORDER.length - 1 : HOUR_ORDER.indexOf(n.h);
    // Viewing yesterday's work day (data still says so) -> treat the whole day as elapsed
    var trend = (d.dailyTrend && d.dailyTrend[dateKey]) || {};
    var detail = (d.dailyTrendDetails && d.dailyTrendDetails[dateKey]) || {};
    var planned = Number(trend.planned) || 0;
    var netHours = Number(detail.netHoursPerDay) || 0;
    var capSum = 0;
    ids.forEach(function (id) { var bm = d.byMachine && d.byMachine[id]; capSum += bm ? (Number(bm.capacity) || 0) : 0; });
    (state.machines || []).forEach(function (m) {
      if (m && m.installed !== false && !(d.byMachine && d.byMachine[m.machineId])) capSum += Number(m.capacity) || 0;
    });
    var perHour = netHours > 0 && planned > 0 ? planned / netHours : capSum;
    if (!planned && capSum) planned = capSum * 24;

    var totals = new Array(24).fill(0);
    ids.forEach(function (id) { hourly[id].forEach(function (v, i) { totals[i] += v; }); });
    var total = Number(d.kpi && d.kpi.totalOutput) || totals.reduce(function (a, b) { return a + b; }, 0);

    var elapsed = curIdx + (fixedDay ? 1 : n.m / 60); // hours since 08:00
    var expected = planned > 0 ? Math.min(planned, planned * elapsed / 24) : 0;

    return {
      d: d, ids: ids, hourly: hourly, hourlyNg: hourlyNg, totals: totals, total: total, planned: planned,
      perHour: perHour, curIdx: curIdx, expected: expected, lastEntry: lastEntry
    };
  }

  // ---------- render ----------
  function render() {
    if (!state.active || !dashboardData) return;
    var s;
    try { s = shape(); } catch (e) { return; }
    renderHero(s);
    renderChart(s);
    renderMachines(s);
    renderTicker(s);
  }

  function renderHero(s) {
    var d = s.d;
    var dk = d.dateRange && d.dateRange.to;
    var sub = $('tvSubtitle');
    if (sub) sub.textContent = (fixedDay ? '⏪ ย้อนหลัง · ' : '') + 'วันทำงาน ' + (dk || '-') + ' · 08:00 - 07:59 · ทุกกะ / ทุกรุ่น';

    var totalEl = $('tvTotal');
    animateNumber(totalEl, s.total, { duration: 1800 });
    if (state.lastTotal != null && s.total > state.lastTotal) {
      var big = totalEl.parentNode; big.classList.remove('tv-pop'); void big.offsetWidth; big.classList.add('tv-pop');
    }
    state.lastTotal = s.total;

    animateNumber($('tvPlan'), s.planned);
    animateNumber($('tvExpected'), s.expected);
    var pct = s.planned > 0 ? (s.total / s.planned * 100) : 0;
    animateNumber($('tvPlanPct'), pct, { decimals: 1, suffix: '%' });
    $('tvProgFill').style.width = Math.min(100, pct) + '%';
    $('tvProgMarker').style.left = (s.planned > 0 ? Math.min(100, s.expected / s.planned * 100) : 0) + '%';

    var badge = $('tvStatus');
    if (!s.total) {
      badge.className = 'tv-status-badge idle'; badge.textContent = '⏳ รอเริ่มลงยอด';
    } else if (s.total >= s.expected) {
      badge.className = 'tv-status-badge'; badge.textContent = '🚀 ตามเป้า +' + fmt(s.total - s.expected);
    } else {
      badge.className = 'tv-status-badge behind'; badge.textContent = '⚠ ตามหลังเป้า -' + fmt(s.expected - s.total);
    }

    var cur = s.curIdx >= 0 ? s.totals[s.curIdx] : 0;
    var prev = s.curIdx > 0 ? s.totals[s.curIdx - 1] : 0;
    animateNumber($('tvHourOut'), cur);
    $('tvHourSub').textContent = 'เป้า/ชม. ' + fmt(s.perHour) + ' · ชม.ก่อน ' + fmt(prev);

    var oee = (typeof getOverallOEE === 'function') ? getOverallOEE(d.byMachine || {}) : 0;
    animateNumber($('tvOee'), oee, { decimals: 1, suffix: '<small>%</small>' });

    var running = 0;
    s.ids.forEach(function (id) {
      var h = s.hourly[id] || [];
      if ((h[s.curIdx] || 0) > 0 || (s.curIdx > 0 && (h[s.curIdx - 1] || 0) > 0)) running++;
    });
    animateNumber($('tvRunning'), running, { suffix: '<small>/' + s.ids.length + '</small>' });

    var pn = d.partNg || {};
    var ngRate = (pn.partsUsed > 0) ? Number(pn.rate) : Number(d.kpi && d.kpi.defectRate) || 0;
    animateNumber($('tvNg'), ngRate, { decimals: 2, suffix: '<small>%</small>' });
    $('tvNgSub').textContent = (pn.partsUsed > 0)
      ? 'Lug ' + pn.lugRate + '% · Screw ' + pn.screwRate + '% · NG ' + fmt(d.kpi && d.kpi.totalDefect) + ' pcs'
      : 'NG ' + fmt(d.kpi && d.kpi.totalDefect) + ' pcs';
  }

  function applyChartFonts(chart) {
    var o = chart.options;
    o.scales.x.ticks.font = { family: 'Sarabun', size: vh(1.9), weight: '700' };
    o.scales.y.ticks.font = { family: 'Sarabun', size: vh(1.6), weight: '600' };
    o.scales.y2.ticks.font = { family: 'Sarabun', size: vh(1.6), weight: '600' };
    o.scales.y.title.font = { family: 'Sarabun', size: vh(1.6), weight: '700' };
    o.scales.y2.title.font = { family: 'Sarabun', size: vh(1.6), weight: '700' };
  }

  // Glow band behind the current hour + the hour total above each stack.
  var tvChartPlugin = {
    id: 'tvChartDecor',
    beforeDatasetsDraw: function (chart) {
      var idx = chart.$tvCurIdx;
      if (idx == null || idx < 0) return;
      var x = chart.scales.x, area = chart.chartArea, ctx = chart.ctx;
      var w = (x.getPixelForValue(1) - x.getPixelForValue(0)) || 0;
      var cx = x.getPixelForValue(idx);
      ctx.save();
      var g = ctx.createLinearGradient(0, area.top, 0, area.bottom);
      g.addColorStop(0, 'rgba(61,255,180,0.20)');
      g.addColorStop(1, 'rgba(61,255,180,0.02)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - w / 2, area.top, w, area.bottom - area.top);
      ctx.fillStyle = '#3dffb4';
      ctx.font = '800 ' + vh(1.5) + 'px Sarabun';
      ctx.textAlign = 'center';
      ctx.fillText('▼ ตอนนี้', cx, area.top + vh(1.6));
      ctx.restore();
    },
    afterDatasetsDraw: function (chart) {
      var totals = chart.$tvTotals || [];
      var ctx = chart.ctx, x = chart.scales.x, y = chart.scales.y;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '800 ' + vh(1.8) + 'px Sarabun';
      totals.forEach(function (v, i) {
        if (!v) return;
        var py = y.getPixelForValue(v) - vh(0.8);
        ctx.fillStyle = i === chart.$tvCurIdx ? '#3dffb4' : '#e6f1ff';
        ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 6;
        ctx.fillText(v >= 10000 ? (v / 1000).toFixed(1) + 'k' : fmt(v), x.getPixelForValue(i), py);
      });
      ctx.restore();
    }
  };

  function renderChart(s) {
    var canvas = $('tvHourlyChart');
    if (!canvas || typeof Chart === 'undefined') return;
    var labels = HOUR_ORDER.map(function (h) { return pad(h) + ':00'; });
    var ctx = canvas.getContext('2d');

    var datasets = s.ids.map(function (id, i) {
      var color = MACHINE_COLORS[i % MACHINE_COLORS.length];
      var grad = ctx.createLinearGradient(0, 0, 0, canvas.clientHeight || 400);
      grad.addColorStop(0, color);
      grad.addColorStop(1, color + '99');
      return {
        type: 'bar', label: id, data: s.hourly[id].slice(), backgroundColor: grad, borderColor: color,
        borderWidth: 0, borderRadius: 4, borderSkipped: false, stack: 'out', yAxisID: 'y', order: 2,
        maxBarThickness: 80
      };
    });

    // Cumulative actual vs cumulative target on the right axis
    var cum = [], cumT = [], run = 0;
    for (var i = 0; i < 24; i++) {
      run += s.totals[i];
      cum.push(i <= s.curIdx ? run : null);
      cumT.push(s.planned > 0 ? Math.round(Math.min(s.planned, s.planned * (i + 1) / 24)) : null);
    }
    datasets.push({
      type: 'line', label: 'ยอดสะสม', data: cum, yAxisID: 'y2', order: 0,
      borderColor: '#5cd6ff', backgroundColor: 'rgba(92,214,255,0.10)', fill: true, tension: 0.35,
      borderWidth: Math.max(2, vh(0.45)), pointRadius: function (c) { return c.dataIndex === s.curIdx ? vh(0.9) : 0; },
      pointBackgroundColor: '#fff', pointBorderColor: '#5cd6ff', pointBorderWidth: 3
    });
    datasets.push({
      type: 'line', label: 'เป้าสะสม', data: cumT, yAxisID: 'y2', order: 1,
      borderColor: '#ffd56a', borderDash: [vh(1), vh(0.7)], borderWidth: Math.max(2, vh(0.3)), pointRadius: 0, fill: false, tension: 0
    });

    var legend = $('tvLegend');
    if (legend) {
      legend.innerHTML = '<span><i style="background:#5cd6ff"></i>ยอดสะสม</span><span><i style="background:#ffd56a"></i>เป้าสะสม</span>';
    }
    var stat = $('tvChartStat');
    if (stat) {
      var best = 0, bestIdx = -1, done = 0, sum = 0;
      s.totals.forEach(function (v, i) { if (v > best) { best = v; bestIdx = i; } if (i < s.curIdx && v > 0) { done++; sum += v; } });
      stat.innerHTML = (bestIdx >= 0 ? 'ชม.สูงสุด <b>' + fmt(best) + '</b> (' + labels[bestIdx] + ')' : '') +
        (done ? ' · เฉลี่ย/ชม. <b>' + fmt(sum / done) + '</b>' : '');
    }

    if (state.chart && state.chart.canvas !== canvas) { state.chart.destroy(); state.chart = null; }
    if (!state.chart) {
      var grid = 'rgba(120,180,255,0.10)', tick = '#a9c4ea';
      state.chart = new Chart(canvas, {
        data: { labels: labels, datasets: datasets },
        plugins: [tvChartPlugin],
        options: {
          responsive: true, maintainAspectRatio: false,
          animation: { duration: 1200, easing: 'easeOutQuart' },
          interaction: { mode: 'index', intersect: false },
          layout: { padding: { top: vh(2.6) } },
          plugins: {
            legend: { display: false }, tooltip: { enabled: false },
            zoom: false, datalabels: { display: false }
          },
          scales: {
            x: { stacked: true, grid: { display: false }, ticks: { color: tick, maxRotation: 0, autoSkip: false } },
            y: { stacked: true, beginAtZero: true, grid: { color: grid }, ticks: { color: tick, callback: function (v) { return fmt(v); } },
              title: { display: true, text: 'pcs / ชม.', color: tick } },
            y2: { position: 'right', beginAtZero: true, grid: { display: false }, ticks: { color: '#5cd6ff', callback: function (v) { return v >= 1000 ? Math.round(v / 1000) + 'k' : v; } },
              title: { display: true, text: 'สะสม', color: '#5cd6ff' } }
          }
        }
      });
      applyChartFonts(state.chart);
    } else {
      // Update in place so bars grow from their old height instead of redrawing from zero
      var chart = state.chart;
      var byLabel = {};
      chart.data.datasets.forEach(function (ds) { byLabel[ds.label] = ds; });
      chart.data.datasets = datasets.map(function (ds) {
        var old = byLabel[ds.label];
        if (!old) return ds;
        Object.keys(ds).forEach(function (k) { if (k !== 'data') old[k] = ds[k]; });
        old.data = ds.data;
        return old;
      });
    }
    state.chart.$tvCurIdx = s.curIdx;
    state.chart.$tvTotals = s.totals;
    state.chart.update();
  }

  function renderMachines(s) {
    var host = $('tvMachines');
    if (!host) return;
    var d = s.d;
    var openByMachine = {};
    ((d.maintenance && d.maintenance.unresolvedTickets) || []).forEach(function (t) {
      if (t && t.machineId) openByMachine[String(t.machineId)] = t;
    });
    var info = {};
    (state.machines || []).forEach(function (m) { if (m && m.machineId) info[String(m.machineId)] = m; });

    // Rebuild only when the machine set changes; otherwise update values so numbers animate.
    var sig = s.ids.join('|');
    if (host._tvSig !== sig) {
      host._tvSig = sig;
      host.innerHTML = s.ids.map(function (id, i) {
        var color = MACHINE_COLORS[i % MACHINE_COLORS.length];
        return '<div class="tv-panel tv-machine" data-mid="' + esc(id) + '">' +
          '<div class="tv-machine-head"><div style="min-width:0;">' +
            '<div class="tv-machine-id"><span style="color:' + color + '">●</span> ' + esc(id) + '</div>' +
            '<div class="tv-machine-prod" data-f="prod">-</div></div>' +
            '<div class="tv-machine-flag stop" data-f="flag">STOP</div></div>' +
          '<div class="tv-machine-out"><span data-f="out">0</span><small>pcs</small></div>' +
          '<div class="tv-machine-bar"><div data-f="bar"></div></div>' +
          '<div class="tv-machine-foot"><span>OEE <b data-f="oee">0%</b></span><span>ชม.นี้ <b data-f="hour">0</b></span><span>NG <b data-f="ng">0%</b></span></div>' +
        '</div>';
      }).join('');
    }
    Array.prototype.forEach.call(host.children, function (card) {
      var id = card.getAttribute('data-mid');
      var bm = (d.byMachine && d.byMachine[id]) || {};
      var h = s.hourly[id] || [];
      var actual = Number(bm.actual) || 0;
      var oee = Number(bm.oeeRate) || 0;
      var hourNow = h[s.curIdx] || 0;
      var runningNow = hourNow > 0 || (s.curIdx > 0 && (h[s.curIdx - 1] || 0) > 0);
      var ticket = openByMachine[id];
      var cls = 'tv-panel tv-machine ' + (!actual ? 'idle' : oee >= 85 ? 'ok' : oee >= 60 ? 'warn' : 'bad');
      if (ticket) cls += ' alarm';
      card.className = cls;
      var q = function (f) { return card.querySelector('[data-f="' + f + '"]'); };
      animateNumber(q('out'), actual);
      q('hour').textContent = fmt(hourNow);
      q('oee').textContent = (actual ? oee.toFixed(1) : '0') + '%';
      var pn = bm.partNg || {};
      q('ng').textContent = (pn.partsUsed > 0 ? Number(pn.rate).toFixed(2) : '0') + '%';
      q('bar').style.width = Math.min(100, oee) + '%';
      var m = info[id] || {};
      var prod = m.currentProduct || '';
      var pname = prod && (typeof productNamesByCode !== 'undefined') && productNamesByCode[prod];
      q('prod').textContent = prod ? (pname && pname !== prod ? prod + ' · ' + pname : prod) : 'ไม่ระบุรุ่น';
      var flag = q('flag');
      if (ticket) { flag.className = 'tv-machine-flag'; flag.innerHTML = '<i class="bi bi-wrench-adjustable"></i> ซ่อม'; }
      else if (runningNow) { flag.className = 'tv-machine-flag run'; flag.textContent = 'RUN'; }
      else { flag.className = 'tv-machine-flag stop'; flag.textContent = 'STOP'; }
    });
  }

  function renderTicker(s) {
    var el = $('tvTicker');
    if (!el) return;
    var d = s.d;
    var parts = [];
    // Latest output entries
    var rows = (typeof productionData !== 'undefined' && Array.isArray(productionData)) ? productionData.slice() : [];
    rows = rows.filter(function (r) { return r && r.Status !== 'cancelled' && Number(r.ActualQty) > 0; })
      .sort(function (a, b) { return String(b.Timestamp || '').localeCompare(String(a.Timestamp || '')); })
      .slice(0, 6);
    rows.forEach(function (r) {
      var t = (String(r.Timestamp || '').split(' ')[1] || '').slice(0, 5);
      parts.push('<span>🟢 <b>' + esc(r.MachineID) + '</b> ลงยอด <b>' + fmt(r.ActualQty) + '</b> pcs ' +
        esc(r.ProductCode || '') + (t ? ' · ' + t + ' น.' : '') + '</span>');
    });
    // Output by product
    var bp = d.byProduct || {};
    Object.keys(bp).sort(function (a, b) { return (bp[b].actual || 0) - (bp[a].actual || 0); }).forEach(function (code) {
      var name = (typeof productNamesByCode !== 'undefined' && productNamesByCode[code]) || '';
      parts.push('<span>📦 รุ่น <b>' + esc(code) + '</b>' + (name && name !== code ? ' (' + esc(name) + ')' : '') +
        ' ผลิตได้ <b>' + fmt(bp[code].actual) + '</b> pcs</span>');
    });
    // Open repair tickets
    ((d.maintenance && d.maintenance.unresolvedTickets) || []).slice(0, 6).forEach(function (t) {
      parts.push('<span>🔧 <b>' + esc(t.machineId) + '</b> ' + esc(t.description || 'แจ้งซ่อม') +
        ' · ' + (t.status === 'in-progress' ? 'กำลังซ่อม' : 'รอรับงาน') + '</span>');
    });
    if (!parts.length) parts.push('<span>ยังไม่มีการลงยอดในวันทำงานนี้</span>');
    var html = parts.join('');
    if (el._tvHtml !== html) {
      el._tvHtml = html;
      el.innerHTML = html;
      // Constant reading speed whatever the length (~ 9 vw per second)
      var secs = Math.max(30, Math.round((el.scrollWidth || 2000) / (window.innerWidth * 0.09)));
      el.style.animationDuration = secs + 's';
    }
  }

  global.TvMode = {
    enter: enter,
    exit: exit,
    refresh: function () { refresh(); },
    toggleFullscreen: toggleFullscreen,
    onData: onData,
    toggleRotate: toggleRotate,
    showBoard: function () { if (state.active) showBoard(); },
    nextSwitchAt: function () { return state.nextRefreshAt; },
    get rotating() { return rotateOn(); },
    get active() { return state.active; }
  };

  // pages/dashboard.html?tv=1 opens straight into TV mode (for the TV's bookmark / kiosk start page)
  if (/[?&]tv=1\b/.test(location.search)) {
    var start = function () { if (typeof Auth === 'undefined' || Auth.isLoggedIn()) enter({ auto: true }); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else setTimeout(start, 0);
  }
})(window);
