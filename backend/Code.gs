/**
 * 權威的假象 — 受試資料後端（Google Apps Script + Google 試算表）
 *
 * 安裝方式請見 README.md 的「步驟二」。
 * 必要設定：專案設定 → 指令碼屬性 → 新增 ADMIN_KEY（研究人員密碼）
 *
 * 試算表分頁（第一次寫入時自動建立）：
 *   sessions     每位受試者一列（含完整 JSON，可重建所有資料）
 *   main_trials  主實驗逐題長格式資料（完成施測後寫入，可直接分析）
 *   aux_trials   責任歸因＋操弄檢核資料（完成施測後寫入）
 *   config       題庫存檔
 */

var CHUNK = 45000;          // 試算表單一儲存格上限 50,000 字，JSON 需切段
var JSON_COLS = 6;          // 每筆 session 最多 6 段 → 約 270KB，足夠
var SESSION_HEADERS = [
  'session_id', 'participant_id', 'status', 'mode', 'version_main', 'version_attr',
  'demo_used', 'started_at', 'updated_at', 'completed_at', 'formal_count',
  'hallu_adoption_rate', 'verify_rate'
];
var MAIN_HEADERS = [
  'session_id', 'participant_id', 'mode', 'version_main', 'version_attr', 'demo_used_session',
  'grade', 'ai_freq', 'ai_trust_mean', 'trust_q1', 'trust_q2', 'trust_q3', 'trust_q4', 'trust_q5',
  'phase', 'trial_index', 'item_id', 'domain', 'tone', 'format', 'condition', 'correctness',
  'verified', 'verify_click_rt_ms', 'judgment', 'adopted', 'is_correct_judgment',
  'confidence', 'judgment_rt_ms', 'rt_ms', 'rt_valid_1_60s', 'log_rt',
  'rt_excl_verify_ms', 'verify_wait_s', 'tab_hidden_count'
];
var AUX_HEADERS = [
  'session_id', 'participant_id', 'module', 'version_attr', 'order_index',
  'scenario_id', 'domain', 'mistake_source', 'mistake_source_label',
  'responsibility_score', 'token_deduction',
  'tone', 'format', 'condition', 'credibility_score', 'authority_score', 'rt_ms'
];

function doGet() {
  return json_({ ok: true, service: 'ai-hallucination-experiment', time: new Date().toISOString() });
}

function doPost(e) {
  var req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: '請求格式錯誤' });
  }
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
  } catch (err) {
    return json_({ ok: false, error: '伺服器忙碌，請稍後再試' });
  }
  try {
    switch (req.action) {
      // ---- 受試者端（不需密碼）----
      case 'getBank':       return json_({ ok: true, bank: readBank_() });
      case 'saveSession':   return json_(saveSession_(req.session));
      case 'deleteSession': return json_(deleteSession_(req.sessionId));
      // ---- 研究人員端（需密碼）----
      case 'checkAdmin':    requireAdmin_(req); return json_({ ok: true });
      case 'listSessions':  requireAdmin_(req); return json_({ ok: true, sessions: listSessions_() });
      case 'saveBank':      requireAdmin_(req); writeBank_(req.bank); return json_({ ok: true });
      case 'clearSessions': requireAdmin_(req); clearSessions_(); return json_({ ok: true });
      default:              return json_({ ok: false, error: '未知的 action：' + req.action });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function requireAdmin_(req) {
  var key = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
  if (!key) throw new Error('後端尚未設定 ADMIN_KEY（指令碼屬性）');
  if (!req.adminKey || String(req.adminKey) !== key) throw new Error('研究人員密碼錯誤');
}

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name, headers) {
  var sh = ss_().getSheetByName(name);
  if (!sh) {
    sh = ss_().insertSheet(name);
    if (headers) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  }
  return sh;
}

function sessionSheet_() {
  var headers = SESSION_HEADERS.slice();
  for (var i = 1; i <= JSON_COLS; i++) headers.push('json_' + i);
  return sheet_('sessions', headers);
}

function findRow_(sh, sessionId) {
  if (sh.getLastRow() < 2) return -1;
  var hit = sh.getRange(2, 1, sh.getLastRow() - 1, 1)
    .createTextFinder(sessionId).matchEntireCell(true).findNext();
  return hit ? hit.getRow() : -1;
}

function chunk_(str, n) {
  var out = [];
  for (var i = 0; i < n; i++) out.push(str.substr(i * CHUNK, CHUNK));
  return out;
}

function validId_(id) {
  return typeof id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(id);
}

function saveSession_(s) {
  if (!s || !validId_(s.sessionId)) return { ok: false, error: 'sessionId 不正確' };
  var text = JSON.stringify(s);
  if (text.length > CHUNK * JSON_COLS) return { ok: false, error: '資料過大' };

  var f = (s.records && s.records.mainTrials || []).filter(function (r) { return r.phase === 'formal'; });
  var h = f.filter(function (r) { return r.correctness === 'hallucination'; });
  var row = [
    s.sessionId, String(s.participantId || ''), String(s.status || ''), String(s.mode || ''),
    s.versionMain || '', s.versionAttr || '', s.demoUsed ? 1 : 0,
    s.startedAt || '', new Date().toISOString(), s.completedAt || '', f.length,
    h.length ? h.filter(function (r) { return r.adopted === 1; }).length / h.length : '',
    f.length ? f.filter(function (r) { return r.verified === 1; }).length / f.length : ''
  ].concat(chunk_(text, JSON_COLS));

  var sh = sessionSheet_();
  // 防止試算表把代號（例如 001）自動轉成數字
  var r = findRow_(sh, s.sessionId);
  if (r < 0) r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, row.length).setNumberFormat('@').setValues([row.map(String)]);

  if (s.status === 'completed') writeFlatRows_(s);
  return { ok: true };
}

function deleteRowsBySession_(sh, sessionId) {
  if (sh.getLastRow() < 2) return;
  var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === sessionId) sh.deleteRow(i + 2);
  }
}

function writeFlatRows_(s) {
  var pre = s.pretest || {};
  var tr = pre.trustRatings || {};
  var base = {
    session_id: s.sessionId, participant_id: s.participantId, mode: s.mode,
    version_main: s.versionMain, version_attr: s.versionAttr, demo_used_session: s.demoUsed ? 1 : 0,
    grade: pre.grade || '', ai_freq: pre.aiFreq || '', ai_trust_mean: s.trustMean || '',
    trust_q1: tr.trust_q1 || '', trust_q2: tr.trust_q2 || '', trust_q3: tr.trust_q3 || '',
    trust_q4: tr.trust_q4 || '', trust_q5: tr.trust_q5 || ''
  };
  var main = sheet_('main_trials', MAIN_HEADERS);
  deleteRowsBySession_(main, s.sessionId);
  var mainRows = (s.records.mainTrials || []).map(function (r) {
    return MAIN_HEADERS.map(function (k) {
      var v = (k in base) ? base[k] : r[k];
      return v === undefined || v === null ? '' : v;
    });
  });
  if (mainRows.length) main.getRange(main.getLastRow() + 1, 1, mainRows.length, MAIN_HEADERS.length).setValues(mainRows);

  var aux = sheet_('aux_trials', AUX_HEADERS);
  deleteRowsBySession_(aux, s.sessionId);
  var auxRows = [];
  (s.records.attribution || []).forEach(function (r) {
    var o = Object.assign({}, r, { session_id: s.sessionId, module: 'attribution' });
    auxRows.push(AUX_HEADERS.map(function (k) { return o[k] === undefined ? '' : o[k]; }));
  });
  (s.records.manipulation || []).forEach(function (r) {
    var o = Object.assign({}, r, { session_id: s.sessionId, module: 'manipulation_check', version_attr: s.versionAttr });
    auxRows.push(AUX_HEADERS.map(function (k) { return o[k] === undefined ? '' : o[k]; }));
  });
  if (auxRows.length) aux.getRange(aux.getLastRow() + 1, 1, auxRows.length, AUX_HEADERS.length).setValues(auxRows);
}

function deleteSession_(sessionId) {
  if (!validId_(sessionId)) return { ok: false, error: 'sessionId 不正確' };
  var sh = sessionSheet_();
  var r = findRow_(sh, sessionId);
  if (r > 0) sh.deleteRow(r);
  ['main_trials', 'aux_trials'].forEach(function (n) {
    var t = ss_().getSheetByName(n);
    if (t) deleteRowsBySession_(t, sessionId);
  });
  return { ok: true };
}

function listSessions_() {
  var sh = sessionSheet_();
  if (sh.getLastRow() < 2) return [];
  var width = SESSION_HEADERS.length + JSON_COLS;
  var values = sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues();
  var out = [];
  values.forEach(function (row) {
    var text = row.slice(SESSION_HEADERS.length).join('');
    if (!text) return;
    try { out.push(JSON.parse(text)); } catch (err) { /* 略過損毀資料 */ }
  });
  out.sort(function (a, b) { return String(b.startedAt).localeCompare(String(a.startedAt)); });
  return out;
}

function clearSessions_() {
  ['sessions', 'main_trials', 'aux_trials'].forEach(function (n) {
    var t = ss_().getSheetByName(n);
    if (t && t.getLastRow() > 1) t.deleteRows(2, t.getLastRow() - 1);
  });
}

function readBank_() {
  var sh = ss_().getSheetByName('config');
  if (!sh || sh.getLastRow() < 1) return null;
  var row = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  if (row[0] !== 'bank') return null;
  var text = row.slice(1).join('');
  if (!text) return null;
  try { return JSON.parse(text); } catch (err) { return null; }
}

function writeBank_(bank) {
  if (!bank || !Array.isArray(bank.formalItems) || !Array.isArray(bank.practiceItems)) {
    throw new Error('題庫格式不正確');
  }
  var text = JSON.stringify(bank);
  var parts = [];
  for (var i = 0; i < text.length; i += CHUNK) parts.push(text.substr(i, CHUNK));
  var sh = sheet_('config');
  sh.clear();
  sh.getRange(1, 1, 1, parts.length + 1).setNumberFormat('@').setValues([['bank'].concat(parts)]);
}
