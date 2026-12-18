/**
 * Shift A/B comparison & yearly staff grading (Dashboard → "เทียบกะ A/B").
 *
 * getShiftComparison() reads the logs once and returns aggregates only (no raw rows),
 * so the page can score and grade in the browser where the weights are adjustable.
 * Both endpoints are admin-only, checked against the Role in the Users sheet through
 * validateSession() — nothing the browser sends is trusted for that.
 *
 * Fairness rules (also explained on the page's "วิธีคิดคะแนน" tab):
 *  - Output is compared per machine × shift × work day ("cell"), never per hour row,
 *    because one shift often records several hours in a single row.
 *  - Each cell is judged against the average cell of the same product + Day/Night +
 *    OT/no-OT (Productivity Index, 100 = average), not by raw pieces.
 *  - NG is split by part: Lug-only / Screw-only NG is reported apart (often incoming
 *    material) and the page decides whether it counts.
 *  - Logs without an A/B shift take it from the shift that ran that work day + Day/Night.
 *  - One person written several ways (username, name, code + name, tone-mark typos)
 *    is merged through the Users sheet.
 */

var SHIFT_EVAL_SHEET = 'ShiftEvaluations';
var SHIFT_EVAL_HEADERS = ['EvalKey', 'Year', 'EmployeeID', 'EmployeeName', 'Shift', 'S1', 'S2', 'S3', 'S4', 'S5', 'Note', 'UpdatedAt', 'UpdatedBy'];
var SHIFT_EVAL_ITEMS = ['ความรับผิดชอบ', 'การทำงานเป็นทีม', 'ความปลอดภัย & 5ส.', 'ทักษะ / แก้ปัญหา', 'มาทำงาน / ตรงต่อเวลา'];
var SHIFT_CMP_DAILY_CHECKS_PER_CELL = 12;   // one Daily Check per hour of a 12-hour shift
var SHIFT_CMP_DOWNTIME_CAP_MIN = 240;       // one long repair should not swamp a year
var SHIFT_CMP_LUMP_FACTOR = 1.15;           // a row above capacity × this holds several hours
var SHIFT_CMP_NOT_SHIFT_NG = ['งานทดสอบ', 'งานเก่าใต้เครื่อง']; // NG reasons that are not the shift's own work

function shiftCmpRequireAdmin(token) {
  var user = validateSession(token);
  if (!user) return { error: { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' } };
  if (String(user.role) !== 'admin') return { error: { success: false, message: 'เฉพาะ Admin เท่านั้น' } };
  return { user: user };
}

function shiftCmpRows(sheetName) {
  try { return getAllRows(sheetName); } catch (e) { return []; }
}

/** Lower-case, no spaces/dots, no Thai tone marks: 'แต๊ม' and 'แต้ม ' both become 'แตม'. */
function shiftCmpNorm(s) {
  return String(s == null ? '' : s).toLowerCase().replace(/[\s.\u0E48-\u0E4C]/g, '');
}

function shiftCmpHour(log) {
  var period = String((log && log.TimePeriod) || '');
  if (/^\d{1,2}:/.test(period)) return Number(period.split(':')[0]);
  var ts = String((log && log.Timestamp) || '');
  var m = /\s(\d{1,2}):/.exec(ts);
  return m ? Number(m[1]) : -1;
}

function shiftCmpDnFromText(v) {
  var s = String(v || '').toLowerCase();
  if (s.indexOf('night') === 0 || s === 'n' || s === 'ดึก') return 'night';
  if (s.indexOf('day') === 0 || s === 'd' || s === 'เช้า') return 'day';
  return '';
}

function shiftCmpAB(v) {
  var s = String(v || '').trim().toUpperCase();
  return (s === 'A' || s === 'B') ? s : '';
}

function shiftCmpDate(v) {
  var s = String(v || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function shiftCmpWeekday(dateKey) {
  var p = dateKey.split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getDay();
}

function shiftCmpMinutesBetween(a, b) {
  var ta = new Date(String(a).replace(' ', 'T')).getTime();
  var tb = new Date(String(b).replace(' ', 'T')).getTime();
  if (isNaN(ta) || isNaN(tb)) return null;
  return (ta - tb) / 60000;
}

/** Identity resolver built from the Users sheet. */
function shiftCmpBuildPeople(users) {
  var byAlias = {};
  var ambiguous = {};
  var people = {};

  function addAlias(alias, key) {
    if (!alias || alias.length < 2) return;
    if (byAlias[alias] && byAlias[alias] !== key) { ambiguous[alias] = true; return; }
    byAlias[alias] = key;
  }

  users.forEach(function(u) {
    var id = String(u.EmployeeID == null ? '' : u.EmployeeID).trim();
    if (!id) return;
    people[id] = {
      id: id, name: String(u.Name || id).trim(), role: String(u.Role || ''), userShift: shiftCmpAB(u.Shift),
      active: isActiveValue(u.Active), known: true, aliases: {}
    };
  });
  // IDs first so a username always wins over someone else's display name.
  Object.keys(people).forEach(function(id) { addAlias(shiftCmpNorm(id), id); });
  Object.keys(people).forEach(function(id) {
    var name = people[id].name;
    addAlias(shiftCmpNorm(name), id);
    // "NCN0514 Kritsada" / "67143 วรรณกร": the part after the employee code.
    var m = /^[A-Za-z]{0,4}\d{3,}\s+(.+)$/.exec(name);
    if (m) addAlias(shiftCmpNorm(m[1]), id);
  });
  Object.keys(ambiguous).forEach(function(a) { if (people[byAlias[a]] && shiftCmpNorm(byAlias[a]) === a) return; delete byAlias[a]; });

  function resolve(id, name) {
    var candidates = [shiftCmpNorm(id), shiftCmpNorm(name)];
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      if (c && byAlias[c]) {
        var key = byAlias[c];
        if (id) people[key].aliases[String(id).trim()] = true;
        if (name) people[key].aliases[String(name).trim()] = true;
        return people[key];
      }
    }
    var label = String(name || id || '').trim();
    var k = '~' + shiftCmpNorm(label);
    if (k === '~') return null;
    if (!people[k]) people[k] = { id: k, name: label, role: '', userShift: '', active: true, known: false, aliases: {} };
    people[k].aliases[label] = true;
    return people[k];
  }

  return { people: people, resolve: resolve };
}

function shiftCmpNewAgg() { return { qty: 0, cells: 0, piSum: 0, good: 0, ng: 0 }; }

/**
 * Admins get everything. Anyone else who may open the Dashboard (e.g. the shop-floor TV
 * account, whose TV Mode rotates to this board) gets the team-level comparison only:
 * no per-person rows and no supervisor scores.
 * The computed result is cached for 20 minutes per range (the TV asks every 10 minutes);
 * opts.fresh skips the cache.
 */
function getShiftComparison(token, range, opts) {
  var user = validateSession(token);
  if (!user) return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  var isAdmin = String(user.role) === 'admin';
  if (!isAdmin && !(user.permissions && user.permissions.dashboard)) return { success: false, message: 'ไม่มีสิทธิ์เข้าถึง' };
  opts = opts || {};

  var r = resolveDashboardDateRange(range || 'month');
  var cacheKey = 'shiftcmp_v1_' + r.dateFrom + '_' + r.dateTo;
  var cache = null, result = null;
  try { cache = CacheService.getScriptCache(); } catch (e) { cache = null; }
  if (cache && !opts.fresh) {
    try { var hit = cache.get(cacheKey); if (hit) result = JSON.parse(hit); } catch (e) { result = null; }
  }
  if (!result) {
    result = shiftCmpCompute(r);
    if (cache) { try { cache.put(cacheKey, JSON.stringify(result), 20 * 60); } catch (e) {} }
  }
  result.evaluations = isAdmin ? shiftCmpReadEvaluations(Number(String(result.range.to).slice(0, 4))) :
    { year: Number(String(result.range.to).slice(0, 4)), items: SHIFT_EVAL_ITEMS, rows: {} };
  result.teamOnly = !isAdmin;
  if (!isAdmin) result.people = [];
  return result;
}

function shiftCmpCompute(r) {
  var dateFrom = r.dateFrom, dateTo = r.dateTo;
  var inRange = function(d) { return d && d >= dateFrom && d <= dateTo; };

  var machineCap = {};
  shiftCmpRows('Machines').forEach(function(m) { machineCap[String(m.MachineID)] = Number(m.Capacity) || 0; });

  var readCutoff = r.isAllTime ? null : productionLogReadCutoff({ dateFrom: dateFrom });
  var prodRows = readCutoff ? getRowsSince('ProductionLog', 'Timestamp', readCutoff) : getAllRows('ProductionLog');
  prodRows = prodRows.filter(function(row) {
    var st = String(row.Status || '');
    return inRange(shiftCmpDate(row.Date)) && (st === 'completed' || st === 'sort-adjust');
  });

  // --- 1st pass: which A/B shift ran each work day × Day/Night (for logs without A/B) ---
  var dnVotes = {};
  prodRows.forEach(function(row) {
    var ab = shiftCmpAB(row.Shift);
    if (!ab || String(row.Status) !== 'completed') return;
    var h = shiftCmpHour(row);
    if (h < 0) return;
    var key = shiftCmpDate(row.Date) + '|' + ((h >= 8 && h < 20) ? 'day' : 'night');
    if (!dnVotes[key]) dnVotes[key] = { A: 0, B: 0 };
    dnVotes[key][ab] += 1;
  });
  function shiftFor(dateKey, dn) {
    var v = dnVotes[dateKey + '|' + dn];
    if (!v || (!v.A && !v.B)) return '';
    return v.A >= v.B ? 'A' : 'B';
  }
  function resolveShift(abValue, dateKey, dn) {
    return shiftCmpAB(abValue) || (dn ? shiftFor(dateKey, dn) : '');
  }

  var users = shiftCmpRows('Users');
  var idx = shiftCmpBuildPeople(users);
  var pstat = {};
  function P(person) {
    if (!person) return null;
    if (!pstat[person.id]) {
      pstat[person.id] = {
        shiftVotes: { A: 0, B: 0 }, dates: {}, prodRows: 0, prodQty: 0, timedQty: 0, onTimeQty: 0, lumpRows: 0,
        dailyChecks: 0, ok1: 0, machineChecks: 0, fiveS: 0, fiveSEnd: 0, fiveSScore: 0, fiveSScored: 0,
        sortRounds: 0, sortGood: 0, sortDefect: 0, sortDates: {}, tickets: 0
      };
    }
    return pstat[person.id];
  }
  function touch(ps, ab, dateKey) {
    if (!ps) return;
    if (ab) ps.shiftVotes[ab] += 1;
    if (dateKey) ps.dates[dateKey] = true;
  }

  // --- 2nd pass: production cells + quality + record timeliness ---
  var cells = {};
  function newQuality() { return { good: 0, processNg: 0, excludedNg: 0, lugNg: 0, screwNg: 0, sortLug: 0, sortScrew: 0, sortBoth: 0, reasons: {} }; }
  var quality = { A: newQuality(), B: newQuality() };
  var timing = { A: { timedQty: 0, onTimeQty: 0, lumpQty: 0, rows: 0, lumpRows: 0 }, B: { timedQty: 0, onTimeQty: 0, lumpQty: 0, rows: 0, lumpRows: 0 } };
  var monthNg = {};

  prodRows.forEach(function(row) {
    var dateKey = shiftCmpDate(row.Date);
    var h = shiftCmpHour(row);
    var dn = h < 0 ? '' : ((h >= 8 && h < 20) ? 'day' : 'night');
    var ab = resolveShift(row.Shift, dateKey, dn);
    if (!ab) return;
    var qty = Number(row.ActualQty) || 0;
    var ng = Number(row.DefectQty) || 0;
    var machine = String(row.MachineID || '-');
    var month = dateKey.slice(0, 7);

    // Part-level NG (same rule as the Dashboard's % NG (พาร์ท)): an assembled NG piece
    // breaks one Lug and one Screw; a Lug-only / Screw-only piece breaks one part.
    var split = splitDefectByComponent(row);
    var parts = partNgCounts(split);
    var q = quality[ab];
    q.good += qty; q.lugNg += parts.lug; q.screwNg += parts.screw;
    // Process NG (the shift's own work): machine rejects on completed rows, minus test
    // pieces and old stock found under the machine, plus assembled (Lug+Screw) NG that
    // sorting found later. Lug-only / Screw-only found by sorting is mostly incoming
    // material and is kept apart.
    var proc = 0;
    if (String(row.Status) === 'completed') {
      if (ng > 0) {
        var reason = normalizeNgReason(row.Remark);
        if (SHIFT_CMP_NOT_SHIFT_NG.indexOf(reason) !== -1) q.excludedNg += ng;
        else { proc = ng; q.reasons[reason] = (q.reasons[reason] || 0) + ng; }
      }
    } else {
      q.sortLug += split.Lug; q.sortScrew += split.Screw; q.sortBoth += split['Lug+Screw'];
      proc = split['Lug+Screw'];
      if (proc > 0) q.reasons['คัดแยกเจอ Lug+Screw เสีย'] = (q.reasons['คัดแยกเจอ Lug+Screw เสีย'] || 0) + proc;
    }
    q.processNg += proc;
    if (!monthNg[month]) monthNg[month] = { A: { good: 0, processNg: 0, lugNg: 0, screwNg: 0 }, B: { good: 0, processNg: 0, lugNg: 0, screwNg: 0 } };
    var mq = monthNg[month][ab];
    mq.good += qty; mq.processNg += proc; mq.lugNg += parts.lug; mq.screwNg += parts.screw;

    if (String(row.Status) !== 'completed') return;

    var key = dateKey + '|' + machine + '|' + ab;
    var c = cells[key];
    if (!c) c = cells[key] = { date: dateKey, machine: machine, shift: ab, qty: 0, day: 0, night: 0, products: {}, lastOffset: -1, good: 0, ng: 0 };
    c.qty += qty; c.good += qty; c.ng += proc;
    var prod = String(row.ProductCode || '-');
    c.products[prod] = (c.products[prod] || 0) + qty;
    if (dn) c[dn] += 1;

    var cap = machineCap[machine] || 0;
    var lumped = cap > 0 && qty > cap * SHIFT_CMP_LUMP_FACTOR;
    var t = timing[ab];
    t.rows += 1;
    if (lumped) { t.lumpRows += 1; t.lumpQty += qty; }
    var person = idx.resolve(row.EmployeeID, row.EmployeeName);
    var ps = P(person);
    touch(ps, ab, dateKey);
    if (ps) { ps.prodRows += 1; ps.prodQty += qty; if (lumped) ps.lumpRows += 1; }

    if (h >= 0 && /^\d{1,2}:/.test(String(row.TimePeriod || ''))) {
      // Period end = the next whole hour on the calendar day of that hour.
      var base = dateKey;
      if (h < 8) {
        var p = dateKey.split('-');
        var d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + 1));
        base = d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
      }
      var endTs = base + ' ' + ('0' + h).slice(-2) + ':59:59';
      var lag = shiftCmpMinutesBetween(row.Timestamp, endTs);
      var onTime = lag !== null && lag <= 60 && !lumped;
      t.timedQty += qty; if (onTime) t.onTimeQty += qty;
      if (ps) { ps.timedQty += qty; if (onTime) ps.onTimeQty += qty; }
      var offset = dn === 'day' ? (h - 8) : ((h - 20 + 24) % 24);
      if (offset > c.lastOffset) c.lastOffset = offset;
    }
  });

  // --- cells → Productivity Index ---
  var cellList = Object.keys(cells).map(function(k) {
    var c = cells[k];
    c.dn = c.day >= c.night ? 'day' : 'night';
    c.ot = c.lastOffset >= 10; // still recording in the last two hours of a 12-hour shift
    var best = '-', bestQty = -1;
    Object.keys(c.products).forEach(function(p) { if (c.products[p] > bestQty) { best = p; bestQty = c.products[p]; } });
    c.product = best;
    c.group = c.product + '|' + c.dn + '|' + (c.ot ? 'ot' : 'normal');
    return c;
  }).filter(function(c) { return c.qty > 0; });

  var groups = {};
  cellList.forEach(function(c) {
    if (!groups[c.group]) groups[c.group] = { qty: 0, n: 0 };
    groups[c.group].qty += c.qty; groups[c.group].n += 1;
  });
  cellList.forEach(function(c) {
    var g = groups[c.group];
    c.pi = g.n ? (c.qty / (g.qty / g.n)) * 100 : 100;
  });

  var shifts = { A: shiftCmpNewAgg(), B: shiftCmpNewAgg() };
  var monthly = {}, byProduct = {}, byMachine = {}, byDN = {}, byOT = {}, byWeekday = {};
  var workDays = { A: {}, B: {} };
  var dnDays = { A: { day: {}, night: {} }, B: { day: {}, night: {} } };
  function addTo(map, key, c) {
    if (!map[key]) map[key] = { A: shiftCmpNewAgg(), B: shiftCmpNewAgg() };
    var a = map[key][c.shift];
    a.qty += c.qty; a.cells += 1; a.piSum += c.pi; a.good += c.good; a.ng += c.ng;
  }
  cellList.forEach(function(c) {
    var a = shifts[c.shift];
    a.qty += c.qty; a.cells += 1; a.piSum += c.pi; a.good += c.good; a.ng += c.ng;
    addTo(monthly, c.date.slice(0, 7), c);
    addTo(byProduct, c.product, c);
    addTo(byMachine, c.machine, c);
    addTo(byDN, c.dn, c);
    addTo(byOT, c.ot ? 'ot' : 'normal', c);
    addTo(byWeekday, String(shiftCmpWeekday(c.date)), c);
    workDays[c.shift][c.date] = true;
    dnDays[c.shift][c.dn][c.date] = true;
  });
  var groupList = Object.keys(groups).map(function(k) {
    var p = k.split('|');
    return { product: p[0], dn: p[1], ot: p[2] === 'ot', cells: groups[k].n, avgQty: Math.round(groups[k].qty / groups[k].n) };
  });

  // Cell lookup for discipline coverage (date|machine|shift → true), and per-day sets.
  function cellsSince(ab, start) {
    return cellList.filter(function(c) { return c.shift === ab && (!start || c.date >= start); });
  }
  function firstDate(rows, field) {
    var min = '';
    rows.forEach(function(x) { var d = shiftCmpDate(x[field || 'Date']); if (d && (!min || d < min)) min = d; });
    return min;
  }

  var dataStart = { production: firstDate(prodRows) };
  var discipline = { A: {}, B: {} };

  // Daily Check (hourly machine check sheet)
  var dcAll = shiftCmpRows('DailyCheckLog').filter(function(x) { return String(x.Status || 'active') !== 'cancelled' && String(x.Status || 'active') !== 'deleted'; });
  dataStart.dailyCheck = firstDate(dcAll);
  var dcSeen = {};
  dcAll.forEach(function(x) {
    var d = shiftCmpDate(x.Date);
    if (!inRange(d)) return;
    var ab = resolveShift(x.Shift, d, shiftCmpDnFromText(x.ShiftDN));
    if (!ab) return;
    var k = d + '|' + x.MachineID + '|' + ab + '|' + x.TimePeriod;
    var ps = P(idx.resolve(x.RecordedBy, x.RecorderName));
    touch(ps, ab, d);
    if (ps) ps.dailyChecks += 1;
    if (dcSeen[k]) return;
    dcSeen[k] = ab;
  });
  ['A', 'B'].forEach(function(ab) {
    var base = dataStart.dailyCheck ? cellsSince(ab, dataStart.dailyCheck) : [];
    var done = 0;
    var cellKeys = {};
    base.forEach(function(c) { cellKeys[c.date + '|' + c.machine + '|' + ab] = true; });
    Object.keys(dcSeen).forEach(function(k) {
      var p = k.split('|');
      if (cellKeys[p[0] + '|' + p[1] + '|' + p[2]]) done += 1;
    });
    discipline[ab].dailyCheck = { done: Math.min(done, base.length * SHIFT_CMP_DAILY_CHECKS_PER_CELL), expected: base.length * SHIFT_CMP_DAILY_CHECKS_PER_CELL };
  });

  // OK 1st piece / Machine check: at least one per machine × shift × day that ran.
  function perCellCoverage(rows, abField, dnField, personFn, counterField, extra) {
    dataStart[counterField] = firstDate(rows);
    var hit = {};
    var extraCount = { A: 0, B: 0 };
    rows.forEach(function(x) {
      var d = shiftCmpDate(x.Date);
      if (!inRange(d)) return;
      var dn = shiftCmpDnFromText(x[dnField]) || (function() { var h = shiftCmpHour({ Timestamp: x.Timestamp }); return h < 0 ? '' : (h >= 8 && h < 20 ? 'day' : 'night'); })();
      var ab = resolveShift(x[abField], d, dn);
      if (!ab) return;
      hit[d + '|' + x.MachineID + '|' + ab] = true;
      var ps = P(personFn(x));
      touch(ps, ab, d);
      if (ps) ps[counterField] += 1;
      if (extra && extra(x)) extraCount[ab] += 1;
    });
    ['A', 'B'].forEach(function(ab) {
      var base = dataStart[counterField] ? cellsSince(ab, dataStart[counterField]) : [];
      var done = base.filter(function(c) { return hit[c.date + '|' + c.machine + '|' + ab]; }).length;
      discipline[ab][counterField] = { done: done, expected: base.length, flagged: extraCount[ab] };
    });
  }
  perCellCoverage(shiftCmpRows('Ok1stPartLog'), 'Shift', 'ShiftDN',
    function(x) { return idx.resolve(x.RecordedBy, x.RecorderName); }, 'ok1',
    function(x) { return String(x.Result || '').toUpperCase() === 'NG'; });
  perCellCoverage(shiftCmpRows('MachineCheckLog').filter(function(x) { return String(x.Status || 'active') === 'active'; }), 'Shift', 'ShiftDN',
    function(x) { return idx.resolve(x.InspectorID, x.InspectorName); }, 'machineChecks',
    function(x) { return String(x.Result || '').toUpperCase() === 'FAIL'; });

  // 5S (machine area) and end-of-shift 5S: one per work day of the shift.
  function fiveSCoverage(rows, field) {
    rows = rows.filter(function(x) { return String(x.Status || '') !== 'rejected' && String(x.Status || '') !== 'cancelled'; });
    dataStart[field] = firstDate(rows);
    var hit = { A: {}, B: {} };
    var score = { A: { sum: 0, n: 0 }, B: { sum: 0, n: 0 } };
    rows.forEach(function(x) {
      var d = shiftCmpDate(x.Date);
      if (!inRange(d)) return;
      var ab = shiftCmpAB(x.Shift);
      if (!ab) return;
      hit[ab][d] = true;
      var sc = Number(x.Score);
      if (sc > 0) { score[ab].sum += sc; score[ab].n += 1; }
      var ps = P(idx.resolve(x.DoneBy, x.DoneByName));
      touch(ps, ab, d);
      if (ps) { ps[field] += 1; if (sc > 0) { ps.fiveSScore += sc; ps.fiveSScored += 1; } }
    });
    ['A', 'B'].forEach(function(ab) {
      var days = Object.keys(workDays[ab]).filter(function(d) { return dataStart[field] && d >= dataStart[field]; });
      var done = days.filter(function(d) { return hit[ab][d]; }).length;
      discipline[ab][field] = { done: done, expected: days.length, avgScore: score[ab].n ? score[ab].sum / score[ab].n : null };
    });
  }
  fiveSCoverage(shiftCmpRows('FiveSLog'), 'fiveS');
  fiveSCoverage(shiftCmpRows('FiveSEndLog'), 'fiveSEnd');

  // Timely, hour-by-hour production entry.
  ['A', 'B'].forEach(function(ab) {
    var t = timing[ab];
    discipline[ab].onTime = { done: t.onTimeQty, expected: t.timedQty, rows: t.rows, lumpRows: t.lumpRows, lumpQty: t.lumpQty };
  });

  // Breakdowns & alarms (machine care) — shift from ShiftAB, else work day + Day/Night.
  var care = { A: { tickets: 0, downtime: 0, alarms: 0 }, B: { tickets: 0, downtime: 0, alarms: 0 } };
  shiftCmpRows('MaintenanceLog').forEach(function(x) {
    if (String(x.IssueType || '') !== 'breakdown') return;
    var d = shiftCmpDate(x.Date);
    if (!inRange(d)) return;
    var dn = shiftCmpDnFromText(x.ShiftDN);
    if (!dn) { var h = shiftCmpHour({ Timestamp: x.Timestamp }); dn = h < 0 ? '' : (h >= 8 && h < 20 ? 'day' : 'night'); }
    var ab = resolveShift(x.ShiftAB, d, dn);
    if (!ab) return;
    care[ab].tickets += 1;
    care[ab].downtime += Math.min(Number(x.DowntimeMinutes) || 0, SHIFT_CMP_DOWNTIME_CAP_MIN);
    var ps = P(idx.resolve(x.ReportedBy, x.ReporterName));
    touch(ps, ab, d);
    if (ps) ps.tickets += 1;
  });
  shiftCmpRows('AlarmLog').forEach(function(x) {
    var d = shiftCmpDate(x.Date);
    if (!inRange(d)) return;
    var ab = resolveShift(x.ShiftAB, d, shiftCmpDnFromText(x.Shift));
    if (!ab) return;
    care[ab].alarms += Number(x.Count) || 1;
  });

  // Sorting: where NG was found (FG = escaped the line) and sorter output.
  var sortingFound = { A: {}, B: {} };
  shiftCmpRows('SortingLog').forEach(function(x) {
    var d = shiftCmpDate(x.Date);
    if (!inRange(d)) return;
    var ab = resolveShift(x.Shift, d, shiftCmpDnFromText(x.ShiftDN));
    if (!ab) return;
    var fp = String(x.FoundProcess || '-');
    if (!sortingFound[ab][fp]) sortingFound[ab][fp] = { jobs: 0, total: 0, defect: 0, lug: 0, screw: 0, screwLug: 0 };
    var s = sortingFound[ab][fp];
    s.jobs += 1; s.total += Number(x.TotalQty) || 0; s.defect += Number(x.DefectQty) || 0;
    s.lug += Number(x.DefectLug) || 0; s.screw += Number(x.DefectScrew) || 0; s.screwLug += Number(x.DefectScrewLug) || 0;
  });
  shiftCmpRows('SortingRounds').forEach(function(x) {
    if (String(x.Status || '') === 'voided') return;
    var d = shiftCmpDate(x.WorkDate);
    if (!inRange(d)) return;
    var ab = resolveShift(x.Shift, d, shiftCmpDnFromText(x.ShiftDN));
    var ps = P(idx.resolve(x.EmployeeID, x.EmployeeName));
    if (!ps) return;
    touch(ps, ab, d);
    ps.sortRounds += 1;
    ps.sortGood += Number(x.GoodQty) || 0;
    ps.sortDefect += (Number(x.DefectLug) || 0) + (Number(x.DefectScrew) || 0) + (Number(x.DefectScrewLug) || 0);
    ps.sortDates[d] = true;
  });

  // --- people ---
  var people = Object.keys(pstat).map(function(id) {
    var person = idx.people[id];
    var s = pstat[id];
    var shift = person.userShift || (s.shiftVotes.A === s.shiftVotes.B ? '' : (s.shiftVotes.A > s.shiftVotes.B ? 'A' : 'B'));
    var dates = Object.keys(s.dates).sort();
    var first = dates[0] || '', last = dates[dates.length - 1] || '';
    // Work days of the person's shift between their first and last record, so someone
    // who joined (or started using the app) mid-year is not judged on the whole year.
    var spanDays = shift ? Object.keys(workDays[shift]).filter(function(d) { return d >= first && d <= last; }).length : 0;
    return {
      id: person.known ? person.id : '', key: id, name: person.name, role: person.role, active: person.active, known: person.known,
      shift: shift, shiftSource: person.userShift ? 'users' : 'records', shiftVotes: s.shiftVotes,
      aliases: Object.keys(person.aliases).filter(function(a) { return a !== person.name && a !== person.id; }),
      activeDays: dates.length, firstDate: first, lastDate: last, spanWorkDays: spanDays,
      prodRows: s.prodRows, prodQty: s.prodQty, timedQty: s.timedQty, onTimeQty: s.onTimeQty, lumpRows: s.lumpRows,
      dailyChecks: s.dailyChecks, ok1: s.ok1, machineChecks: s.machineChecks,
      fiveS: s.fiveS, fiveSEnd: s.fiveSEnd, fiveSAvg: s.fiveSScored ? s.fiveSScore / s.fiveSScored : null,
      sortRounds: s.sortRounds, sortGood: s.sortGood, sortDefect: s.sortDefect, sortDays: Object.keys(s.sortDates).length,
      tickets: s.tickets
    };
  }).sort(function(a, b) { return b.activeDays - a.activeDays; });

  function mapToList(map) {
    return Object.keys(map).sort().map(function(k) { return { key: k, A: map[k].A, B: map[k].B }; });
  }

  return {
    success: true,
    range: { from: dateFrom, to: dateTo },
    generatedAt: formatDate(new Date()),
    shifts: shifts,
    workDays: { A: Object.keys(workDays.A).length, B: Object.keys(workDays.B).length },
    dnDays: {
      A: { day: Object.keys(dnDays.A.day).length, night: Object.keys(dnDays.A.night).length },
      B: { day: Object.keys(dnDays.B.day).length, night: Object.keys(dnDays.B.night).length }
    },
    groups: groupList,
    monthly: mapToList(monthly),
    monthNg: Object.keys(monthNg).sort().map(function(k) { return { key: k, A: monthNg[k].A, B: monthNg[k].B }; }),
    byProduct: mapToList(byProduct),
    byMachine: mapToList(byMachine),
    byDN: mapToList(byDN),
    byOT: mapToList(byOT),
    byWeekday: mapToList(byWeekday),
    quality: quality,
    sortingFound: sortingFound,
    discipline: discipline,
    care: care,
    dataStart: dataStart,
    people: people
  };
}

function shiftCmpReadEvaluations(year) {
  var out = { year: year, items: SHIFT_EVAL_ITEMS, rows: {} };
  shiftCmpRows(SHIFT_EVAL_SHEET).forEach(function(x) {
    if (Number(x.Year) !== Number(year)) return;
    var scores = ['S1', 'S2', 'S3', 'S4', 'S5'].map(function(k) { var n = Number(x[k]); return n >= 1 && n <= 5 ? n : null; });
    out.rows[String(x.EmployeeID)] = { scores: scores, note: String(x.Note || ''), updatedAt: String(x.UpdatedAt || ''), updatedBy: String(x.UpdatedBy || '') };
  });
  return out;
}

/** Save one person's supervisor scores (1–5 for each item, blank = not rated) for a year. */
function saveShiftEvaluation(token, data) {
  var auth = shiftCmpRequireAdmin(token);
  if (auth.error) return auth.error;
  data = data || {};
  var year = Number(data.year);
  var employeeId = String(data.employeeId || '').trim();
  if (!(year >= 2000 && year <= 2100) || !employeeId) return { success: false, message: 'ข้อมูลไม่ครบ (ปี / พนักงาน)' };
  var scores = (data.scores || []).slice(0, 5);
  while (scores.length < 5) scores.push(null);
  scores = scores.map(function(n) { n = Number(n); return n >= 1 && n <= 5 ? Math.round(n) : ''; });

  ensureSheetExists(SHIFT_EVAL_SHEET, SHIFT_EVAL_HEADERS);
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var key = year + '|' + employeeId;
    var row = {
      EvalKey: key, Year: year, EmployeeID: employeeId,
      EmployeeName: String(data.employeeName || '').slice(0, 100), Shift: shiftCmpAB(data.shift),
      S1: scores[0], S2: scores[1], S3: scores[2], S4: scores[3], S5: scores[4],
      Note: String(data.note || '').slice(0, 500), UpdatedAt: formatDate(new Date()), UpdatedBy: auth.user.name || auth.user.employeeId
    };
    if (findRow(SHIFT_EVAL_SHEET, 'EvalKey', key)) {
      var updates = {};
      Object.keys(row).forEach(function(k) { if (k !== 'EvalKey') updates[k] = row[k]; });
      updateRow(SHIFT_EVAL_SHEET, 'EvalKey', key, updates);
    } else {
      appendRow(SHIFT_EVAL_SHEET, row);
    }
  } finally {
    lock.releaseLock();
  }
  return { success: true };
}
