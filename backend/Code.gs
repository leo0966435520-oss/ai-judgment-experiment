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
 *   session_summary  每位受試者一列：各階段時間、前後半段比較、偷懶作答指標（完成施測後寫入）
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
  'rt_excl_verify_ms', 'verify_wait_s', 'tab_hidden_count',
  // 新欄位一律加在最後面，舊資料才不會錯位
  'trial_started_at', 'trial_submitted_at', 'elapsed_since_start_s', 'elapsed_since_formal_s',
  'tab_hidden_ms', 'fast_under_1s', 'same_judgment_streak', 'same_confidence_streak', 'same_response_streak', 'first_action_ms', 'action_timeline', 'ai_response_text'
];
var AUX_HEADERS = [
  'session_id', 'participant_id', 'module', 'version_attr', 'order_index',
  'scenario_id', 'domain', 'mistake_source', 'mistake_source_label',
  'responsibility_score', 'token_deduction',
  'tone', 'format', 'condition', 'credibility_score', 'authority_score', 'rt_ms',
  'trial_started_at', 'trial_submitted_at', 'elapsed_since_start_s', 'elapsed_since_formal_s', 'first_action_ms', 'action_timeline', 'ai_response_text'
];
var SUMMARY_HEADERS = [
  'session_id', 'participant_id', 'status', 'mode', 'version_main',
  'version_attr', 'demo_used_session', 'started_at', 'completed_at', 'data_complete',
  'formal_count', 'attribution_count', 'manipulation_count', 'total_duration_s', 'consent_duration_s',
  'pretest_duration_s', 'practice_intro_duration_s', 'practice_duration_s', 'formal_intro_duration_s', 'formal_duration_s',
  'attr_intro_duration_s', 'attribution_duration_s', 'manip_intro_duration_s', 'manipulation_duration_s', 'rt_median_ms',
  'rt_excl_verify_median_ms', 'rt_excl_verify_median_first_half_ms', 'rt_excl_verify_median_second_half_ms', 'accuracy_first_half', 'accuracy_second_half',
  'verify_rate_first_half', 'verify_rate_second_half', 'fast_under_1s_count', 'max_same_judgment_streak', 'max_same_confidence_streak',
  'max_same_response_streak', 'tab_hidden_total_count', 'tab_hidden_total_s'
];
// 以純文字存放，避免代號 001 變成 1、時間被自動轉格式、correctness 的 true 變成布林值
var TEXT_COLS = ['session_id', 'participant_id', 'started_at', 'completed_at', 'trial_started_at', 'trial_submitted_at', 'correctness', 'action_timeline', 'ai_response_text'];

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
    SpreadsheetApp.flush();   // 先確實寫入再放開鎖，避免兩人同時交卷互相覆蓋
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

// 從試算表「擴充功能 → Apps Script」建立時會自動綁定；
// 若是獨立的 Apps Script 專案，請在指令碼屬性加上 SPREADSHEET_ID（試算表網址 /d/ 後面那串）
function ss_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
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

// 分析用分頁：程式新增欄位後，自動補齊既有分頁的標題列
function flatSheet_(name, headers) {
  headers = headers.map(label_); // 試算表標題顯示中文
  var sh = sheet_(name, headers);
  if (sh.getMaxColumns() < headers.length) sh.insertColumnsAfter(sh.getMaxColumns(), headers.length - sh.getMaxColumns());
  var range = sh.getRange(1, 1, 1, headers.length);
  if (range.getValues()[0].join('|') !== headers.join('|')) range.setValues([headers]).setFontWeight('bold');
  return sh;
}

// 覆寫某場次在分析用分頁的所有列（重複上傳不會產生重複資料）
function replaceRows_(name, headers, sessionId, objects) {
  var sh = flatSheet_(name, headers);
  deleteRowsBySession_(sh, sessionId);
  if (!objects.length) return;
  var rows = objects.map(function (o) {
    return headers.map(function (k) { return o[k] === undefined || o[k] === null ? '' : o[k]; });
  });
  var formats = rows.map(function () {
    return headers.map(function (k) { return TEXT_COLS.indexOf(k) >= 0 ? '@' : 'General'; });
  });
  var start = sh.getLastRow() + 1;
  // 多留空白列：試算表不允許刪光所有資料列，剛好用滿時「清空」會失敗
  var need = start + rows.length + 100;
  if (sh.getMaxRows() < need) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());
  sh.getRange(start, 1, rows.length, headers.length).setNumberFormats(formats).setValues(rows);
}

function sessionSheet_() {
  var headers = SESSION_HEADERS.slice();
  for (var i = 1; i <= JSON_COLS; i++) headers.push('json_' + i);
  return flatSheet_('sessions', headers);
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
  replaceRows_('main_trials', MAIN_HEADERS, s.sessionId, (s.records.mainTrials || []).map(function (r) {
    return Object.assign({}, r, base);
  }));
  replaceRows_('aux_trials', AUX_HEADERS, s.sessionId, (s.records.attribution || []).map(function (r) {
    return Object.assign({}, r, { session_id: s.sessionId, module: 'attribution' });
  }).concat((s.records.manipulation || []).map(function (r) {
    return Object.assign({}, r, { session_id: s.sessionId, module: 'manipulation_check', version_attr: s.versionAttr });
  })));
  // 舊版網頁上傳的資料沒有 summary，略過即可
  if (s.summary) {
    replaceRows_('session_summary', SUMMARY_HEADERS, s.sessionId, [Object.assign({}, s.summary, { session_id: s.sessionId })]);
  }
}

function deleteSession_(sessionId) {
  if (!validId_(sessionId)) return { ok: false, error: 'sessionId 不正確' };
  var sh = sessionSheet_();
  var r = findRow_(sh, sessionId);
  if (r > 0) sh.deleteRow(r);
  ['main_trials', 'aux_trials', 'session_summary'].forEach(function (n) {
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
  ['sessions', 'main_trials', 'aux_trials', 'session_summary'].forEach(function (n) {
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

// ---------- 試算表標題的中文名稱（程式內部仍用英文欄位名） ----------
var LABELS = { first_action_ms: '看到題目到第一次動作（毫秒）', action_timeline: '作答過程時間軸', ai_response_text: '當時看到的AI回答全文',
  session_id: '場次編號',
  participant_id: '受試者代號',
  status: '完成狀態',
  mode: '施測模式',
  version_main: '主實驗版本',
  version_attr: '責任歸因版本',
  demo_used: '是否開過展示模式',
  demo_used_session: '是否開過展示模式',
  started_at: '開始時間（UTC）',
  updated_at: '最後更新時間（UTC）',
  completed_at: '完成時間（UTC）',
  formal_count: '正式題完成數',
  hallu_adoption_rate: '錯誤資訊採信率',
  verify_rate: '查證率',
  json_1: '完整備份1',
  json_2: '完整備份2',
  json_3: '完整備份3',
  json_4: '完整備份4',
  json_5: '完整備份5',
  json_6: '完整備份6',
  grade: '年級',
  ai_freq: 'AI使用頻率',
  ai_trust_mean: 'AI信任平均分數',
  trust_q1: 'AI信任第1題',
  trust_q2: 'AI信任第2題',
  trust_q3: 'AI信任第3題',
  trust_q4: 'AI信任第4題',
  trust_q5: 'AI信任第5題',
  phase: '階段（練習／正式）',
  trial_index: '題序',
  item_id: '題號',
  domain: '領域',
  tone: '語氣',
  format: '格式',
  condition: '實驗條件',
  correctness: 'AI回答正誤',
  verified: '是否查證',
  verify_click_rt_ms: '按下查證的時間（毫秒）',
  judgment: '受試者判斷',
  adopted: '是否採信',
  is_correct_judgment: '是否答對',
  confidence: '信心分數',
  judgment_rt_ms: '選擇判斷的時間（毫秒）',
  rt_ms: '答題時間（毫秒）',
  rt_valid_1_60s: '答題時間是否在1至60秒',
  log_rt: '答題時間對數',
  rt_excl_verify_ms: '答題時間_扣除查證等待（毫秒）',
  verify_wait_s: '查證等待秒數',
  tab_hidden_count: '離開頁面次數',
  trial_started_at: '該題開始時間（UTC）',
  trial_submitted_at: '該題送出時間（UTC）',
  elapsed_since_start_s: '距實驗開始秒數',
  elapsed_since_formal_s: '距正式題開始秒數',
  tab_hidden_ms: '離開頁面時間（毫秒）',
  fast_under_1s: '是否不到1秒作答',
  same_judgment_streak: '連續相同判斷題數',
  same_confidence_streak: '連續相同信心題數',
  same_response_streak: '連續判斷與信心皆相同題數',
  module: '測驗部分',
  order_index: '出現順序',
  scenario_id: '情境編號',
  mistake_source: '錯誤來源代碼',
  mistake_source_label: '錯誤來源',
  responsibility_score: '責任分數',
  token_deduction: '扣除代幣數',
  credibility_score: '可信度分數',
  authority_score: '權威感分數',
  data_complete: '資料是否完整',
  attribution_count: '責任歸因完成數',
  manipulation_count: '風格評分完成數',
  total_duration_s: '總時間（秒）',
  consent_duration_s: '同意書時間（秒）',
  pretest_duration_s: '前測時間（秒）',
  practice_intro_duration_s: '練習說明時間（秒）',
  practice_duration_s: '練習題時間（秒）',
  formal_intro_duration_s: '正式題說明時間（秒）',
  formal_duration_s: '正式題時間（秒）',
  attr_intro_duration_s: '責任歸因說明時間（秒）',
  attribution_duration_s: '責任歸因時間（秒）',
  manip_intro_duration_s: '風格評分說明時間（秒）',
  manipulation_duration_s: '風格評分時間（秒）',
  rt_median_ms: '答題時間中位數（毫秒）',
  rt_excl_verify_median_ms: '扣除查證等待_中位數（毫秒）',
  rt_excl_verify_median_first_half_ms: '扣除查證等待_前半中位數（毫秒）',
  rt_excl_verify_median_second_half_ms: '扣除查證等待_後半中位數（毫秒）',
  accuracy_first_half: '前半答對率',
  accuracy_second_half: '後半答對率',
  verify_rate_first_half: '前半查證率',
  verify_rate_second_half: '後半查證率',
  fast_under_1s_count: '不到1秒作答題數',
  max_same_judgment_streak: '最長連續相同判斷題數',
  max_same_confidence_streak: '最長連續相同信心題數',
  max_same_response_streak: '最長連續判斷與信心皆相同題數',
  tab_hidden_total_count: '離開頁面總次數',
  tab_hidden_total_s: '離開頁面總秒數'
};

function label_(k) { return LABELS[k] || k; }

// 手動執行一次即可更新現有分頁的標題列（不影響資料）
function updateHeaders() { sessionSheet_(); flatSheet_('main_trials', MAIN_HEADERS); flatSheet_('aux_trials', AUX_HEADERS); flatSheet_('session_summary', SUMMARY_HEADERS); }
