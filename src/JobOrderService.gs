/**
 * Job Order Management Service
 *
 * A Job Order is the common production reference shared by production entries,
 * sorting jobs and dashboard summaries. Existing rows remain valid because the
 * JobOrderID column is optional for historical data.
 */

var JOB_ORDER_HEADERS = [
  'JobOrderID', 'CreatedAt', 'CreatedBy', 'CreatedByName',
  'WorkDate', 'DueDate', 'MachineID', 'ProductCode', 'Shift', 'PlannedQty',
  'Priority', 'Status', 'Remark', 'ClosedAt'
];

var JOB_ORDER_ACTIVE_STATUSES = ['open', 'in-progress'];
var JOB_ORDER_STATUSES = ['open', 'in-progress', 'completed', 'cancelled'];
var JOB_ORDER_UNASSIGNED_FILTER = '__unassigned__';

function isUnassignedJobOrderFilter(value) {
  return String(value || '').toLowerCase() === JOB_ORDER_UNASSIGNED_FILTER;
}

function ensureJobOrderSheet() {
  var sheet = ensureSheetExists('JobOrders', JOB_ORDER_HEADERS);
  // Keep deployments made before Job Order existed self-healing if an operator
  // created a partial sheet manually.
  // Read the header row once; only a missing column costs the locked slow path.
  var existing = getHeaders(sheet);
  JOB_ORDER_HEADERS.forEach(function(header) {
    if (existing.indexOf(header) === -1) ensureColumnExists('JobOrders', header);
  });
  return sheet;
}

function isValidIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}

function isJobOrderActiveStatus(status) {
  return JOB_ORDER_ACTIVE_STATUSES.indexOf(String(status || '').toLowerCase()) !== -1;
}

function mapJobOrderRow(row) {
  return {
    jobOrderId: String(row.JobOrderID || ''),
    createdAt: row.CreatedAt || '',
    createdBy: row.CreatedBy || '',
    createdByName: row.CreatedByName || '',
    workDate: String(row.WorkDate || ''),
    dueDate: String(row.DueDate || ''),
    machineId: String(row.MachineID || ''),
    productCode: String(row.ProductCode || ''),
    shift: String(row.Shift || 'all'),
    plannedQty: Number(row.PlannedQty) || 0,
    priority: String(row.Priority || 'normal'),
    status: String(row.Status || 'open').toLowerCase(),
    remark: String(row.Remark || ''),
    closedAt: String(row.ClosedAt || '')
  };
}

function filterJobOrderRows(rows, filters, includeAllStatuses) {
  filters = filters || {};
  var includeAll = includeAllStatuses || filters.includeAll === true || String(filters.includeAll).toLowerCase() === 'true';
  var requestedStatus = String(filters.status || '').toLowerCase();

  return rows.filter(function(row) {
    var status = String(row.Status || 'open').toLowerCase();
    if (requestedStatus && requestedStatus !== 'all' && status !== requestedStatus) return false;
    if (!requestedStatus && !includeAll && !isJobOrderActiveStatus(status)) return false;
    if (filters.machineId &&
        String(row.MachineID || '').toUpperCase() !== 'ALL' &&
        String(row.MachineID || '') !== String(filters.machineId)) return false;
    if (filters.productCode && String(row.ProductCode || '') !== String(filters.productCode)) return false;
    if (filters.shift && String(filters.shift).toLowerCase() !== 'all' &&
        String(row.Shift || 'all').toLowerCase() !== String(filters.shift).toLowerCase()) return false;
    if (filters.workDate && !isJobOrderScheduledForDate(row, filters.workDate)) return false;
    if (filters.dateFrom && String(row.WorkDate || '') < String(filters.dateFrom)) return false;
    if (filters.dateTo && String(row.WorkDate || '') > String(filters.dateTo)) return false;
    return true;
  });
}

/**
 * Production queue: which open order should be made first. Priority first
 * (urgent > high > normal > low), then the nearest due date, then the planned work
 * date, then first created. Operates on mapped orders (mapJobOrderRow output).
 */
var JOB_ORDER_PRIORITY_RANK = { urgent: 0, high: 1, normal: 2, low: 3 };

function compareJobOrderQueue(a, b) {
  var pa = JOB_ORDER_PRIORITY_RANK.hasOwnProperty(a.priority) ? JOB_ORDER_PRIORITY_RANK[a.priority] : 2;
  var pb = JOB_ORDER_PRIORITY_RANK.hasOwnProperty(b.priority) ? JOB_ORDER_PRIORITY_RANK[b.priority] : 2;
  if (pa !== pb) return pa - pb;
  var dueA = String(a.dueDate || a.workDate || '9999-12-31');
  var dueB = String(b.dueDate || b.workDate || '9999-12-31');
  if (dueA !== dueB) return dueA < dueB ? -1 : 1;
  var workA = String(a.workDate || '');
  var workB = String(b.workDate || '');
  if (workA !== workB) return workA < workB ? -1 : 1;
  return (new Date(a.createdAt || 0).getTime() || 0) - (new Date(b.createdAt || 0).getTime() || 0);
}

/** Open orders in queue order first, then finished/cancelled ones newest first. */
function compareJobOrdersForDisplay(a, b) {
  var activeA = isJobOrderActiveStatus(a.status);
  var activeB = isJobOrderActiveStatus(b.status);
  if (activeA !== activeB) return activeA ? -1 : 1;
  if (activeA) return compareJobOrderQueue(a, b);
  return String(b.workDate || '').localeCompare(String(a.workDate || '')) ||
    ((new Date(b.createdAt || 0).getTime() || 0) - (new Date(a.createdAt || 0).getTime() || 0));
}

/**
 * Queue position (1 = make next) of every open order, counted per product so orders
 * for different products don't push each other back. Returns { jobOrderId: n }.
 */
function buildJobOrderQueueNumbers(rows) {
  var byProduct = {};
  (rows || []).forEach(function(row) {
    var order = mapJobOrderRow(row);
    if (!order.jobOrderId || !isJobOrderActiveStatus(order.status)) return;
    (byProduct[order.productCode] = byProduct[order.productCode] || []).push(order);
  });
  var numbers = {};
  Object.keys(byProduct).forEach(function(product) {
    byProduct[product].sort(compareJobOrderQueue).forEach(function(order, i) {
      numbers[order.jobOrderId] = i + 1;
    });
  });
  return numbers;
}

function isJobOrderScheduledForDate(row, workDate) {
  var requested = String(workDate || '');
  var start = String(row.WorkDate || '');
  var due = String(row.DueDate || start);
  if (!requested) return true;
  // A job planned for one day can legitimately continue through its due date.
  return start === requested || (start && due && start <= requested && requested <= due);
}

/**
 * Lightweight options for production/sorting forms. This intentionally does not
 * read the large log sheets; operators only need the order master fields here.
 */
function getJobOrderOptions(token, filters) {
  if (!validateSession(token)) return [];

  ensureJobOrderSheet();
  var allRows = getAllRows('JobOrders');
  var queue = buildJobOrderQueueNumbers(allRows);
  return filterJobOrderRows(allRows, filters, false).map(function(row) {
    var order = mapJobOrderRow(row);
    order.queueNo = queue[order.jobOrderId] || 0;
    return order;
  }).sort(compareJobOrdersForDisplay);
}

function validateJobOrderForEntry(jobOrderId, machineId, productCode) {
  var id = String(jobOrderId || '').trim();
  if (!id) return { valid: true, jobOrderId: '' };

  ensureJobOrderSheet();
  var row = findRow('JobOrders', 'JobOrderID', id);
  if (!row) return { valid: false, message: 'ไม่พบ Job Order: ' + id };
  if (!isJobOrderActiveStatus(row.Status)) {
    return { valid: false, message: 'Job Order นี้ไม่อยู่ในสถานะที่ลงงานได้' };
  }
  if (String(row.MachineID || '').toUpperCase() !== 'ALL' &&
      String(row.MachineID || '') !== String(machineId || '')) {
    return { valid: false, message: 'Job Order นี้อยู่คนละเครื่องจักร' };
  }
  if (String(row.ProductCode || '') !== String(productCode || '')) {
    return { valid: false, message: 'Job Order นี้เป็นคนละสินค้า' };
  }
  return { valid: true, jobOrderId: id, row: row };
}

var JOB_ORDER_ID_FORMAT_MESSAGE = 'เลข Job Order ใช้ได้เฉพาะ A-Z, 0-9, _ และ - (3-40 ตัวอักษร)';

function isValidJobOrderIdFormat(id) {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/.test(String(id || ''));
}

/**
 * Every column outside the JobOrders master that stores a Job Order number. A rename
 * rewrites all of them so production/sorting progress and the machines' current order
 * keep pointing at the order. Add new referencing columns here.
 */
var JOB_ORDER_REFERENCE_COLUMNS = [
  { sheet: 'ProductionLog', column: 'JobOrderID' },
  { sheet: 'SortingLog', column: 'JobOrderID' },
  { sheet: 'Machines', column: 'CurrentJobOrder' }
];

// Granted by the joborders permission: on for supervisors and admins by default,
// and an admin can grant it to anyone else on the user's permissions.
function canManageJobOrders(token) {
  var user = validateSession(token);
  if (!user) return { user: null, error: 'กรุณาเข้าสู่ระบบใหม่' };
  if (!(user.permissions && user.permissions.joborders)) return { user: null, error: 'ไม่มีสิทธิ์จัดการ Job Order' };
  return { user: user, error: '' };
}

function createJobOrder(token, data) {
  var access = canManageJobOrders(token);
  if (!access.user) return { success: false, message: access.error };
  data = data || {};

  var machineId = String(data.machineId || '').trim();
  var productCode = String(data.productCode || '').trim();
  var shift = String(data.shift || 'all').trim().toUpperCase();
  var workDate = String(data.workDate || '').trim();
  var dueDate = String(data.dueDate || '').trim();
  var plannedQty = Number(data.plannedQty);
  var priority = String(data.priority || 'normal').toLowerCase();

  if (!machineId || !productCode) return { success: false, message: 'กรุณาเลือกเครื่องจักรและสินค้า' };
  if (!isValidIsoDate(workDate)) return { success: false, message: 'วันที่งานไม่ถูกต้อง' };
  if (dueDate && !isValidIsoDate(dueDate)) return { success: false, message: 'กำหนดส่งไม่ถูกต้อง' };
  if (dueDate && dueDate < workDate) return { success: false, message: 'กำหนดส่งต้องไม่ก่อนวันที่งาน' };
  if (isNaN(plannedQty) || plannedQty <= 0) return { success: false, message: 'จำนวนแผนต้องมากกว่า 0' };
  if (['A', 'B', 'ALL'].indexOf(shift) === -1) shift = 'ALL';
  if (['low', 'normal', 'high', 'urgent'].indexOf(priority) === -1) priority = 'normal';

  if (machineId.toUpperCase() !== 'ALL') {
    var machine = findRow('Machines', 'MachineID', machineId);
    if (!machine) return { success: false, message: 'ไม่พบเครื่องจักร' };

    var assigned = machine.AssignedProducts ? String(machine.AssignedProducts).split(',').map(function(code) {
      return code.trim();
    }) : [];
    if (assigned.length && assigned.indexOf(productCode) === -1) {
      return { success: false, message: 'สินค้านี้ไม่ได้กำหนดให้เครื่องจักรนี้' };
    }
  } else {
    machineId = 'ALL';
  }

  var product = findRow('Products', 'ProductCode', productCode);
  if (!product || !isActiveValue(product.Active)) {
    return { success: false, message: 'ไม่พบสินค้าที่เปิดใช้งาน' };
  }

  ensureJobOrderSheet();
  var requestedJobOrderId = String(data.jobOrderId || '').trim();
  var jobOrderId = requestedJobOrderId;
  if (requestedJobOrderId) {
    if (!isValidJobOrderIdFormat(requestedJobOrderId)) return { success: false, message: JOB_ORDER_ID_FORMAT_MESSAGE };
    if (findJobOrderIdConflict(requestedJobOrderId, '')) {
      return { success: false, message: 'เลข Job Order นี้มีอยู่แล้ว' };
    }
  } else {
    jobOrderId = 'JO-' + workDate.replace(/-/g, '') + '-' + generateUUID().substring(0, 6).toUpperCase();
  }
  var now = new Date();
  appendRow('JobOrders', {
    JobOrderID: jobOrderId,
    CreatedAt: formatDate(now),
    CreatedBy: access.user.employeeId,
    CreatedByName: access.user.name,
    WorkDate: workDate,
    DueDate: dueDate || workDate,
    MachineID: machineId,
    ProductCode: productCode,
    Shift: shift,
    PlannedQty: plannedQty,
    Priority: priority,
    Status: 'open',
    Remark: String(data.remark || '')
  });

  writeActionLog(access.user.employeeId, access.user.name, 'create_job_order', {
    jobOrderId: jobOrderId,
    machineId: machineId,
    productCode: productCode,
    plannedQty: plannedQty
  });
  return { success: true, jobOrderId: jobOrderId, message: 'สร้าง Job Order สำเร็จ: ' + jobOrderId };
}

function updateJobOrder(token, jobOrderId, updates) {
  var access = canManageJobOrders(token);
  if (!access.user) return { success: false, message: access.error };

  jobOrderId = String(jobOrderId || '').trim();
  if (!jobOrderId) return { success: false, message: 'ไม่พบ Job Order' };
  ensureJobOrderSheet();
  var existing = findRow('JobOrders', 'JobOrderID', jobOrderId);
  if (!existing) return { success: false, message: 'ไม่พบ Job Order: ' + jobOrderId };

  updates = updates || {};
  var patch = {};
  var newJobOrderId = '';
  if (updates.jobOrderId !== undefined) {
    newJobOrderId = String(updates.jobOrderId || '').trim();
    if (newJobOrderId === jobOrderId) {
      newJobOrderId = '';
    } else {
      if (!isValidJobOrderIdFormat(newJobOrderId)) return { success: false, message: JOB_ORDER_ID_FORMAT_MESSAGE };
      if (findJobOrderIdConflict(newJobOrderId, jobOrderId)) {
        return { success: false, message: 'เลข Job Order ' + newJobOrderId + ' มีอยู่แล้ว' };
      }
    }
  }
  if (updates.status !== undefined) {
    var status = String(updates.status || '').toLowerCase();
    if (JOB_ORDER_STATUSES.indexOf(status) === -1) return { success: false, message: 'สถานะ Job Order ไม่ถูกต้อง' };
    patch.Status = status;
    // ClosedAt is the work date the order left the active statuses, so the dashboard
    // trend can mark when it closed. Reopening clears it; re-closing keeps the first date.
    if (isJobOrderActiveStatus(status)) {
      patch.ClosedAt = '';
    } else if (isJobOrderActiveStatus(existing.Status) || !String(existing.ClosedAt || '')) {
      patch.ClosedAt = getWorkDate(new Date());
    }
  }
  var effectiveWorkDate = String(existing.WorkDate || '');
  if (updates.workDate !== undefined) {
    var workDate = String(updates.workDate || '').trim();
    if (!isValidIsoDate(workDate)) return { success: false, message: 'วันที่งานไม่ถูกต้อง' };
    patch.WorkDate = workDate;
    effectiveWorkDate = workDate;
  }
  if (updates.dueDate !== undefined) {
    var dueDate = String(updates.dueDate || '');
    if (!isValidIsoDate(dueDate) || dueDate < effectiveWorkDate) {
      return { success: false, message: 'กำหนดส่งต้องไม่ก่อนวันที่งาน' };
    }
    patch.DueDate = dueDate;
  } else if (patch.WorkDate && String(existing.DueDate || '') && String(existing.DueDate) < effectiveWorkDate) {
    return { success: false, message: 'กำหนดส่งต้องไม่ก่อนวันที่งาน' };
  }
  if (updates.plannedQty !== undefined) {
    var plannedQty = Number(updates.plannedQty);
    if (isNaN(plannedQty) || plannedQty <= 0) return { success: false, message: 'จำนวนแผนต้องมากกว่า 0' };
    patch.PlannedQty = plannedQty;
  }
  if (updates.shift !== undefined) {
    var shift = String(updates.shift || 'ALL').trim().toUpperCase();
    if (['A', 'B', 'ALL'].indexOf(shift) === -1) return { success: false, message: 'กะไม่ถูกต้อง' };
    patch.Shift = shift;
  }
  if (updates.machineId !== undefined || updates.productCode !== undefined) {
    var machineId = String(updates.machineId !== undefined ? updates.machineId : existing.MachineID || '').trim();
    var productCode = String(updates.productCode !== undefined ? updates.productCode : existing.ProductCode || '').trim();
    if (!machineId || !productCode) return { success: false, message: 'กรุณาเลือกเครื่องจักรและสินค้า' };
    if (machineId.toUpperCase() === 'ALL') {
      machineId = 'ALL';
    } else {
      var machine = findRow('Machines', 'MachineID', machineId);
      if (!machine) return { success: false, message: 'ไม่พบเครื่องจักร' };
      var assigned = machine.AssignedProducts ? String(machine.AssignedProducts).split(',').map(function(code) {
        return code.trim();
      }) : [];
      if (assigned.length && assigned.indexOf(productCode) === -1) {
        return { success: false, message: 'สินค้านี้ไม่ได้กำหนดให้เครื่องจักรนี้' };
      }
    }
    if (productCode !== String(existing.ProductCode || '')) {
      var product = findRow('Products', 'ProductCode', productCode);
      if (!product || !isActiveValue(product.Active)) {
        return { success: false, message: 'ไม่พบสินค้าที่เปิดใช้งาน' };
      }
    }
    patch.MachineID = machineId;
    patch.ProductCode = productCode;
  }
  if (updates.priority !== undefined) {
    var priority = String(updates.priority || 'normal').toLowerCase();
    if (['low', 'normal', 'high', 'urgent'].indexOf(priority) === -1) {
      return { success: false, message: 'ระดับความสำคัญไม่ถูกต้อง' };
    }
    patch.Priority = priority;
  }
  if (updates.remark !== undefined) patch.Remark = String(updates.remark || '');

  if (Object.keys(patch).length === 0 && !newJobOrderId) {
    return { success: false, message: 'ไม่มีข้อมูลที่ต้องการแก้ไข' };
  }
  if (Object.keys(patch).length) {
    updateRow('JobOrders', 'JobOrderID', jobOrderId, patch);
    writeActionLog(access.user.employeeId, access.user.name, 'update_job_order', {
      jobOrderId: jobOrderId,
      updates: patch
    });
  }
  if (!newJobOrderId) return { success: true, jobOrderId: jobOrderId, message: 'อัปเดต Job Order สำเร็จ' };

  var renamed = renameJobOrderId(jobOrderId, newJobOrderId);
  if (!renamed.success) {
    var prefix = Object.keys(patch).length ? 'บันทึกข้อมูลอื่นแล้ว แต่เปลี่ยนเลขไม่สำเร็จ: ' : '';
    return { success: false, message: prefix + renamed.message };
  }
  writeActionLog(access.user.employeeId, access.user.name, 'rename_job_order', {
    oldJobOrderId: jobOrderId,
    newJobOrderId: newJobOrderId,
    references: renamed.counts
  });
  return {
    success: true,
    jobOrderId: newJobOrderId,
    message: 'อัปเดต Job Order สำเร็จ (เปลี่ยนเลขเป็น ' + newJobOrderId + ')'
  };
}

/**
 * An existing order whose number equals newId, ignoring case so JO-1 and jo-1 can't
 * both exist (they look the same on paper). The order being renamed doesn't count,
 * so changing only the letter case of its own number is allowed.
 */
function findJobOrderIdConflict(newId, currentId) {
  var wanted = String(newId || '').trim().toUpperCase();
  var self = String(currentId || '').trim();
  return getAllRows('JobOrders').some(function(row) {
    var id = String(row.JobOrderID || '').trim();
    return id && id !== self && id.toUpperCase() === wanted;
  });
}

/**
 * Change a Job Order's number in the master and in every record that refers to it,
 * all under one lock. The uniqueness check is repeated inside the lock so two people
 * renaming to the same number at once can't both succeed.
 */
function renameJobOrderId(oldId, newId) {
  ensureJobOrderSheet();
  var targets = [{ sheet: 'JobOrders', column: 'JobOrderID' }].concat(JOB_ORDER_REFERENCE_COLUMNS);
  var result = renameValueInColumns(targets, oldId, newId, function() {
    if (!findRow('JobOrders', 'JobOrderID', oldId)) return 'ไม่พบ Job Order: ' + oldId;
    if (findJobOrderIdConflict(newId, oldId)) return 'เลข Job Order ' + newId + ' มีอยู่แล้ว';
    return '';
  });
  return result;
}

function makeJobOrderProgress(row) {
  var base = row ? mapJobOrderRow(row) : {};
  return {
    jobOrderId: base.jobOrderId || '',
    createdAt: base.createdAt || '',
    createdBy: base.createdBy || '',
    createdByName: base.createdByName || '',
    workDate: base.workDate || '',
    dueDate: base.dueDate || '',
    machineId: base.machineId || '',
    productCode: base.productCode || '',
    shift: base.shift || 'ALL',
    plannedQty: base.plannedQty || 0,
    priority: base.priority || 'normal',
    status: base.status || 'open',
    remark: base.remark || '',
    actualQty: 0,
    defectQty: 0,
    productionEntries: 0,
    sortingPlannedQty: 0,
    sortingQty: 0,
    sortingGoodQty: 0,
    sortingDefectQty: 0,
    sortingJobs: 0
  };
}

/** Build progress without writing totals back into the master sheet. */
function buildJobOrderProgress(jobRows, productionRows, sortingRows) {
  var byId = {};
  var masterById = {};

  (jobRows || []).forEach(function(row) {
    var id = String(row.JobOrderID || '').trim();
    if (!id) return;
    masterById[id] = row;
    byId[id] = makeJobOrderProgress(row);
  });

  function getOrCreate(id, source) {
    if (!byId[id]) {
      byId[id] = makeJobOrderProgress(masterById[id] || null);
      byId[id].jobOrderId = id;
      if (source) {
        byId[id].workDate = String(source.Date || source.WorkDate || '');
        byId[id].machineId = String(source.MachineID || '');
        byId[id].productCode = String(source.ProductCode || '');
      }
    }
    return byId[id];
  }

  (productionRows || []).forEach(function(row) {
    var id = String(row.JobOrderID || '').trim();
    if (!id || String(row.Status || '').toLowerCase() === 'cancelled') return;
    var progress = getOrCreate(id, row);
    progress.actualQty += Number(row.ActualQty) || 0;
    progress.defectQty += Number(row.DefectQty) || 0;
    progress.productionEntries++;
  });

  (sortingRows || []).forEach(function(row) {
    var id = String(row.JobOrderID || '').trim();
    if (!id) return;
    var progress = getOrCreate(id, row);
    progress.sortingPlannedQty += Number(row.TotalQty) || 0;
    progress.sortingGoodQty += Number(row.GoodQty) || 0;
    progress.sortingDefectQty += Number(row.DefectQty) || 0;
    progress.sortingQty += (Number(row.GoodQty) || 0) + (Number(row.DefectQty) || 0);
    progress.sortingJobs++;
  });

  return Object.keys(byId).map(function(id) {
    var progress = byId[id];
    progress.remainingQty = Math.max(0, progress.plannedQty - progress.actualQty);
    progress.completionRate = progress.plannedQty > 0
      ? Number(((progress.actualQty / progress.plannedQty) * 100).toFixed(1))
      : 0;
    return progress;
  });
}

function buildUnassignedJobOrderProgress(productionRows, sortingRows) {
  var progress = {
    jobOrderId: '',
    createdAt: '',
    createdBy: '',
    createdByName: '',
    workDate: '',
    dueDate: '',
    machineId: '-',
    productCode: '-',
    plannedQty: 0,
    priority: 'normal',
    status: 'unassigned',
    remark: '',
    actualQty: 0,
    defectQty: 0,
    productionEntries: 0,
    sortingPlannedQty: 0,
    sortingQty: 0,
    sortingGoodQty: 0,
    sortingDefectQty: 0,
    sortingJobs: 0,
    isUnassigned: true
  };
  var dates = {};
  var machines = {};
  var products = {};
  var hasRows = false;

  function collectSource(source, isSorting) {
    var id = String(source.JobOrderID || '').trim();
    if (id) return;
    if (!isSorting && String(source.Status || '').toLowerCase() === 'cancelled') return;
    hasRows = true;
    var date = String(source.Date || source.WorkDate || '');
    var machine = String(source.MachineID || '');
    var product = String(source.ProductCode || '');
    if (date) dates[date] = true;
    if (machine) machines[machine] = true;
    if (product) products[product] = true;
    if (!isSorting) {
      progress.plannedQty += Number(source.PlannedQty) || 0;
      progress.actualQty += Number(source.ActualQty) || 0;
      progress.defectQty += Number(source.DefectQty) || 0;
      progress.productionEntries++;
    } else {
      progress.sortingPlannedQty += Number(source.TotalQty) || 0;
      progress.sortingGoodQty += Number(source.GoodQty) || 0;
      progress.sortingDefectQty += Number(source.DefectQty) || 0;
      progress.sortingQty += (Number(source.GoodQty) || 0) + (Number(source.DefectQty) || 0);
      progress.sortingJobs++;
    }
  }

  (productionRows || []).forEach(function(row) { collectSource(row, false); });
  (sortingRows || []).forEach(function(row) { collectSource(row, true); });
  if (!hasRows) return null;

  var dateKeys = Object.keys(dates).sort();
  var machineKeys = Object.keys(machines).sort();
  var productKeys = Object.keys(products).sort();
  progress.workDate = dateKeys.length === 1 ? dateKeys[0] : (dateKeys.length > 1 ? 'หลายวัน' : '');
  progress.machineId = machineKeys.length === 1 ? machineKeys[0] : (machineKeys.length > 1 ? 'หลายเครื่อง' : '-');
  progress.productCode = productKeys.length === 1 ? productKeys[0] : (productKeys.length > 1 ? 'หลายรุ่น' : '-');
  progress.remainingQty = Math.max(0, progress.plannedQty - progress.actualQty);
  progress.completionRate = progress.plannedQty > 0
    ? Number(((progress.actualQty / progress.plannedQty) * 100).toFixed(1))
    : 0;
  return progress;
}

/**
 * Open/close dates of Job Orders that fall inside the report range, for the markers on
 * the dashboard production trend. Open = WorkDate. Close = ClosedAt, or for orders
 * closed before ClosedAt was recorded, the last day they had production in the range.
 */
function getJobOrderTimelineMarkers(productionRows, dateFrom, dateTo, productFilter, jobOrderFilter) {
  if (isUnassignedJobOrderFilter(jobOrderFilter)) return [];
  ensureJobOrderSheet();
  var from = String(dateFrom || '');
  var to = String(dateTo || '');
  var lastProductionDate = {};
  (productionRows || []).forEach(function(row) {
    var id = String(row.JobOrderID || '').trim();
    var d = String(row.Date || '');
    if (id && d && (!lastProductionDate[id] || d > lastProductionDate[id])) lastProductionDate[id] = d;
  });
  function inRange(d) { return isValidIsoDate(d) && d >= from && d <= to; }

  var markers = [];
  getAllRows('JobOrders').forEach(function(row) {
    var order = mapJobOrderRow(row);
    if (!order.jobOrderId) return;
    if (jobOrderFilter && jobOrderFilter !== 'all' && order.jobOrderId !== String(jobOrderFilter)) return;
    if (productFilter && productFilter !== 'all' && order.productCode !== String(productFilter)) return;
    var closeDate = '';
    if (!isJobOrderActiveStatus(order.status)) {
      closeDate = String(order.closedAt || '').substring(0, 10) || lastProductionDate[order.jobOrderId] || '';
    }
    var openInRange = inRange(order.workDate);
    var closeInRange = inRange(closeDate);
    if (!openInRange && !closeInRange) return;
    markers.push({
      jobOrderId: order.jobOrderId,
      productCode: order.productCode,
      machineId: order.machineId,
      status: order.status,
      openDate: openInRange ? order.workDate : '',
      closeDate: closeInRange ? closeDate : ''
    });
  });
  return markers;
}

/**
 * Progress of one Job Order for the production entry form ("how much is left").
 * Same arithmetic as the Job Orders page (remaining = planned - FG), but it reads
 * only the ProductionLog tail since the order started instead of the whole log.
 */
var JOB_ORDER_PROGRESS_GRACE_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * Progress for several orders with one ProductionLog read (from the earliest start
 * among them). Returns { jobOrderId: progress } for the ids that exist.
 */
function computeJobOrderProgress(ids) {
  var wanted = {};
  (ids || []).forEach(function(id) {
    id = String(id || '').trim();
    if (id) wanted[id] = true;
  });
  if (!Object.keys(wanted).length) return {};

  ensureJobOrderSheet();
  var jobRows = getAllRows('JobOrders').filter(function(row) {
    return wanted[String(row.JobOrderID || '').trim()];
  });
  if (!jobRows.length) return {};

  // Entries can't predate an order, so start from the earliest work date / creation
  // time among them, with a margin for back-dated work dates and clock skew.
  var startMs = null;
  jobRows.forEach(function(row) {
    [String(row.WorkDate || '') ? new Date(String(row.WorkDate) + 'T00:00:00') : null,
     row.CreatedAt ? new Date(row.CreatedAt) : null].forEach(function(d) {
      if (d && !isNaN(d.getTime()) && (startMs === null || d.getTime() < startMs)) startMs = d.getTime();
    });
  });
  var productionRows = startMs === null
    ? getAllRows('ProductionLog')
    : getRowsSince('ProductionLog', 'Timestamp', new Date(startMs - JOB_ORDER_PROGRESS_GRACE_MS));

  var result = {};
  buildJobOrderProgress(jobRows, productionRows, []).forEach(function(p) {
    if (!wanted[p.jobOrderId]) return;
    result[p.jobOrderId] = {
      jobOrderId: p.jobOrderId,
      status: p.status,
      plannedQty: p.plannedQty,
      actualQty: p.actualQty,
      defectQty: p.defectQty,
      remainingQty: p.remainingQty,
      overQty: Math.max(0, p.actualQty - p.plannedQty),
      completionRate: p.completionRate
    };
  });
  return result;
}

function getJobOrderProgress(token, jobOrderId) {
  if (!validateSession(token)) return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  var id = String(jobOrderId || '').trim();
  if (!id) return { success: false, message: 'ไม่พบ Job Order' };
  var progress = computeJobOrderProgress([id])[id];
  if (!progress) return { success: false, message: 'ไม่พบ Job Order: ' + id };
  progress.success = true;
  return progress;
}

/** Progress of each machine's current Job Order, for the machines page cards. */
function getMachineJobOrderProgress(token) {
  if (!validateSession(token)) return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  var ids = getAllRows('Machines').map(function(m) {
    return m.CurrentJobOrder ? String(m.CurrentJobOrder).trim() : '';
  });
  return { success: true, progress: computeJobOrderProgress(ids) };
}

function getJobOrders(token, filters) {
  var access = canManageJobOrders(token);
  if (!access.user) return { success: false, message: access.error };

  ensureJobOrderSheet();
  var rows = getAllRows('JobOrders');
  var filteredRows = filterJobOrderRows(rows, filters, true);
  var productionRows = getAllRows('ProductionLog');
  ensureSheetExists('SortingLog', ['JobID']);
  var sortingRows = getAllRows('SortingLog');
  var progress = buildJobOrderProgress(filteredRows, productionRows, sortingRows);
  var queue = buildJobOrderQueueNumbers(rows);
  progress.forEach(function(p) { p.queueNo = queue[p.jobOrderId] || 0; });
  progress.sort(compareJobOrdersForDisplay);
  return progress;
}

/**
 * Dashboard join. Production rows are already filtered by date/shift/product;
 * SortingLog is scoped here so Job Order progress follows the same report range.
 */
function getJobOrderDashboardData(productionRows, dateFrom, dateTo, shiftABFilter, shiftDNFilter, productFilter, jobOrderFilter) {
  ensureJobOrderSheet();
  var unassignedFilter = isUnassignedJobOrderFilter(jobOrderFilter);
  var jobRows = getAllRows('JobOrders');
  ensureSheetExists('SortingLog', ['JobID']);
  var sortingRows = getAllRows('SortingLog').filter(function(row) {
    if (String(row.Date || '') < String(dateFrom || '') || String(row.Date || '') > String(dateTo || '')) return false;
    if (shiftABFilter && shiftABFilter !== 'all' && String(row.Shift || '') !== String(shiftABFilter)) return false;
    if (shiftDNFilter && shiftDNFilter !== 'all') {
      var bucket = String(row.ShiftDN || '').toLowerCase();
      if (bucket !== String(shiftDNFilter).toLowerCase()) return false;
    }
    if (productFilter && productFilter !== 'all' && String(row.ProductCode || '') !== String(productFilter)) return false;
    if (jobOrderFilter && jobOrderFilter !== 'all') {
      if (unassignedFilter) {
        if (String(row.JobOrderID || '').trim()) return false;
      } else if (String(row.JobOrderID || '') !== String(jobOrderFilter)) {
        return false;
      }
    }
    return true;
  });

  if (jobOrderFilter && jobOrderFilter !== 'all') {
    jobRows = unassignedFilter ? [] : jobRows.filter(function(row) {
      return String(row.JobOrderID || '') === String(jobOrderFilter);
    });
  }
  if (productFilter && productFilter !== 'all') {
    jobRows = jobRows.filter(function(row) { return String(row.ProductCode || '') === String(productFilter); });
  }

  if (unassignedFilter) {
    var onlyUnassigned = buildUnassignedJobOrderProgress(productionRows, sortingRows);
    return onlyUnassigned ? [onlyUnassigned] : [];
  }

  var progress = buildJobOrderProgress(jobRows, productionRows, sortingRows);
  var unassigned = buildUnassignedJobOrderProgress(productionRows, sortingRows);
  if (unassigned) progress.push(unassigned);
  return progress.filter(function(row) {
    if (jobOrderFilter && jobOrderFilter !== 'all') return row.jobOrderId === String(jobOrderFilter);
    var inWorkDate = row.workDate && row.workDate >= String(dateFrom || '') && row.workDate <= String(dateTo || '');
    return inWorkDate || row.actualQty !== 0 || row.sortingQty !== 0;
  });
}
