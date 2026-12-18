/**
 * Shift Battle — เปรียบเทียบกะ A/B & ประเมินพนักงาน (Admin only).
 *
 * Opens full screen from the "เทียบกะ A/B" button next to TV Mode on the Dashboard.
 * The backend (getShiftComparison) returns aggregates for the chosen range; every
 * score and grade is worked out here so the weights and grade cut-offs can be changed
 * on the page and take effect at once. Supervisor scores are saved per year to the
 * ShiftEvaluations sheet (saveShiftEvaluation). Settings live in localStorage.
 *
 * Keys: Esc = close.
 */
(function (global) {
  'use strict';

  var SETTINGS_KEY = 'sc_settings_v1';
  var TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  var TH_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสฯ', 'ศุกร์', 'เสาร์'];
  var COLOR_A = '#38bdf8', COLOR_A2 = '#6366f1', COLOR_B = '#fbbf24', COLOR_B2 = '#f43f5e';

  // ---------- team metrics: value from data, 0-100 score, default weight ----------
  // score(v) maps the raw value to 0-100 on a fixed scale so A and B are judged by the
  // same yardstick (not just "who is higher"); see the method tab for the scales.
  var GROUPS = [
    { id: 'prod', label: 'ผลผลิต', icon: 'bi-lightning-charge-fill' },
    { id: 'quality', label: 'คุณภาพ', icon: 'bi-patch-check-fill' },
    { id: 'disc', label: 'วินัย & ระบบงาน', icon: 'bi-clipboard2-check-fill' },
    { id: 'care', label: 'ดูแลเครื่องจักร', icon: 'bi-tools' }
  ];
  var TEAM_METRICS = [
    { id: 'pi', short: 'ผลผลิต (PI)', group: 'prod', label: 'Productivity Index', hint: 'ยอดผลิตต่อเครื่องต่อกะ เทียบค่าเฉลี่ยรุ่นเดียวกัน + กะเช้า/ดึกเดียวกัน + มี/ไม่มี OT เหมือนกัน (100 = เท่าค่าเฉลี่ย)', w: 35, unit: '', dec: 1, higher: true,
      value: function (d, s) { var a = d.shifts[s]; return a.cells ? a.piSum / a.cells : null; },
      score: function (v) { return clamp((v - 60) / 50 * 100); }, scale: 'PI 110 ขึ้นไป = 100 · PI 100 = 80 · PI 60 = 0' },
    { id: 'ngProc', short: 'NG การผลิต', group: 'quality', label: 'NG จากการผลิตของกะ', hint: 'ของเสียที่เครื่อง (ปีนเกลียว, ตกในเครื่อง ฯลฯ) + ชิ้นประกอบเสียที่คัดแยกเจอทีหลัง ต่อยอดผลิต — ไม่นับงานทดสอบ, งานเก่าใต้เครื่อง และ Lug/Screw เสียเดี่ยวจากวัตถุดิบ', w: 15, unit: '%', dec: 2, higher: false,
      value: function (d, s) { return ngProcRate(d.quality[s]); },
      score: function (v) { return clamp(100 - v * 10); }, scale: '0% = 100 · ทุก 1% หัก 10 คะแนน' },
    { id: 'ngAll', short: 'NG พาร์ท', group: 'quality', label: 'NG พาร์ท (รวมวัตถุดิบ)', hint: 'สูตรเดียวกับ % NG (พาร์ท) บน Dashboard: Lug + Screw ที่เสีย ÷ พาร์ทที่ใช้ทั้งหมด — น้ำหนักน้อยเพราะรวมของเสียจากวัตถุดิบ', w: 5, unit: '%', dec: 2, higher: false,
      value: function (d, s) { return partRate(d.quality[s]); },
      score: function (v) { return clamp(100 - v * 10); }, scale: '0% = 100 · ทุก 1% หัก 10 คะแนน' },
    { id: 'fgEscape', short: 'หลุดถึง FG', group: 'quality', label: 'NG หลุดถึง FG', hint: 'NG ที่คัดเจอในงาน FG (หลุดออกจากไลน์) ต่อยอดผลิต 100,000 ชิ้น', w: 5, unit: '/แสน', dec: 1, higher: false,
      value: function (d, s) { var fg = (d.sortingFound[s] || {}).FG; var qty = d.shifts[s].qty; return qty ? ((fg ? fg.defect : 0) / qty * 100000) : null; },
      score: function (v) { return clamp(100 - v * 2); }, scale: '0 = 100 · ทุก 1 ชิ้น/แสน หัก 2 คะแนน' },
    { id: 'dailyCheck', short: 'Daily Check', group: 'disc', label: 'Daily Check รายชั่วโมง', hint: 'จำนวนช่วงชั่วโมงที่ตรวจ ÷ (เครื่องที่เดิน × 12 ชม.)', w: 8, unit: '%', dec: 1, higher: true, cover: 'dailyCheck' },
    { id: 'ok1', short: 'OK 1st', group: 'disc', label: 'OK 1st Part', hint: 'เครื่อง×กะที่เดิน มีบันทึก OK ชิ้นแรกอย่างน้อย 1 ครั้ง', w: 6, unit: '%', dec: 1, higher: true, cover: 'ok1' },
    { id: 'machineChecks', short: 'ตรวจเครื่อง', group: 'disc', label: 'ตรวจเครื่องประจำกะ', hint: 'เครื่อง×กะที่เดิน มีบันทึกตรวจเครื่อง (Machine Check)', w: 4, unit: '%', dec: 1, higher: true, cover: 'machineChecks' },
    { id: 'fiveS', short: '5ส.', group: 'disc', label: '5ส. (เครื่อง + ปิดกะ)', hint: 'วันทำงานของกะที่มีบันทึก 5ส. หน้าเครื่องและ 5ส. ปิดกะ (เฉลี่ยสองอย่าง)', w: 6, unit: '%', dec: 1, higher: true,
      value: function (d, s) {
        var a = d.discipline[s].fiveS, b = d.discipline[s].fiveSEnd;
        var parts = [a, b].filter(function (x) { return x && x.expected > 0; });
        if (!parts.length) return null;
        return parts.reduce(function (t, x) { return t + Math.min(1, x.done / x.expected); }, 0) / parts.length * 100;
      }, score: function (v) { return clamp(v); } },
    { id: 'onTime', short: 'ลงยอดตรงเวลา', group: 'disc', label: 'ลงยอดรายชั่วโมงตรงเวลา', hint: 'สัดส่วนยอดที่ลงภายใน 60 นาทีหลังจบชั่วโมง และไม่ได้รวมหลายชั่วโมงไว้ในแถวเดียว', w: 6, unit: '%', dec: 1, higher: true, cover: 'onTime' },
    { id: 'breakdowns', short: 'เครื่องเสีย', group: 'care', label: 'เครื่องเสีย (ครั้ง/100 กะ-เครื่อง)', hint: 'ใบแจ้งซ่อมประเภท breakdown ต่อการเดินเครื่อง 100 กะ', w: 5, unit: '', dec: 1, higher: false,
      value: function (d, s) { var c = d.shifts[s].cells; return c ? d.care[s].tickets / c * 100 : null; },
      score: function (v) { return clamp(100 - v * 1.5); }, scale: '0 = 100 · ทุก 1 ครั้ง หัก 1.5 คะแนน' },
    { id: 'downtime', short: 'Downtime', group: 'care', label: 'Downtime (นาที/กะ-เครื่อง)', hint: 'เวลาเครื่องหยุดจากใบแจ้งซ่อม (ตัดที่ 240 นาที/ใบ ไม่ให้งานซ่อมใหญ่ครั้งเดียวบิดผล)', w: 5, unit: 'นาที', dec: 1, higher: false,
      value: function (d, s) { var c = d.shifts[s].cells; return c ? d.care[s].downtime / c : null; },
      score: function (v) { return clamp(100 - v * 1.5); }, scale: '0 = 100 · ทุก 1 นาที หัก 1.5 คะแนน' }
  ];
  TEAM_METRICS.forEach(function (m) {
    if (m.cover) {
      m.value = function (d, s) { var x = d.discipline[s][m.cover]; return x && x.expected > 0 ? Math.min(100, x.done / x.expected * 100) : null; };
      m.score = function (v) { return clamp(v); };
      m.scale = 'ตรงตาม % ที่ทำได้ (100% = 100 คะแนน)';
    }
    if (!m.scale) m.scale = 'ตรงตาม % ที่ทำได้';
  });

  // ---------- individual metrics ----------
  var INDIV_METRICS = [
    { id: 'presence', label: 'วันที่มีผลงานในระบบ', hint: 'วันที่มีบันทึกในระบบ ÷ วันทำงานของกะ นับตั้งแต่วันแรกถึงวันล่าสุดที่คนนั้นมีบันทึก (คนที่เพิ่งเข้าไม่เสียเปรียบ)', w: 10 },
    { id: 'entry', label: 'ลงยอดตรงเวลา', hint: 'เฉพาะคนที่ลงยอดผลิต ≥ 20 แถว: % ยอดที่ลงตรงเวลาและไม่รวมหลายชั่วโมง', w: 10 },
    { id: 'system', label: 'ระบบงาน (Check/OK1/5ส.)', hint: 'Daily Check + OK 1st + ตรวจเครื่อง + 5ส. ต่อวันทำงาน เทียบกับคนที่ทำได้ดีระดับต้น (P90) แบบรากที่สอง: ได้ครึ่งหนึ่งของคนเก่ง ≈ 71 คะแนน', w: 10 },
    { id: 'sorting', label: 'ผลงานคัดแยก', hint: 'ชิ้นที่คัดแยกต่อวัน เทียบกับคนที่ทำได้ดีระดับต้น (P90) แบบรากที่สอง', w: 10 },
    { id: 'supervisor', label: 'หัวหน้าประเมิน (5 หัวข้อ)', hint: 'ค่าเฉลี่ยคะแนน 1–5 ของ 5 หัวข้อ × 20', w: 25 }
  ];

  var DEFAULTS = {
    team: TEAM_METRICS.reduce(function (o, m) { o[m.id] = m.w; return o; }, {}),
    teamShare: 35,
    indiv: INDIV_METRICS.reduce(function (o, m) { o[m.id] = m.w; return o; }, {}),
    grades: { A: 85, B: 75, C: 65 },
    minDays: 10,
    include: {}
  };

  var state = {
    root: null, active: false, data: null, range: 'year', custom: null, tab: 'overview',
    charts: [], settings: null, loadSeq: 0, search: '', evalTarget: null, evalScores: null
  };

  // ---------- helpers ----------
  function $(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { lo = lo == null ? 0 : lo; hi = hi == null ? 100 : hi; return Math.max(lo, Math.min(hi, v)); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function fmt(n, dec) { if (n == null || isNaN(n)) return '–'; return Number(n).toLocaleString('en-US', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 }); }
  function pct(n, d, dec) { return d > 0 ? fmt(n / d * 100, dec == null ? 1 : dec) + '%' : '–'; }
  function bkkToday() { return new Date(Date.now() + 7 * 3600 * 1000 - 8 * 3600 * 1000).toISOString().slice(0, 10); } // work day starts 08:00
  function addDays(dateKey, n) { var d = new Date(dateKey + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function addMonths(dateKey, n) { var d = new Date(dateKey + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); }
  function thDate(k) { if (!k) return '-'; var p = k.split('-'); return Number(p[2]) + ' ' + TH_MONTHS[Number(p[1]) - 1] + ' ' + (Number(p[0]) + 543); }
  function thMonth(k) { var p = k.split('-'); return TH_MONTHS[Number(p[1]) - 1] + ' ' + String(Number(p[0]) + 543).slice(2); }
  function avgPi(a) { return a && a.cells ? a.piSum / a.cells : null; }
  function ngProcRate(q) { var base = q.good + q.processNg; return base ? q.processNg / base * 100 : null; }
  function partRate(q) { var bad = q.lugNg + q.screwNg; var base = bad + 2 * q.good; return base ? bad / base * 100 : null; }
  function fmtBig(n) { return Math.abs(n) >= 1e6 ? fmt(n / 1e6, 2) + 'M' : fmt(n); }

  function loadSettings() {
    var s;
    try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); } catch (e) { s = null; }
    s = s || {};
    var out = JSON.parse(JSON.stringify(DEFAULTS));
    ['teamShare', 'minDays'].forEach(function (k) { if (typeof s[k] === 'number') out[k] = s[k]; });
    ['team', 'indiv', 'grades', 'include'].forEach(function (k) { if (s[k] && typeof s[k] === 'object') Object.assign(out[k], s[k]); });
    return out;
  }
  function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch (e) {} }

  function rangeBounds() {
    var today = bkkToday();
    switch (state.range) {
      case 'year': return { from: today.slice(0, 4) + '-01-01', to: today };
      case '6m': return { from: addDays(addMonths(today, -6), 1), to: today };
      case '3m': return { from: addDays(addMonths(today, -3), 1), to: today };
      case 'month': return { from: today.slice(0, 8) + '01', to: today };
      default: return state.custom || { from: today.slice(0, 4) + '-01-01', to: today };
    }
  }

  function destroyCharts() { state.charts.forEach(function (c) { try { c.destroy(); } catch (e) {} }); state.charts = []; }
  function chart(id, config) {
    var el = $(id);
    if (!el || !global.Chart) return null;
    config.options = config.options || {};
    var o = config.options;
    o.responsive = true; o.maintainAspectRatio = false;
    o.animation = { duration: 900, easing: 'easeOutQuart' };
    o.plugins = Object.assign({ datalabels: { display: false }, zoom: { zoom: { wheel: { enabled: false }, pinch: { enabled: false } }, pan: { enabled: false } },
      legend: { labels: { color: '#cfe0ff', font: { family: 'Sarabun', size: 13, weight: '700' }, usePointStyle: true } },
      tooltip: { backgroundColor: 'rgba(8,16,32,.95)', borderColor: 'rgba(120,180,255,.3)', borderWidth: 1, titleFont: { family: 'Sarabun', weight: '800' }, bodyFont: { family: 'Sarabun' }, padding: 10 } }, o.plugins || {});
    if (config.type !== 'radar' && config.type !== 'doughnut') {
      o.scales = o.scales || {};
      ['x', 'y', 'y2'].forEach(function (ax) {
        if (ax === 'y2' && !o.scales.y2) return;
        var sc = o.scales[ax] = o.scales[ax] || {};
        sc.ticks = Object.assign({ color: '#8fb4e8', font: { family: 'Sarabun', size: 12, weight: '600' } }, sc.ticks || {});
        sc.grid = Object.assign({ color: 'rgba(120,180,255,.08)' }, sc.grid || {});
        if (sc.title) sc.title = Object.assign({ color: '#8fb4e8', font: { family: 'Sarabun', weight: '700' } }, sc.title);
      });
    }
    var c = new Chart(el.getContext('2d'), config);
    state.charts.push(c);
    return c;
  }
  function grad(ctxEl, c1, c2) {
    var el = $(ctxEl); if (!el) return c1;
    var g = el.getContext('2d').createLinearGradient(0, 0, 0, el.clientHeight || 300);
    g.addColorStop(0, c1); g.addColorStop(1, c2); return g;
  }

  // ---------- scoring ----------
  function teamResults(d) {
    var w = state.settings.team;
    var rows = TEAM_METRICS.map(function (m) {
      var r = { m: m, weight: Number(w[m.id]) || 0 };
      ['A', 'B'].forEach(function (s) {
        var v = m.value(d, s);
        r[s] = { value: v, score: v == null ? null : m.score(v) };
      });
      r.na = r.A.value == null || r.B.value == null;
      if (!r.na) {
        var diff = r.A.score - r.B.score;
        r.winner = Math.abs(diff) < 0.05 ? '' : (diff > 0 ? 'A' : 'B');
      }
      return r;
    });
    var out = { rows: rows, total: {}, groups: {}, coverage: 0 };
    var wAll = rows.reduce(function (t, r) { return t + r.weight; }, 0);
    var wUsed = rows.reduce(function (t, r) { return t + (r.na ? 0 : r.weight); }, 0);
    out.coverage = wAll ? wUsed / wAll * 100 : 0;
    ['A', 'B'].forEach(function (s) {
      var sum = 0, ws = 0;
      rows.forEach(function (r) { if (!r.na && r.weight > 0) { sum += r[s].score * r.weight; ws += r.weight; } });
      out.total[s] = ws ? sum / ws : null;
      GROUPS.forEach(function (g) {
        var gs = 0, gw = 0;
        rows.forEach(function (r) { if (r.m.group === g.id && !r.na && r.weight > 0) { gs += r[s].score * r.weight; gw += r.weight; } });
        out.groups[g.id] = out.groups[g.id] || { weight: 0 };
        out.groups[g.id][s] = gw ? gs / gw : null;
        out.groups[g.id].weight = gw;
      });
    });
    return out;
  }

  function p90(values) {
    var v = values.filter(function (x) { return x > 0; }).sort(function (a, b) { return a - b; });
    if (!v.length) return 0;
    return v[Math.min(v.length - 1, Math.floor(v.length * 0.9))];
  }

  function defaultIncluded(p) {
    var role = String(p.role || '').toLowerCase();
    if (role === 'admin' || role === 'viewer') return false;
    if (/qc/i.test(p.name + ' ' + p.role)) return false;
    if (!p.shift) return false;
    return p.activeDays >= state.settings.minDays;
  }
  function yearKey() { return String(state.data ? state.data.evaluations.year : ''); }
  function isIncluded(p) {
    var inc = (state.settings.include[yearKey()] || {})[p.key];
    return typeof inc === 'boolean' ? inc : defaultIncluded(p);
  }

  function peopleResults(d, team) {
    var st = state.settings;
    var evalRows = d.evaluations.rows || {};
    var sysRates = d.people.map(function (p) { return p.activeDays ? (p.dailyChecks + p.ok1 + p.machineChecks + p.fiveS + p.fiveSEnd) / p.activeDays : 0; });
    var sortRates = d.people.map(function (p) { return p.sortDays ? p.sortGood / p.sortDays : 0; });
    var sysTop = p90(sysRates), sortTop = p90(sortRates);
    var gA = st.grades;
    return d.people.map(function (p, i) {
      var ev = evalRows[p.id || p.key] || null;
      var rated = ev ? ev.scores.filter(function (x) { return x >= 1; }) : [];
      var workDays = p.spanWorkDays || (p.shift ? d.workDays[p.shift] : 0);
      var m = {
        presence: workDays ? clamp(p.activeDays / workDays * 100) : null,
        entry: p.prodRows >= 20 && p.timedQty > 0 ? clamp(p.onTimeQty / p.timedQty * 100) : null,
        system: sysRates[i] > 0 && sysTop > 0 ? clamp(Math.sqrt(sysRates[i] / sysTop) * 100) : null,
        sorting: sortRates[i] > 0 && sortTop > 0 ? clamp(Math.sqrt(sortRates[i] / sortTop) * 100) : null,
        supervisor: rated.length ? rated.reduce(function (t, x) { return t + x; }, 0) / rated.length * 20 : null
      };
      var teamScore = p.shift && team.total[p.shift] != null ? team.total[p.shift] : null;
      var parts = [{ score: teamScore, w: st.teamShare }].concat(INDIV_METRICS.map(function (x) { return { score: m[x.id], w: Number(st.indiv[x.id]) || 0 }; }));
      var wAll = parts.reduce(function (t, x) { return t + x.w; }, 0);
      var wUsed = 0, sum = 0;
      parts.forEach(function (x) { if (x.score != null && x.w > 0) { sum += x.score * x.w; wUsed += x.w; } });
      var total = wUsed ? sum / wUsed : null;
      var grade = total == null ? '-' : total >= gA.A ? 'A' : total >= gA.B ? 'B' : total >= gA.C ? 'C' : 'D';
      return { p: p, m: m, team: teamScore, total: total, grade: grade, completeness: wAll ? wUsed / wAll * 100 : 0, ev: ev, included: isIncluded(p) };
    });
  }

  // ---------- shell ----------
  function build() {
    var root = document.createElement('div');
    root.id = 'scRoot';
    root.className = 'sc-root notranslate';
    root.innerHTML =
      '<div class="sc-bg"></div>' +
      '<header class="sc-header">' +
        '<div class="sc-brand"><div class="sc-logo"><i class="bi bi-people-fill"></i></div>' +
          '<div><div class="sc-title"><span>Shift Battle</span> · เปรียบเทียบกะ A/B</div>' +
          '<div class="sc-sub" id="scSub">ประเมินทีมและตัดเกรดพนักงานประจำปี</div></div></div>' +
        '<div class="sc-spacer"></div>' +
        '<div class="sc-chips" id="scChips">' +
          '<button class="sc-chip" data-r="year">ปีนี้</button>' +
          '<button class="sc-chip" data-r="6m">6 เดือน</button>' +
          '<button class="sc-chip" data-r="3m">3 เดือน</button>' +
          '<button class="sc-chip" data-r="month">เดือนนี้</button>' +
          '<input type="date" class="sc-date" id="scFrom"><input type="date" class="sc-date" id="scTo">' +
          '<button class="sc-chip" data-r="custom" title="ใช้ช่วงวันที่ที่เลือก"><i class="bi bi-search"></i></button>' +
        '</div>' +
        '<div class="sc-tv-only sc-tv-chip" id="scTvChip"><i class="bi bi-tv"></i> กลับหน้ายอดใน <b id="scTvLeft">5:00</b></div>' +
        '<button class="sc-btn sc-tv-only warm" onclick="TvMode.toggleRotate()" title="หยุดสลับหน้า กลับไปค้างที่หน้ายอด (ปุ่ม S)"><i class="bi bi-pause-circle-fill"></i> ปิดการสลับ</button>' +
        '<button class="sc-btn sc-tv-only" onclick="TvMode.showBoard()"><i class="bi bi-skip-forward-fill"></i> หน้ายอด</button>' +
        '<button class="sc-btn sc-tv-only" onclick="TvMode.exit()"><i class="bi bi-x-lg"></i> ออก</button>' +
        '<button class="sc-btn sc-full-only" onclick="ShiftCompare.reload()" title="โหลดข้อมูลใหม่"><i class="bi bi-arrow-clockwise"></i></button>' +
        '<button class="sc-btn ghost-close sc-full-only" onclick="ShiftCompare.close()" title="ปิด (Esc)"><i class="bi bi-x-lg"></i> ปิด</button>' +
      '</header>' +
      '<nav class="sc-tabs" id="scTabs">' +
        tabBtn('overview', 'bi-trophy-fill', 'ภาพรวม') + tabBtn('trend', 'bi-graph-up-arrow', 'แนวโน้มรายเดือน') +
        tabBtn('drill', 'bi-diagram-3-fill', 'รุ่น · เครื่อง · เวลา') + tabBtn('quality', 'bi-patch-check-fill', 'คุณภาพ') +
        tabBtn('disc', 'bi-clipboard2-check-fill', 'วินัย & ระบบงาน') + tabBtn('people', 'bi-person-badge-fill', 'รายบุคคล & ตัดเกรด') +
        tabBtn('method', 'bi-info-circle-fill', 'วิธีคิดคะแนน') +
      '</nav>' +
      '<main class="sc-main" id="scMain"></main>' +
      '<div class="sc-modal" id="scModal"></div>';
    document.body.appendChild(root);
    root.querySelectorAll('.sc-chip').forEach(function (b) {
      b.addEventListener('click', function () {
        var r = b.getAttribute('data-r');
        if (r === 'custom') {
          var f = $('scFrom').value, t = $('scTo').value;
          if (!f || !t || f > t) { toast('เลือกวันเริ่มและวันสิ้นสุดให้ถูกต้องก่อน'); return; }
          state.custom = { from: f, to: t };
        }
        state.range = r;
        load();
      });
    });
    root.querySelectorAll('.sc-tab').forEach(function (b) {
      b.addEventListener('click', function () { state.tab = b.getAttribute('data-t'); render(); });
    });
    document.addEventListener('keydown', function (e) {
      if (!state.active) return;
      if (state.tv) return; // TV Mode's own keys (Esc / F / S) handle the TV
      if (e.key === 'Escape') { if ($('scModal').classList.contains('on')) closeModal(); else close(); }
    });
    state.root = root;
  }
  function tabBtn(id, icon, label) { return '<button class="sc-tab" data-t="' + id + '"><i class="bi ' + icon + '"></i> ' + label + '</button>'; }

  function toast(msg) {
    if (typeof UI !== 'undefined' && UI.showToast) { UI.showToast(msg, 'warning'); return; }
    if (global.showToast) { global.showToast(msg); return; }
    console.warn(msg);
  }

  function open() {
    if (typeof Auth === 'undefined' || !Auth.getUser() || Auth.getUser().role !== 'admin') { toast('หน้านี้สำหรับ Admin เท่านั้น'); return; }
    if (!state.root) build();
    state.settings = loadSettings();
    state.active = true;
    state.root.classList.add('sc-on');
    document.body.classList.add('sc-active');
    state.tv = false;
    state.root.classList.remove('sc-tv');
    if (!state.data || state.data.teamOnly) load(); else render();
  }

  // TV Mode rotation: team overview only (no per-person data), range = this year,
  // re-read at most every 20 minutes. TvMode decides when to show and hide it.
  function showTv() {
    if (!state.root) build();
    state.settings = loadSettings();
    state.tv = true; state.active = true; state.tab = 'overview'; state.range = 'year';
    state.root.classList.add('sc-on', 'sc-tv');
    clearInterval(state.tvTimer);
    state.tvTimer = setInterval(tvTick, 1000); tvTick();
    var stale = !state.loadedAt || Date.now() - state.loadedAt > 20 * 60 * 1000;
    var d = state.data, rb = rangeBounds();
    if (stale || !d || d.range.from !== rb.from) load(); else render();
  }
  function hideTv() {
    clearInterval(state.tvTimer);
    state.tv = false;
    if (state.root) state.root.classList.remove('sc-tv');
    close();
  }
  function tvTick() {
    var el = $('scTvLeft');
    if (!el || !global.TvMode) return;
    var left = Math.max(0, Math.ceil((TvMode.nextSwitchAt() - Date.now()) / 1000));
    el.textContent = Math.floor(left / 60) + ':' + ('0' + (left % 60)).slice(-2);
  }
  function close() {
    state.active = false;
    destroyCharts();
    if (state.root) state.root.classList.remove('sc-on');
    document.body.classList.remove('sc-active');
  }

  function syncChips() {
    state.root.querySelectorAll('.sc-chip').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-r') === state.range); });
    state.root.querySelectorAll('.sc-tab').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-t') === state.tab); });
    var rb = rangeBounds();
    if (!$('scFrom').value || state.range !== 'custom') { $('scFrom').value = rb.from; $('scTo').value = rb.to; }
  }

  async function load(fresh) {
    var seq = ++state.loadSeq;
    syncChips();
    destroyCharts();
    $('scMain').innerHTML = '<div class="sc-loading"><div><div class="sc-spin"></div>กำลังรวบรวมข้อมูลกะ A และกะ B ...<br><small>ช่วงยาวอาจใช้เวลาสักครู่</small></div></div>';
    try {
      var params = { dateRange: JSON.stringify(rangeBounds()) };
      if (fresh === true) params.fresh = '1';
      var res = await API.get('getShiftComparison', params, { timeoutMs: API.LONG_READ_TIMEOUT_MS, retries: 1 });
      if (seq !== state.loadSeq) return;
      if (!res || res.success === false) throw new Error((res && res.message) || 'โหลดข้อมูลไม่สำเร็จ');
      state.data = res;
      state.loadedAt = Date.now();
      render();
    } catch (err) {
      if (seq !== state.loadSeq) return;
      $('scMain').innerHTML = '<div class="sc-loading"><div><i class="bi bi-exclamation-triangle" style="font-size:42px;color:#f43f5e"></i><br>' + esc(err.message || err) +
        '<br><br><button class="sc-btn primary" onclick="ShiftCompare.reload()">ลองใหม่</button></div></div>';
    }
  }

  function render() {
    if (!state.active || !state.data) return;
    syncChips();
    destroyCharts();
    var d = state.data;
    $('scSub').textContent = thDate(d.range.from) + ' – ' + thDate(d.range.to) + ' · ข้อมูลผลิต ' + fmt(d.shifts.A.cells + d.shifts.B.cells) + ' กะ-เครื่อง';
    var team = teamResults(d);
    var html = '';
    switch (state.tab) {
      case 'trend': html = viewTrend(d); break;
      case 'drill': html = viewDrill(d); break;
      case 'quality': html = viewQuality(d); break;
      case 'disc': html = viewDisc(d, team); break;
      case 'people': html = viewPeople(d, team); break;
      case 'method': html = viewMethod(d, team); break;
      default: html = viewOverview(d, team);
    }
    $('scMain').innerHTML = '<div class="sc-wrap sc-fade">' + html + '</div>';
    var after = { overview: afterOverview, trend: afterTrend, drill: afterDrill, quality: afterQuality, disc: afterDisc, people: afterPeople, method: afterMethod }[state.tab];
    if (after) after(d, team);
  }

  // ---------- views ----------
  function ring(id, score, color1, color2) {
    var C = 2 * Math.PI * 80;
    return '<div class="sc-ring"><svg viewBox="0 0 180 180"><defs><linearGradient id="' + id + 'g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + color1 + '"/><stop offset="1" stop-color="' + color2 + '"/></linearGradient></defs>' +
      '<circle class="bg" cx="90" cy="90" r="80"/><circle class="fg" id="' + id + '" cx="90" cy="90" r="80" stroke="url(#' + id + 'g)" style="color:' + color1 + '" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + C.toFixed(1) + '" data-target="' + (C * (1 - clamp(score || 0) / 100)).toFixed(1) + '"/></svg>' +
      '<div class="sc-ring-val"><div><b data-count="' + (score || 0).toFixed(1) + '">0</b><small>คะแนนทีม</small></div></div></div>';
  }

  function insights(d, team) {
    var out = [];
    var A = team.total.A, B = team.total.B;
    if (A != null && B != null) {
      var w = A >= B ? 'A' : 'B', l = w === 'A' ? 'B' : 'A';
      out.push({ c: w.toLowerCase(), ic: 'bi-trophy-fill', t: 'กะ <b class="' + w.toLowerCase() + '">' + w + '</b> นำด้วยคะแนนรวม <b>' + fmt(team.total[w], 1) + '</b> ต่อ ' + fmt(team.total[l], 1) + ' (ห่าง ' + fmt(Math.abs(A - B), 1) + ' คะแนน)' });
    }
    var piA = avgPi(d.shifts.A), piB = avgPi(d.shifts.B);
    if (piA != null && piB != null) {
      var hi = piA >= piB ? 'A' : 'B';
      out.push({ c: hi.toLowerCase(), ic: 'bi-lightning-charge-fill', t: 'ผลผลิตเทียบรุ่นและกะเดียวกัน กะ <b class="a">A</b> = ' + fmt(piA, 1) + ' · กะ <b class="b">B</b> = ' + fmt(piB, 1) +
        ' → กะ ' + hi + ' ผลิตได้มากกว่าเฉลี่ย ' + fmt(Math.abs(piA - piB), 1) + ' จุด (ยอดรวม A ' + fmt(d.shifts.A.qty) + ' · B ' + fmt(d.shifts.B.qty) + ' ชิ้น)' });
    }
    // biggest advantages per side
    ['A', 'B'].forEach(function (s) {
      var o = s === 'A' ? 'B' : 'A';
      var best = team.rows.filter(function (r) { return !r.na && r.weight > 0 && r.m.id !== 'pi'; })
        .map(function (r) { return { r: r, gap: r[s].score - r[o].score }; })
        .filter(function (x) { return x.gap > 2; }).sort(function (a, b) { return b.gap - a.gap; }).slice(0, 2);
      if (best.length) {
        out.push({ c: s.toLowerCase(), ic: 'bi-star-fill', t: 'กะ <b class="' + s.toLowerCase() + '">' + s + '</b> เด่นเรื่อง ' + best.map(function (x) {
          return '<b>' + esc(x.r.m.label) + '</b> (' + fmt(x.r[s].value, x.r.m.dec) + x.r.m.unit + ' vs ' + fmt(x.r[o].value, x.r.m.dec) + x.r.m.unit + ')';
        }).join(' และ ') });
      }
    });
    var lumpA = d.discipline.A.onTime.lumpRows, lumpB = d.discipline.B.onTime.lumpRows;
    if (lumpA + lumpB > 0) {
      out.push({ c: 'n', ic: 'bi-shield-check', t: 'พบการลงยอดรวมหลายชั่วโมงในแถวเดียว: กะ A ' + fmt(lumpA) + ' แถว · กะ B ' + fmt(lumpB) + ' แถว ระบบจึงเทียบผลผลิตที่ระดับ <b>เครื่อง × กะ × วัน</b> แทนรายชั่วโมง เพื่อไม่ให้ใครเสียเปรียบ' });
    }
    var late = Object.keys(d.dataStart).filter(function (k) { return k !== 'production' && d.dataStart[k] && d.dataStart[k] > d.range.from; });
    if (late.length) {
      var names = { dailyCheck: 'Daily Check', ok1: 'OK 1st Part', machineChecks: 'ตรวจเครื่อง', fiveS: '5ส.', fiveSEnd: '5ส. ปิดกะ' };
      out.push({ c: 'n', ic: 'bi-calendar-event', t: 'บางหัวข้อเพิ่งเริ่มเก็บข้อมูล: ' + late.map(function (k) { return (names[k] || k) + ' (ตั้งแต่ ' + thDate(d.dataStart[k]) + ')'; }).join(', ') + ' — ระบบเทียบเฉพาะช่วงที่มีข้อมูล' });
    }
    return out;
  }

  function viewOverview(d, team) {
    var A = team.total.A, B = team.total.B;
    var win = A != null && B != null ? (Math.abs(A - B) < 0.05 ? '' : (A > B ? 'A' : 'B')) : '';
    function teamBlock(s) {
      var sh = d.shifts[s];
      return '<div class="sc-team ' + s.toLowerCase() + '">' + ring('scRing' + s, team.total[s], s === 'A' ? COLOR_A : COLOR_B, s === 'A' ? COLOR_A2 : COLOR_B2) +
        '<div><div class="sc-team-name">TEAM</div><div class="sc-team-big">' + s + '</div>' +
        '<div class="sc-team-meta">' + fmt(sh.qty) + ' ชิ้น · ' + fmt(d.workDays[s]) + ' วันทำงาน<br>PI ' + fmt(avgPi(sh), 1) + ' · NG การผลิต ' + fmt(ngProcRate(d.quality[s]), 2) + '%</div>' +
        (win === s ? '<div class="sc-crown"><i class="bi bi-trophy-fill"></i> ผู้นำ</div>' : '') + '</div></div>';
    }
    var duel = GROUPS.map(function (g) {
      var gr = team.groups[g.id];
      var a = gr.A, b = gr.B;
      return '<div class="sc-duel-row"><div class="val a">' + (a == null ? '<span class="sc-na">N/A</span>' : fmt(a, 1)) + '</div>' +
        '<div class="sc-bar a"><i style="width:0" data-w="' + clamp(a || 0) + '"></i></div>' +
        '<div class="lbl"><i class="bi ' + g.icon + '"></i> ' + g.label + '<small>น้ำหนัก ' + fmt(gr.weight) + '</small></div>' +
        '<div class="sc-bar b"><i style="width:0" data-w="' + clamp(b || 0) + '"></i></div>' +
        '<div class="val b">' + (b == null ? '<span class="sc-na">N/A</span>' : fmt(b, 1)) + '</div></div>';
    }).join('');
    var ins = insights(d, team).map(function (x) { return '<div class="sc-insight ' + x.c + '"><div class="ic"><i class="bi ' + x.ic + '"></i></div><div>' + x.t + '</div></div>'; }).join('');

    var kpis = [
      { t: 'ยอดผลิต (ชิ้น)', a: d.shifts.A.qty, b: d.shifts.B.qty, dec: 0, big: true },
      { t: 'Productivity Index', a: avgPi(d.shifts.A), b: avgPi(d.shifts.B), dec: 1 },
      { t: 'เฉลี่ย/กะ-เครื่อง', a: d.shifts.A.cells ? d.shifts.A.qty / d.shifts.A.cells : 0, b: d.shifts.B.cells ? d.shifts.B.qty / d.shifts.B.cells : 0, dec: 0 },
      { t: 'NG จากการผลิต %', a: ngProcRate(d.quality.A), b: ngProcRate(d.quality.B), dec: 2, low: true },
      { t: 'กะ-เครื่องที่เดิน', a: d.shifts.A.cells, b: d.shifts.B.cells, dec: 0 },
      { t: 'ใบแจ้งซ่อม (breakdown)', a: d.care.A.tickets, b: d.care.B.tickets, dec: 0, low: true }
    ].map(function (k) {
      var tot = (k.a || 0) + (k.b || 0);
      var better = k.a === k.b ? '' : ((k.a > k.b) !== !!k.low ? 'A' : 'B');
      return '<div class="sc-kpi"><div class="t">' + k.t + (better ? '<span class="sc-tag ' + better.toLowerCase() + '">🏆 ' + better + '</span>' : '') + '</div>' +
        '<div class="v"><span class="a">' + (k.big ? fmtBig(k.a) : fmt(k.a, k.dec)) + '</span><em>A · B</em><span class="b">' + (k.big ? fmtBig(k.b) : fmt(k.b, k.dec)) + '</span></div>' +
        '<div class="mini"><i style="width:' + (tot ? k.a / tot * 100 : 50) + '%"></i><i style="flex:1"></i></div></div>';
    }).join('');

    return '<section class="sc-panel sc-arena">' + teamBlock('A') +
      '<div class="sc-vs"><div class="sc-vs-badge">VS</div><div class="sc-vs-gap">' + (win ? 'ห่างกัน<br><b>' + fmt(Math.abs(A - B), 1) + '</b> คะแนน' : 'เสมอกัน') + '</div>' +
      '<div class="sc-vs-gap" style="font-size:12px">ข้อมูลครบ ' + fmt(team.coverage, 0) + '% ของน้ำหนัก</div></div>' + teamBlock('B') + '</section>' +
      '<section class="sc-grid2"><div class="sc-panel"><h3 class="sc-h"><i class="bi bi-bar-chart-steps"></i> คะแนนแยกหมวด</h3><div class="sc-duel">' + duel + '</div>' + winCount(team) + '</div>' +
      '<div class="sc-panel"><h3 class="sc-h"><i class="bi bi-radar"></i> เรดาร์ความสามารถ</h3><div class="sc-chart"><canvas id="scRadar"></canvas></div></div></section>' +
      '<section class="sc-panel sc-ins-panel"><h3 class="sc-h"><i class="bi bi-chat-quote-fill"></i> สรุปประเด็น</h3><div class="sc-insights">' + ins + '</div></section>' +
      '<section class="sc-kpis">' + kpis + '</section>' +
      '<section class="sc-panel sc-full-only"><h3 class="sc-h"><i class="bi bi-table"></i> เทียบทุกตัวชี้วัด <small>🏆 = ดีกว่า · คะแนน 0–100 ใช้เกณฑ์เดียวกันทั้งสองกะ</small></h3>' + metricTable(team) + '</section>';
  }

  function winCount(team) {
    var w = { A: [], B: [] };
    team.rows.forEach(function (r) { if (!r.na && r.weight > 0 && r.winner) w[r.winner].push(r.m.short || r.m.label); });
    function side(s) {
      return '<div class="sc-wins ' + s.toLowerCase() + '"><div class="n">' + w[s].length + '</div><div><b>ตัวชี้วัดที่กะ ' + s + ' ชนะ</b><div class="sc-note">' + (w[s].map(esc).join(' · ') || '–') + '</div></div></div>';
    }
    return '<div class="sc-wins-wrap">' + side('A') + side('B') + '</div>';
  }

  function metricTable(team) {
    var rows = '';
    GROUPS.forEach(function (g) {
      rows += '<tr class="grp"><td colspan="6"><i class="bi ' + g.icon + '"></i> ' + g.label + '</td></tr>';
      team.rows.filter(function (r) { return r.m.group === g.id; }).forEach(function (r) {
        function cell(s) {
          if (r[s].value == null) return '<td class="num"><span class="sc-na">N/A</span></td><td class="num"></td>';
          var cls = r.winner === s ? ' win-' + s.toLowerCase() : '';
          return '<td class="num' + cls + '">' + (r.winner === s ? '<span class="sc-trophy">🏆</span> ' : '') + fmt(r[s].value, r.m.dec) + (r.m.unit && r.m.unit !== '%' ? ' <small>' + r.m.unit + '</small>' : r.m.unit) + '</td>' +
            '<td class="num' + cls + '">' + fmt(r[s].score, 1) + '</td>';
        }
        rows += '<tr><td><b>' + esc(r.m.label) + '</b><div class="sc-note">' + esc(r.m.hint) + '</div></td><td class="num">' + fmt(r.weight) + '</td>' + cell('A') + cell('B') + '</tr>';
      });
    });
    return '<div class="sc-table-wrap"><table class="sc-table"><thead><tr><th>ตัวชี้วัด</th><th class="num">น้ำหนัก</th><th class="num">กะ A</th><th class="num">คะแนน A</th><th class="num">กะ B</th><th class="num">คะแนน B</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function animateOverview() {
    ['A', 'B'].forEach(function (s) {
      var el = $('scRing' + s);
      if (el) requestAnimationFrame(function () { el.style.strokeDashoffset = el.getAttribute('data-target'); });
    });
    state.root.querySelectorAll('[data-w]').forEach(function (el) { requestAnimationFrame(function () { el.style.width = el.getAttribute('data-w') + '%'; }); });
    state.root.querySelectorAll('[data-count]').forEach(function (el) {
      var to = Number(el.getAttribute('data-count')), t0 = performance.now();
      (function step(t) { var p = Math.min(1, (t - t0) / 1300); el.textContent = (to * (1 - Math.pow(1 - p, 3))).toFixed(1); if (p < 1) requestAnimationFrame(step); })(t0);
    });
  }

  function afterOverview(d, team) {
    setTimeout(animateOverview, 30);
    var rr = team.rows.filter(function (r) { return !r.na && r.weight > 0; });
    var labels = rr.map(function (r) { return r.m.short || r.m.label; });
    chart('scRadar', {
      type: 'radar',
      data: { labels: labels, datasets: [
        { label: 'กะ A', data: rr.map(function (r) { return r.A.score; }), borderColor: COLOR_A, backgroundColor: 'rgba(56,189,248,.22)', pointBackgroundColor: COLOR_A, borderWidth: 3 },
        { label: 'กะ B', data: rr.map(function (r) { return r.B.score; }), borderColor: COLOR_B, backgroundColor: 'rgba(251,191,36,.18)', pointBackgroundColor: COLOR_B, borderWidth: 3 }
      ] },
      options: { scales: { r: { min: 0, max: 100, ticks: { display: false, stepSize: 20 }, grid: { color: 'rgba(120,180,255,.14)' }, angleLines: { color: 'rgba(120,180,255,.14)' }, pointLabels: { color: '#e6f1ff', font: { family: 'Sarabun', size: 13, weight: '700' } } } } }
    });
  }

  function viewTrend() {
    return '<section class="sc-panel"><h3 class="sc-h"><i class="bi bi-graph-up-arrow"></i> Productivity Index รายเดือน <small>100 = เท่าค่าเฉลี่ยของรุ่น/กะเช้า-ดึก/OT เดียวกัน</small></h3><div class="sc-chart tall"><canvas id="scTrendPi"></canvas></div></section>' +
      '<section class="sc-grid2"><div class="sc-panel"><h3 class="sc-h"><i class="bi bi-boxes"></i> ยอดผลิตรายเดือน</h3><div class="sc-chart"><canvas id="scTrendQty"></canvas></div></div>' +
      '<div class="sc-panel"><h3 class="sc-h"><i class="bi bi-bug-fill"></i> NG % รายเดือน <small>เส้นทึบ = NG จากการผลิตของกะ · เส้นประ = NG พาร์ท (รวมวัตถุดิบ)</small></h3><div class="sc-chart"><canvas id="scTrendNg"></canvas></div></div></section>';
  }
  function afterTrend(d) {
    var labels = d.monthly.map(function (m) { return thMonth(m.key); });
    chart('scTrendPi', {
      type: 'line',
      data: { labels: labels, datasets: [
        { label: 'กะ A', data: d.monthly.map(function (m) { return avgPi(m.A); }), borderColor: COLOR_A, backgroundColor: 'rgba(56,189,248,.15)', fill: true, tension: .35, borderWidth: 3, pointRadius: 5 },
        { label: 'กะ B', data: d.monthly.map(function (m) { return avgPi(m.B); }), borderColor: COLOR_B, backgroundColor: 'rgba(251,191,36,.12)', fill: true, tension: .35, borderWidth: 3, pointRadius: 5 },
        { label: 'ค่าเฉลี่ย (100)', data: d.monthly.map(function () { return 100; }), borderColor: 'rgba(255,255,255,.35)', borderDash: [6, 6], pointRadius: 0, borderWidth: 1.5 }
      ] },
      options: { interaction: { mode: 'index', intersect: false } }
    });
    chart('scTrendQty', {
      type: 'bar',
      data: { labels: labels, datasets: [
        { label: 'กะ A', data: d.monthly.map(function (m) { return m.A.qty; }), backgroundColor: grad('scTrendQty', COLOR_A, COLOR_A2), borderRadius: 6 },
        { label: 'กะ B', data: d.monthly.map(function (m) { return m.B.qty; }), backgroundColor: grad('scTrendQty', COLOR_B, COLOR_B2), borderRadius: 6 }
      ] },
      options: { scales: { y: { ticks: { callback: function (v) { return fmt(v / 1000) + 'k'; } } } } }
    });
    var ngLabels = d.monthNg.map(function (m) { return thMonth(m.key); });
    chart('scTrendNg', {
      type: 'line',
      data: { labels: ngLabels, datasets: [
        { label: 'A จากการผลิต', data: d.monthNg.map(function (m) { return ngProcRate(m.A); }), borderColor: COLOR_A, tension: .3, borderWidth: 3 },
        { label: 'B จากการผลิต', data: d.monthNg.map(function (m) { return ngProcRate(m.B); }), borderColor: COLOR_B, tension: .3, borderWidth: 3 },
        { label: 'A พาร์ท', data: d.monthNg.map(function (m) { return partRate(m.A); }), borderColor: COLOR_A, borderDash: [5, 5], tension: .3, borderWidth: 2 },
        { label: 'B พาร์ท', data: d.monthNg.map(function (m) { return partRate(m.B); }), borderColor: COLOR_B, borderDash: [5, 5], tension: .3, borderWidth: 2 }
      ] },
      options: { interaction: { mode: 'index', intersect: false }, scales: { y: { beginAtZero: true, ticks: { callback: function (v) { return v.toFixed(1) + '%'; } } } } }
    });
  }

  function viewDrill(d) {
    return '<section class="sc-panel"><h3 class="sc-h"><i class="bi bi-cpu-fill"></i> รายเครื่องจักร <small>Productivity Index ของแต่ละกะบนเครื่องเดียวกัน</small></h3><div class="sc-chart tall"><canvas id="scMachine"></canvas></div></section>' +
      '<section class="sc-grid3">' +
        '<div class="sc-panel"><h3 class="sc-h"><i class="bi bi-sun-fill"></i> กะเช้า vs กะดึก</h3><div class="sc-chart"><canvas id="scDN"></canvas></div><div class="sc-note" id="scDNNote"></div></div>' +
        '<div class="sc-panel"><h3 class="sc-h"><i class="bi bi-alarm-fill"></i> มี OT vs ไม่มี OT</h3><div class="sc-chart"><canvas id="scOT"></canvas></div></div>' +
        '<div class="sc-panel"><h3 class="sc-h"><i class="bi bi-box-seam-fill"></i> รายรุ่นสินค้า</h3><div class="sc-chart"><canvas id="scProduct"></canvas></div></div>' +
      '</section>' +
      '<section class="sc-panel"><h3 class="sc-h"><i class="bi bi-calendar-week-fill"></i> วันในสัปดาห์</h3><div class="sc-chart"><canvas id="scWeekday"></canvas></div></section>' +
      '<section class="sc-panel"><h3 class="sc-h"><i class="bi bi-rulers"></i> ค่าเฉลี่ยอ้างอิงที่ใช้คิด PI <small>ยอดเฉลี่ยต่อเครื่องต่อกะของแต่ละกลุ่ม (ทั้งสองกะรวมกัน)</small></h3>' +
        '<div class="sc-table-wrap"><table class="sc-table"><thead><tr><th>รุ่น</th><th>ช่วง</th><th>OT</th><th class="num">จำนวนกะ-เครื่อง</th><th class="num">ยอดเฉลี่ย/กะ-เครื่อง</th></tr></thead><tbody>' +
        d.groups.slice().sort(function (a, b) { return b.cells - a.cells; }).map(function (g) {
          return '<tr><td>' + esc(g.product) + '</td><td>' + (g.dn === 'day' ? '☀️ เช้า' : '🌙 ดึก') + '</td><td>' + (g.ot ? 'มี OT' : 'ไม่มี OT') + '</td><td class="num">' + fmt(g.cells) + '</td><td class="num">' + fmt(g.avgQty) + '</td></tr>';
        }).join('') + '</tbody></table></div></section>';
  }
  function piBar(id, list, labelFn) {
    chart(id, {
      type: 'bar',
      data: { labels: list.map(function (x) { return labelFn(x.key); }), datasets: [
        { label: 'กะ A', data: list.map(function (x) { return avgPi(x.A); }), backgroundColor: grad(id, COLOR_A, COLOR_A2), borderRadius: 8, cells: list.map(function (x) { return x.A.cells; }) },
        { label: 'กะ B', data: list.map(function (x) { return avgPi(x.B); }), backgroundColor: grad(id, COLOR_B, COLOR_B2), borderRadius: 8, cells: list.map(function (x) { return x.B.cells; }) }
      ] },
      options: { scales: { y: { suggestedMin: 80, suggestedMax: 115, title: { display: true, text: 'PI' } } },
        plugins: { tooltip: { callbacks: { label: function (c) { return c.dataset.label + ': PI ' + fmt(c.raw, 1) + ' (' + fmt(c.dataset.cells[c.dataIndex]) + ' กะ-เครื่อง)'; } } } } }
    });
  }
  function afterDrill(d) {
    piBar('scMachine', d.byMachine, function (k) { return k; });
    piBar('scDN', d.byDN, function (k) { return k === 'day' ? '☀️ กะเช้า' : '🌙 กะดึก'; });
    piBar('scOT', d.byOT, function (k) { return k === 'ot' ? 'มี OT' : 'ไม่มี OT'; });
    piBar('scProduct', d.byProduct, function (k) { return k.replace(/^51207611A/, '').replace(/-S$/, '') || k; });
    piBar('scWeekday', d.byWeekday.slice().sort(function (a, b) { return Number(a.key) - Number(b.key); }), function (k) { return TH_DAYS[Number(k)]; });
    var n = $('scDNNote');
    if (n) n.innerHTML = 'วันทำงานกะเช้า/ดึก: A ' + d.dnDays.A.day + '/' + d.dnDays.A.night + ' · B ' + d.dnDays.B.day + '/' + d.dnDays.B.night + ' — สลับกะสมดุล จึงเทียบกันได้';
  }

  function reasonKeys(d) {
    var tot = {};
    ['A', 'B'].forEach(function (s) { var r = d.quality[s].reasons || {}; Object.keys(r).forEach(function (k) { tot[k] = (tot[k] || 0) + r[k]; }); });
    return Object.keys(tot).sort(function (a, b) { return tot[b] - tot[a]; });
  }
  function viewQuality(d) {
    var keys = reasonKeys(d);
    var rows = keys.map(function (k) {
      var cells = ['A', 'B'].map(function (s) { var q = d.quality[s]; var v = (q.reasons || {})[k] || 0; return { v: v, r: q.good ? v / q.good * 100 : 0 }; });
      var win = cells[0].r === cells[1].r ? '' : (cells[0].r < cells[1].r ? 'A' : 'B');
      return '<tr><td><b>' + esc(k) + '</b></td><td class="num">' + fmt(cells[0].v) + '</td><td class="num' + (win === 'A' ? ' win-a' : '') + '">' + (win === 'A' ? '🏆 ' : '') + fmt(cells[0].r, 3) + '%</td>' +
        '<td class="num">' + fmt(cells[1].v) + '</td><td class="num' + (win === 'B' ? ' win-b' : '') + '">' + (win === 'B' ? '🏆 ' : '') + fmt(cells[1].r, 3) + '%</td></tr>';
    }).join('');
    function mat(s) {
      var q = d.quality[s];
      return '<div class="sc-panel"><h3 class="sc-h"><span class="sc-tag ' + s.toLowerCase() + '">กะ ' + s + '</span> แยกที่มาของ NG <small>ผลิตดี ' + fmt(q.good) + ' ชิ้น</small></h3>' +
        '<table class="sc-table"><tbody>' +
        '<tr><td>NG จากการผลิตของกะ <span class="sc-tag n">นับคะแนน</span></td><td class="num">' + fmt(q.processNg) + '</td><td class="num">' + fmt(ngProcRate(q), 2) + '%</td></tr>' +
        '<tr><td>คัดแยกเจอ Lug เสียเดี่ยว <span class="sc-tag n">มักเป็นวัตถุดิบ</span></td><td class="num">' + fmt(q.sortLug) + '</td><td class="num">' + pct(q.sortLug, q.good, 3) + '</td></tr>' +
        '<tr><td>คัดแยกเจอ Screw เสียเดี่ยว <span class="sc-tag n">มักเป็นวัตถุดิบ</span></td><td class="num">' + fmt(q.sortScrew) + '</td><td class="num">' + pct(q.sortScrew, q.good, 3) + '</td></tr>' +
        '<tr><td>งานทดสอบ / งานเก่าใต้เครื่อง <span class="sc-tag n">ไม่นับ</span></td><td class="num">' + fmt(q.excludedNg) + '</td><td class="num">' + pct(q.excludedNg, q.good, 3) + '</td></tr>' +
        '<tr><td><b>NG พาร์ท (สูตร Dashboard)</b></td><td class="num">L ' + fmt(q.lugNg) + ' · S ' + fmt(q.screwNg) + '</td><td class="num"><b>' + fmt(partRate(q), 2) + '%</b></td></tr>' +
        '</tbody></table></div>';
    }
    function foundTable() {
      var ks = {};
      ['A', 'B'].forEach(function (s) { Object.keys(d.sortingFound[s] || {}).forEach(function (k) { ks[k] = true; }); });
      return Object.keys(ks).map(function (k) {
        var a = d.sortingFound.A[k] || { jobs: 0, total: 0, defect: 0 }, b = d.sortingFound.B[k] || { jobs: 0, total: 0, defect: 0 };
        var ra = a.total ? a.defect / a.total * 100 : null, rb = b.total ? b.defect / b.total * 100 : null;
        var win = ra == null || rb == null || ra === rb ? '' : (ra < rb ? 'A' : 'B');
        return '<tr><td><b>' + esc(k) + '</b></td><td class="num">' + fmt(a.jobs) + '</td><td class="num">' + fmt(a.defect) + '</td><td class="num' + (win === 'A' ? ' win-a' : '') + '">' + (ra == null ? '–' : fmt(ra, 2) + '%') + '</td>' +
          '<td class="num">' + fmt(b.jobs) + '</td><td class="num">' + fmt(b.defect) + '</td><td class="num' + (win === 'B' ? ' win-b' : '') + '">' + (rb == null ? '–' : fmt(rb, 2) + '%') + '</td></tr>';
      }).join('');
    }
    return '<section class="sc-grid2"><div class="sc-panel"><h3 class="sc-h"><i class="bi bi-bar-chart-fill"></i> ของเสียแยกอาการ <small>% ของยอดผลิตของแต่ละกะ</small></h3><div class="sc-chart"><canvas id="scNgParts"></canvas></div></div>' +
      '<div class="sc-panel"><h3 class="sc-h"><i class="bi bi-list-ol"></i> ตารางอาการ NG <small>🏆 = เสียน้อยกว่า</small></h3><div class="sc-table-wrap"><table class="sc-table"><thead><tr><th>อาการ</th><th class="num">A ชิ้น</th><th class="num">A %</th><th class="num">B ชิ้น</th><th class="num">B %</th></tr></thead><tbody>' + rows + '</tbody></table></div></div></section>' +
      '<section class="sc-grid2">' + mat('A') + mat('B') + '</section>' +
      '<section class="sc-panel"><h3 class="sc-h"><i class="bi bi-search"></i> ผลคัดแยก (Sorting) <small>FG = ของที่หลุดออกจากไลน์แล้วมาเจอทีหลัง ยิ่งน้อยยิ่งดี</small></h3>' +
        '<div class="sc-table-wrap"><table class="sc-table"><thead><tr><th>จุดที่พบ</th><th class="num">งาน A</th><th class="num">NG A</th><th class="num">% A</th><th class="num">งาน B</th><th class="num">NG B</th><th class="num">% B</th></tr></thead><tbody>' + foundTable() + '</tbody></table></div></section>';
  }
  function afterQuality(d) {
    var keys = reasonKeys(d);
    chart('scNgParts', {
      type: 'bar',
      data: { labels: keys, datasets: ['A', 'B'].map(function (s) {
        return { label: 'กะ ' + s, data: keys.map(function (k) { var q = d.quality[s]; return q.good ? ((q.reasons || {})[k] || 0) / q.good * 100 : 0; }),
          backgroundColor: s === 'A' ? grad('scNgParts', COLOR_A, COLOR_A2) : grad('scNgParts', COLOR_B, COLOR_B2), borderRadius: 8 };
      }) },
      options: { indexAxis: 'y', scales: { x: { ticks: { callback: function (v) { return v + '%'; } } } },
        plugins: { tooltip: { callbacks: { label: function (c) { return c.dataset.label + ': ' + c.raw.toFixed(3) + '%'; } } } } }
    });
  }

  function viewDisc(d, team) {
    var items = [
      ['dailyCheck', 'Daily Check รายชั่วโมง', 'bi-clock-history'], ['ok1', 'OK 1st Part', 'bi-1-circle-fill'], ['machineChecks', 'ตรวจเครื่องประจำกะ', 'bi-gear-fill'],
      ['fiveS', '5ส. หน้าเครื่อง', 'bi-stars'], ['fiveSEnd', '5ส. ปิดกะ', 'bi-moon-stars-fill'], ['onTime', 'ลงยอดรายชั่วโมงตรงเวลา (ถ่วงตามยอด)', 'bi-stopwatch-fill']
    ];
    var meters = items.map(function (it) {
      var a = d.discipline.A[it[0]], b = d.discipline.B[it[0]];
      function row(s, x) {
        var v = x && x.expected ? Math.min(100, x.done / x.expected * 100) : null;
        return '<div class="sc-meter-row"><span class="sc-tag ' + s.toLowerCase() + '">' + s + '</span><div class="sc-bar b" style="' + (s === 'A' ? '' : '') + '"><i class="' + (s === 'A' ? 'ia' : 'ib') + '" style="width:0;' + (s === 'A' ? 'background:linear-gradient(90deg,#6366f1,#38bdf8)' : '') + '" data-w="' + (v || 0) + '"></i></div><span class="num" style="text-align:right">' + (v == null ? '<span class="sc-na">N/A</span>' : fmt(v, 1) + '%') + '</span></div>';
      }
      var since = d.dataStart[it[0]] ? 'เริ่มเก็บ ' + thDate(d.dataStart[it[0]]) : '';
      var detail = it[0] === 'onTime' ? 'แถวรวมหลายชั่วโมง: A ' + fmt(a.lumpRows) + ' · B ' + fmt(b.lumpRows) : 'A ' + fmt(a.done) + '/' + fmt(a.expected) + ' · B ' + fmt(b.done) + '/' + fmt(b.expected);
      return '<div class="sc-meter"><div class="sc-meter-top"><span><i class="bi ' + it[2] + '"></i> ' + it[1] + '</span><small>' + detail + (since && it[0] !== 'onTime' ? ' · ' + since : '') + '</small></div>' + row('A', a) + row('B', b) + '</div>';
    }).join('');
    var care = d.care;
    return '<section class="sc-grid2"><div class="sc-panel"><h3 class="sc-h"><i class="bi bi-clipboard2-check-fill"></i> ความครบถ้วนของระบบงาน <small>ทำได้ ÷ ที่ควรทำ (เฉพาะช่วงที่ระบบเริ่มเก็บข้อมูลแล้ว)</small></h3>' + meters + '</div>' +
      '<div class="sc-panel"><h3 class="sc-h"><i class="bi bi-tools"></i> ดูแลเครื่องจักร</h3><div class="sc-chart"><canvas id="scCare"></canvas></div>' +
        '<table class="sc-table" style="margin-top:12px"><thead><tr><th></th><th class="num">กะ A</th><th class="num">กะ B</th></tr></thead><tbody>' +
        '<tr><td>ใบแจ้งซ่อม breakdown</td><td class="num">' + fmt(care.A.tickets) + '</td><td class="num">' + fmt(care.B.tickets) + '</td></tr>' +
        '<tr><td>Downtime รวม (นาที, ตัด 240/ใบ)</td><td class="num">' + fmt(care.A.downtime) + '</td><td class="num">' + fmt(care.B.downtime) + '</td></tr>' +
        '<tr><td>Alarm ที่บันทึก</td><td class="num">' + fmt(care.A.alarms) + '</td><td class="num">' + fmt(care.B.alarms) + '</td></tr>' +
        '<tr><td>ต่อ 100 กะ-เครื่อง</td><td class="num">' + fmt(d.shifts.A.cells ? care.A.tickets / d.shifts.A.cells * 100 : 0, 1) + '</td><td class="num">' + fmt(d.shifts.B.cells ? care.B.tickets / d.shifts.B.cells * 100 : 0, 1) + '</td></tr>' +
        '</tbody></table><div class="sc-note" style="margin-top:8px">เครื่องเสียไม่ได้เกิดจากคนเสมอไป จึงให้น้ำหนักหมวดนี้น้อย (ปรับได้ที่แท็บ "วิธีคิดคะแนน")</div></div></section>';
  }
  function afterDisc(d) {
    setTimeout(function () { state.root.querySelectorAll('[data-w]').forEach(function (el) { el.style.width = el.getAttribute('data-w') + '%'; }); }, 30);
    var c = d.care;
    chart('scCare', {
      type: 'bar',
      data: { labels: ['เครื่องเสีย /100 กะ', 'Downtime นาที/กะ', 'Alarm /100 กะ'], datasets: [
        { label: 'กะ A', data: [c.A.tickets / Math.max(1, d.shifts.A.cells) * 100, c.A.downtime / Math.max(1, d.shifts.A.cells), c.A.alarms / Math.max(1, d.shifts.A.cells) * 100], backgroundColor: grad('scCare', COLOR_A, COLOR_A2), borderRadius: 8 },
        { label: 'กะ B', data: [c.B.tickets / Math.max(1, d.shifts.B.cells) * 100, c.B.downtime / Math.max(1, d.shifts.B.cells), c.B.alarms / Math.max(1, d.shifts.B.cells) * 100], backgroundColor: grad('scCare', COLOR_B, COLOR_B2), borderRadius: 8 }
      ] },
      options: { plugins: { tooltip: { callbacks: { label: function (x) { return x.dataset.label + ': ' + fmt(x.raw, 1); } } } } }
    });
  }

  // ---------- people & grading ----------
  function viewPeople(d, team) {
    var res = peopleResults(d, team);
    state._people = res;
    var q = state.search.trim().toLowerCase();
    var list = res.filter(function (r) { return !q || (r.p.name + ' ' + r.p.key + ' ' + r.p.aliases.join(' ')).toLowerCase().indexOf(q) !== -1; })
      .sort(function (a, b) { return (b.included - a.included) || ((b.total || -1) - (a.total || -1)); });
    var graded = res.filter(function (r) { return r.included && r.total != null; }).sort(function (a, b) { return b.total - a.total; });
    var dist = { A: 0, B: 0, C: 0, D: 0 };
    graded.forEach(function (r) { dist[r.grade] += 1; });
    var podium = graded.slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    var podHtml = podium.length ? '<div class="sc-podium">' + [1, 0, 2].map(function (i) {
      var r = podium[i]; if (!r) return '<div></div>';
      return '<div class="sc-pod p' + (i + 1) + '"><div class="medal">' + medals[i] + '</div><div class="nm">' + esc(r.p.name) + '</div><div class="sc-note">กะ ' + (r.p.shift || '-') + '</div><div class="sc">' + fmt(r.total, 1) + '</div><span class="sc-grade g' + r.grade + '">' + r.grade + '</span></div>';
    }).join('') + '</div>' : '<div class="sc-note">ยังไม่มีคนที่อยู่ในการตัดเกรด</div>';

    var shiftSum = ['A', 'B'].map(function (sh) {
      var g = graded.filter(function (r) { return r.p.shift === sh; });
      var avg = g.length ? g.reduce(function (t, r) { return t + r.total; }, 0) / g.length : null;
      var cnt = { A: 0, B: 0, C: 0, D: 0 }; g.forEach(function (r) { cnt[r.grade] += 1; });
      return '<div class="sc-wins ' + sh.toLowerCase() + '"><div class="n">' + (avg == null ? '–' : fmt(avg, 0)) + '</div><div><b>เฉลี่ยรายคน กะ ' + sh + ' (' + g.length + ' คน)</b><div class="sc-note">' +
        ['A', 'B', 'C', 'D'].map(function (k) { return 'เกรด ' + k + ' ' + cnt[k]; }).join(' · ') + '</div></div></div>';
    }).join('');
    podHtml += '<div class="sc-wins-wrap">' + shiftSum + '</div>';
    var st = state.settings;
    var rows = list.map(function (r) {
      var p = r.p, key = esc(p.key);
      function sc(v) { return v == null ? '<span class="sc-na">N/A</span>' : fmt(v, 0); }
      var evalBtn = p.id ? '<button class="sc-btn" style="padding:4px 10px" onclick="ShiftCompare.openEval(\'' + key + '\')">' + (r.m.supervisor == null ? '<i class="bi bi-pencil-square"></i> ประเมิน' : fmt(r.m.supervisor / 20, 1) + ' / 5') + '</button>' : '<span class="sc-na" title="ไม่มีในชีต Users">–</span>';
      return '<tr class="' + (r.included ? '' : 'off') + '">' +
        '<td class="c"><input type="checkbox" class="sc-check" ' + (r.included ? 'checked' : '') + ' onchange="ShiftCompare.toggleInclude(\'' + key + '\', this.checked)"></td>' +
        '<td><b>' + esc(p.name) + '</b>' + (p.id ? (p.id !== p.name ? ' <small class="sc-note">(' + esc(p.id) + ')</small>' : '') : ' <span class="sc-tag n">ไม่มีใน Users</span>') +
          (p.aliases.length ? '<div class="sc-note" title="ชื่ออื่นที่รวมเป็นคนเดียวกัน">≈ ' + esc(p.aliases.slice(0, 3).join(', ')) + '</div>' : '') + '</td>' +
        '<td class="c">' + (p.shift ? '<span class="sc-tag ' + p.shift.toLowerCase() + '">' + p.shift + '</span>' : '–') + '</td>' +
        '<td class="num">' + fmt(p.activeDays) + '</td>' +
        '<td class="num">' + sc(r.team) + '</td>' +
        '<td class="num">' + sc(r.m.presence) + '</td><td class="num">' + sc(r.m.entry) + '</td><td class="num">' + sc(r.m.system) + '</td><td class="num">' + sc(r.m.sorting) + '</td>' +
        '<td class="c">' + evalBtn + '</td>' +
        '<td class="num"><b style="font-size:17px">' + (r.total == null ? '–' : fmt(r.total, 1)) + '</b><span class="sc-score-bar"><i style="width:' + clamp(r.total || 0) + '%"></i></span><div class="sc-comp">ข้อมูลครบ ' + fmt(r.completeness, 0) + '%</div></td>' +
        '<td class="c"><span class="sc-grade g' + (r.included && r.total != null ? r.grade : 'N') + '">' + (r.included && r.total != null ? r.grade : '–') + '</span></td></tr>';
    }).join('');

    function wInput(scope, id, label, val) {
      return '<label class="sc-field"><span>' + label + '</span><input type="number" min="0" max="100" step="1" value="' + val + '" onchange="ShiftCompare.setWeight(\'' + scope + '\',\'' + id + '\', this.value)"></label>';
    }
    var settings = '<div class="sc-settings">' +
      '<div><div class="sc-h" style="font-size:15px"><i class="bi bi-sliders"></i> น้ำหนักคะแนนรายคน</div>' +
        wInput('share', 'team', 'คะแนนทีม (ทุกคนในกะได้เท่ากัน)', st.teamShare) +
        INDIV_METRICS.map(function (m) { return wInput('indiv', m.id, m.label, st.indiv[m.id]); }).join('') + '</div>' +
      '<div><div class="sc-h" style="font-size:15px"><i class="bi bi-award-fill"></i> เกณฑ์เกรด</div>' +
        wInput('grade', 'A', 'A ตั้งแต่', st.grades.A) + wInput('grade', 'B', 'B ตั้งแต่', st.grades.B) + wInput('grade', 'C', 'C ตั้งแต่', st.grades.C) +
        '<div class="sc-field"><span>ต่ำกว่า C</span><b>D</b></div>' +
        wInput('minDays', 'minDays', 'ตัดออกอัตโนมัติถ้ามีข้อมูลน้อยกว่า (วัน)', st.minDays) +
        '<div class="sc-note" style="margin-top:8px">หัวข้อที่ไม่มีข้อมูล = N/A ไม่หักคะแนน ระบบเกลี่ยน้ำหนักให้หัวข้ออื่นอัตโนมัติ</div></div>' +
      '<div><div class="sc-h" style="font-size:15px"><i class="bi bi-pie-chart"></i> การกระจายเกรด (' + graded.length + ' คน)</div><div class="sc-chart" style="height:200px"><canvas id="scGradeDist"></canvas></div></div>' +
      '</div>';

    return '<section class="sc-grid2"><div class="sc-panel"><h3 class="sc-h"><i class="bi bi-trophy-fill"></i> Top 3 ประจำปี ' + (d.evaluations.year + 543) + '</h3>' + podHtml + '</div>' +
      '<div class="sc-panel">' + settings + '</div></section>' +
      '<section class="sc-panel"><div class="sc-toolbar" style="margin-bottom:12px"><h3 class="sc-h" style="margin:0"><i class="bi bi-person-badge-fill"></i> ตัดเกรดรายบุคคล</h3><div class="sc-spacer"></div>' +
        '<input class="sc-search" placeholder="ค้นหาชื่อ..." value="' + esc(state.search) + '" oninput="ShiftCompare.search(this.value)">' +
        '<button class="sc-btn" onclick="ShiftCompare.resetInclude()" title="กลับไปใช้ค่าเริ่มต้น"><i class="bi bi-arrow-counterclockwise"></i> รีเซ็ตการเลือก</button>' +
        '<button class="sc-btn primary" onclick="ShiftCompare.exportCsv()"><i class="bi bi-filetype-csv"></i> ดาวน์โหลด CSV</button>' +
        '<button class="sc-btn warm" onclick="ShiftCompare.printSheet()"><i class="bi bi-printer-fill"></i> พิมพ์ใบสรุปเกรด</button></div>' +
        '<div class="sc-table-wrap"><table class="sc-table"><thead><tr><th class="c">ตัด<br>เกรด</th><th>พนักงาน</th><th class="c">กะ</th><th class="num">วันมี<br>ข้อมูล</th><th class="num">ทีม</th>' +
        INDIV_METRICS.filter(function (m) { return m.id !== 'supervisor'; }).map(function (m) { return '<th class="num" title="' + esc(m.hint) + '">' + m.label.replace(' (Check/OK1/5ส.)', '') + '</th>'; }).join('') +
        '<th class="c">หัวหน้า<br>ประเมิน</th><th class="num">คะแนนรวม</th><th class="c">เกรด</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        '<div class="sc-note" style="margin-top:10px">ค่าเริ่มต้น: ไม่รวม Admin/Viewer/QC, คนที่ไม่รู้กะ และคนที่มีข้อมูลน้อยกว่า ' + st.minDays + ' วัน — ติ๊กเพิ่ม/เอาออกได้ (จำไว้ในเครื่องนี้แยกตามปี) · คะแนนหัวหน้าบันทึกลงชีต ShiftEvaluations แยกตามปี</div></section>';
  }
  function afterPeople() {
    var res = (state._people || []).filter(function (r) { return r.included && r.total != null; });
    var dist = ['A', 'B', 'C', 'D'].map(function (g) { return res.filter(function (r) { return r.grade === g; }).length; });
    chart('scGradeDist', {
      type: 'doughnut',
      data: { labels: ['A', 'B', 'C', 'D'], datasets: [{ data: dist, backgroundColor: ['#10b981', '#3b82f6', '#f59e0b', '#e11d48'], borderColor: '#0b1220', borderWidth: 3 }] },
      options: { cutout: '62%', plugins: { legend: { position: 'right' } } }
    });
  }

  function viewMethod(d, team) {
    var st = state.settings;
    var tw = TEAM_METRICS.map(function (m) {
      return '<tr><td><b>' + esc(m.label) + '</b><div class="sc-note">' + esc(m.hint) + '</div></td><td class="sc-note">' + esc(m.scale) + '</td>' +
        '<td class="num"><input type="number" class="sc-date" style="width:70px;text-align:right" min="0" max="100" value="' + (st.team[m.id] || 0) + '" onchange="ShiftCompare.setWeight(\'team\',\'' + m.id + '\', this.value)"></td></tr>';
    }).join('');
    return '<section class="sc-panel sc-method"><h3 class="sc-h"><i class="bi bi-info-circle-fill"></i> วิธีคิดคะแนน (สำหรับหัวหน้า)</h3>' +
      '<h4>1) เทียบอย่างยุติธรรม</h4><ul>' +
      '<li><b>ไม่ใช้ยอดดิบ</b> — ยอดของแต่ละ "เครื่อง × กะ × วัน" ถูกเทียบกับค่าเฉลี่ยของงานแบบเดียวกัน คือ <b>รุ่นเดียวกัน + กะเช้า/ดึกเดียวกัน + มี/ไม่มี OT เหมือนกัน</b> ได้เป็น <code>Productivity Index</code> (100 = เท่าค่าเฉลี่ย, 105 = ดีกว่าค่าเฉลี่ย 5%)</li>' +
      '<li><b>ไม่เทียบรายชั่วโมง</b> — บางกะลงยอดหลายชั่วโมงไว้ในแถวเดียว จึงรวมเป็นยอดทั้งกะของเครื่องนั้นก่อนแล้วค่อยเทียบ</li>' +
      '<li><b>OT</b> — ถ้ายังมีการลงยอดในช่วง 2 ชั่วโมงท้ายของกะ 12 ชม. (เช้า 18:00–19:59, ดึก 06:00–07:59) ถือว่ามี OT</li>' +
      '<li><b>ของเสียจากวัตถุดิบ</b> — NG ที่เสียชิ้นเดียว (Lug หรือ Screw) มักมาจากวัตถุดิบ จึงแยกออก คะแนนหลักใช้เฉพาะชิ้นที่ประกอบเสีย (Lug+Screw)</li>' +
      '<li><b>ข้อมูลที่ไม่ระบุกะ A/B</b> — ใช้วันทำงาน + ช่วงเช้า/ดึก หาว่าวันนั้นกะไหนเข้า</li>' +
      '<li><b>ชื่อซ้ำหลายแบบ</b> — รหัส / ชื่อเล่น / ชื่อภาษาอังกฤษ / พิมพ์วรรณยุกต์ต่างกัน ถูกรวมเป็นคนเดียวผ่านชีต Users อัตโนมัติ</li>' +
      '<li><b>หัวข้อที่เพิ่งเริ่มเก็บ</b> — นับเฉพาะวันที่ระบบเริ่มเก็บหัวข้อนั้นแล้ว ถ้าไม่มีข้อมูลเลย = N/A และไม่หักคะแนน</li></ul>' +
      '<h4>2) คะแนนทีม (0–100) <small class="sc-note">แก้น้ำหนักในตารางได้เลย</small></h4>' +
      '<div class="sc-table-wrap"><table class="sc-table"><thead><tr><th>ตัวชี้วัด</th><th>เกณฑ์แปลงเป็นคะแนน</th><th class="num">น้ำหนัก</th></tr></thead><tbody>' + tw + '</tbody></table></div>' +
      '<p>คะแนนทีม = ผลรวม (คะแนน × น้ำหนัก) ÷ น้ำหนักของหัวข้อที่มีข้อมูล</p>' +
      '<h4>3) คะแนนรายคน</h4><ul>' +
      '<li>คะแนนทีม <b>' + st.teamShare + '%</b> (ทุกคนในกะเดียวกันได้เท่ากัน)</li>' +
      INDIV_METRICS.map(function (m) { return '<li>' + esc(m.label) + ' <b>' + (st.indiv[m.id] || 0) + '%</b> — ' + esc(m.hint) + '</li>'; }).join('') +
      '<li>หัวข้อหัวหน้าประเมิน: ' + d.evaluations.items.map(esc).join(' · ') + '</li>' +
      '<li>หัวข้อไหนไม่มีข้อมูล = N/A ไม่หักคะแนน แต่เกลี่ยน้ำหนักให้หัวข้ออื่น และแสดง "% ข้อมูลครบ"</li></ul>' +
      '<h4>4) เกรด</h4><p>A ≥ ' + st.grades.A + ' · B ≥ ' + st.grades.B + ' · C ≥ ' + st.grades.C + ' · ต่ำกว่านั้น D (แก้ได้ที่แท็บ "รายบุคคล & ตัดเกรด")</p>' +
      '<div class="sc-toolbar" style="margin-top:14px"><button class="sc-btn" onclick="ShiftCompare.resetWeights()"><i class="bi bi-arrow-counterclockwise"></i> คืนค่าน้ำหนักเริ่มต้น</button></div></section>';
  }
  function afterMethod() {}

  // ---------- evaluation modal ----------
  function findPerson(key) { return (state.data.people || []).filter(function (p) { return p.key === key; })[0]; }
  function openEval(key) {
    var p = findPerson(key);
    if (!p || !p.id) return;
    var ev = state.data.evaluations.rows[p.id];
    state.evalTarget = p;
    state.evalScores = ev ? ev.scores.slice() : [null, null, null, null, null];
    var items = state.data.evaluations.items;
    $('scModal').innerHTML = '<div class="sc-panel sc-modal-box"><h3 class="sc-h"><i class="bi bi-pencil-square"></i> หัวหน้าประเมิน · ' + esc(p.name) + ' <small>ปี ' + (state.data.evaluations.year + 543) + ' · กะ ' + (p.shift || '-') + '</small></h3>' +
      items.map(function (it, i) {
        return '<div class="sc-rate"><span>' + (i + 1) + '. ' + esc(it) + '</span><div class="sc-stars" data-i="' + i + '">' +
          [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" data-n="' + n + '" onclick="ShiftCompare.rate(' + i + ',' + n + ')">' + n + '</button>'; }).join('') + '</div></div>';
      }).join('') +
      '<div style="margin-top:10px"><div class="sc-note">หมายเหตุ</div><textarea class="sc-textarea" id="scEvalNote">' + esc(ev ? ev.note : '') + '</textarea></div>' +
      '<div class="sc-note" style="margin-top:6px">1 = ต้องปรับปรุงมาก · 3 = ตามมาตรฐาน · 5 = ดีเยี่ยม · กดซ้ำเพื่อล้างหัวข้อนั้น</div>' +
      (ev && ev.updatedAt ? '<div class="sc-note">บันทึกล่าสุด ' + esc(ev.updatedAt) + ' โดย ' + esc(ev.updatedBy) + '</div>' : '') +
      '<div class="sc-toolbar" style="margin-top:14px;justify-content:flex-end"><button class="sc-btn" onclick="ShiftCompare.closeModal()">ยกเลิก</button><button class="sc-btn primary" id="scEvalSave" onclick="ShiftCompare.saveEval()"><i class="bi bi-save-fill"></i> บันทึก</button></div></div>';
    paintStars();
    $('scModal').classList.add('on');
  }
  function paintStars() {
    state.root.querySelectorAll('#scModal .sc-stars').forEach(function (box) {
      var i = Number(box.getAttribute('data-i'));
      box.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', Number(b.getAttribute('data-n')) <= (state.evalScores[i] || 0)); });
    });
  }
  function rate(i, n) { state.evalScores[i] = state.evalScores[i] === n ? null : n; paintStars(); }
  function closeModal() { $('scModal').classList.remove('on'); }
  async function saveEval() {
    var p = state.evalTarget; if (!p) return;
    var btn = $('scEvalSave'); btn.disabled = true; btn.innerHTML = '<i class="bi bi-hourglass-split"></i> กำลังบันทึก...';
    var note = $('scEvalNote').value;
    try {
      var res = await API.post('saveShiftEvaluation', { data: { year: state.data.evaluations.year, employeeId: p.id, employeeName: p.name, shift: p.shift, scores: state.evalScores, note: note } }, { timeoutMs: 30000 });
      if (!res || res.success === false) throw new Error((res && res.message) || 'บันทึกไม่สำเร็จ');
      state.data.evaluations.rows[p.id] = { scores: state.evalScores.slice(), note: note, updatedAt: 'เมื่อสักครู่', updatedBy: (Auth.getUser() || {}).name || '' };
      closeModal();
      render();
    } catch (err) {
      btn.disabled = false; btn.innerHTML = '<i class="bi bi-save-fill"></i> บันทึก';
      toast(err.message || String(err));
    }
  }

  // ---------- settings actions ----------
  function setWeight(scope, id, value) {
    var v = Math.max(0, Math.min(100, Number(value) || 0));
    var st = state.settings;
    if (scope === 'team') st.team[id] = v;
    else if (scope === 'indiv') st.indiv[id] = v;
    else if (scope === 'share') st.teamShare = v;
    else if (scope === 'grade') st.grades[id] = v;
    else if (scope === 'minDays') st.minDays = v;
    saveSettings();
    render();
  }
  function resetWeights() {
    var inc = state.settings.include;
    state.settings = JSON.parse(JSON.stringify(DEFAULTS));
    state.settings.include = inc;
    saveSettings(); render();
  }
  function toggleInclude(key, on) {
    var y = yearKey();
    state.settings.include[y] = state.settings.include[y] || {};
    state.settings.include[y][key] = !!on;
    saveSettings(); render();
  }
  function resetInclude() { delete state.settings.include[yearKey()]; saveSettings(); render(); }
  var searchTimer = null;
  function search(v) {
    state.search = v;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      render();
      var el = state.root.querySelector('.sc-search');
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    }, 250);
  }

  // ---------- export ----------
  function gradedList() {
    var team = teamResults(state.data);
    return peopleResults(state.data, team).filter(function (r) { return r.included; }).sort(function (a, b) { return (b.total || -1) - (a.total || -1); });
  }
  function exportCsv() {
    var list = gradedList();
    var head = ['ลำดับ', 'รหัส', 'ชื่อ', 'กะ', 'วันมีข้อมูล', 'คะแนนทีม'].concat(INDIV_METRICS.map(function (m) { return m.label; }))
      .concat(state.data.evaluations.items.map(function (x) { return 'หัวหน้า: ' + x; })).concat(['คะแนนรวม', 'เกรด', '% ข้อมูลครบ', 'หมายเหตุหัวหน้า']);
    var lines = [head];
    list.forEach(function (r, i) {
      var ev = r.ev || { scores: [], note: '' };
      lines.push([i + 1, r.p.id || '', r.p.name, r.p.shift, r.p.activeDays, r.team == null ? '' : r.team.toFixed(1)]
        .concat(INDIV_METRICS.map(function (m) { return r.m[m.id] == null ? 'N/A' : r.m[m.id].toFixed(1); }))
        .concat([0, 1, 2, 3, 4].map(function (k) { return ev.scores[k] || ''; }))
        .concat([r.total == null ? '' : r.total.toFixed(1), r.total == null ? '' : r.grade, r.completeness.toFixed(0), ev.note || '']));
    });
    var csv = '\ufeff' + lines.map(function (row) { return row.map(function (c) { c = String(c == null ? '' : c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ตัดเกรด-กะAB-' + state.data.range.from + '_' + state.data.range.to + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function printSheet() {
    var d = state.data, team = teamResults(d), list = gradedList();
    var st = state.settings;
    var rows = list.map(function (r, i) {
      return '<tr><td>' + (i + 1) + '</td><td>' + esc(r.p.name) + (r.p.id ? ' (' + esc(r.p.id) + ')' : '') + '</td><td class="c">' + esc(r.p.shift || '-') + '</td><td class="n">' + (r.team == null ? '-' : r.team.toFixed(1)) + '</td>' +
        INDIV_METRICS.map(function (m) { return '<td class="n">' + (r.m[m.id] == null ? 'N/A' : r.m[m.id].toFixed(0)) + '</td>'; }).join('') +
        '<td class="n"><b>' + (r.total == null ? '-' : r.total.toFixed(1)) + '</b></td><td class="c g">' + (r.total == null ? '-' : r.grade) + '</td><td class="n">' + r.completeness.toFixed(0) + '%</td><td style="width:90px"></td></tr>';
    }).join('');
    var html = '<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><title>ใบสรุปเกรดพนักงาน กะ A/B</title>' +
      '<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;800&display=swap" rel="stylesheet">' +
      '<style>body{font-family:Sarabun,sans-serif;color:#111;margin:18mm 12mm;font-size:12px}h1{font-size:20px;margin:0}h2{font-size:14px;margin:14px 0 6px}' +
      '.meta{color:#555;margin:4px 0 10px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:4px 6px}th{background:#eef2ff;font-size:11px}' +
      '.n{text-align:right}.c{text-align:center}.g{font-weight:800;font-size:14px}.teams{display:flex;gap:12px}.team{flex:1;border:1px solid #999;border-radius:8px;padding:8px 12px}' +
      '.team b{font-size:22px}.sign{display:flex;justify-content:space-around;margin-top:40px;text-align:center}.sign div{width:30%}.line{border-top:1px solid #333;margin-top:46px;padding-top:4px}' +
      '@page{size:A4 landscape;margin:10mm}@media print{body{margin:0}}</style></head><body>' +
      '<h1>ใบสรุปผลประเมินและเกรดพนักงาน · H1 Lug&amp;Screw</h1>' +
      '<div class="meta">ช่วงข้อมูล ' + thDate(d.range.from) + ' – ' + thDate(d.range.to) + ' · ปีประเมิน ' + (d.evaluations.year + 543) + ' · พิมพ์เมื่อ ' + new Date().toLocaleString('th-TH') + '</div>' +
      '<div class="teams"><div class="team">คะแนนทีม กะ A<br><b>' + (team.total.A == null ? '-' : team.total.A.toFixed(1)) + '</b></div><div class="team">คะแนนทีม กะ B<br><b>' + (team.total.B == null ? '-' : team.total.B.toFixed(1)) + '</b></div>' +
      '<div class="team">เกณฑ์: A ≥ ' + st.grades.A + ' · B ≥ ' + st.grades.B + ' · C ≥ ' + st.grades.C + ' · ต่ำกว่า = D<br>น้ำหนัก: ทีม ' + st.teamShare + '% · ' + INDIV_METRICS.map(function (m) { return m.label + ' ' + (st.indiv[m.id] || 0) + '%'; }).join(' · ') + '</div></div>' +
      '<h2>รายชื่อและเกรด (' + list.length + ' คน)</h2><table><thead><tr><th>#</th><th>พนักงาน</th><th>กะ</th><th>ทีม</th>' + INDIV_METRICS.map(function (m) { return '<th>' + esc(m.label) + '</th>'; }).join('') + '<th>รวม</th><th>เกรด</th><th>ข้อมูลครบ</th><th>ลงชื่อพนักงาน</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="sign"><div><div class="line">หัวหน้ากะ A</div></div><div><div class="line">หัวหน้ากะ B</div></div><div><div class="line">ผู้จัดการฝ่ายผลิต</div></div></div>' +
      '<script>window.onload=function(){setTimeout(function(){window.print()},400)}<\/script></body></html>';
    var w = window.open('', '_blank');
    if (!w) { toast('เบราว์เซอร์บล็อกหน้าต่างใหม่ — อนุญาต pop-up ก่อนพิมพ์'); return; }
    w.document.open(); w.document.write(html); w.document.close();
  }

  global.ShiftCompare = {
    open: open, close: close, reload: function () { load(true); }, showTv: showTv, hideTv: hideTv,
    openEval: openEval, rate: rate, saveEval: saveEval, closeModal: closeModal,
    setWeight: setWeight, resetWeights: resetWeights, toggleInclude: toggleInclude, resetInclude: resetInclude, search: search,
    exportCsv: exportCsv, printSheet: printSheet,
    // exposed for the dashboard's admin check and for tests
    _state: state, _teamResults: teamResults, _peopleResults: peopleResults
  };

  // Show the button only to admins (the backend checks again on every call).
  function showButton() {
    var btn = document.getElementById('shiftCompareBtn');
    var u = typeof Auth !== 'undefined' && Auth.getUser ? Auth.getUser() : null;
    if (btn) btn.style.display = (u && u.role === 'admin') ? '' : 'none';
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showButton); else showButton();
})(window);
