/**
 * Authentication and Session Management
 * Supports per-user permissions (override role defaults)
 */

// Default permissions by role
var DEFAULT_PERMISSIONS = {
  'viewer':      { production: false, inbox: true, maintenance: false, rawmaterial: false, machines: false, dashboard: true,  admin: false, joborders: false, cost: false, labor: false, waste: false, sorting: false, alarm: false, dailycheck: false, ngExport: false, sortingClose: false, ok1Confirm: false, fives: false, fivesConfirm: false },
  'operator':    { production: true,  inbox: true, maintenance: true, rawmaterial: false, machines: true, dashboard: false, admin: false, joborders: false, cost: false, labor: false, waste: true, sorting: true,  alarm: true,  dailycheck: true, ngExport: false, sortingClose: false, ok1Confirm: false, fives: true, fivesConfirm: false },
  'maintenance': { production: true,  inbox: true, maintenance: true, rawmaterial: true,  machines: true, dashboard: false, admin: false, joborders: false, cost: false, labor: false, waste: true, sorting: true,  alarm: true,  dailycheck: true, ngExport: false, sortingClose: false, ok1Confirm: false, fives: true, fivesConfirm: false },
  'supervisor':  { production: true,  inbox: true, maintenance: true, rawmaterial: true,  machines: true, dashboard: true,  admin: false, joborders: true,  cost: true,  labor: false, waste: true, sorting: true,  alarm: true,  dailycheck: true, ngExport: true, sortingClose: true,  ok1Confirm: true, fives: true, fivesConfirm: true  },
  'admin':       { production: true,  inbox: true, maintenance: true, rawmaterial: true,  machines: true, dashboard: true,  admin: true, joborders: true,  cost: true,  labor: false, waste: true, sorting: true,  alarm: true,  dailycheck: true, ngExport: true, sortingClose: true,  ok1Confirm: true, fives: true, fivesConfirm: true  }
};

function ensureUsersPermissionsColumn() {
  ensureColumnExists('Users', 'Permissions');
}

function getDefaultPermissions(role) {
  return DEFAULT_PERMISSIONS[role] || DEFAULT_PERMISSIONS['operator'];
}

function getUserPermissions(user) {
  return mergePermissionsForRole(user.Role, user.Permissions, user.EmployeeID);
}

function mergePermissionsForRole(role, customPermissions, employeeIdForLog) {
  var defaults = getDefaultPermissions(role);
  var merged = {};
  for (var dk in defaults) {
    merged[dk] = !!defaults[dk];
  }

  var custom = customPermissions;
  if (typeof customPermissions === 'string') {
    try {
      custom = JSON.parse(customPermissions);
    } catch (e) {
      Logger.log('Invalid permissions JSON for ' + (employeeIdForLog || '-') + ': ' + e.message);
      custom = null;
    }
  }

  if (custom && typeof custom === 'object') {
    for (var key in custom) {
      if (custom.hasOwnProperty(key)) {
        merged[key] = !!custom[key];
      }
    }
  }
  return merged;
}

function authenticateUser(employeeId, pin) {
  ensureUsersPermissionsColumn();
  var user = findRow('Users', 'EmployeeID', employeeId);

  if (!user) {
    return { success: false, message: 'ไม่พบรหัสพนักงาน' };
  }

  if (!isActiveValue(user.Active)) {
    return { success: false, message: 'บัญชีถูกระงับ กรุณาติดต่อผู้ดูแล' };
  }

  if (String(user.PIN) !== String(pin)) {
    return { success: false, message: 'รหัส PIN ไม่ถูกต้อง' };
  }

  var token = createSession(employeeId);
  var permissions = getUserPermissions(user);

  return {
    success: true,
    token: token,
    user: {
      employeeId: user.EmployeeID,
      name: user.Name,
      role: user.Role,
      shift: user.Shift || '',
      permissions: permissions
    }
  };
}

function createSession(employeeId) {
  var token = generateUUID();
  var expiry = new Date();
  expiry.setHours(expiry.getHours() + 12);

  var props = PropertiesService.getScriptProperties();
  var sessionData = JSON.stringify({
    employeeId: employeeId,
    expiry: expiry.getTime()
  });

  // Sessions live in Script Properties, which has a 500KB total quota. Expired
  // sessions were never removed (only when that same token was used again), so
  // every login since go-live added a row until the quota filled up and
  // setProperty began throwing — at which point nobody could log in at all.
  // Sweep expired sessions on each login, and if the write still fails, sweep
  // harder and retry once.
  // Each deleteProperty is a separate service call, so a large backlog cannot be
  // cleared inside one login without blowing the front end's 20s request deadline
  // (the page then reports "cannot connect to server"). Spend a small time budget
  // per login and let the backlog drain over the next logins.
  purgeExpiredSessions(props, 1500);
  try {
    props.setProperty('session_' + token, sessionData);
  } catch (e) {
    Logger.log('createSession: setProperty failed (' + e.message + '), purging sessions and retrying');
    purgeExpiredSessions(props, 8000);
    props.setProperty('session_' + token, sessionData);
  }
  return token;
}

/**
 * Deletes expired or unreadable session_* entries from Script Properties.
 * budgetMs > 0 stops deleting once that much time has passed, so a login stays
 * fast while a large backlog drains over several logins; 0 means no limit.
 * Returns the number of entries removed.
 */
function purgeExpiredSessions(props, budgetMs) {
  var startedAt = new Date().getTime();
  props = props || PropertiesService.getScriptProperties();
  var all;
  try {
    all = props.getProperties();
  } catch (e) {
    Logger.log('purgeExpiredSessions: getProperties failed: ' + e.message);
    return 0;
  }
  var now = new Date().getTime();
  var removed = 0;
  for (var key in all) {
    if (key.indexOf('session_') !== 0) continue;
    var expired = true;
    try {
      var session = JSON.parse(all[key]);
      expired = !session || !(Number(session.expiry) > now);
    } catch (e) {
      expired = true;
    }
    if (!expired) continue;
    try {
      props.deleteProperty(key);
      removed++;
    } catch (e) {
      Logger.log('purgeExpiredSessions: delete failed for ' + key + ': ' + e.message);
    }
    if (budgetMs > 0 && new Date().getTime() - startedAt >= budgetMs) break;
  }
  if (removed) Logger.log('purgeExpiredSessions: removed ' + removed + ' expired session(s)');
  return removed;
}

function validateSession(token) {
  if (!token) return null;

  var props = PropertiesService.getScriptProperties();
  var sessionStr = props.getProperty('session_' + token);

  if (!sessionStr) return null;

  var session = JSON.parse(sessionStr);

  if (new Date().getTime() > session.expiry) {
    props.deleteProperty('session_' + token);
    return null;
  }

  var user = findRow('Users', 'EmployeeID', session.employeeId);
  if (!user) return null;

  return {
    employeeId: user.EmployeeID,
    name: user.Name,
    role: user.Role,
    shift: user.Shift || '',
    permissions: getUserPermissions(user)
  };
}

function logout(token) {
  var props = PropertiesService.getScriptProperties();
  props.deleteProperty('session_' + token);
  return { success: true };
}

function getCurrentUser(token) {
  return validateSession(token);
}

function hasRole(token, requiredRole) {
  var user = validateSession(token);
  if (!user) return false;

  var roleHierarchy = {
    'admin': 4,
    'supervisor': 3,
    'maintenance': 2,
    'operator': 1,
    'viewer': 0
  };

  return (roleHierarchy[user.role] || 0) >= (roleHierarchy[requiredRole] || 0);
}

function getAllUsers(token) {
  ensureUsersPermissionsColumn();
  var user = validateSession(token);
  if (!user) {
    return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  }
  if (!hasRole(token, 'admin')) {
    return { success: false, message: 'ไม่มีสิทธิ์เข้าถึง' };
  }

  var users = getAllRows('Users');
  return users.map(function(u) {
    return {
      employeeId: u.EmployeeID,
      name: u.Name,
      role: u.Role,
      shift: u.Shift || '',
      active: u.Active,
      permissions: getUserPermissions(u)
    };
  });
}

function addUser(token, userData) {
  ensureUsersPermissionsColumn();
  var user = validateSession(token);
  if (!user) {
    return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  }
  if (!hasRole(token, 'admin')) {
    return { success: false, message: 'ไม่มีสิทธิ์เข้าถึง' };
  }

  var existing = findRow('Users', 'EmployeeID', userData.employeeId);
  if (existing) {
    return { success: false, message: 'รหัสพนักงานซ้ำ' };
  }

  // Build initial permissions - use defaults or custom if provided
  var permissions = '';
  if (userData.permissions) {
    permissions = JSON.stringify(mergePermissionsForRole(userData.role || 'operator', userData.permissions));
  }

  appendRow('Users', {
    EmployeeID: userData.employeeId,
    Name: userData.name,
    PIN: userData.pin,
    Role: userData.role || 'operator',
    Shift: userData.shift || '',
    Active: true,
    CreatedAt: formatDate(new Date()),
    Permissions: permissions
  });

  return { success: true };
}

function updateUser(token, employeeId, updates) {
  ensureUsersPermissionsColumn();
  var user = validateSession(token);
  if (!user) {
    return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  }
  if (!hasRole(token, 'admin')) {
    return { success: false, message: 'ไม่มีสิทธิ์เข้าถึง' };
  }

  // If permissions object is provided, normalize with target role defaults first
  if (updates.Permissions && typeof updates.Permissions === 'object') {
    var existingUser = findRow('Users', 'EmployeeID', employeeId);
    var targetRole = updates.Role || (existingUser && existingUser.Role) || 'operator';
    updates.Permissions = JSON.stringify(mergePermissionsForRole(targetRole, updates.Permissions, employeeId));
  }

  var result = updateRow('Users', 'EmployeeID', employeeId, updates);
  if (result) {
    invalidateSessionsForEmployee(employeeId);
  }
  return { success: result };
}

function invalidateSessionsForEmployee(employeeId) {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  var target = String(employeeId || '');

  for (var key in all) {
    if (key.indexOf('session_') !== 0) continue;
    try {
      var session = JSON.parse(all[key]);
      if (String(session.employeeId) === target) {
        props.deleteProperty(key);
      }
    } catch (e) {
      // Remove invalid session payloads
      props.deleteProperty(key);
    }
  }
}

function getDefaultPermissionsForRole(token, role) {
  var user = validateSession(token);
  if (!user) {
    return { success: false, message: 'กรุณาเข้าสู่ระบบใหม่' };
  }
  if (!hasRole(token, 'admin')) {
    return { success: false, message: 'ไม่มีสิทธิ์เข้าถึง' };
  }
  return getDefaultPermissions(role);
}
