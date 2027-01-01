/**
 * All Cellular & Repair — Google Apps Script Backend (Code.gs)
 * --------------------------------------------------------------------------
 * Bound to a Google Sheet (or runs standalone with auto-created spreadsheet).
 * Provides:
 *   - Web App hosting (doGet -> index.html)
 *   - Google Sheets CRUD for Transactions, Inventory, Work Hours, Part Usage,
 *     Categories, Settings, and Audit Log (LockService-guarded)
 *   - Passcode verification & updates via Script Properties
 *   - Scheduled & manual Google Drive JSON backups + full restore
 *   - Native Gmail HTML receipts & summary reports
 */

var SHEET_NAMES = {
  TRANSACTIONS: 'Transactions',
  INVENTORY: 'Inventory',
  WORK_HOURS: 'Work Hours',
  PART_USAGE: 'Part Usage',
  CATEGORIES: 'Categories',
  SETTINGS: 'Settings',
  AUDIT_LOG: 'Audit Log'
};

var HEADERS = {
  Transactions: [
    'id', 'date', 'type', 'category', 'sub_total', 'discount', 'tax', 'amount',
    'advance', 'due', 'total_cost', 'profit', 'payment_method', 'work_status',
    'customer_name', 'customer_phone', 'customer_email', 'items_summary',
    'note', 'created_at', 'updated_at', 'raw_json'
  ],
  Inventory: [
    'id', 'name', 'category', 'brand', 'model', 'color', 'serial_number',
    'quantity', 'price', 'min_stock', 'stock_status', 'updated_at', 'raw_json'
  ],
  'Work Hours': [
    'id', 'date', 'employee_name', 'start_time', 'end_time', 'hours', 'note', 'created_at'
  ],
  'Part Usage': [
    'id', 'part_id', 'part_name', 'quantity', 'taken_by', 'reason', 'repair_id', 'timestamp'
  ],
  Categories: ['name', 'group'],
  Settings: ['key', 'value', 'updated_at'],
  'Audit Log': [
    'id', 'timestamp', 'action', 'transaction_id', 'summary', 'original_json', 'new_json'
  ]
};

var DEFAULT_CATEGORIES = [
  ['Repair', 'Repairs'],
  ['Screen replacement', 'Repairs'],
  ['Back glass', 'Repairs'],
  ['Battery', 'Repairs'],
  ['Other fix', 'Repairs'],
  ['Labor', 'Repairs'],
  ['Service', 'Repairs'],
  ['Unlocking', 'Repairs'],
  ['Phone sell', 'Sales'],
  ['Tablet Sell', 'Sales'],
  ['Carrier sell', 'Sales'],
  ['Parts Sell', 'Sales'],
  ['Accessory', 'Accessories'],
  ['Accessories', 'Accessories'],
  ['Case', 'Accessories'],
  ['Tempered Glass', 'Accessories'],
  ['Camera Protector', 'Accessories'],
  ['Watch Belt', 'Accessories'],
  ['Watch Protector', 'Accessories'],
  ['Earbud case', 'Accessories'],
  ['Charging cord', 'Accessories'],
  ['Adapter', 'Accessories'],
  ['Cable', 'Accessories'],
  ['Speaker', 'Accessories'],
  ['Fan', 'Accessories'],
  ['Bag', 'Accessories'],
  ['Stanley cup', 'Retail'],
  ['Water Bottle', 'Retail'],
  ['Perfume', 'Retail'],
  ['Doll', 'Retail'],
  ['Toy sell', 'Retail'],
  ['Drinks', 'Refreshments'],
  ['Noodles', 'Refreshments'],
  ['Coffee', 'Refreshments'],
  ['Snacks', 'Refreshments'],
  ['Custom Name', 'Custom'],
  ['Uber', 'General'],
  ['Income', 'General'],
  ['Food', 'Expense'],
  ['Transport', 'Expense'],
  ['Rent', 'Expense'],
  ['Utilities', 'Expense'],
  ['Shopping', 'Expense'],
  ['Others', 'General']
];

var DEFAULT_SETTINGS = {
  storeName: 'All Cellular & Repair',
  storeAddress: '925 W Baseline Rd, Suite 106, Tempe, AZ 85283',
  storePhone: '(623) 234-0967',
  storeEmail: 'allcellularandrepairtempe@gmail.com',
  taxRate: 0.081,
  adminName: 'Admin'
};

var DEFAULT_BACKUP_CONFIG = {
  enabled: false,
  interval: 'daily', // 'hourly' | 'daily' | 'weekly'
  folderId: '',
  folderName: 'All Cellular & Repair Backups',
  lastBackupTime: '',
  lastBackupFileName: '',
  lastBackupUrl: '',
  lastBackupSource: ''
};

/* -------------------------------------------------------------------------- */
/* Entry Points & Sheets Menu                                                 */
/* -------------------------------------------------------------------------- */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('All Cellular & Repair')
    .addItem('Initialize / Repair Sheet Tabs', 'setupAndRepairSheets')
    .addItem('Run Drive Backup Now', 'menuRunBackupNow_')
    .addItem('Open Web App URL Info', 'menuShowWebAppUrl_')
    .addToUi();
}

function menuRunBackupNow_() {
  var result = createDriveBackup('manual');
  SpreadsheetApp.getUi().alert(
    'Backup Complete',
    'Saved: ' + result.fileName + '\nFolder: ' + result.folderName,
    SpreadsheetApp.getUi().ButtonSet.OK
  );
}

function menuShowWebAppUrl_() {
  var url = '';
  try {
    url = ScriptApp.getService().getUrl() || '';
  } catch (e) {}
  var msg = url
    ? 'Current Web App URL:\n' + url
    : 'Deploy this script via Deploy -> New deployment -> Web app to generate your URL.';
  SpreadsheetApp.getUi().alert('Web App URL', msg, SpreadsheetApp.getUi().ButtonSet.OK);
}

function doGet() {
  ensureCredentialsInitialized_();
  ensureSheetsInitialized_();
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('All Cellular & Repair — POS Terminal')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/* -------------------------------------------------------------------------- */
/* Spreadsheet, Auth & Utility Helpers                                        */
/* -------------------------------------------------------------------------- */

function getSpreadsheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;

  var props = PropertiesService.getScriptProperties();
  var savedId = props.getProperty('SPREADSHEET_ID');
  if (savedId) {
    try {
      return SpreadsheetApp.openById(savedId);
    } catch (e) {
      // Recreate below if deleted/inaccessible
    }
  }
  ss = SpreadsheetApp.create('All Cellular & Repair — Database');
  props.setProperty('SPREADSHEET_ID', ss.getId());
  return ss;
}

function ensureCredentialsInitialized_() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('APP_USER_ID')) {
    props.setProperty('APP_USER_ID', 'Cellular01');
  }
  if (!props.getProperty('APP_PASSCODE')) {
    props.setProperty('APP_PASSCODE', '123458');
  }
}

function checkCredentials_(userId, passcode) {
  ensureCredentialsInitialized_();
  var props = PropertiesService.getScriptProperties();
  var validId = String(props.getProperty('APP_USER_ID') || '');
  var validPass = String(props.getProperty('APP_PASSCODE') || '');
  return String(userId || '').trim() === validId && String(passcode || '') === validPass;
}

function withScriptLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function ensureSheetsInitialized_() {
  var ss = getSpreadsheet_();
  Object.keys(HEADERS).forEach(function (sheetName) {
    var sheet = ss.getSheetByName(sheetName);
    var expectedHeaders = HEADERS[sheetName];
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
      styleHeaderRow_(sheet, expectedHeaders.length);
    } else {
      var currentCols = sheet.getLastColumn();
      if (currentCols < expectedHeaders.length) {
        sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
        styleHeaderRow_(sheet, expectedHeaders.length);
      }
    }
  });

  // Seed Categories if empty
  var catSheet = ss.getSheetByName(SHEET_NAMES.CATEGORIES);
  if (catSheet.getLastRow() < 2) {
    catSheet.getRange(2, 1, DEFAULT_CATEGORIES.length, 2).setValues(DEFAULT_CATEGORIES);
  }

  // Seed Settings if empty
  var setSheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  if (setSheet.getLastRow() < 2) {
    var nowIso = new Date().toISOString();
    var rows = [];
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
      var val = typeof DEFAULT_SETTINGS[k] === 'object'
        ? JSON.stringify(DEFAULT_SETTINGS[k])
        : String(DEFAULT_SETTINGS[k]);
      rows.push([k, val, nowIso]);
    });
    rows.push(['backupConfig', JSON.stringify(DEFAULT_BACKUP_CONFIG), nowIso]);
    setSheet.getRange(2, 1, rows.length, 3).setValues(rows);
  }

  return ss;
}

function styleHeaderRow_(sheet, numCols) {
  var headerRange = sheet.getRange(1, 1, 1, numCols);
  headerRange
    .setBackground('#0F172A')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setFontSize(10)
    .setVerticalAlignment('middle')
    .setHorizontalAlignment('left');
  sheet.setRowHeight(1, 34);
  sheet.setFrozenRows(1);
}

function setupAndRepairSheets() {
  return withScriptLock_(function () {
    var ss = ensureSheetsInitialized_();
    Object.keys(HEADERS).forEach(function (sheetName) {
      var sheet = ss.getSheetByName(sheetName);
      if (sheet) {
        styleHeaderRow_(sheet, HEADERS[sheetName].length);
        var autoCols = Math.min(HEADERS[sheetName].length, 16);
        try {
          sheet.autoResizeColumns(1, autoCols);
        } catch (e) {}
      }
    });
    return {
      ok: true,
      spreadsheetUrl: ss.getUrl(),
      spreadsheetName: ss.getName()
    };
  });
}

function genId_(prefix) {
  return (prefix || 'id') + '_' + new Date().getTime().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

function safeJsonParse_(str, fallback) {
  if (!str) return fallback;
  try {
    return JSON.parse(String(str));
  } catch (e) {
    return fallback;
  }
}

function readSheetObjects_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var results = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (!row || (row[0] === '' && row[1] === '')) continue;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      var val = row[c];
      if (val instanceof Date) {
        obj[headers[c]] = val.toISOString();
      } else {
        obj[headers[c]] = val;
      }
    }
    results.push(obj);
  }
  return results;
}

function findRowIndexById_(sheet, id) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  var target = String(id);
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === target) return i + 2;
  }
  return -1;
}

function appendAudit_(ss, action, txId, summary, originalData, newData) {
  var sheet = ss.getSheetByName(SHEET_NAMES.AUDIT_LOG);
  if (!sheet) return;
  sheet.appendRow([
    genId_('aud'),
    new Date().toISOString(),
    action,
    txId || '',
    summary || '',
    originalData ? JSON.stringify(originalData) : '',
    newData ? JSON.stringify(newData) : ''
  ]);
}

function readSettingsMap_(ss) {
  var sheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  var rows = readSheetObjects_(sheet);
  var settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  var backupConfig = JSON.parse(JSON.stringify(DEFAULT_BACKUP_CONFIG));

  rows.forEach(function (r) {
    var key = String(r.key || '');
    var rawVal = r.value;
    if (key === 'backupConfig') {
      var parsed = safeJsonParse_(rawVal, {});
      Object.keys(parsed).forEach(function (bk) {
        backupConfig[bk] = parsed[bk];
      });
    } else if (key === 'taxRate') {
      var num = parseFloat(rawVal);
      settings.taxRate = isNaN(num) ? DEFAULT_SETTINGS.taxRate : num;
    } else if (key) {
      settings[key] = rawVal !== undefined && rawVal !== null ? String(rawVal) : '';
    }
  });

  return { settings: settings, backupConfig: backupConfig };
}

function writeSetting_(ss, key, value) {
  var sheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  var rowIdx = findRowIndexById_(sheet, key);
  var serialized = typeof value === 'object' ? JSON.stringify(value) : String(value);
  var nowIso = new Date().toISOString();
  if (rowIdx > 0) {
    sheet.getRange(rowIdx, 1, 1, 3).setValues([[key, serialized, nowIso]]);
  } else {
    sheet.appendRow([key, serialized, nowIso]);
  }
}

/* -------------------------------------------------------------------------- */
/* Normalization Helpers                                                      */
/* -------------------------------------------------------------------------- */

function rowToTransaction_(row) {
  var raw = safeJsonParse_(row.raw_json, null);
  if (raw && typeof raw === 'object') {
    raw.id = String(row.id || raw.id || '');
    raw.date = String(row.date || raw.date || '');
    raw.type = String(row.type || raw.type || 'income');
    raw.category = String(row.category || raw.category || 'Others');
    raw.subTotal = Number(row.sub_total !== '' ? row.sub_total : raw.subTotal) || 0;
    raw.discount = Number(row.discount !== '' ? row.discount : raw.discount) || 0;
    raw.tax = Number(row.tax !== '' ? row.tax : raw.tax) || 0;
    raw.amount = Number(row.amount !== '' ? row.amount : raw.amount) || 0;
    raw.advance = Number(row.advance !== '' ? row.advance : raw.advance) || 0;
    raw.due = Number(row.due !== '' ? row.due : raw.due) || 0;
    raw.totalCost = Number(row.total_cost !== '' ? row.total_cost : raw.totalCost) || 0;
    raw.profit = Number(row.profit !== '' ? row.profit : raw.profit) || 0;
    raw.paymentMethod = String(row.payment_method || raw.paymentMethod || 'CASH');
    raw.workStatus = String(row.work_status || raw.workStatus || 'Paid');
    raw.note = String(row.note !== undefined ? row.note : (raw.note || ''));
    raw.createdAt = row.created_at || raw.createdAt || '';
    raw.updatedAt = row.updated_at || raw.updatedAt || '';
    raw.items = Array.isArray(raw.items) ? raw.items : [];
    return raw;
  }
  return {
    id: String(row.id || ''),
    date: String(row.date || ''),
    type: String(row.type || 'income'),
    category: String(row.category || 'Others'),
    subTotal: Number(row.sub_total) || 0,
    discount: Number(row.discount) || 0,
    tax: Number(row.tax) || 0,
    amount: Number(row.amount) || 0,
    advance: Number(row.advance) || 0,
    due: Number(row.due) || 0,
    totalCost: Number(row.total_cost) || 0,
    profit: Number(row.profit) || 0,
    paymentMethod: String(row.payment_method || 'CASH'),
    workStatus: String(row.work_status || 'Paid'),
    customer: {
      name: String(row.customer_name || ''),
      phone: String(row.customer_phone || ''),
      email: String(row.customer_email || ''),
      warranty: ''
    },
    items: [],
    note: String(row.note || ''),
    createdAt: row.created_at || '',
    updatedAt: row.updated_at || ''
  };
}

function transactionToRow_(tx) {
  var items = Array.isArray(tx.items) ? tx.items : [];
  var summary = items.map(function (i) {
    var label = i.category || 'Item';
    if (i.brand || i.model) label += ' (' + [i.brand, i.model].filter(Boolean).join(' ') + ')';
    return label + ' x' + (i.quantity || 1);
  }).join(', ');
  var cust = tx.customer || {};
  return [
    String(tx.id),
    String(tx.date || ''),
    String(tx.type || 'income'),
    String(tx.category || 'Others'),
    Number(tx.subTotal) || 0,
    Number(tx.discount) || 0,
    Number(tx.tax) || 0,
    Number(tx.amount) || 0,
    Number(tx.advance) || 0,
    Number(tx.due) || 0,
    Number(tx.totalCost) || 0,
    Number(tx.profit) || 0,
    String(tx.paymentMethod || 'CASH'),
    String(tx.workStatus || 'Paid'),
    String(cust.name || ''),
    String(cust.phone || ''),
    String(cust.email || ''),
    summary,
    String(tx.note || ''),
    String(tx.createdAt || ''),
    String(tx.updatedAt || ''),
    JSON.stringify(tx)
  ];
}

function rowToInventory_(row) {
  var raw = safeJsonParse_(row.raw_json, {}) || {};
  return {
    id: String(row.id || raw.id || ''),
    name: String(row.name || raw.name || ''),
    category: String(row.category || raw.category || 'Screens'),
    brand: String(row.brand || raw.brand || ''),
    model: String(row.model || raw.model || ''),
    color: String(row.color || raw.color || ''),
    serialNumber: String(row.serial_number || raw.serialNumber || ''),
    quantity: Number(row.quantity) || 0,
    price: Number(row.price) || 0,
    minStock: Number(row.min_stock) || 0,
    updatedAt: String(row.updated_at || '')
  };
}

function inventoryToRow_(item) {
  var qty = Number(item.quantity) || 0;
  var minStock = Number(item.minStock) || 0;
  var status = qty <= minStock ? 'LOW STOCK' : 'IN STOCK';
  var nowIso = new Date().toISOString();
  item.updatedAt = nowIso;
  return [
    String(item.id),
    String(item.name || ''),
    String(item.category || ''),
    String(item.brand || ''),
    String(item.model || ''),
    String(item.color || ''),
    String(item.serialNumber || ''),
    qty,
    Number(item.price) || 0,
    minStock,
    status,
    nowIso,
    JSON.stringify(item)
  ];
}

/* -------------------------------------------------------------------------- */
/* Public RPC API                                                             */
/* -------------------------------------------------------------------------- */

function bootstrapData() {
  ensureCredentialsInitialized_();
  var ss = ensureSheetsInitialized_();

  var txRows = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.TRANSACTIONS));
  var transactions = txRows.map(rowToTransaction_).sort(function (a, b) {
    return new Date(b.date || b.createdAt || 0).getTime() - new Date(a.date || a.createdAt || 0).getTime();
  });

  var invRows = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.INVENTORY));
  var inventory = invRows.map(rowToInventory_);

  var whRows = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.WORK_HOURS));
  var workHours = whRows.map(function (r) {
    return {
      id: String(r.id || ''),
      date: String(r.date || ''),
      employeeName: String(r.employee_name || ''),
      startTime: String(r.start_time || ''),
      endTime: String(r.end_time || ''),
      hours: Number(r.hours) || 0,
      note: String(r.note || ''),
      createdAt: String(r.created_at || '')
    };
  }).sort(function (a, b) {
    return String(b.date).localeCompare(String(a.date));
  });

  var puRows = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.PART_USAGE));
  var partUsage = puRows.map(function (r) {
    return {
      id: String(r.id || ''),
      partId: String(r.part_id || ''),
      partName: String(r.part_name || ''),
      quantity: Number(r.quantity) || 0,
      takenBy: String(r.taken_by || ''),
      reason: String(r.reason || 'repair'),
      repairId: String(r.repair_id || ''),
      timestamp: String(r.timestamp || '')
    };
  }).reverse();

  var catRows = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.CATEGORIES));
  var categories = catRows.map(function (r) {
    return String(r.name || '');
  }).filter(Boolean);

  var auditRows = readSheetObjects_(ss.getSheetByName(SHEET_NAMES.AUDIT_LOG));
  var auditLog = auditRows.slice(-100).reverse().map(function (r) {
    return {
      id: String(r.id || ''),
      timestamp: String(r.timestamp || ''),
      action: String(r.action || ''),
      transactionId: String(r.transaction_id || ''),
      summary: String(r.summary || '')
    };
  });

  var settingsBundle = readSettingsMap_(ss);
  var ownerEmail = '';
  try {
    ownerEmail = Session.getEffectiveUser().getEmail() || '';
  } catch (e) {}

  var triggersActive = countBackupTriggers_() > 0;

  return {
    transactions: transactions,
    inventory: inventory,
    workHours: workHours,
    partUsage: partUsage,
    categories: categories.length ? categories : DEFAULT_CATEGORIES.map(function (c) { return c[0]; }),
    settings: settingsBundle.settings,
    backupConfig: settingsBundle.backupConfig,
    auditLog: auditLog,
    spreadsheetUrl: ss.getUrl(),
    spreadsheetName: ss.getName(),
    ownerEmail: ownerEmail,
    triggersActive: triggersActive
  };
}

function verifyPasscode(userId, passcode) {
  var ok = checkCredentials_(userId, passcode);
  return {
    ok: ok,
    message: ok ? 'Unlocked' : 'Invalid User ID or Password'
  };
}

function updatePasscode(currentUserId, currentPasscode, newUserId, newPasscode) {
  if (!checkCredentials_(currentUserId, currentPasscode)) {
    throw new Error('Current User ID or Password is incorrect.');
  }
  var cleanId = String(newUserId || '').trim();
  var cleanPass = String(newPasscode || '').trim();
  if (cleanId.length < 3) throw new Error('New User ID must be at least 3 characters.');
  if (cleanPass.length < 4) throw new Error('New Password must be at least 4 characters.');

  var props = PropertiesService.getScriptProperties();
  props.setProperty('APP_USER_ID', cleanId);
  props.setProperty('APP_PASSCODE', cleanPass);
  return { ok: true, userId: cleanId };
}

function saveTransaction(tx) {
  return withScriptLock_(function () {
    var ss = ensureSheetsInitialized_();
    var sheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
    var nowIso = new Date().toISOString();
    var cleanTx = JSON.parse(JSON.stringify(tx || {}));

    var isNew = !cleanTx.id;
    if (isNew) {
      cleanTx.id = genId_('tx');
      cleanTx.createdAt = nowIso;
    } else {
      cleanTx.createdAt = cleanTx.createdAt || nowIso;
    }
    cleanTx.updatedAt = nowIso;
    cleanTx.items = Array.isArray(cleanTx.items) ? cleanTx.items : [];
    cleanTx.category = cleanTx.category || (cleanTx.items[0] ? cleanTx.items[0].category : 'Others');
    cleanTx.subTotal = Number(cleanTx.subTotal) || 0;
    cleanTx.discount = Number(cleanTx.discount) || 0;
    cleanTx.tax = Number(cleanTx.tax) || 0;
    cleanTx.amount = Number(cleanTx.amount) || 0;
    cleanTx.advance = Number(cleanTx.advance) || 0;
    cleanTx.due = Number(cleanTx.due) || 0;
    cleanTx.totalCost = Number(cleanTx.totalCost) || 0;
    cleanTx.profit = cleanTx.profit !== undefined
      ? Number(cleanTx.profit)
      : ((cleanTx.subTotal - cleanTx.discount) - cleanTx.totalCost);

    var rowValues = transactionToRow_(cleanTx);
    var rowIdx = isNew ? -1 : findRowIndexById_(sheet, cleanTx.id);

    if (rowIdx > 0) {
      var prevRaw = sheet.getRange(rowIdx, HEADERS.Transactions.length).getValue();
      var prevObj = safeJsonParse_(prevRaw, null);
      sheet.getRange(rowIdx, 1, 1, rowValues.length).setValues([rowValues]);
      appendAudit_(
        ss,
        'EDIT',
        cleanTx.id,
        'Updated ' + cleanTx.category + ' ($' + cleanTx.amount.toFixed(2) + ')',
        prevObj,
        cleanTx
      );
    } else {
      sheet.appendRow(rowValues);
    }

    return cleanTx;
  });
}

function deleteTransaction(id, userId, passcode) {
  if (!checkCredentials_(userId, passcode)) {
    throw new Error('Unauthorized: Invalid User ID or Password.');
  }
  return withScriptLock_(function () {
    var ss = ensureSheetsInitialized_();
    var sheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
    var rowIdx = findRowIndexById_(sheet, id);
    if (rowIdx < 0) {
      throw new Error('Transaction not found.');
    }
    var prevRaw = sheet.getRange(rowIdx, HEADERS.Transactions.length).getValue();
    var prevObj = safeJsonParse_(prevRaw, { id: id });
    sheet.deleteRow(rowIdx);
    appendAudit_(
      ss,
      'DELETE',
      id,
      'Deleted ' + (prevObj.category || 'Entry') + ' ($' + (Number(prevObj.amount) || 0).toFixed(2) + ')',
      prevObj,
      null
    );
    return { ok: true, id: String(id) };
  });
}

function saveInventoryItem(item) {
  return withScriptLock_(function () {
    var ss = ensureSheetsInitialized_();
    var sheet = ss.getSheetByName(SHEET_NAMES.INVENTORY);
    var cleanItem = JSON.parse(JSON.stringify(item || {}));
    var isNew = !cleanItem.id;
    if (isNew) cleanItem.id = genId_('inv');

    var rowValues = inventoryToRow_(cleanItem);
    var rowIdx = isNew ? -1 : findRowIndexById_(sheet, cleanItem.id);
    if (rowIdx > 0) {
      sheet.getRange(rowIdx, 1, 1, rowValues.length).setValues([rowValues]);
    } else {
      sheet.appendRow(rowValues);
    }
    return cleanItem;
  });
}

function deleteInventoryItem(id) {
  return withScriptLock_(function () {
    var ss = ensureSheetsInitialized_();
    var sheet = ss.getSheetByName(SHEET_NAMES.INVENTORY);
    var rowIdx = findRowIndexById_(sheet, id);
    if (rowIdx < 0) throw new Error('Inventory item not found.');
    sheet.deleteRow(rowIdx);
    return { ok: true, id: String(id) };
  });
}

function recordPartUsage(usage) {
  return withScriptLock_(function () {
    var ss = ensureSheetsInitialized_();
    var puSheet = ss.getSheetByName(SHEET_NAMES.PART_USAGE);
    var invSheet = ss.getSheetByName(SHEET_NAMES.INVENTORY);

    var qty = Number(usage.quantity) || 0;
    if (qty <= 0) throw new Error('Quantity must be greater than zero.');

    var invRowIdx = findRowIndexById_(invSheet, usage.partId);
    if (invRowIdx < 0) throw new Error('Selected part was not found in inventory.');

    var invRow = invSheet.getRange(invRowIdx, 1, 1, HEADERS.Inventory.length).getValues()[0];
    var headers = HEADERS.Inventory;
    var invObj = {};
    for (var i = 0; i < headers.length; i++) invObj[headers[i]] = invRow[i];
    var updatedItem = rowToInventory_(invObj);

    if (usage.reason === 'return') {
      updatedItem.quantity = updatedItem.quantity + qty;
    } else {
      updatedItem.quantity = Math.max(0, updatedItem.quantity - qty);
    }
    var updatedRow = inventoryToRow_(updatedItem);
    invSheet.getRange(invRowIdx, 1, 1, updatedRow.length).setValues([updatedRow]);

    var record = {
      id: genId_('use'),
      partId: String(usage.partId),
      partName: updatedItem.name,
      quantity: qty,
      takenBy: String(usage.takenBy || 'Technician'),
      reason: String(usage.reason || 'repair'),
      repairId: String(usage.repairId || ''),
      timestamp: new Date().toISOString()
    };

    puSheet.appendRow([
      record.id,
      record.partId,
      record.partName,
      record.quantity,
      record.takenBy,
      record.reason,
      record.repairId,
      record.timestamp
    ]);

    return { usage: record, updatedItem: updatedItem };
  });
}

function saveWorkHour(wh) {
  return withScriptLock_(function () {
    var ss = ensureSheetsInitialized_();
    var sheet = ss.getSheetByName(SHEET_NAMES.WORK_HOURS);
    var nowIso = new Date().toISOString();
    var isNew = !wh.id;
    var record = {
      id: isNew ? genId_('wh') : String(wh.id),
      date: String(wh.date || ''),
      employeeName: String(wh.employeeName || ''),
      startTime: String(wh.startTime || ''),
      endTime: String(wh.endTime || ''),
      hours: Number(wh.hours) || 0,
      note: String(wh.note || ''),
      createdAt: wh.createdAt || nowIso
    };
    var rowValues = [
      record.id, record.date, record.employeeName, record.startTime,
      record.endTime, record.hours, record.note, record.createdAt
    ];
    var rowIdx = isNew ? -1 : findRowIndexById_(sheet, record.id);
    if (rowIdx > 0) {
      sheet.getRange(rowIdx, 1, 1, rowValues.length).setValues([rowValues]);
    } else {
      sheet.appendRow(rowValues);
    }
    return record;
  });
}

function deleteWorkHour(id) {
  return withScriptLock_(function () {
    var ss = ensureSheetsInitialized_();
    var sheet = ss.getSheetByName(SHEET_NAMES.WORK_HOURS);
    var rowIdx = findRowIndexById_(sheet, id);
    if (rowIdx < 0) throw new Error('Work shift not found.');
    sheet.deleteRow(rowIdx);
    return { ok: true, id: String(id) };
  });
}

function saveCategory(name, group) {
  return withScriptLock_(function () {
    var ss = ensureSheetsInitialized_();
    var cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Category name is required.');
    var sheet = ss.getSheetByName(SHEET_NAMES.CATEGORIES);
    var existing = readSheetObjects_(sheet).map(function (r) { return String(r.name).toLowerCase(); });
    if (existing.indexOf(cleanName.toLowerCase()) === -1) {
      sheet.appendRow([cleanName, String(group || 'Custom')]);
    }
    return { ok: true, name: cleanName };
  });
}

function saveSettings(partial) {
  return withScriptLock_(function () {
    var ss = ensureSheetsInitialized_();
    Object.keys(partial || {}).forEach(function (key) {
      if (key === 'backupConfig') return;
      writeSetting_(ss, key, partial[key]);
    });
    return readSettingsMap_(ss).settings;
  });
}

/* -------------------------------------------------------------------------- */
/* Google Drive Scheduled Backup & Restore                                    */
/* -------------------------------------------------------------------------- */

function getOrCreateBackupFolder_(folderId, folderName) {
  if (folderId) {
    try {
      var existing = DriveApp.getFolderById(folderId);
      if (existing && !existing.isTrashed()) return existing;
    } catch (e) {}
  }
  var targetName = String(folderName || DEFAULT_BACKUP_CONFIG.folderName).trim() || DEFAULT_BACKUP_CONFIG.folderName;
  var folders = DriveApp.getFoldersByName(targetName);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(targetName);
}

function countBackupTriggers_() {
  var triggers = ScriptApp.getProjectTriggers();
  var count = 0;
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'runScheduledBackup') {
      count++;
    }
  }
  return count;
}

function clearBackupTriggers_() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'runScheduledBackup') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
}

function createDriveBackup(source) {
  return withScriptLock_(function () {
    var ss = ensureSheetsInitialized_();
    var bundle = readSettingsMap_(ss);
    var cfg = bundle.backupConfig;

    var payload = {
      app: 'All Cellular & Repair',
      exportedAt: new Date().toISOString(),
      source: source || 'manual',
      spreadsheetName: ss.getName(),
      data: {
        transactions: readSheetObjects_(ss.getSheetByName(SHEET_NAMES.TRANSACTIONS)).map(rowToTransaction_),
        inventory: readSheetObjects_(ss.getSheetByName(SHEET_NAMES.INVENTORY)).map(rowToInventory_),
        workHours: readSheetObjects_(ss.getSheetByName(SHEET_NAMES.WORK_HOURS)),
        partUsage: readSheetObjects_(ss.getSheetByName(SHEET_NAMES.PART_USAGE)),
        categories: readSheetObjects_(ss.getSheetByName(SHEET_NAMES.CATEGORIES)),
        settings: bundle.settings
      }
    };

    var folder = getOrCreateBackupFolder_(cfg.folderId, cfg.folderName);
    var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'America/Phoenix', 'yyyy-MM-dd_HH-mm-ss');
    var fileName = 'All_Cellular_Backup_' + stamp + '.json';
    var file = folder.createFile(fileName, JSON.stringify(payload, null, 2), MimeType.PLAIN_TEXT);

    cfg.folderId = folder.getId();
    cfg.folderName = folder.getName();
    cfg.lastBackupTime = new Date().toISOString();
    cfg.lastBackupFileName = fileName;
    cfg.lastBackupUrl = file.getUrl();
    cfg.lastBackupSource = source || 'manual';
    writeSetting_(ss, 'backupConfig', cfg);

    return {
      success: true,
      fileId: file.getId(),
      fileName: fileName,
      fileUrl: file.getUrl(),
      folderId: folder.getId(),
      folderName: folder.getName(),
      backupConfig: cfg
    };
  });
}

function configureBackupTrigger(inputConfig) {
  return withScriptLock_(function () {
    var ss = ensureSheetsInitialized_();
    var current = readSettingsMap_(ss).backupConfig;

    var next = {
      enabled: Boolean(inputConfig.enabled),
      interval: String(inputConfig.interval || current.interval || 'daily'),
      folderId: String(inputConfig.folderId !== undefined ? inputConfig.folderId : (current.folderId || '')).trim(),
      folderName: String(inputConfig.folderName || current.folderName || DEFAULT_BACKUP_CONFIG.folderName).trim(),
      lastBackupTime: current.lastBackupTime || '',
      lastBackupFileName: current.lastBackupFileName || '',
      lastBackupUrl: current.lastBackupUrl || '',
      lastBackupSource: current.lastBackupSource || ''
    };

    if (next.enabled) {
      var folder = getOrCreateBackupFolder_(next.folderId, next.folderName);
      next.folderId = folder.getId();
      next.folderName = folder.getName();
    }

    clearBackupTriggers_();
    if (next.enabled) {
      var builder = ScriptApp.newTrigger('runScheduledBackup').timeBased();
      if (next.interval === 'hourly') {
        builder.everyHours(1).create();
      } else if (next.interval === 'weekly') {
        builder.onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(2).create();
      } else {
        builder.everyDays(1).atHour(2).create();
      }
    }

    writeSetting_(ss, 'backupConfig', next);
    return {
      ok: true,
      backupConfig: next,
      triggersActive: countBackupTriggers_() > 0
    };
  });
}

function runScheduledBackup() {
  return createDriveBackup('scheduled');
}

function getDriveBackupHistory() {
  var ss = ensureSheetsInitialized_();
  var cfg = readSettingsMap_(ss).backupConfig;
  if (!cfg.folderId && !cfg.folderName) return [];

  try {
    var folder = cfg.folderId
      ? DriveApp.getFolderById(cfg.folderId)
      : getOrCreateBackupFolder_('', cfg.folderName);
    var files = folder.getFiles();
    var list = [];
    while (files.hasNext()) {
      var f = files.next();
      if (f.getName().indexOf('All_Cellular_Backup_') === 0) {
        list.push({
          id: f.getId(),
          name: f.getName(),
          size: f.getSize(),
          url: f.getUrl(),
          createdAt: f.getDateCreated().toISOString()
        });
      }
    }
    list.sort(function (a, b) {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    return list.slice(0, 10);
  } catch (e) {
    return [];
  }
}

function restoreFromBackupJson(jsonString, userId, passcode) {
  if (!checkCredentials_(userId, passcode)) {
    throw new Error('Unauthorized: Invalid User ID or Password.');
  }
  return withScriptLock_(function () {
    var parsed = JSON.parse(String(jsonString));
    var data = parsed.data || parsed;
    if (!data || (!Array.isArray(data.transactions) && !Array.isArray(data.inventory))) {
      throw new Error('Invalid backup file format.');
    }

    var ss = ensureSheetsInitialized_();

    // Restore Transactions
    if (Array.isArray(data.transactions)) {
      var txSheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
      txSheet.clearContents();
      txSheet.getRange(1, 1, 1, HEADERS.Transactions.length).setValues([HEADERS.Transactions]);
      styleHeaderRow_(txSheet, HEADERS.Transactions.length);
      if (data.transactions.length > 0) {
        var txRows = data.transactions.map(transactionToRow_);
        txSheet.getRange(2, 1, txRows.length, HEADERS.Transactions.length).setValues(txRows);
      }
    }

    // Restore Inventory
    if (Array.isArray(data.inventory)) {
      var invSheet = ss.getSheetByName(SHEET_NAMES.INVENTORY);
      invSheet.clearContents();
      invSheet.getRange(1, 1, 1, HEADERS.Inventory.length).setValues([HEADERS.Inventory]);
      styleHeaderRow_(invSheet, HEADERS.Inventory.length);
      if (data.inventory.length > 0) {
        var invRows = data.inventory.map(inventoryToRow_);
        invSheet.getRange(2, 1, invRows.length, HEADERS.Inventory.length).setValues(invRows);
      }
    }

    // Restore Work Hours
    if (Array.isArray(data.workHours)) {
      var whSheet = ss.getSheetByName(SHEET_NAMES.WORK_HOURS);
      whSheet.clearContents();
      whSheet.getRange(1, 1, 1, HEADERS['Work Hours'].length).setValues([HEADERS['Work Hours']]);
      styleHeaderRow_(whSheet, HEADERS['Work Hours'].length);
      if (data.workHours.length > 0) {
        var whRows = data.workHours.map(function (w) {
          return [
            String(w.id || genId_('wh')),
            String(w.date || ''),
            String(w.employeeName || w.employee_name || ''),
            String(w.startTime || w.start_time || ''),
            String(w.endTime || w.end_time || ''),
            Number(w.hours) || 0,
            String(w.note || ''),
            String(w.createdAt || w.created_at || new Date().toISOString())
          ];
        });
        whSheet.getRange(2, 1, whRows.length, HEADERS['Work Hours'].length).setValues(whRows);
      }
    }

    appendAudit_(
      ss,
      'RESTORE',
      '',
      'Restored backup (' + (data.transactions ? data.transactions.length : 0) + ' tx, ' + (data.inventory ? data.inventory.length : 0) + ' inv)',
      null,
      null
    );

    return bootstrapData();
  });
}

/* -------------------------------------------------------------------------- */
/* Gmail Receipt & Summary Reporting                                          */
/* -------------------------------------------------------------------------- */

function escapeHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sendReceiptEmail(transactionId, toEmail, customMessage) {
  var email = String(toEmail || '').trim();
  if (!email || email.indexOf('@') === -1) {
    throw new Error('Please provide a valid customer email address.');
  }

  var ss = ensureSheetsInitialized_();
  var sheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
  var rowIdx = findRowIndexById_(sheet, transactionId);
  if (rowIdx < 0) {
    throw new Error('Transaction not found.');
  }

  var rowValues = sheet.getRange(rowIdx, 1, 1, HEADERS.Transactions.length).getValues()[0];
  var rowObj = {};
  HEADERS.Transactions.forEach(function (h, i) { rowObj[h] = rowValues[i]; });
  var tx = rowToTransaction_(rowObj);
  var store = readSettingsMap_(ss).settings;

  var receiptNo = 'TXN-' + String(tx.id).slice(-6).toUpperCase();
  var isPaid = (Number(tx.due) || 0) <= 0;

  var itemsHtml = (tx.items && tx.items.length ? tx.items : [{
    category: tx.category,
    quantity: 1,
    amount: tx.amount
  }]).map(function (item) {
    var specs = [];
    if (item.brand || item.model) specs.push([item.brand, item.model].filter(Boolean).join(' '));
    if (item.quality) specs.push('Quality: ' + item.quality);
    if (item.imei) specs.push('IMEI: ' + item.imei);
    if (item.storage) specs.push(item.storage);
    if (item.color) specs.push(item.color);
    var qty = Number(item.quantity) || 1;
    var unit = Number(item.amount) || 0;
    var total = qty * unit;
    return '<tr>' +
      '<td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f172a;">' + escapeHtml_(item.category) +
      (specs.length ? '<div style="font-size:11px;font-weight:400;color:#64748b;margin-top:2px;">' + escapeHtml_(specs.join(' · ')) + '</div>' : '') +
      '</td>' +
      '<td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:center;color:#334155;">' + qty + '</td>' +
      '<td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;color:#0f172a;">$' + total.toFixed(2) + '</td>' +
      '</tr>';
  }).join('');

  var html =
    '<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;background:#ffffff;">' +
    '<div style="background:#0f172a;color:#ffffff;padding:24px;">' +
    '<div style="font-size:20px;font-weight:700;letter-spacing:-0.01em;">' + escapeHtml_(store.storeName) + '</div>' +
    '<div style="font-size:12px;color:#cbd5e1;margin-top:4px;">' + escapeHtml_(store.storeAddress) + '</div>' +
    '<div style="font-size:12px;color:#fbbf24;margin-top:2px;">' + escapeHtml_(store.storePhone) + ' · ' + escapeHtml_(store.storeEmail) + '</div>' +
    '</div>' +
    '<div style="padding:24px;">' +
    '<table style="width:100%;margin-bottom:16px;font-size:13px;"><tr>' +
    '<td><div style="color:#64748b;font-size:11px;">Receipt Number</div><div style="font-family:monospace;font-weight:700;color:#0f172a;">' + escapeHtml_(receiptNo) + '</div></td>' +
    '<td style="text-align:right;"><div style="color:#64748b;font-size:11px;">Status</div><div style="font-weight:700;color:' + (isPaid ? '#16a34a' : '#dc2626') + ';">' + (isPaid ? 'PAID IN FULL' : 'BALANCE DUE: $' + Number(tx.due).toFixed(2)) + '</div></td>' +
    '</tr></table>' +
    (customMessage ? '<p style="font-size:13px;color:#334155;background:#f8fafc;padding:12px;border-radius:8px;border:1px solid #e2e8f0;">' + escapeHtml_(customMessage) + '</p>' : '') +
    '<table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:12px;">' +
    '<thead><tr style="background:#f8fafc;color:#475569;font-size:11px;text-align:left;">' +
    '<th style="padding:8px;border-bottom:1px solid #e2e8f0;">Item / Service</th>' +
    '<th style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:center;">Qty</th>' +
    '<th style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;">Total</th>' +
    '</tr></thead><tbody>' + itemsHtml + '</tbody></table>' +
    '<div style="margin-top:16px;padding:14px;background:#f8fafc;border-radius:8px;font-size:13px;color:#334155;">' +
    '<div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Subtotal:</span><strong style="font-family:monospace;">$' + Number(tx.subTotal || tx.amount).toFixed(2) + '</strong></div>' +
    (Number(tx.discount) > 0 ? '<div style="display:flex;justify-content:space-between;margin-bottom:4px;color:#dc2626;"><span>Discount:</span><strong style="font-family:monospace;">-$' + Number(tx.discount).toFixed(2) + '</strong></div>' : '') +
    (Number(tx.tax) > 0 ? '<div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Tax:</span><strong style="font-family:monospace;">+$' + Number(tx.tax).toFixed(2) + '</strong></div>' : '') +
    '<div style="display:flex;justify-content:space-between;font-size:15px;color:#0f172a;border-top:1px solid #cbd5e1;padding-top:8px;margin-top:6px;"><span><strong>Grand Total</strong></span><strong style="font-family:monospace;">$' + Number(tx.amount).toFixed(2) + '</strong></div>' +
    (Number(tx.advance) > 0 ? '<div style="display:flex;justify-content:space-between;margin-top:4px;color:#16a34a;"><span>Advance Paid:</span><strong style="font-family:monospace;">-$' + Number(tx.advance).toFixed(2) + '</strong></div>' : '') +
    '</div>' +
    '<p style="font-size:11px;color:#64748b;margin-top:18px;line-height:1.5;">30-Day Limited Warranty on replacement parts and workmanship against manufacturer defects. Physical or liquid damage voids warranty. Thank you for choosing ' + escapeHtml_(store.storeName) + '!</p>' +
    '</div></div>';

  var subject = store.storeName + ' — Receipt ' + receiptNo;
  var plain = store.storeName + '\nReceipt: ' + receiptNo + '\nTotal: $' + Number(tx.amount).toFixed(2) + '\nStatus: ' + (isPaid ? 'PAID IN FULL' : 'BALANCE DUE $' + Number(tx.due).toFixed(2)) + '\n' + (customMessage || '');

  GmailApp.sendEmail(email, subject, plain, {
    htmlBody: html,
    name: store.storeName
  });

  return { ok: true, sentTo: email, subject: subject };
}

function sendSummaryReportEmail(toEmail, subject, htmlBody, plainText) {
  var email = String(toEmail || '').trim();
  if (!email || email.indexOf('@') === -1) {
    throw new Error('Please provide a valid recipient email address.');
  }
  var store = readSettingsMap_(ensureSheetsInitialized_()).settings;
  GmailApp.sendEmail(email, subject || (store.storeName + ' — Financial Summary'), plainText || 'See HTML summary report.', {
    htmlBody: htmlBody,
    name: store.storeName
  });
  return { ok: true, sentTo: email };
}
