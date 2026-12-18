/**
 * H1 Lug&Screw Production Management System
 * Backend API - Returns JSON only (Frontend hosted on GitHub Pages)
 */

// === API Entry Points ===

function doGet(e) {
  var action = (e && e.parameter) ? e.parameter.action : '';
  var token = (e && e.parameter) ? e.parameter.token : '';
  var result;

  try {
    // Handle POST-like actions sent via GET (CORS workaround)
    if (e.parameter && e.parameter.payload) {
      var body = JSON.parse(e.parameter.payload);
      result = handlePostAction(body);
      return ContentService.createTextOutput(JSON.stringify(result))
        .setMimeType(ContentService.MimeType.JSON);
    }

    switch (action) {
      case 'getMachines':
        result = getMachines();
        break;
      case 'getMachineProducts':
        result = getMachineProducts(e.parameter.machineId);
        break;
      case 'getMachineSupplierOptions':
        result = getMachineSupplierOptions(token);
        break;
      case 'getSuppliers':
        result = getSuppliers(token);
        break;
      case 'getMasterDataVersion':
        result = { success: true, version: getMasterDataVersion() };
        break;
      case 'getMachineWithStats':
        result = getMachineWithStats(e.parameter.machineId);
        break;
      case 'getProducts':
        result = getProducts();
        break;
      case 'getProductBOM':
        result = getProductBOM(e.parameter.productCode);
        break;
      case 'getAllProductsWithBOM':
        result = getAllProductsWithBOM();
        break;
      case 'getOpenTickets':
        result = getOpenTickets();
        break;
      case 'getMaintenanceSymptoms':
        result = getMaintenanceSymptoms(token);
        break;
      case 'getProductionHistory':
        var filters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getProductionHistory(token, filters);
        break;
      case 'getTodayProductionByEmployee':
        result = getTodayProductionByEmployee(token);
        break;
      case 'getRecentProductionByEmployee':
        result = getRecentProductionByEmployee(token, e.parameter.days);
        break;
      case 'getProductionFormData':
        var formFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getProductionFormData(token, formFilters, { include: e.parameter.include });
        break;
      case 'getEditableProductionEntries':
        var editFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getEditableProductionEntries(token, editFilters);
        break;
      case 'getJobOrderOptions':
        var joOptionFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getJobOrderOptions(token, joOptionFilters);
        break;
      case 'getMachineJobOrderProgress':
        result = getMachineJobOrderProgress(token);
        break;
      case 'getJobOrderProgress':
        result = getJobOrderProgress(token, e.parameter.jobOrderId);
        break;
      case 'getJobOrders':
        var joFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getJobOrders(token, joFilters);
        break;
      case 'getInbox':
        result = getInbox(token);
        break;
      case 'getActionLogs':
        result = getActionLogs(token, e.parameter.limit);
        break;
      case 'getDashboardData':
        var dateRange = e.parameter.dateRange;
        try { dateRange = JSON.parse(dateRange); } catch(ex) {}
        result = getDashboardData(token, dateRange, e.parameter.shiftAB, e.parameter.shiftDN, e.parameter.productCode, e.parameter.jobOrderId);
        break;
      case 'getShiftComparison':
        var scRange = e.parameter.dateRange;
        try { scRange = JSON.parse(scRange); } catch(ex) {}
        result = getShiftComparison(token, scRange, { fresh: e.parameter.fresh === '1' });
        break;
      case 'getManpowerReport':
        var mpRange = e.parameter.dateRange;
        try { mpRange = JSON.parse(mpRange); } catch(ex) {}
        result = getManpowerReport(token, mpRange);
        break;
      case 'getSortedProductionData':
        var sFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getSortedProductionData(token, e.parameter.sortField, e.parameter.sortOrder, sFilters);
        break;
      case 'exportProductionCSV':
        result = exportProductionCSV(token, e.parameter.dateFrom, e.parameter.dateTo);
        break;
      case 'exportQCDefectCSV':
        result = exportQCDefectCSV(token, e.parameter.dateFrom, e.parameter.dateTo, e.parameter.dateMode, e.parameter.timeFrom, e.parameter.timeTo);
        break;
      case 'getAllUsers':
        result = getAllUsers(token);
        break;
      case 'validateSession':
        result = validateSession(token);
        break;
      case 'getTodayRawMaterials':
        result = getTodayRawMaterials(token);
        break;
      case 'getRawMaterialHistory':
        var rmFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getRawMaterialHistory(token, rmFilters);
        break;
      case 'validateRawMaterial':
        result = validateRawMaterialForMachine(e.parameter.machineId, e.parameter.partCode, e.parameter.partName);
        break;
      case 'getCostPL':
        result = getCostPL(token, e.parameter.yearMonth);
        break;
      case 'getCostDashboard':
        result = getCostDashboard(token, { yearMonth: e.parameter.yearMonth, months: e.parameter.months });
        break;
      case 'getWasteTypes':
        result = getWasteTypes(token);
        break;
      case 'getTodayWaste':
        result = getTodayWaste(token);
        break;
      case 'getWasteHistory':
        var wFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getWasteHistory(token, wFilters);
        break;
      case 'getTodaySortingJobs':
        result = getTodaySortingJobs(token);
        break;
      case 'getSortingJobs':
        var sortFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getSortingJobs(token, sortFilters);
        break;
      case 'getSortingDashboard':
        var sdFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getSortingDashboard(token, sdFilters);
        break;
      case 'getSorterState':
        result = getSorterState(token);
        break;
      case 'getSortingRounds':
        var srFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getSortingRounds(token, srFilters);
        break;
      case 'getSortingTargets':
        result = getSortingTargets(token);
        break;
      case 'getSortingShiftReport':
        var ssrFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getSortingShiftReport(token, ssrFilters);
        break;
      case 'getAlarmTypes':
        result = getAlarmTypes(token);
        break;
      case 'getTodayAlarms':
        result = getTodayAlarms(token);
        break;
      case 'getAlarmHistory':
        var alFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getAlarmHistory(token, alFilters);
        break;
      case 'getAlarmStats':
        var asFilters = e.parameter.filters ? JSON.parse(e.parameter.filters) : {};
        result = getAlarmStats(token, asFilters);
        break;
      case 'getPositions':
        result = getPositions(token);
        break;
      case 'getActiveUsersForLabor':
        result = getActiveUsersForLabor(token);
        break;
      case 'getLaborEmployees':
        result = getLaborEmployees(token);
        break;
      case 'getLaborMonthlyReport':
        result = getLaborMonthlyReport(token, e.parameter.yearMonth);
        break;
      case 'getDailyChecks':
        result = getDailyChecks(token, e.parameter.date);
        break;
      case 'getDailyCheckSummary':
        result = getDailyCheckSummary(token, e.parameter.dateFrom, e.parameter.dateTo);
        break;
      case 'getOk1stPartLog':
        result = getOk1stPartLog(token, e.parameter.machineId, e.parameter.dateFrom, e.parameter.dateTo);
        break;
      case 'getMachineCheckCompliance':
        result = getMachineCheckCompliance(token, e.parameter.dateFrom, e.parameter.dateTo);
        break;
      case 'getMachineCheckLog':
        result = getMachineCheckLog(token, e.parameter.machineId, e.parameter.dateFrom, e.parameter.dateTo);
        break;
      case 'getFiveSWeek':
        result = getFiveSWeek(token, e.parameter.date);
        break;
      case 'getFiveSScores':
        result = getFiveSScores(token, e.parameter.month);
        break;
      default:
        result = { success: false, message: 'Unknown action: ' + action };
    }
  } catch (err) {
    result = { success: false, message: err.message };
  }

  return ContentService.createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonResponse({ success: false, message: 'Invalid JSON body' });
  }

  var result = handlePostAction(body);
  return jsonResponse(result);
}

function handlePostAction(body) {
  var action = body.action || '';
  var token = body.token || '';
  var result;

  try {
    switch (action) {
      case 'login':
        result = authenticateUser(body.employeeId, body.pin);
        break;
      case 'logout':
        result = logout(token);
        break;
      case 'saveShiftEvaluation':
        result = saveShiftEvaluation(token, body.data);
        break;
      case 'submitProduction':
        result = submitProduction(token, body.data);
        break;
      case 'cancelProduction':
        result = cancelProduction(token, body.logId);
        break;
      case 'updateProductionEntry':
        result = updateProductionEntry(token, body.logId, body.updates);
        break;
      case 'requestDeleteProduction':
        result = requestDeleteProduction(token, body.logId, body.reason);
        break;
      case 'approveDeleteProductionRequest':
        result = approveDeleteProductionRequest(token, body.requestId, body.approve, body.note);
        break;
      case 'markInboxRead':
        result = markInboxRead(token, body.inboxId);
        break;
      case 'submitMaintenanceTicket':
        result = submitMaintenanceTicket(token, body.data);
        break;
      case 'backfillMaintenanceShiftAB':
        result = backfillMaintenanceShiftAB(token);
        break;
      case 'updateMaintenanceTicket':
        result = updateMaintenanceTicket(token, body.ticketId, body.updates);
        break;
      case 'deleteMaintenanceTicket':
        result = deleteMaintenanceTicket(token, body.ticketId);
        break;
      case 'updateTicketStatus':
        result = updateTicketStatus(token, body.ticketId, body.status, body.resolution, body.photos, body.resolveTime);
        break;
      case 'updateMachineStatus':
        result = updateMachineStatus(body.machineId, body.status);
        break;
      case 'updateMachineCapacity':
        result = updateMachineCapacity(token, body.machineId, body.capacity);
        break;
      case 'updateMachineInstalled':
        result = updateMachineInstalled(token, body.machineId, body.installed);
        break;
      case 'addUser':
        result = addUser(token, body.userData);
        break;
      case 'updateUser':
        result = updateUser(token, body.employeeId, body.updates);
        break;
      case 'assignProductToMachine':
        result = assignProductToMachine(token, body.machineId, body.productCode);
        break;
      case 'removeProductFromMachine':
        result = removeProductFromMachine(token, body.machineId, body.productCode);
        break;
      case 'setCurrentProduct':
        result = setCurrentProduct(token, body.machineId, body.productCode);
        break;
      case 'setCurrentJobOrder':
        result = setCurrentJobOrder(token, body.machineId, body.jobOrderId);
        break;
      case 'setMachineSuppliers':
        result = setMachineSuppliers(token, body.machineId, body.lugSupplier, body.screwSupplier);
        break;
      case 'addSupplier':
        result = addSupplier(token, body.supplierName, body.partType);
        break;
      case 'deleteSupplier':
        result = deleteSupplier(token, body.supplierId);
        break;
      case 'createJobOrder':
        result = createJobOrder(token, body.data);
        break;
      case 'updateJobOrder':
        result = updateJobOrder(token, body.jobOrderId, body.updates);
        break;
      case 'submitRawMaterial':
        result = submitRawMaterial(token, body.data);
        break;
      case 'ocrWithDrive':
        result = ocrWithDrive(token, body.data);
        break;
      case 'saveCostPL':
        result = saveCostPL(token, body.yearMonth, body.rows);
        break;
      case 'submitWaste':
        result = submitWaste(token, body.data);
        break;
      case 'addWasteType':
        result = addWasteType(token, body.typeName);
        break;
      case 'deleteWasteType':
        result = deleteWasteType(token, body.typeId);
        break;
      case 'submitSortingJob':
        result = submitSortingJob(token, body.data);
        break;
      case 'setSortingBreaks':
        result = setSortingBreaks(token, body.data);
        break;
      case 'closeSortingJobs':
        result = closeSortingJobs(token, body.data);
        break;
      case 'updateSortingJob':
        result = updateSortingJob(token, body.jobId, body.updates);
        break;
      case 'recordSortingResult':
        result = recordSortingResult(token, body.jobId, body.data);
        break;
      case 'pullSortingJob':
        result = pullSortingJob(token, body.jobId);
        break;
      case 'returnSortingJob':
        result = returnSortingJob(token, body.jobId);
        break;
      case 'startSortingRound':
        result = startSortingRound(token, body.jobId, body.data);
        break;
      case 'stopSortingRound':
        result = stopSortingRound(token, body.roundId, body.data);
        break;
      case 'fillSortingRound':
        result = fillSortingRound(token, body.roundId, body.data);
        break;
      case 'voidSortingRound':
        result = voidSortingRound(token, body.roundId, body.reason);
        break;
      case 'startSorterActivity':
        result = startSorterActivity(token, body.type, body.data);
        break;
      case 'stopSorterActivity':
        result = stopSorterActivity(token);
        break;
      case 'setSortingTarget':
        result = setSortingTarget(token, body.value);
        break;
      case 'setSortingTargets':
        result = setSortingTargets(token, body.data);
        break;
      case 'setSortingRoundsStart':
        result = setSortingRoundsStart(token, body.startAt);
        break;
      case 'submitAlarm':
        result = submitAlarm(token, body.data);
        break;
      case 'submitAlarmBatch':
        result = submitAlarmBatch(token, body.items);
        break;
      case 'addAlarmType':
        result = addAlarmType(token, body.typeName);
        break;
      case 'deleteAlarmType':
        result = deleteAlarmType(token, body.typeId);
        break;
      case 'updateProductUnitPrice':
        result = updateProductUnitPrice(token, body.productCode, body.unitPrice);
        break;
      case 'addPosition':
        result = addPosition(token, body.name, body.category);
        break;
      case 'deletePosition':
        result = deletePosition(token, body.positionId);
        break;
      case 'addLaborEmployee':
        result = addLaborEmployee(token, body.data);
        break;
      case 'updateLaborEmployee':
        result = updateLaborEmployee(token, body.employeeId, body.updates);
        break;
      case 'deleteLaborEmployee':
        result = deleteLaborEmployee(token, body.employeeId);
        break;
      case 'submitDailyCheck':
        result = submitDailyCheck(token, body.data);
        break;
      case 'cancelDailyCheck':
        result = cancelDailyCheck(token, body.checkId);
        break;
      case 'submitOk1stPart':
        result = submitOk1stPart(token, body.data);
        break;
      case 'confirmOk1stPart':
        result = confirmOk1stPart(token, body.entryId);
        break;
      case 'confirmOk1stPartBulk':
        result = confirmOk1stPartBulk(token, body.entryIds);
        break;
      case 'cancelOk1stPart':
        result = cancelOk1stPart(token, body.entryId);
        break;
      case 'submitMachineCheck':
        result = submitMachineCheck(token, body.data);
        break;
      case 'cancelMachineCheck':
        result = cancelMachineCheck(token, body.entryId);
        break;
      case 'setMachineCheckPhoto':
        result = setMachineCheckPhoto(token, body.data);
        break;
      case 'submitFiveS':
        result = submitFiveS(token, body.data);
        break;
      case 'submitFiveSEnd':
        result = submitFiveSEnd(token, body.data);
        break;
      case 'confirmFiveS':
        result = confirmFiveS(token, body.entryIds, body.scores);
        break;
      case 'scoreFiveS':
        result = scoreFiveS(token, body.scores);
        break;
      case 'rejectFiveS':
        result = rejectFiveS(token, body.entryId, body.reason);
        break;
      case 'saveFiveSSchedule':
        result = saveFiveSSchedule(token, body.rows);
        break;
      default:
        result = { success: false, message: 'Unknown action: ' + action };
    }
  } catch (err) {
    result = { success: false, message: err.message };
  }

  return result;
}

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

// === System Initialization (run once) ===

function initializeSystem() {
  var ss = getSpreadsheet();

  createSheetIfNotExists(ss, 'Users',
    ['EmployeeID', 'Name', 'PIN', 'Role', 'Shift', 'Active', 'CreatedAt', 'Permissions']);
  createSheetIfNotExists(ss, 'Products',
    ['ProductCode', 'ProductName', 'DefaultQty', 'Active', 'UnitPrice']);
  createSheetIfNotExists(ss, 'BOM',
    ['ProductCode', 'ComponentCode', 'ComponentName', 'QtyPerUnit', 'Supplier']);
  createSheetIfNotExists(ss, 'MaterialAlias',
    ['AliasCode', 'CanonicalCode', 'Note', 'Active']);
  createSheetIfNotExists(ss, 'Machines',
    ['MachineID', 'MachineName', 'Line', 'Status', 'AssignedProducts', 'CurrentProduct', 'Capacity']);
  createSheetIfNotExists(ss, 'JobOrders',
    ['JobOrderID', 'CreatedAt', 'CreatedBy', 'CreatedByName', 'WorkDate', 'DueDate', 'MachineID', 'ProductCode', 'Shift', 'PlannedQty', 'Priority', 'Status', 'Remark']);
  createSheetIfNotExists(ss, 'ProductionLog',
    ['LogID', 'Timestamp', 'Date', 'Shift', 'TimePeriod', 'EmployeeID', 'EmployeeName', 'MachineID', 'ProductCode', 'PlannedQty', 'ActualQty', 'DefectQty', 'DefectDetails', 'Remark', 'Status', 'ClientRequestID', 'JobOrderID']);
  createSheetIfNotExists(ss, 'ProductionDeleteRequests',
    ['RequestID', 'LogID', 'RequestedAt', 'RequestedBy', 'RequesterName', 'Reason', 'Status', 'ReviewedBy', 'ReviewedAt', 'ReviewNote', 'Snapshot']);
  createSheetIfNotExists(ss, 'Inbox',
    ['InboxID', 'EmployeeID', 'Type', 'Title', 'Message', 'RefID', 'Status', 'CreatedAt', 'CreatedBy']);
  createSheetIfNotExists(ss, 'ActionLog',
    ['ActionID', 'Timestamp', 'EmployeeID', 'EmployeeName', 'Action', 'Payload']);
  createSheetIfNotExists(ss, 'MaintenanceLog',
    ['TicketID', 'Timestamp', 'Date', 'ShiftAB', 'ShiftDN', 'ReportedBy', 'ReporterName', 'MachineID', 'IssueType', 'Description', 'Priority', 'Status', 'AssignedTo', 'ResolvedAt', 'DowntimeMinutes', 'Resolution', 'Photos', 'ResolutionPhotos', 'ClientRequestID']);
  createSheetIfNotExists(ss, 'RawMaterialLog',
    ['ReceiveID', 'Timestamp', 'Date', 'ReceivedBy', 'ReceiverName', 'MachineID', 'PartCode', 'SupplierCode', 'PartName', 'Specification', 'Quantity', 'Unit', 'LotNumber', 'Inspector', 'Customer', 'NetWeight', 'GrossWeight', 'CartonNo', 'PackingDate', 'RefNo', 'Remark', 'Photos', 'Status']);
  createSheetIfNotExists(ss, 'CostPLConfig',
    ['ProductCode', 'ItemCode', 'YearMonth', 'Amount', 'UpdatedAt', 'UpdatedBy']);
  createSheetIfNotExists(ss, 'WasteLog',
    ['WasteID', 'Timestamp', 'Date', 'RecordedBy', 'RecorderName', 'WasteType', 'WeightKg', 'Remark']);
  createSheetIfNotExists(ss, 'WasteTypes',
    ['TypeID', 'TypeName', 'Active', 'CreatedAt', 'CreatedBy']);
  createSheetIfNotExists(ss, 'SortingLog',
    ['JobID', 'Timestamp', 'Date', 'Shift', 'ShiftDN', 'MachineID', 'ProductCode', 'FoundProcess', 'TotalQty', 'GoodQty', 'DefectQty', 'DefectLug', 'DefectScrew', 'DefectScrewLug', 'Status', 'RegisteredBy', 'RegisteredByName', 'SortedBy', 'SortedByName', 'PulledAt', 'CompletedAt', 'Remark', 'JobOrderID']);
  createSheetIfNotExists(ss, 'SortingRounds', SORTING_ROUND_HEADERS);
  createSheetIfNotExists(ss, 'SorterActivity', SORTER_ACTIVITY_HEADERS);
  createSheetIfNotExists(ss, 'AlarmLog',
    ['AlarmID', 'Timestamp', 'Date', 'Shift', 'MachineID', 'AlarmType', 'Count', 'DurationMinutes', 'RecordedBy', 'RecorderName', 'Remark']);
  createSheetIfNotExists(ss, 'AlarmTypes',
    ['TypeID', 'TypeName', 'Active', 'CreatedAt', 'CreatedBy']);
  createSheetIfNotExists(ss, 'Positions',
    ['PositionID', 'PositionName', 'Category', 'Active', 'CreatedAt', 'CreatedBy']);
  createSheetIfNotExists(ss, 'LaborEmployees',
    ['EmployeeID', 'EmployeeName', 'PositionID', 'PositionName', 'Category', 'Shift', 'DailyRate', 'OTHourlyRate', 'Active', 'CreatedAt', 'CreatedBy']);
  createSheetIfNotExists(ss, DAILY_CHECK_SHEET, DAILY_CHECK_HEADERS);
  createSheetIfNotExists(ss, FIVES_SCHEDULE_SHEET, FIVES_SCHEDULE_HEADERS);
  createSheetIfNotExists(ss, FIVES_LOG_SHEET, FIVES_LOG_HEADERS);
  createSheetIfNotExists(ss, FIVES_END_SHEET, FIVES_END_HEADERS);

  seedInitialData(ss);
  Logger.log('System initialized successfully!');
}

function createSheetIfNotExists(ss, sheetName, headers) {
  // Route confidential sheets to the secure spreadsheet regardless of the ss passed
  // in, so initializeSystem (which passes the main spreadsheet for everything) still
  // creates them in the right place. For non-confidential sheets this resolves back
  // to the same main spreadsheet, so behavior is unchanged.
  var target = getSpreadsheetForSheet(sheetName);
  var sheet = target.getSheetByName(sheetName);
  if (!sheet) {
    sheet = target.insertSheet(sheetName);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function seedInitialData(ss) {
  var machinesSheet = ss.getSheetByName('Machines');
  if (machinesSheet.getLastRow() <= 1) {
    var machines = [
      ['LS-04', 'Lug & Screw 4', 'H1', 'running', '51207611A(BOI)-S, 51207611A(NON)-S'],
      ['LS-05', 'Lug & Screw 5', 'H1', 'running', '51207611A(BOI)-S, 51207611A(NON)-S'],
      ['LS-06', 'Lug & Screw 6', 'H1', 'running', '51207611A(BOI)-S, 51207611A(NON)-S'],
      ['LS-07', 'Lug & Screw 7', 'H1', 'running', '51207611A(BOI)-S, 51207611A(NON)-S'],
      ['LS-08', 'Lug & Screw 8', 'H1', 'running', '51207611A(BOI)-S, 51207611A(NON)-S'],
      ['LS-09', 'Lug & Screw 9', 'H1', 'running', '51207611A(BOI)-S, 51207611A(NON)-S'],
      ['LS-10', 'Lug & Screw 10', 'H1', 'running', '51207611A(BOI)-S, 51207611A(NON)-S'],
      ['LS-11', 'Lug & Screw 11', 'H1', 'running', '51207611A(BOI)-S, 51207611A(NON)-S']
    ];
    machinesSheet.getRange(2, 1, machines.length, machines[0].length).setValues(machines);
  }

  var productsSheet = ss.getSheetByName('Products');
  if (productsSheet.getLastRow() <= 1) {
    var products = [
      ['51207611A(BOI)-S', 'Terminal Lug&Screw 25A Assy (BOI)', 1300, true],
      ['51207611A(NON)-S', 'Terminal Lug&Screw 25A Assy (NON)', 1300, true]
    ];
    productsSheet.getRange(2, 1, products.length, products[0].length).setValues(products);
  }

  var bomSheet = ss.getSheetByName('BOM');
  if (bomSheet.getLastRow() <= 1) {
    var bom = [
      ['51207611A(BOI)-S', 'GHC11115A-BOI', 'TERMINAL LUG 25A', 1, 'SSVF (JMT Kelin) and SINO Thailand'],
      ['51207611A(BOI)-S', 'GHC11118A', 'Therminal screw 25A', 1, 'Thai Union'],
      ['51207611A(NON)-S', 'GHC11115A', 'TERMINAL LUG 25A', 1, 'SINO Thailand and Patterer'],
      ['51207611A(NON)-S', 'GHC11118A', 'Therminal screw 25A', 1, 'Thai Union']
    ];
    bomSheet.getRange(2, 1, bom.length, bom[0].length).setValues(bom);
  }

  var wasteTypesSheet = ss.getSheetByName('WasteTypes');
  if (wasteTypesSheet.getLastRow() <= 1) {
    var wasteTypes = [
      ['WT-00000001', 'กล่องกระดาษ', true, formatDate(new Date()), 'system'],
      ['WT-00000002', 'ฟิมล์ยืด', true, formatDate(new Date()), 'system']
    ];
    wasteTypesSheet.getRange(2, 1, wasteTypes.length, wasteTypes[0].length).setValues(wasteTypes);
  }

  var alarmTypesSheet = ss.getSheetByName('AlarmTypes');
  if (alarmTypesSheet && alarmTypesSheet.getLastRow() <= 1) {
    var alarmNow = formatDate(new Date());
    var alarmTypes = ALARM_TYPE_SEED.map(function(name) {
      return ['AT-' + generateUUID().substring(0, 8).toUpperCase(), name, true, alarmNow, 'system'];
    });
    alarmTypesSheet.getRange(2, 1, alarmTypes.length, alarmTypes[0].length).setValues(alarmTypes);
  }

  var aliasSheet = ss.getSheetByName('MaterialAlias');
  if (aliasSheet.getLastRow() <= 1) {
    var aliases = [
      // ตัวอย่าง: ผู้ใช้สามารถเพิ่ม mapping เพิ่มเองได้ตามฉลากจริงหน้างาน
      ['GHC11115A-BOI', 'GHC11115A', 'Normalize BOI variant', true],
      ['GHC11115A(NON)', 'GHC11115A', 'Normalize NON variant', true],
      ['6108048', 'GHC11118A', 'Supplier numeric code mapping', true]
    ];
    aliasSheet.getRange(2, 1, aliases.length, aliases[0].length).setValues(aliases);
  }

  var usersSheet = ss.getSheetByName('Users');
  if (usersSheet.getLastRow() <= 1) {
    var props = PropertiesService.getScriptProperties();
    var adminId = props.getProperty('INITIAL_ADMIN_EMPLOYEE_ID');
    var adminPin = props.getProperty('INITIAL_ADMIN_PIN');

    if (adminId && adminPin) {
      var users = [
        [adminId, 'Administrator', adminPin, 'admin', '', true, formatDate(new Date()), '']
      ];
      usersSheet.getRange(2, 1, users.length, users[0].length).setValues(users);
    } else {
      Logger.log('No default admin seeded. Set INITIAL_ADMIN_EMPLOYEE_ID and INITIAL_ADMIN_PIN in Script Properties for first-time bootstrap.');
    }
  }
}
