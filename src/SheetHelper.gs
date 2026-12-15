/**
 * Google Sheets Database Abstraction Layer
 * Handles all read/write operations with lock management
 */

var SPREADSHEET_ID = null;
var SECURE_SPREADSHEET_ID = null;
var SECURE_SPREADSHEET_ID_LOADED = false; // so the "unset" case is cached too, not re-fetched every access

// Spreadsheet handles, memoized for the current execution. Apps Script globals live
// only as long as one request, so this never goes stale across requests — but within
// one, openById() is a slow service round trip, and helpers like findRow/getHeaders
// used to repeat it on every call (a single Job Order request opened the file ~15x).
var SPREADSHEET_HANDLE = null;
var SECURE_SPREADSHEET_HANDLE = null;

// Confidential sheets that hold personal/financial data (salaries, cost P&L).
// They live in a SEPARATE spreadsheet that is NOT shared broadly, so people who
// need direct access to the main spreadsheet can't read them. The web app reaches
// them through Apps Script (which runs as the deploying owner), so app features are
// unaffected. Configure the second file's ID as the SECURE_SPREADSHEET_ID script
// property; if it's unset, these sheets transparently fall back to the main
// spreadsheet so nothing breaks before the secure file is set up.
var SECURE_SHEETS = ['LaborEmployees', 'CostPLConfig'];

function getSpreadsheet() {
  if (!SPREADSHEET_ID) {
    SPREADSHEET_ID = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  }
  if (!SPREADSHEET_ID) {
    throw new Error('SPREADSHEET_ID not set in Script Properties. Please configure it first.');
  }
  if (!SPREADSHEET_HANDLE) SPREADSHEET_HANDLE = SpreadsheetApp.openById(SPREADSHEET_ID);
  return SPREADSHEET_HANDLE;
}

function getSecureSpreadsheet() {
  if (!SECURE_SPREADSHEET_ID_LOADED) {
    SECURE_SPREADSHEET_ID = PropertiesService.getScriptProperties().getProperty('SECURE_SPREADSHEET_ID');
    SECURE_SPREADSHEET_ID_LOADED = true;
  }
  if (!SECURE_SPREADSHEET_ID) {
    return getSpreadsheet(); // not configured yet — keep confidential sheets in the main file
  }
  if (!SECURE_SPREADSHEET_HANDLE) SECURE_SPREADSHEET_HANDLE = SpreadsheetApp.openById(SECURE_SPREADSHEET_ID);
  return SECURE_SPREADSHEET_HANDLE;
}

function getSpreadsheetForSheet(sheetName) {
  return SECURE_SHEETS.indexOf(sheetName) !== -1 ? getSecureSpreadsheet() : getSpreadsheet();
}

function getSheet(sheetName) {
  var ss = getSpreadsheetForSheet(sheetName);
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    throw new Error('Sheet "' + sheetName + '" not found.');
  }
  return sheet;
}

/**
 * Return a sheet, creating it (with the given header row) if it does not exist.
 * Use this for sheets that may not have been created by initializeSystem() yet,
 * so feature code can self-heal instead of throwing "Sheet ... not found".
 */
function ensureSheetExists(sheetName, headers) {
  var ss = getSpreadsheetForSheet(sheetName);
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    if (headers && headers.length) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  }
  return sheet;
}

function getHeaders(sheet) {
  return sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
}

/**
 * 'yyyy-MM-dd' or 'yyyy-MM-dd HH:mm:ss' (Asia/Bangkok) for a Date read from a sheet.
 * Bangkok is a fixed UTC+7 with no DST, so shifting by seven hours and reading the UTC
 * fields gives what Utilities.formatDate would, without a service call per cell. That call
 * is slow enough (it runs for every Date cell of every row) that reading a few months of
 * ProductionLog spent most of its time here, and long dashboard ranges ran out of time.
 */
var BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

function formatSheetDate(val) {
  var d = new Date(val.getTime() + BANGKOK_OFFSET_MS);
  var mo = d.getUTCMonth() + 1, day = d.getUTCDate();
  var out = d.getUTCFullYear() + '-' + (mo < 10 ? '0' : '') + mo + '-' + (day < 10 ? '0' : '') + day;
  var h = d.getUTCHours(), mi = d.getUTCMinutes(), sec = d.getUTCSeconds();
  if (h === 0 && mi === 0 && sec === 0) return out;
  return out + ' ' + (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi + ':' + (sec < 10 ? '0' : '') + sec;
}

function mapRowsToObjects(headers, data) {
  return data.map(function(row) {
    var obj = {};
    headers.forEach(function(header, i) {
      var val = row[i];
      // Google Sheets auto-converts date strings to Date objects.
      // Convert them back to strings so filtering by string comparison works.
      if (val instanceof Date && !isNaN(val.getTime())) {
        val = formatSheetDate(val);
      }
      obj[header] = val;
    });
    return obj;
  });
}

function getAllRows(sheetName) {
  var sheet = getSheet(sheetName);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  var headers = getHeaders(sheet);
  var data = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();

  return mapRowsToObjects(headers, data);
}

/**
 * Read only the tail of an append-only log sheet instead of the whole thing.
 *
 * Log sheets (ProductionLog, MaintenanceLog, ...) are only ever appended to, and the
 * timestamp column is stamped server-side at append time, so rows are in chronological
 * order top-to-bottom. That means we can read upwards in chunks from the bottom and
 * stop as soon as a chunk reaches past the cutoff — instead of pulling (and date-
 * formatting) every row ever recorded just to show the last couple of days.
 *
 * Falls back to a full read when the cutoff is unusable, and never stops early on rows
 * whose timestamp can't be parsed, so a malformed cell can only cost speed, not data.
 */
function getRowsSince(sheetName, timestampColumn, cutoff, chunkSize) {
  var cutoffMs = (cutoff instanceof Date) ? cutoff.getTime() : new Date(cutoff).getTime();
  if (!cutoffMs || isNaN(cutoffMs)) return getAllRows(sheetName);

  var sheet = getSheet(sheetName);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  var headers = getHeaders(sheet);
  if (headers.indexOf(timestampColumn) === -1) return getAllRows(sheetName);

  var remaining = lastRow - 1; // data rows not read yet, counted from the top
  var chunk = chunkSize || 500;
  var collected = [];

  while (remaining > 0) {
    var take = Math.min(chunk, remaining);
    var startRow = remaining - take + 2; // +1 for the header row, +1 for 1-based rows
    var rows = mapRowsToObjects(headers, sheet.getRange(startRow, 1, take, headers.length).getValues());
    collected = rows.concat(collected);
    remaining -= take;

    var oldest = rows.length ? new Date(rows[0][timestampColumn]) : null;
    if (oldest && !isNaN(oldest.getTime()) && oldest.getTime() < cutoffMs) break;
  }

  return collected;
}

/**
 * Machines / Products / BOM are read on nearly every page load but only change when an
 * admin edits them, so the assembled payload is cached server-side. Invalidation hangs
 * off the write helpers below rather than off each caller, so a future writer can't
 * forget it and leave the app serving a stale machine status.
 */
var MASTER_DATA_SHEETS = ['Machines', 'Products', 'BOM'];
var MASTER_DATA_CACHE_KEY = 'production_masters_v1';
var MASTER_DATA_CACHE_SECONDS = 6 * 60 * 60;
var MASTER_DATA_CACHE_MAX_BYTES = 90 * 1024; // CacheService rejects values over 100KB

function getCachedMasterData() {
  try {
    var raw = CacheService.getScriptCache().get(MASTER_DATA_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function putCachedMasterData(payload) {
  try {
    var raw = JSON.stringify(payload);
    if (raw.length > MASTER_DATA_CACHE_MAX_BYTES) return; // too big to cache; serve it uncached
    CacheService.getScriptCache().put(MASTER_DATA_CACHE_KEY, raw, MASTER_DATA_CACHE_SECONDS);
  } catch (e) {}
}

function invalidateMasterDataCache() {
  try {
    CacheService.getScriptCache().remove(MASTER_DATA_CACHE_KEY);
  } catch (e) {}
}

function invalidateMasterDataCacheFor(sheetName) {
  if (MASTER_DATA_SHEETS.indexOf(sheetName) !== -1) invalidateMasterDataCache();
}

/**
 * Master-data version stamp. Browsers keep the master tables in localStorage, so a
 * machine's current product / Job Order changed on one device would otherwise stay
 * stale on every other device. Each open page polls this cheap stamp (a Script
 * Property read, no sheet access) and reloads the masters only when it moves.
 *
 * The stamp is bumped *after* the write is flushed, so a client that sees the new
 * stamp is guaranteed to read the new data. It is also stored inside the cached
 * payload: a reader that read the sheet just before a write could put that stale
 * payload back after the write invalidated the cache, and the stamp mismatch is
 * what makes the next reader ignore it.
 */
var MASTER_DATA_VERSION_KEY = 'MASTER_DATA_VERSION';

function getMasterDataVersion() {
  try {
    return String(PropertiesService.getScriptProperties().getProperty(MASTER_DATA_VERSION_KEY) || '0');
  } catch (e) {
    return '0';
  }
}

function bumpMasterDataVersion() {
  try {
    PropertiesService.getScriptProperties().setProperty(MASTER_DATA_VERSION_KEY, String(Date.now()));
  } catch (e) {}
}

function afterMasterDataWrite(sheetName) {
  if (MASTER_DATA_SHEETS.indexOf(sheetName) === -1) return;
  SpreadsheetApp.flush();
  invalidateMasterDataCache();
  bumpMasterDataVersion();
}

function appendRow(sheetName, rowObject) {
  invalidateMasterDataCacheFor(sheetName);
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var sheet = getSheet(sheetName);
    var headers = getHeaders(sheet);
    var newRow = headers.map(function(header) {
      return rowObject[header] !== undefined ? rowObject[header] : '';
    });
    sheet.appendRow(newRow);
  } finally {
    lock.releaseLock();
  }
  afterMasterDataWrite(sheetName);
}

function updateRow(sheetName, matchColumn, matchValue, updates) {
  invalidateMasterDataCacheFor(sheetName);
  var updated = false;
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var sheet = getSheet(sheetName);
    var headers = getHeaders(sheet);
    var data = sheet.getDataRange().getValues();
    var colIndex = headers.indexOf(matchColumn);

    if (colIndex === -1) {
      throw new Error('Column "' + matchColumn + '" not found in sheet "' + sheetName + '".');
    }

    for (var i = 1; i < data.length; i++) {
      if (String(data[i][colIndex]) === String(matchValue)) {
        for (var key in updates) {
          var updateColIndex = headers.indexOf(key);
          if (updateColIndex !== -1) {
            sheet.getRange(i + 1, updateColIndex + 1).setValue(updates[key]);
          }
        }
        updated = true;
        break;
      }
    }
  } finally {
    lock.releaseLock();
  }
  // Flushing and stamping happen outside the lock so other writers aren't held up.
  if (updated) afterMasterDataWrite(sheetName);
  return updated;
}

/**
 * Update many rows in one pass: the sheet is read once and only the given cells are
 * written, instead of one full read per row as calling updateRow() in a loop would do.
 * updatesByKey maps a matchColumn value to that row's { column: value } changes.
 * Returns the number of rows updated.
 */
function updateRows(sheetName, matchColumn, updatesByKey) {
  invalidateMasterDataCacheFor(sheetName);
  var count = 0;
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var sheet = getSheet(sheetName);
    var headers = getHeaders(sheet);
    var colIndex = headers.indexOf(matchColumn);
    if (colIndex === -1) {
      throw new Error('Column "' + matchColumn + '" not found in sheet "' + sheetName + '".');
    }
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return 0;
    var keys = sheet.getRange(2, colIndex + 1, lastRow - 1, 1).getValues();
    var done = {};
    for (var i = 0; i < keys.length; i++) {
      var key = String(keys[i][0]);
      var updates = updatesByKey[key];
      if (!updates || done[key]) continue;
      for (var col in updates) {
        var c = headers.indexOf(col);
        if (c !== -1) sheet.getRange(i + 2, c + 1).setValue(updates[col]);
      }
      done[key] = true;
      count++;
    }
  } finally {
    lock.releaseLock();
  }
  if (count) afterMasterDataWrite(sheetName);
  return count;
}

/**
 * Replace every cell equal to oldValue with newValue in the given columns, across
 * several sheets, under ONE script lock so no other write lands half-way through a
 * rename. targets is a list of { sheet, column }; a sheet or column that doesn't
 * exist is skipped. Only matching cells are written (consecutive matches go out as
 * one range). If guardFn is given it runs inside the lock before anything is
 * written; a non-empty string it returns aborts the rename with that message.
 * Returns { success, message, counts: { 'Sheet.Column': rowsChanged } }.
 */
function renameValueInColumns(targets, oldValue, newValue, guardFn) {
  var oldKey = String(oldValue);
  var counts = {};
  var touched = {};
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    if (guardFn) {
      var guardError = guardFn();
      if (guardError) return { success: false, message: guardError, counts: counts };
    }
    (targets || []).forEach(function(target) {
      var sheet = getSpreadsheetForSheet(target.sheet).getSheetByName(target.sheet);
      if (!sheet) return;
      var colIndex = getHeaders(sheet).indexOf(target.column);
      if (colIndex === -1) return;
      var lastRow = sheet.getLastRow();
      if (lastRow < 2) return;
      var values = sheet.getRange(2, colIndex + 1, lastRow - 1, 1).getValues();
      var changed = 0;
      var runStart = -1;
      function flushRun(endExclusive) {
        if (runStart === -1) return;
        var len = endExclusive - runStart;
        var out = [];
        for (var k = 0; k < len; k++) out.push([newValue]);
        sheet.getRange(runStart + 2, colIndex + 1, len, 1).setValues(out);
        runStart = -1;
      }
      for (var i = 0; i < values.length; i++) {
        if (String(values[i][0]).trim() === oldKey) {
          if (runStart === -1) runStart = i;
          changed++;
        } else {
          flushRun(i);
        }
      }
      flushRun(values.length);
      if (changed) {
        counts[target.sheet + '.' + target.column] = changed;
        touched[target.sheet] = true;
        invalidateMasterDataCacheFor(target.sheet);
      }
    });
  } finally {
    lock.releaseLock();
  }
  Object.keys(touched).forEach(function(name) { afterMasterDataWrite(name); });
  return { success: true, message: '', counts: counts };
}

function findRows(sheetName, filterFn) {
  var allRows = getAllRows(sheetName);
  return allRows.filter(filterFn);
}

function findRow(sheetName, matchColumn, matchValue) {
  var rows = findRows(sheetName, function(row) {
    return String(row[matchColumn]) === String(matchValue);
  });
  return rows.length > 0 ? rows[0] : null;
}

function countRows(sheetName, filterFn) {
  if (!filterFn) {
    var sheet = getSheet(sheetName);
    return Math.max(0, sheet.getLastRow() - 1);
  }
  return findRows(sheetName, filterFn).length;
}

function deleteRow(sheetName, matchColumn, matchValue) {
  invalidateMasterDataCacheFor(sheetName);
  var deleted = false;
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var sheet = getSheet(sheetName);
    var headers = getHeaders(sheet);
    var data = sheet.getDataRange().getValues();
    var colIndex = headers.indexOf(matchColumn);

    for (var i = data.length - 1; i >= 1; i--) {
      if (String(data[i][colIndex]) === String(matchValue)) {
        sheet.deleteRow(i + 1);
        deleted = true;
        break;
      }
    }
  } finally {
    lock.releaseLock();
  }
  if (deleted) afterMasterDataWrite(sheetName);
  return deleted;
}

function ensureColumnExists(sheetName, columnName) {
  // Fast path: the column almost always already exists (these calls are self-healing
  // leftovers for sheets created before a column was introduced). Checking the header
  // row first keeps read-only requests off the script lock entirely — otherwise every
  // page load queues behind whatever write is in flight, for up to 10 seconds.
  var existingIdx = getHeaders(getSheet(sheetName)).indexOf(columnName);
  if (existingIdx !== -1) return existingIdx + 1;

  invalidateMasterDataCacheFor(sheetName);
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var sheet = getSheet(sheetName);
    var headers = getHeaders(sheet);
    var idx = headers.indexOf(columnName);
    if (idx !== -1) return idx + 1; // another execution added it while we waited

    var newCol = headers.length + 1;
    sheet.getRange(1, newCol).setValue(columnName).setFontWeight('bold');
  } finally {
    lock.releaseLock();
  }
  afterMasterDataWrite(sheetName);
  return newCol;
}

/**
 * Check if a cell value represents "active/true" regardless of type.
 * Handles: boolean true, string "TRUE"/"true", number 1, etc.
 */
function isActiveValue(val) {
  if (val === true || val === 1) return true;
  if (typeof val === 'string') {
    var s = val.toLowerCase().trim();
    return s === 'true' || s === '1' || s === 'yes';
  }
  return false;
}
