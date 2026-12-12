/**
 * Dashboard Data Analysis Service
 */

/**
 * Turn the dashboard's dateRange argument ('all' | 'today' | 'week' | 'month' |
 * { from, to }) into yyyy-mm-dd bounds. Shared by every report that must cover the
 * same days as the dashboard (getDashboardData, getManpowerReport).
 * For 'all', dateFrom is '0000-01-01' and isAllTime is true: callers decide whether
 * to narrow it (the dashboard does, to the earliest logged day) or not filter at all.
 */
function resolveDashboardDateRange(dateRange) {
  var dateFrom, dateTo;
  var today = getWorkDate(new Date());
  var isAllTime = false;

  switch (dateRange) {
    case 'all':
      // Everything ever recorded: the start is the earliest work date in the log, worked
      // out below once the rows are read, so the day-by-day series is not stretched back
      // to a date with no data.
      isAllTime = true;
      dateFrom = '0000-01-01';
      dateTo = today;
      break;
    case 'today':
      dateFrom = today;
      dateTo = today;
      break;
    case 'week':
      dateFrom = formatDateOnly(getWeekStart());
      dateTo = today;
      break;
    case 'month':
      dateFrom = formatDateOnly(getMonthStart());
      dateTo = today;
      break;
    default:
      if (dateRange && dateRange.from && dateRange.to) {
        dateFrom = dateRange.from;
        dateTo = dateRange.to;
      } else {
        dateFrom = today;
        dateTo = today;
      }
  }
  return { dateFrom: dateFrom, dateTo: dateTo, today: today, isAllTime: isAllTime };
}

function getDashboardData(token, dateRange, shiftABFilter, shiftDNFilter, productFilter, jobOrderFilter) {
  // Read each sheet once for the whole dashboard (see withSheetReadMemo).
  return withSheetReadMemo(function() {
    return buildDashboardData_(token, dateRange, shiftABFilter, shiftDNFilter, productFilter, jobOrderFilter);
  });
}

function buildDashboardData_(token, dateRange, shiftABFilter, shiftDNFilter, productFilter, jobOrderFilter) {
  var user = validateSession(token);
  if (!user) {
    return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  }

  var resolvedRange = resolveDashboardDateRange(dateRange);
  var dateFrom = resolvedRange.dateFrom;
  var dateTo = resolvedRange.dateTo;
  var today = resolvedRange.today;
  var isAllTime = resolvedRange.isAllTime;

  // Production data
  // Read only the tail of the log that can hold the range (same bound the history
  // query uses) rather than every row ever recorded.
  var readCutoff = isAllTime ? null : productionLogReadCutoff({ dateFrom: dateFrom });
  var productionLogs = (readCutoff ? getRowsSince('ProductionLog', 'Timestamp', readCutoff) : getAllRows('ProductionLog'))
    .filter(function(row) {
      return row.Date >= dateFrom && row.Date <= dateTo && row.Status !== 'cancelled';
    });
  if (isAllTime) {
    var earliest = '';
    productionLogs.forEach(function(row) {
      var d = String(row.Date || '');
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && (!earliest || d < earliest)) earliest = d;
    });
    dateFrom = earliest || today;
  }

  if (shiftABFilter && shiftABFilter !== 'all') {
    productionLogs = productionLogs.filter(function(log) {
      return String(log.Shift || '') === String(shiftABFilter);
    });
  }

  if (shiftDNFilter && shiftDNFilter !== 'all') {
    productionLogs = productionLogs.filter(function(log) {
      return detectShiftBucketFromLog(log) === shiftDNFilter;
    });
  }

  if (productFilter && productFilter !== 'all') {
    productionLogs = productionLogs.filter(function(log) {
      return String(log.ProductCode || '') === String(productFilter);
    });
  }

  if (jobOrderFilter && jobOrderFilter !== 'all') {
    productionLogs = productionLogs.filter(function(log) {
      if (isUnassignedJobOrderFilter(jobOrderFilter)) return !String(log.JobOrderID || '').trim();
      return String(log.JobOrderID || '') === String(jobOrderFilter);
    });
  }

  // Capacity map (used for capacity-aligned plan calculations)
  var machineMap = {};
  getMachines().forEach(function(m) {
    machineMap[m.machineId] = m;
  });

  function getPlanQtyFromCapacity(log) {
    if (String(log.Status) === 'sort-adjust') return 0; // sorting adjustment rows carry no planned capacity
    var cap = (machineMap[log.MachineID] && Number(machineMap[log.MachineID].capacity)) || 0;
    if (cap > 0) return cap; // hourly planned qty aligned to machine capacity
    return Number(log.PlannedQty) || 0; // fallback for machines without configured capacity
  }

  // KPI calculations
  var totalOutput = 0;
  var totalPlanned = 0;
  var totalDefect = 0;
  var partNgTotal = newPartNg();

  productionLogs.forEach(function(log) {
    totalOutput += Number(log.ActualQty) || 0;
    totalPlanned += getPlanQtyFromCapacity(log);
    totalDefect += Number(log.DefectQty) || 0;
    // Split once per log; the per-machine and symptom loops below reuse it.
    log.__split = splitDefectByComponent(log);
    addPartNg(partNgTotal, log.ActualQty, log.__split);
  });

  // % NG is counted per part (see partNgRates), not as NG pieces / output.
  var defectRate = finalizePartNg(partNgTotal).rate;
  var achievementRate = totalPlanned > 0 ? ((totalOutput / totalPlanned) * 100).toFixed(1) : 0;

  // Production by machine
  var rangeDaysCount = (function() {
    var start = new Date(String(dateFrom) + 'T00:00:00');
    var end = new Date(String(dateTo) + 'T00:00:00');
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end.getTime() < start.getTime()) {
      return 0;
    }
    var oneDayMs = 24 * 60 * 60 * 1000;
    return Math.floor((end.getTime() - start.getTime()) / oneDayMs) + 1;
  })();
  var netHoursPerDayForRange = getNetHoursPerDay(shiftDNFilter);
  var scheduledHoursInRange = rangeDaysCount * netHoursPerDayForRange;

  // (machineId|date) cells where Lug/Screw ran out — excluded from OEE entirely
  var stockoutMap = getStockoutMachineDays(dateFrom, dateTo);
  var byMachine = {};
  productionLogs.forEach(function(log) {
    if (!byMachine[log.MachineID]) {
      byMachine[log.MachineID] = {
        planned: 0,
        actual: 0,
        defect: 0,
        entries: 0,
        productiveHours: 0,
        loggedHours: 0,
        scheduledHours: scheduledHoursInRange,
        otHours: 0,
        workingHours: 0,
        _hourKeys: {},
        _productiveHourKeys: {},
        capacity: 0,
        capacityTotal: 0,
        oeeRate: 0,
        oeeActual: 0,
        oeeCapacityTotal: 0,
        stockoutDays: 0,
        countedDays: 0,
        _oeeDay: {},
        _partNg: newPartNg()
      };
    }
    var bm = byMachine[log.MachineID];
    var actual = Number(log.ActualQty) || 0;
    var defect = Number(log.DefectQty) || 0;
    bm.planned += getPlanQtyFromCapacity(log);
    bm.actual += actual;
    bm.defect += defect;
    bm.entries++;
    addPartNg(bm._partNg, actual, log.__split);

    // Count logged hours from ProductionLog (used for OT auto-detection)
    var hourKey = String(log.Date || '') + '|' + String(log.TimePeriod || '');
    if (hourKey !== '|') {
      if (!bm._hourKeys[hourKey]) {
        bm._hourKeys[hourKey] = true;
        bm.loggedHours++;
      }
    }

    // Per-day tracking for OEE: zero-output days and Lug/Screw stockout days are dropped later
    var oeeDayKey = String(log.Date || '');
    if (oeeDayKey) {
      if (!bm._oeeDay[oeeDayKey]) bm._oeeDay[oeeDayKey] = { actual: 0, hourKeys: {} };
      bm._oeeDay[oeeDayKey].actual += actual;
      if (hourKey !== '|') bm._oeeDay[oeeDayKey].hourKeys[hourKey] = true;
    }

    // Keep productiveHours for compatibility/analytics
    if ((actual + defect) > 0 && hourKey !== '|') {
      if (!bm._productiveHourKeys[hourKey]) {
        bm._productiveHourKeys[hourKey] = true;
        bm.productiveHours++;
      }
    }
  });

  Object.keys(byMachine).forEach(function(mid) {
    var cap = (machineMap[mid] && Number(machineMap[mid].capacity)) || 0;
    var scheduledHours = Number(byMachine[mid].scheduledHours) || 0;
    var loggedHours = Number(byMachine[mid].loggedHours) || 0;
    var otHours = loggedHours > scheduledHours ? (loggedHours - scheduledHours) : 0;
    var workingHours = scheduledHours + otHours; // auto-detect OT by excess logged hours

    byMachine[mid].scheduledHours = scheduledHours;
    byMachine[mid].otHours = otHours;
    byMachine[mid].workingHours = workingHours;
    byMachine[mid].capacity = cap;
    byMachine[mid].capacityTotal = cap * workingHours; // full theoretical capacity (display/planning)

    // OEE counts only (machine, day) cells that produced output AND were not Lug/Screw stockout days
    var oeeActual = 0;
    var oeeLoggedHours = 0;
    var countedDays = 0;
    var dayMap = byMachine[mid]._oeeDay || {};
    Object.keys(dayMap).forEach(function(dKey) {
      if (stockoutMap[mid + '|' + dKey]) return;          // Lug/Screw ran out that day
      var dayInfo = dayMap[dKey];
      if (!(Number(dayInfo.actual) > 0)) return;          // no output that day
      countedDays++;
      oeeActual += Number(dayInfo.actual) || 0;
      oeeLoggedHours += Object.keys(dayInfo.hourKeys || {}).length;
    });
    var oeeScheduledHours = countedDays * netHoursPerDayForRange;
    var oeeOtHours = oeeLoggedHours > oeeScheduledHours ? (oeeLoggedHours - oeeScheduledHours) : 0;
    var oeeWorkingHours = oeeScheduledHours + oeeOtHours;

    byMachine[mid].countedDays = countedDays;
    byMachine[mid].stockoutDays = countStockoutDaysForMachine(stockoutMap, mid);
    byMachine[mid].oeeActual = oeeActual;
    byMachine[mid].oeeWorkingHours = oeeWorkingHours;
    byMachine[mid].oeeCapacityTotal = cap * oeeWorkingHours;
    byMachine[mid].oeeRate = byMachine[mid].oeeCapacityTotal > 0
      ? Number(((oeeActual / byMachine[mid].oeeCapacityTotal) * 100).toFixed(1))
      : 0;

    delete byMachine[mid]._hourKeys;
    delete byMachine[mid]._productiveHourKeys;
    delete byMachine[mid]._oeeDay;
    byMachine[mid].partNg = finalizePartNg(byMachine[mid]._partNg);
    delete byMachine[mid]._partNg;
  });

  // Production by product
  var byProduct = {};
  productionLogs.forEach(function(log) {
    if (!byProduct[log.ProductCode]) {
      byProduct[log.ProductCode] = { planned: 0, actual: 0, defect: 0, _partNg: newPartNg() };
    }
    addPartNg(byProduct[log.ProductCode]._partNg, log.ActualQty, log.__split);
    byProduct[log.ProductCode].planned += getPlanQtyFromCapacity(log);
    byProduct[log.ProductCode].actual += Number(log.ActualQty) || 0;
    byProduct[log.ProductCode].defect += Number(log.DefectQty) || 0;
  });
  Object.keys(byProduct).forEach(function(code) {
    byProduct[code].partNg = finalizePartNg(byProduct[code]._partNg);
    delete byProduct[code]._partNg;
  });

  // Production by shift (A/B)
  // lugNg / screwNg are broken parts (a Lug+Screw piece counts in both); the client turns
  // them into % NG with partNgRate().
  var byShift = {
    A: { actual: 0, planned: 0, defect: 0, lugNg: 0, screwNg: 0 },
    B: { actual: 0, planned: 0, defect: 0, lugNg: 0, screwNg: 0 }
  };
  productionLogs.forEach(function(log) {
    var shift = log.Shift || 'A';
    if (!byShift[shift]) byShift[shift] = { actual: 0, planned: 0, defect: 0, lugNg: 0, screwNg: 0 };
    var parts = partNgCounts(log.__split);
    byShift[shift].actual += Number(log.ActualQty) || 0;
    byShift[shift].planned += getPlanQtyFromCapacity(log);
    byShift[shift].defect += Number(log.DefectQty) || 0;
    byShift[shift].lugNg += parts.lug;
    byShift[shift].screwNg += parts.screw;
  });

  // Daily trend
  var dailyTrend = {};
  var dailyTrendDetails = {};
  try {
    var trendDates = getDateKeysInRange(dateFrom, dateTo);
    var netHoursPerDay = getNetHoursPerDay(shiftDNFilter);
    var machineIds = Object.keys(machineMap);

    // The daily plan is the same every day (capacity x net hours for every installed
    // machine), so work it out once instead of per (day, machine). Materialising a
    // detail object for every machine on every day is what used to make this payload
    // explode on long ranges — a 4-month search shipped thousands of all-zero rows,
    // and the response took long enough to build and transfer that the browser gave
    // up on it. Machine-days with no logs are excluded from OEE anyway, so they are
    // now left out of byMachine entirely and only counted in the day's planned total.
    var plannedByMachine = {};
    var plannedPerDay = 0;
    machineIds.forEach(function(mid) {
      if (machineMap[mid] && machineMap[mid].installed === false) return; // skip uninstalled machines
      var capPerHour = (machineMap[mid] && Number(machineMap[mid].capacity)) || 0;
      var machinePlanned = capPerHour * netHoursPerDay;
      plannedByMachine[mid] = machinePlanned;
      plannedPerDay += machinePlanned;
    });

    trendDates.forEach(function(d) {
      dailyTrend[d] = { actual: 0, planned: plannedPerDay, defect: 0, lugNg: 0, screwNg: 0 };
      dailyTrendDetails[d] = {
        actual: 0,
        planned: plannedPerDay,
        defect: 0,
        lugNg: 0,
        screwNg: 0,
        entries: 0,
        netHoursPerDay: netHoursPerDay,
        byMachine: {}
      };
    });

    productionLogs.forEach(function(log) {
      var dateKey = String(log.Date || '');
      if (!dailyTrend[dateKey]) return;
      var machineId = String(log.MachineID || '-');
      var actualQty = Number(log.ActualQty) || 0;
      var defectQty = Number(log.DefectQty) || 0;
      var hourKey = String(log.TimePeriod || '-');
      var parts = partNgCounts(log.__split);

      dailyTrend[dateKey].actual += actualQty;
      dailyTrend[dateKey].defect += defectQty;
      dailyTrend[dateKey].lugNg += parts.lug;
      dailyTrend[dateKey].screwNg += parts.screw;

      var dayDetail = dailyTrendDetails[dateKey];
      dayDetail.actual += actualQty;
      dayDetail.defect += defectQty;
      dayDetail.lugNg += parts.lug;
      dayDetail.screwNg += parts.screw;
      dayDetail.entries += 1;

      if (!dayDetail.byMachine[machineId]) {
        dayDetail.byMachine[machineId] = {
          entries: 0,
          // Uninstalled/unknown machines are not part of the plan, so they stay at 0.
          planned: Number(plannedByMachine[machineId]) || 0,
          actual: 0,
          defect: 0,
          lugNg: 0,
          screwNg: 0,
          capacityPerHour: (machineMap[machineId] && Number(machineMap[machineId].capacity)) || 0,
          netHours: netHoursPerDay,
          oeeRate: 0,
          hours: {}
        };
      }
      var machineDetail = dayDetail.byMachine[machineId];
      machineDetail.entries += 1;
      machineDetail.actual += actualQty;
      machineDetail.defect += defectQty;
      machineDetail.lugNg += parts.lug;
      machineDetail.screwNg += parts.screw;
      machineDetail.hours[hourKey] = true;
    });

    Object.keys(dailyTrendDetails).forEach(function(d) {
      var byMachineForDay = dailyTrendDetails[d].byMachine || {};
      Object.keys(byMachineForDay).forEach(function(mid) {
        var m = byMachineForDay[mid];
        var isStockout = !!stockoutMap[mid + '|' + d];
        var hasOutput = Number(m.actual) > 0;
        m.stockout = isStockout;
        // Exclude from OEE: Lug/Screw stockout days and zero-output days
        m.excludedFromOee = isStockout || !hasOutput;
        m.oeeRate = m.excludedFromOee
          ? null
          : (Number(m.planned) > 0
              ? Number(((Number(m.actual || 0) / Number(m.planned || 0)) * 100).toFixed(1))
              : 0);
      });
    });
  } catch (trendErr) {
    Logger.log('Daily trend calculation fallback: ' + trendErr.message);
    productionLogs.forEach(function(log) {
      var d = String(log.Date || '');
      if (!d) return;
      if (!dailyTrend[d]) dailyTrend[d] = { actual: 0, planned: 0, defect: 0, lugNg: 0, screwNg: 0 };
      if (!dailyTrendDetails[d]) dailyTrendDetails[d] = { actual: 0, planned: 0, defect: 0, lugNg: 0, screwNg: 0, entries: 0, byMachine: {} };
      var plannedQty = getPlanQtyFromCapacity(log);
      var actualQty = Number(log.ActualQty) || 0;
      var defectQty = Number(log.DefectQty) || 0;
      var fbParts = partNgCounts(log.__split);
      dailyTrend[d].actual += actualQty;
      dailyTrend[d].planned += plannedQty;
      dailyTrend[d].defect += defectQty;
      dailyTrend[d].lugNg += fbParts.lug;
      dailyTrend[d].screwNg += fbParts.screw;
      dailyTrendDetails[d].actual += actualQty;
      dailyTrendDetails[d].planned += plannedQty;
      dailyTrendDetails[d].defect += defectQty;
      dailyTrendDetails[d].lugNg += fbParts.lug;
      dailyTrendDetails[d].screwNg += fbParts.screw;
      dailyTrendDetails[d].entries += 1;
    });
  }

  // Daily actual output by product, with a machine dimension so the dashboard can
  // share its model and machine selectors between the NG and production charts.
  var dailyProductionByProduct = {};
  var dailyProductionByMachineProduct = {};
  productionLogs.forEach(function(log) {
    var dateKey = String(log.Date || '');
    if (!dateKey) return;
    var productCode = String(log.ProductCode || '-');
    var machineId = String(log.MachineID || '-');
    var actualQty = Number(log.ActualQty) || 0;
    if (!dailyProductionByProduct[productCode]) dailyProductionByProduct[productCode] = {};
    dailyProductionByProduct[productCode][dateKey] = (dailyProductionByProduct[productCode][dateKey] || 0) + actualQty;
    if (!dailyProductionByMachineProduct[machineId]) dailyProductionByMachineProduct[machineId] = {};
    if (!dailyProductionByMachineProduct[machineId][productCode]) dailyProductionByMachineProduct[machineId][productCode] = {};
    dailyProductionByMachineProduct[machineId][productCode][dateKey] =
      (dailyProductionByMachineProduct[machineId][productCode][dateKey] || 0) + actualQty;
  });

  // NG breakdown by defect reason (Remark = "อาการ"), overall totals and daily history
  var ngByReason = {};
  var ngByReasonDaily = {};
  // Daily NG history split by product, with an additional machine dimension for the
  // chart's independent product and machine selectors.
  var ngByReasonDailyByProduct = {};
  var ngByReasonDailyByMachineProduct = {};
  // Per machine, split by what broke, for the Pareto chart:
  // { machineId: { reason: { Lug, Screw, 'Lug+Screw', 'อื่นๆ' } } }
  var ngByReasonComponentByMachine = {};
  // Daily split by what broke, overall and per machine, for the part-stacked history chart:
  // { date: { Lug, ... } } and { machineId: { date: { Lug, ... } } }
  var ngDailyComponent = {};
  var ngDailyComponentByMachine = {};
  var ngDailyComponentByProduct = {};
  var ngDailyComponentByMachineProduct = {};
  function addComponentSplit(target, split) {
    QC_SUMMARY_TYPES.forEach(function(type) {
      target[type] = (target[type] || 0) + (split[type] || 0);
    });
  }
  // And the daily history per machine: { machineId: { date: { reason: qty } } }
  var ngByReasonDailyByMachine = {};
  // Same symptoms split by what broke: { reason: { Lug, Screw, 'Lug+Screw', 'อื่นๆ' } }
  var ngByReasonComponent = {};
  productionLogs.forEach(function(log) {
    var defectQty = Number(log.DefectQty) || 0;
    if (defectQty <= 0) return;
    var reason = normalizeNgReason(log.Remark);
    var d = String(log.Date || '');
    var ngProduct = String(log.ProductCode || '-');
    ngByReason[reason] = (ngByReason[reason] || 0) + defectQty;
    var ngMachine = String(log.MachineID || '-');
    var split = log.__split || splitDefectByComponent(log);
    if (!ngByReasonComponentByMachine[ngMachine]) ngByReasonComponentByMachine[ngMachine] = {};
    if (!ngByReasonComponentByMachine[ngMachine][reason]) ngByReasonComponentByMachine[ngMachine][reason] = {};
    addComponentSplit(ngByReasonComponentByMachine[ngMachine][reason], split);
    if (!ngByReasonComponent[reason]) ngByReasonComponent[reason] = { Lug: 0, Screw: 0, 'Lug+Screw': 0, 'อื่นๆ': 0 };
    QC_SUMMARY_TYPES.forEach(function(type) {
      ngByReasonComponent[reason][type] += split[type] || 0;
    });
    if (d) {
      if (!ngByReasonDaily[d]) ngByReasonDaily[d] = {};
      ngByReasonDaily[d][reason] = (ngByReasonDaily[d][reason] || 0) + defectQty;
      if (!ngByReasonDailyByProduct[ngProduct]) ngByReasonDailyByProduct[ngProduct] = {};
      if (!ngByReasonDailyByProduct[ngProduct][d]) ngByReasonDailyByProduct[ngProduct][d] = {};
      ngByReasonDailyByProduct[ngProduct][d][reason] = (ngByReasonDailyByProduct[ngProduct][d][reason] || 0) + defectQty;
      if (!ngByReasonDailyByMachine[ngMachine]) ngByReasonDailyByMachine[ngMachine] = {};
      if (!ngByReasonDailyByMachine[ngMachine][d]) ngByReasonDailyByMachine[ngMachine][d] = {};
      ngByReasonDailyByMachine[ngMachine][d][reason] = (ngByReasonDailyByMachine[ngMachine][d][reason] || 0) + defectQty;
      if (!ngByReasonDailyByMachineProduct[ngMachine]) ngByReasonDailyByMachineProduct[ngMachine] = {};
      if (!ngByReasonDailyByMachineProduct[ngMachine][ngProduct]) ngByReasonDailyByMachineProduct[ngMachine][ngProduct] = {};
      if (!ngByReasonDailyByMachineProduct[ngMachine][ngProduct][d]) ngByReasonDailyByMachineProduct[ngMachine][ngProduct][d] = {};
      ngByReasonDailyByMachineProduct[ngMachine][ngProduct][d][reason] = (ngByReasonDailyByMachineProduct[ngMachine][ngProduct][d][reason] || 0) + defectQty;
      if (!ngDailyComponent[d]) ngDailyComponent[d] = {};
      addComponentSplit(ngDailyComponent[d], split);
      if (!ngDailyComponentByProduct[ngProduct]) ngDailyComponentByProduct[ngProduct] = {};
      if (!ngDailyComponentByProduct[ngProduct][d]) ngDailyComponentByProduct[ngProduct][d] = {};
      addComponentSplit(ngDailyComponentByProduct[ngProduct][d], split);
      if (!ngDailyComponentByMachine[ngMachine]) ngDailyComponentByMachine[ngMachine] = {};
      if (!ngDailyComponentByMachine[ngMachine][d]) ngDailyComponentByMachine[ngMachine][d] = {};
      addComponentSplit(ngDailyComponentByMachine[ngMachine][d], split);
      if (!ngDailyComponentByMachineProduct[ngMachine]) ngDailyComponentByMachineProduct[ngMachine] = {};
      if (!ngDailyComponentByMachineProduct[ngMachine][ngProduct]) ngDailyComponentByMachineProduct[ngMachine][ngProduct] = {};
      if (!ngDailyComponentByMachineProduct[ngMachine][ngProduct][d]) ngDailyComponentByMachineProduct[ngMachine][ngProduct][d] = {};
      addComponentSplit(ngDailyComponentByMachineProduct[ngMachine][ngProduct][d], split);
    }
  });

  // Maintenance summary
  var maintenanceSummary = getMaintenanceSummary(dateFrom, dateTo, shiftABFilter, shiftDNFilter);

  // Job Order progress joins production entries and sorting results under the
  // same report range. Legacy rows without JobOrderID are grouped under an
  // explicit "unassigned" row so they remain visible in the dashboard.
  var byJobOrder = getJobOrderDashboardData(
    productionLogs, dateFrom, dateTo, shiftABFilter, shiftDNFilter, productFilter, jobOrderFilter
  );
  var jobOrderMarkers = getJobOrderTimelineMarkers(productionLogs, dateFrom, dateTo, productFilter, jobOrderFilter);

  // Machine status
  var machines = getMachines();
  var runningMachines = machines.filter(function(m) { return m.status === 'running'; }).length;
  var machineUtilization = machines.length > 0 ? ((runningMachines / machines.length) * 100).toFixed(1) : 0;

  // Top employees
  var byEmployee = {};
  productionLogs.forEach(function(log) {
    if (!byEmployee[log.EmployeeName]) {
      byEmployee[log.EmployeeName] = 0;
    }
    byEmployee[log.EmployeeName] += Number(log.ActualQty) || 0;
  });

  return {
    success: true,
    dateRange: { from: dateFrom, to: dateTo },
    kpi: {
      totalOutput: totalOutput,
      totalPlanned: totalPlanned,
      totalDefect: totalDefect,
      defectRate: Number(defectRate),
      achievementRate: Number(achievementRate),
      machineUtilization: Number(machineUtilization),
      openTickets: maintenanceSummary.openTickets,
      totalEntries: productionLogs.length
    },
    partNg: finalizePartNg(partNgTotal),
    byMachine: byMachine,
    byProduct: byProduct,
    byJobOrder: byJobOrder,
    jobOrderMarkers: jobOrderMarkers,
    byShift: byShift,
    dailyTrend: dailyTrend,
    dailyTrendDetails: dailyTrendDetails,
    dailyProductionByProduct: dailyProductionByProduct,
    dailyProductionByMachineProduct: dailyProductionByMachineProduct,
    ngByReason: ngByReason,
    ngByReasonDaily: ngByReasonDaily,
    ngByReasonDailyByProduct: ngByReasonDailyByProduct,
    ngByReasonDailyByMachineProduct: ngByReasonDailyByMachineProduct,
    ngByReasonComponentByMachine: ngByReasonComponentByMachine,
    ngDailyComponent: ngDailyComponent,
    ngDailyComponentByMachine: ngDailyComponentByMachine,
    ngDailyComponentByProduct: ngDailyComponentByProduct,
    ngDailyComponentByMachineProduct: ngDailyComponentByMachineProduct,
    ngByReasonDailyByMachine: ngByReasonDailyByMachine,
    ngByReasonComponent: ngByReasonComponent,
    maintenance: maintenanceSummary,
    byEmployee: byEmployee
  };
}

// Sorting adjustments write a unique JobID into Remark
// ("ปรับยอดจากการคัดแยก STJ-... (กล่องเหลือง)"), which would make every job its own
// Pareto category (or export symptom row). The Remark stays as written, since it is the
// only link back to the sorting job, but NG transferred from sorting is a thread-damage
// (งานปีนเกลียว) defect, so it is counted under that symptom — old rows and new alike.
var SORTING_ADJUST_NG_REASON = 'งานปีนเกลียว';

function normalizeNgReason(remark) {
  var reason = String(remark || '').trim();
  if (!reason) return 'ไม่ระบุอาการ';
  if (/^ปรับยอดจากการคัดแยก/.test(reason)) return SORTING_ADJUST_NG_REASON;
  return reason;
}

/**
 * Sorting adjustments recorded before DefectDetails became JSON stored their split as a
 * display string built by postSortingProductionAdjustment — parts of "Lug: N",
 * "Screw: N" and "Screw+Lug: N" joined by ", ". That text still holds the per-round
 * split, so rebuilding the component map the JSON rows produce lets historical rows
 * itemize identically without rewriting anything in the sheet.
 *
 * Returns null unless every fragment matches that exact shape, so unrelated free text in
 * DefectDetails is left to the caller's "no component breakdown" fallback rather than
 * being partially parsed into wrong numbers.
 */
function parseLegacySortingDefectDetails(raw) {
  var text = String(raw || '').trim();
  if (!text) return null;

  var labelToCode = { 'lug': 'LUG', 'screw': 'SCREW', 'screw+lug': 'SCREWLUG', 'lug+screw': 'SCREWLUG' };
  var parts = text.split(',');
  var details = {};

  for (var i = 0; i < parts.length; i++) {
    var m = String(parts[i]).match(/^\s*([A-Za-z]+(?:\+[A-Za-z]+)?)\s*:\s*(\d+)\s*$/);
    if (!m) return null;
    var code = labelToCode[m[1].toLowerCase()];
    if (!code) return null;
    var qty = Number(m[2]) || 0;
    if (qty <= 0) continue;
    details[code] = {
      componentName: m[1],
      qty: (details[code] ? details[code].qty : 0) + qty
    };
  }

  return Object.keys(details).length ? details : null;
}

// Component-type columns of the QC export's symptom summary, in display order.
var QC_SUMMARY_TYPES = ['Lug', 'Screw', 'Lug+Screw', 'อื่นๆ'];

/**
 * Component type of one DefectDetails entry: 'Lug', 'Screw', 'Lug+Screw' or 'อื่นๆ'.
 * Shared by the QC export and the dashboard so both classify identically.
 */
function classifyDefectComponent(componentName, componentCode) {
  var n = String(componentName || componentCode || '').toLowerCase();
  var hasLug = n.indexOf('lug') !== -1;
  var hasScrew = n.indexOf('screw') !== -1;
  if (hasLug && hasScrew) return 'Lug+Screw';
  if (hasLug) return 'Lug';
  if (hasScrew) return 'Screw';
  return 'อื่นๆ';
}

/**
 * One log's NG quantity split by component type, { Lug, Screw, 'Lug+Screw', 'อื่นๆ' }.
 * Rows without a usable DefectDetails breakdown, and any quantity the breakdown does
 * not account for, land in 'อื่นๆ' so the split always adds up to the row's DefectQty.
 */
function splitDefectByComponent(log) {
  var split = { Lug: 0, Screw: 0, 'Lug+Screw': 0, 'อื่นๆ': 0 };
  var defectQty = Number(log && log.DefectQty) || 0;
  if (defectQty <= 0) return split;

  var details = {};
  if (log.DefectDetails) {
    try { details = JSON.parse(String(log.DefectDetails)); } catch (e) { details = {}; }
    if (!details || typeof details !== 'object') details = {};
    if (!Object.keys(details).length) details = parseLegacySortingDefectDetails(log.DefectDetails) || {};
  }

  var accounted = 0;
  Object.keys(details).forEach(function(code) {
    var d = details[code] || {};
    var q = Number(d.qty) || 0;
    if (q <= 0) return;
    split[classifyDefectComponent(d.componentName, code)] += q;
    accounted += q;
  });
  if (accounted < defectQty) split['อื่นๆ'] += defectQty - accounted;
  return split;
}

/**
 * Part-level NG. One piece = one Lug + one Screw, and a defect is counted against the
 * part that broke: Lug-only -> 1 Lug, Screw-only -> 1 Screw, Lug+Screw -> 1 of each.
 * Rates are in partNgRates(); NG with no part recorded ('อื่นๆ') is kept apart and left
 * out of every rate.
 */
function newPartNg() {
  return { good: 0, lugOnly: 0, screwOnly: 0, both: 0, unspecified: 0 };
}

function addPartNg(acc, actual, split) {
  acc.good += Number(actual) || 0;
  acc.lugOnly += split.Lug || 0;
  acc.screwOnly += split.Screw || 0;
  acc.both += split['Lug+Screw'] || 0;
  acc.unspecified += split['อื่นๆ'] || 0;
}

function finalizePartNg(acc) {
  var lugNg = acc.lugOnly + acc.both;
  var screwNg = acc.screwOnly + acc.both;
  return Object.assign({
    good: acc.good,
    lugOnly: acc.lugOnly,
    screwOnly: acc.screwOnly,
    both: acc.both,
    unspecified: acc.unspecified
  }, partNgRates(acc.good, lugNg, screwNg));
}

/**
 * Part-count NG rates. A good set holds 1 Lug + 1 Screw, so each part is judged against
 * its own pool of good + broken parts, and the overall rate against both pools together:
 *   % Lug   = lugNg   / (lugNg   + good)
 *   % Screw = screwNg / (screwNg + good)
 *   % NG    = (lugNg + screwNg) / (lugNg + screwNg + 2 * good)
 * `good` is the count of good sets. Mirrored by partNgRate() in dashboard.html — keep the
 * two in step.
 */
function partNgRates(good, lugNg, screwNg) {
  function pct(n, d) { return d > 0 ? Number(((n / d) * 100).toFixed(2)) : 0; }
  good = Number(good) || 0;
  var lugUsed = good + lugNg;
  var screwUsed = good + screwNg;
  return {
    lugNg: lugNg,
    screwNg: screwNg,
    partNg: lugNg + screwNg,
    lugUsed: lugUsed,
    screwUsed: screwUsed,
    partsUsed: lugUsed + screwUsed,
    lugRate: pct(lugNg, lugUsed),
    screwRate: pct(screwNg, screwUsed),
    rate: pct(lugNg + screwNg, lugUsed + screwUsed)
  };
}

/** Lug and Screw parts broken in one log's split (a Lug+Screw piece counts in both). */
function partNgCounts(split) {
  split = split || {};
  return {
    lug: (split.Lug || 0) + (split['Lug+Screw'] || 0),
    screw: (split.Screw || 0) + (split['Lug+Screw'] || 0)
  };
}

/**
 * ProductionLog.Timestamp as a lexicographically comparable 'yyyy-MM-dd HH:mm:ss' key.
 * Rows are written as that exact string, but a sheet can hand one back as a Date, so
 * both are normalised to the same shape before any range comparison.
 */
function productionTimestampKey(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss');
  }
  return String(value || '').trim();
}

/**
 * A 24-hour 'HH:mm' bound from a time input, or `fallback` when it is empty or
 * malformed. Seconds are appended by the caller, which decides whether the bound
 * opens or closes its minute.
 */
function normalizeExportTime(value, fallback) {
  var m = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  var hour = Number(m[1]);
  var minute = Number(m[2]);
  if (hour > 23 || minute > 59) return fallback;
  return (hour < 10 ? '0' + hour : String(hour)) + ':' + m[2];
}

/**
 * One CSV line for a summary block below the QC export's itemised table, right-padded
 * with empty cells to `columnCount` so the file stays rectangular. Cells are written
 * from the first column, keeping each label next to its own figures.
 */
function buildCsvLine(cells, columnCount, esc) {
  var padded = cells.slice();
  while (padded.length < columnCount) padded.push('');
  return padded.map(esc).join(',') + '\n';
}

/**
 * Render the QC export's "สรุปตามอาการ" block as a cross-tab: one row per symptom,
 * one column per component type, plus a per-symptom total and a closing totals row.
 * Symptoms are ordered by total descending so the biggest problem reads first.
 *
 * Every line is padded to the main table's column count (`columnCount`) so the block
 * lines up with the itemised rows above it when the CSV is opened in a spreadsheet.
 */
function buildSymptomPivotCsv(symptomBreakdown, symptomOrder, columnCount, esc) {
  function typeQty(bucket, type) {
    return (bucket && Number(bucket[type])) || 0;
  }
  function symptomTotal(bucket) {
    var sum = 0;
    for (var i = 0; i < QC_SUMMARY_TYPES.length; i++) {
      sum += typeQty(bucket, QC_SUMMARY_TYPES[i]);
    }
    return sum;
  }
  function line(cells) {
    return buildCsvLine(cells, columnCount, esc);
  }

  var out = line(['สรุปตามอาการ'].concat(QC_SUMMARY_TYPES).concat(['รวม']));

  var ordered = (symptomOrder || []).slice().sort(function(a, b) {
    return symptomTotal(symptomBreakdown[b]) - symptomTotal(symptomBreakdown[a]);
  });

  var typeTotals = {};
  var grandTotal = 0;

  for (var s = 0; s < ordered.length; s++) {
    var bucket = symptomBreakdown[ordered[s]];
    var cells = [ordered[s]];
    for (var t = 0; t < QC_SUMMARY_TYPES.length; t++) {
      var type = QC_SUMMARY_TYPES[t];
      var qty = typeQty(bucket, type);
      typeTotals[type] = (typeTotals[type] || 0) + qty;
      cells.push(qty);
    }
    var rowTotal = symptomTotal(bucket);
    grandTotal += rowTotal;
    cells.push(rowTotal);
    out += line(cells);
  }

  var totalCells = ['รวมทั้งหมด'];
  for (var ti = 0; ti < QC_SUMMARY_TYPES.length; ti++) {
    totalCells.push(typeTotals[QC_SUMMARY_TYPES[ti]] || 0);
  }
  totalCells.push(grandTotal);
  out += line(totalCells);

  return out;
}

function detectShiftBucketFromLog(log) {
  var period = String((log && log.TimePeriod) || '');
  var hour = -1;
  if (period && period.indexOf(':') > 0) {
    hour = Number(period.split(':')[0]);
  }
  if (isNaN(hour) || hour < 0) {
    try {
      hour = Number(String((log && log.Timestamp) || '').split(' ')[1].split(':')[0]);
    } catch (e) { hour = -1; }
  }
  if (hour < 0) return '';
  return (hour >= 8 && hour < 20) ? 'day' : 'night';
}

function getScheduledHoursFromLogs(productionLogs, shiftDNFilter) {
  var logs = Array.isArray(productionLogs) ? productionLogs : [];
  if (!logs.length) return 0;
  var mode = String(shiftDNFilter || 'all').toLowerCase();
  var dayNetHours = 10.5;
  var nightNetHours = 10.5;
  var byDate = {};

  logs.forEach(function(log) {
    var d = String((log && log.Date) || '');
    if (!d) return;
    var bucket = detectShiftBucketFromLog(log);
    if (!bucket) return;
    if (!byDate[d]) byDate[d] = { day: false, night: false };
    byDate[d][bucket] = true;
  });

  var dates = Object.keys(byDate);
  if (!dates.length) return 0;

  if (mode === 'day') {
    return dates.filter(function(d) { return byDate[d].day; }).length * dayNetHours;
  }
  if (mode === 'night') {
    return dates.filter(function(d) { return byDate[d].night; }).length * nightNetHours;
  }

  var total = 0;
  dates.forEach(function(d) {
    if (byDate[d].day) total += dayNetHours;
    if (byDate[d].night) total += nightNetHours;
  });
  return total;
}

function getNetHoursPerDay(shiftDNFilter) {
  var mode = String(shiftDNFilter || 'all').toLowerCase();
  var dayNetHours = 10.5;
  var nightNetHours = 10.5;
  if (mode === 'day') return dayNetHours;
  if (mode === 'night') return nightNetHours;
  return dayNetHours + nightNetHours;
}

function getDateKeysInRange(dateFrom, dateTo) {
  var start = new Date(String(dateFrom) + 'T00:00:00');
  var end = new Date(String(dateTo) + 'T00:00:00');
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end.getTime() < start.getTime()) {
    return [];
  }
  var result = [];
  var cursor = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime()) {
    result.push(Utilities.formatDate(cursor, 'Asia/Bangkok', 'yyyy-MM-dd'));
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

function getNetHoursPerDay(shiftDNFilter) {
  var mode = String(shiftDNFilter || 'all').toLowerCase();
  var dayNetHours = 10.5;
  var nightNetHours = 10.5;
  if (mode === 'day') return dayNetHours;
  if (mode === 'night') return nightNetHours;
  return dayNetHours + nightNetHours;
}

function getDateKeysInRange(dateFrom, dateTo) {
  var start = new Date(String(dateFrom) + 'T00:00:00');
  var end = new Date(String(dateTo) + 'T00:00:00');
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end.getTime() < start.getTime()) {
    return [];
  }
  var result = [];
  var cursor = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime()) {
    result.push(Utilities.formatDate(cursor, 'Asia/Bangkok', 'yyyy-MM-dd'));
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

function getNetHoursPerDay(shiftDNFilter) {
  var mode = String(shiftDNFilter || 'all').toLowerCase();
  var dayNetHours = 10.5;
  var nightNetHours = 10.5;
  if (mode === 'day') return dayNetHours;
  if (mode === 'night') return nightNetHours;
  return dayNetHours + nightNetHours;
}

function getDateKeysInRange(dateFrom, dateTo) {
  var start = new Date(String(dateFrom) + 'T00:00:00');
  var end = new Date(String(dateTo) + 'T00:00:00');
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end.getTime() < start.getTime()) {
    return [];
  }
  var result = [];
  var cursor = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime()) {
    result.push(Utilities.formatDate(cursor, 'Asia/Bangkok', 'yyyy-MM-dd'));
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

function getNetHoursPerDay(shiftDNFilter) {
  var mode = String(shiftDNFilter || 'all').toLowerCase();
  var dayNetHours = 10.5;
  var nightNetHours = 10.5;
  if (mode === 'day') return dayNetHours;
  if (mode === 'night') return nightNetHours;
  return dayNetHours + nightNetHours;
}

function getDateKeysInRange(dateFrom, dateTo) {
  var start = new Date(String(dateFrom) + 'T00:00:00');
  var end = new Date(String(dateTo) + 'T00:00:00');
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end.getTime() < start.getTime()) {
    return [];
  }
  var result = [];
  var cursor = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime()) {
    result.push(Utilities.formatDate(cursor, 'Asia/Bangkok', 'yyyy-MM-dd'));
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

function getNetHoursPerDay(shiftDNFilter) {
  var mode = String(shiftDNFilter || 'all').toLowerCase();
  var dayNetHours = 10.5;
  var nightNetHours = 10.5;
  if (mode === 'day') return dayNetHours;
  if (mode === 'night') return nightNetHours;
  return dayNetHours + nightNetHours;
}

function getDateKeysInRange(dateFrom, dateTo) {
  var start = new Date(String(dateFrom) + 'T00:00:00');
  var end = new Date(String(dateTo) + 'T00:00:00');
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end.getTime() < start.getTime()) {
    return [];
  }
  var result = [];
  var cursor = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime()) {
    result.push(Utilities.formatDate(cursor, 'Asia/Bangkok', 'yyyy-MM-dd'));
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

function getNetHoursPerDay(shiftDNFilter) {
  var mode = String(shiftDNFilter || 'all').toLowerCase();
  var dayNetHours = 10.5;
  var nightNetHours = 10.5;
  if (mode === 'day') return dayNetHours;
  if (mode === 'night') return nightNetHours;
  return dayNetHours + nightNetHours;
}

function getDateKeysInRange(dateFrom, dateTo) {
  var start = new Date(String(dateFrom) + 'T00:00:00');
  var end = new Date(String(dateTo) + 'T00:00:00');
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end.getTime() < start.getTime()) {
    return [];
  }
  var result = [];
  var cursor = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime()) {
    result.push(Utilities.formatDate(cursor, 'Asia/Bangkok', 'yyyy-MM-dd'));
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

function getSortedProductionData(token, sortField, sortOrder, filters) {
  filters = filters || {};
  var logs = getProductionHistory(token, filters);

  if (filters.shiftAB && filters.shiftAB !== 'all') {
    var targetAB = String(filters.shiftAB || '');
    logs = logs.filter(function(log) {
      return String(log.Shift || '') === targetAB;
    });
  }

  if (filters.shiftDN && filters.shiftDN !== 'all') {
    var targetDN = String(filters.shiftDN || '').toLowerCase();
    logs = logs.filter(function(log) {
      return detectShiftBucketFromLog(log) === targetDN;
    });
  }

  if (sortField) {
    logs.sort(function(a, b) {
      var valA = a[sortField];
      var valB = b[sortField];

      if (!isNaN(Number(valA)) && !isNaN(Number(valB))) {
        valA = Number(valA);
        valB = Number(valB);
      }

      if (sortOrder === 'desc') {
        return valA > valB ? -1 : valA < valB ? 1 : 0;
      }
      return valA > valB ? 1 : valA < valB ? -1 : 0;
    });
  }

  // A months-long range can hold tens of thousands of rows; shipping them all through
  // Apps Script is what stalled the dashboard. Callers that only display the table
  // pass a limit and get the first N rows in the requested order.
  var limit = Number(filters.limit) || 0;
  if (limit > 0 && logs.length > limit) logs = logs.slice(0, limit);

  return logs;
}

function exportProductionCSV(token, dateFrom, dateTo) {
  var user = validateSession(token);
  if (!user) {
    return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  }
  if (!hasRole(token, 'supervisor')) {
    return { success: false, message: 'ไม่มีสิทธิ์เข้าถึง' };
  }

  var logs = getProductionHistory(token, { dateFrom: dateFrom, dateTo: dateTo });

  if (logs.length === 0) {
    return { success: false, message: 'ไม่พบข้อมูล' };
  }

  var headers = ['Date', 'Shift', 'EmployeeName', 'MachineID', 'ProductCode', 'JobOrderID', 'PlannedQty', 'ActualQty', 'DefectQty', 'Status', 'Remark'];
  var csv = headers.join(',') + '\n';

  logs.forEach(function(log) {
    var row = headers.map(function(h) {
      var val = String(log[h] || '');
      if (val.indexOf(',') !== -1 || val.indexOf('"') !== -1) {
        val = '"' + val.replace(/"/g, '""') + '"';
      }
      return val;
    });
    csv += row.join(',') + '\n';
  });

  return { success: true, csv: csv, filename: 'production_' + dateFrom + '_' + dateTo + '.csv' };
}

/**
 * Export the production NG (defect) list for QC, ITEMISED one row per defect item.
 * The DefectDetails JSON ({ componentCode: { componentName, qty } }) is expanded
 * into readable columns so QC can hand the list to the customer (no raw JSON).
 * Rows with no component breakdown fall back to a single line with the NG total.
 * Sorting adjustment rows (Status 'sort-adjust') are included too — their DefectDetails
 * is written as Lug/Screw/Screw+Lug component entries, same shape as production rows,
 * so they itemize and classify the same way. Their Remark carries a unique sorting
 * JobID, so it is normalized (normalizeNgReason) for symptom-summary grouping — the
 * per-row "หมายเหตุ" column still shows the raw remark for traceability.
 *
 * dateMode picks which field dateFrom/dateTo are matched against:
 * - 'workDate' (default): ProductionLog.Date, the work day the entry is attributed
 *   to. This can be hand-corrected (e.g. sorting adjustments backdated to the day
 *   the defect was actually produced), so it may not match the day it was logged.
 * - 'timestamp': ProductionLog.Timestamp, i.e. when someone actually pressed save —
 *   useful when QC wants what was recorded in a window rather than what work day it
 *   was attributed to. Only this mode accepts timeFrom/timeTo ('HH:mm', 24-hour),
 *   which narrow the range within the first and last day; they default to the whole
 *   day. Work dates carry no time of day, so the workDate mode ignores them.
 */
function exportQCDefectCSV(token, dateFrom, dateTo, dateMode, timeFrom, timeTo) {
  var user = validateSession(token);
  if (!user) {
    return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  }
  if (!dateFrom || !dateTo) {
    return { success: false, message: 'กรุณาเลือกช่วงวันที่' };
  }

  var useTimestamp = String(dateMode || '').toLowerCase() === 'timestamp';
  var fromTime = normalizeExportTime(timeFrom, '00:00');
  var toTime = normalizeExportTime(timeTo, '23:59');
  var logs;
  if (useTimestamp) {
    // Timestamps are stored as 'yyyy-MM-dd HH:mm:ss', which sorts lexicographically,
    // so the window compares as plain strings. The closing bound takes :59 seconds so
    // the final minute is included whole.
    var fromKey = dateFrom + ' ' + fromTime + ':00';
    var toKey = dateTo + ' ' + toTime + ':59';
    if (fromKey > toKey) {
      return { success: false, message: 'ช่วงวันที่/เวลาไม่ถูกต้อง' };
    }
    var cutoff = new Date(String(dateFrom) + 'T00:00:00');
    var rawLogs = isNaN(cutoff.getTime()) ? getAllRows('ProductionLog') : getRowsSince('ProductionLog', 'Timestamp', cutoff);
    logs = rawLogs.filter(function(log) {
      var key = productionTimestampKey(log.Timestamp);
      return key >= fromKey && key <= toKey;
    });
  } else {
    logs = getProductionHistory(token, { dateFrom: dateFrom, dateTo: dateTo });
  }

  var headers = ['วันที่', 'กะ', 'รหัสสินค้า', 'Job Order', 'เครื่อง', 'รหัส Component', 'ชื่อ Component', 'ประเภท', 'จำนวนเสีย (pcs)', 'ผู้บันทึก', 'หมายเหตุ', 'เลขที่บันทึก'];

  function esc(v) {
    var s = String(v == null ? '' : v);
    if (s.indexOf(',') !== -1 || s.indexOf('"') !== -1 || s.indexOf('\n') !== -1) {
      s = '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  var classifyComponent = classifyDefectComponent;

  var rows = [];
  var totalQty = 0;
  var totalLug = 0;
  var totalScrew = 0;
  var totalScrewLug = 0;
  // symptomBreakdown[remark] = { Lug: 0, Screw: 0, 'Lug+Screw': 0, 'อื่นๆ': 0 }
  var symptomBreakdown = {};
  var symptomOrder = [];

  for (var i = 0; i < logs.length; i++) {
    var log = logs[i];
    var defectQty = Number(log.DefectQty) || 0;
    if (defectQty <= 0) continue;
    if (String(log.Status) === 'cancelled') continue;

    var remark = normalizeNgReason(log.Remark);

    var details = {};
    if (log.DefectDetails) {
      try { details = JSON.parse(String(log.DefectDetails)); } catch (e) { details = {}; }
      if (!details || typeof details !== 'object') details = {};
      // Sorting rows written before DefectDetails became JSON still carry their split
      // as text; recover it so historical rows itemize like the JSON ones.
      if (!Object.keys(details).length) {
        details = parseLegacySortingDefectDetails(log.DefectDetails) || {};
      }
    }

    var compCodes = [];
    if (details && typeof details === 'object') {
      for (var k in details) {
        if (details.hasOwnProperty(k)) compCodes.push(k);
      }
    }

    if (compCodes.length > 0) {
      for (var c = 0; c < compCodes.length; c++) {
        var code = compCodes[c];
        var d = details[code] || {};
        var q = Number(d.qty) || 0;
        if (q <= 0) continue;
        var compType = classifyComponent(d.componentName, code);
        totalQty += q;
        if (compType === 'Lug') totalLug += q;
        else if (compType === 'Screw') totalScrew += q;
        else if (compType === 'Lug+Screw') totalScrewLug += q;
        // Accumulate symptom breakdown
        if (!symptomBreakdown[remark]) {
          symptomBreakdown[remark] = { Lug: 0, Screw: 0, 'Lug+Screw': 0, 'อื่นๆ': 0 };
          symptomOrder.push(remark);
        }
        symptomBreakdown[remark][compType] = (symptomBreakdown[remark][compType] || 0) + q;
        rows.push([log.Date, log.Shift, log.ProductCode, log.JobOrderID || '', log.MachineID, code, d.componentName || '', compType, q, log.EmployeeName, log.Remark, log.LogID]);
      }
    } else {
      totalQty += defectQty;
      if (!symptomBreakdown[remark]) {
        symptomBreakdown[remark] = { Lug: 0, Screw: 0, 'Lug+Screw': 0, 'อื่นๆ': 0 };
        symptomOrder.push(remark);
      }
      symptomBreakdown[remark]['อื่นๆ'] += defectQty;
      rows.push([log.Date, log.Shift, log.ProductCode, log.JobOrderID || '', log.MachineID, '-', '(ไม่ระบุ Component)', '-', defectQty, log.EmployeeName, log.Remark, log.LogID]);
    }
  }

  if (rows.length === 0) {
    return { success: false, message: 'ไม่พบรายการ NG ในช่วงวันที่ที่เลือก' };
  }

  rows.sort(function(a, b) {
    if (String(a[0]) < String(b[0])) return -1;
    if (String(a[0]) > String(b[0])) return 1;
    return 0;
  });

  var csv = headers.join(',') + '\n';
  for (var r = 0; r < rows.length; r++) {
    csv += rows[r].map(esc).join(',') + '\n';
  }
  // Totals by type. Written from the first column so each figure sits beside its own
  // label; they used to be pushed out under the itemised table's ประเภท/จำนวน columns,
  // which left the label in column A and its number six columns away.
  csv += buildCsvLine(['รวม Lug', totalLug], headers.length, esc);
  csv += buildCsvLine(['รวม Screw', totalScrew], headers.length, esc);
  csv += buildCsvLine(['รวม Lug+Screw', totalScrewLug], headers.length, esc);
  csv += buildCsvLine(['รวมทั้งหมด', totalQty], headers.length, esc);
  // Symptom breakdown summary — a cross-tab rather than one row per symptom/type pair:
  // component types read across, symptoms read down, so a symptom's Lug / Screw /
  // Lug+Screw split is one line instead of up to four scattered ones.
  csv += '\n';
  csv += buildSymptomPivotCsv(symptomBreakdown, symptomOrder, headers.length, esc);

  return {
    success: true,
    csv: csv,
    rows: rows.length,
    totalQty: totalQty,
    totalLug: totalLug,
    totalScrew: totalScrew,
    totalScrewLug: totalScrewLug,
    // Name a partial-day pull by its window, so two exports of the same day taken at
    // different times do not land on the same filename.
    filename: 'NG_QC_' + dateFrom + '_to_' + dateTo +
      (useTimestamp ? '_by-timestamp' : '') +
      ((useTimestamp && (fromTime !== '00:00' || toTime !== '23:59'))
        ? '_' + fromTime.replace(':', '') + '-' + toTime.replace(':', '')
        : '') +
      '.csv'
  };
}

// === Lug/Screw stockout detection (excluded from OEE) ===

/**
 * Build a set of (machineId|date) cells where Lug/Screw ran out within the range.
 * Detected from MaintenanceLog either by the dedicated "material" issue type
 * or by stockout keywords in the description (backward compatible with old tickets).
 * Returns an object map: { 'LS-04|2026-06-19': true, ... }
 */
function getStockoutMachineDays(dateFrom, dateTo) {
  var map = {};
  try {
    var logs = findRows('MaintenanceLog', function(row) {
      var d = stockoutWorkDate(row);
      return d && d >= dateFrom && d <= dateTo;
    });
    logs.forEach(function(log) {
      if (!isStockoutMaintenanceLog(log)) return;
      var mid = String(log.MachineID || '').trim();
      var d = stockoutWorkDate(log);
      if (!mid || !d) return;
      map[mid + '|' + d] = true;
    });
  } catch (e) {
    // MaintenanceLog may not exist yet — fail open (no exclusions)
    Logger.log('getStockoutMachineDays error: ' + e.message);
  }
  return map;
}

function countStockoutDaysForMachine(stockoutMap, machineId) {
  if (!stockoutMap || !machineId) return 0;
  var prefix = String(machineId) + '|';
  var count = 0;
  Object.keys(stockoutMap).forEach(function(k) {
    if (k.indexOf(prefix) === 0) count++;
  });
  return count;
}

function stockoutWorkDate(log) {
  var d = String((log && log.Date) || '').trim();
  if (d) return d;
  try {
    var ref = parseSheetDateTime(log.Timestamp);
    if (ref) return getWorkDate(ref);
  } catch (e) {}
  return '';
}

function isStockoutMaintenanceLog(log) {
  if (!log) return false;
  var type = String(log.IssueType || '').toLowerCase().trim();
  if (type === 'material' || type === 'stockout') return true;
  return isStockoutDescription(log.Description);
}

/**
 * Heuristic match for "Lug/Screw ran out" written in a free-text description.
 * Requires both an "out/empty" signal and a material reference to avoid
 * false positives (e.g. "ลมหมด" / "เวลาหมด" are not stockouts).
 */
function isStockoutDescription(desc) {
  var s = String(desc || '').toLowerCase();
  if (!s) return false;
  var patterns = [
    /lug[\s\S]{0,20}หมด/, /screw[\s\S]{0,20}หมด/,
    /หมด[\s\S]{0,20}lug/, /หมด[\s\S]{0,20}screw/,
    /วัตถุดิบ[\s\S]{0,20}หมด/, /หมด[\s\S]{0,20}วัตถุดิบ/,
    /วัตถุดิบหมด/, /ของหมด/, /รอวัตถุดิบ/, /ขาดวัตถุดิบ/,
    /ไม่มีวัตถุดิบ/, /ไม่มีของ/,
    /out\s*of\s*stock/, /no\s*material/, /material[\s\S]{0,10}out/, /run[\s\S]{0,5}out/
  ];
  for (var i = 0; i < patterns.length; i++) {
    if (patterns[i].test(s)) return true;
  }
  return false;
}
