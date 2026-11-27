'use strict';

const KEY = 'pokerLog.data';
const SEOUL = 'Asia/Seoul';
const TOKYO = 'Asia/Tokyo';
const venues = ['パラダイスシティ仁川', 'YY Poker Club（INSPIRE）', 'ウォーカーヒル'];
const rates = [[1000, 3000], [2000, 3000], [2000, 5000]];
const positions = ['UTG', 'UTG+1', 'MP', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const tags = ['ブラフ', 'クーラー', 'ミス', 'バリュー', 'ヒーローコール', '不明', 'その他'];
const streets = {preflop:'プリフロップ', flop:'フロップ', turn:'ターン', river:'リバー'};
const entryNames = {buyIn:'初回バイイン', rebuy:'買い足し', stack:'スタックメモ'};
const groupNames = {hole:'手札', flop:'フロップ', turn:'ターン', river:'リバー'};
const suits = {s:'♠', h:'♥', d:'♦', c:'♣'};
const suitNames = {s:'スペード', h:'ハート', d:'ダイヤ', c:'クラブ'};
const ranks = 'AKQJT98765432';
const rankNames = {A:'エース', K:'キング', Q:'クイーン', J:'ジャック', T:'10'};
const fresh = () => ({schemaVersion:1, settings:{tripStart:'2026-11-27', tripEnd:'2026-12-01',
  dailyLossLimitKrw:600000, tripLossLimitKrw:1200000, minimumBuyIns:[], jpyPer1000Krw:null, privacyMode:false}, sessions:[], hands:[]});
const copy = value => JSON.parse(JSON.stringify(value));
const num = n => n.toLocaleString('ja-JP', {maximumFractionDigits:3});
const sign = n => n < 0 ? '−' : n > 0 ? '＋' : '';
function money(n, signed = false) {
  const prefix = signed ? sign(n) : n < 0 ? '−' : '';
  return prefix + num(Math.abs(n)) + 'ウォン（' + prefix + num(Math.abs(n) / 1000) + 'k）';
}
function requireValue(ok, message, fieldName) {
  if (!ok) throw Object.assign(new Error(message),{fieldName});
}
function amount(text, minimum = 0, unit = '') {
  const str = text.normalize('NFKC').trim().replace(/^−/, '-');
  if (!str) return null;
  const match = /^([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(k?)$/i.exec(str);
  requireValue(match, unit === 'k' ? '千ウォンで入力してください（例：200.5 → 200,500ウォン）。' : '金額は 300000、300,000、300k の形式で入力してください。');
  const precision = match[4] ? 3 : 0;
  const fraction = (match[3] || '').replace(/0+$/, '');
  requireValue(fraction.length <= precision, '1ウォン未満の端数があります。');
  const n = Number(match[1] + match[2].replaceAll(',', '') + fraction.padEnd(precision, '0'));
  requireValue(Number.isSafeInteger(n), '安全に記録できる金額を超えています。');
  requireValue(n >= minimum, minimum === 1 ? '1ウォン以上を入力してください。' : '0ウォン以上を入力してください。');
  return n;
}
const formatters = new Map();
function localAt(instant, zone = SEOUL) {
  if (!formatters.has(zone)) formatters.set(zone, new Intl.DateTimeFormat('sv-SE', {timeZone:zone,
    year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'}));
  return formatters.get(zone).format(new Date(instant)).replace(' ', 'T');
}
function dateOK(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const ms = Date.parse(day + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day;
}
function stamp(local) {
  if (local.length === 16) local += ':00';
  requireValue(dateOK(local.slice(0, 10)) && /^.{10}T\d{2}:\d{2}:\d{2}$/.test(local), '仁川時間で日時を入力してください。','at');
  const instant = new Date(local + '+09:00');
  requireValue(Number.isFinite(+instant) && localAt(instant) === local, '日時が正しくありません。','at');
  return {instant:instant.toISOString(), local, zone:SEOUL};
}
const nowLocal = () => localAt(Date.now()).slice(0, 16);
const today = () => localAt(Date.now(), TOKYO).slice(0, 10);
const dayOf = s => localAt(s.startedAt.instant, TOKYO).slice(0, 10);
const timeOf = at => Date.parse(at.instant);
const order = (a, b, field) => timeOf(a[field]) - timeOf(b[field]) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const shortDay = day => Number(day.slice(5, 7)) + '/' + Number(day.slice(8, 10));
function tripPeriod({tripStart,tripEnd}) {
  const sameYear = tripStart.slice(0,4) === tripEnd.slice(0,4);
  return tripStart.slice(0,4)+'/'+shortDay(tripStart)+'〜'+(sameYear ? '' : tripEnd.slice(0,4)+'/')+shortDay(tripEnd);
}
const weekdayOf = day => '日月火水木金土'[new Date(day+'T00:00:00Z').getUTCDay()];
const showAt = at => at.local.slice(0,16).replace('T',' ');
const zoneLabel = zone => zone === SEOUL ? '仁川時間' : zone === TOKYO ? '東京時間' : zone;
const invested = s => s.entries.reduce((v, e) => v + (e.kind === 'stack' ? 0 : e.amountKrw), 0);
const profit = s => s.cashout ? s.cashout.amountKrw - invested(s) : null;
const tableKey = t => JSON.stringify([t.venueName.trim(), t.smallBlindKrw, t.bigBlindKrw]);
const inTrip = (day, cfg) => day >= cfg.tripStart && day <= cfg.tripEnd;
function settled(sessions, predicate) {
  return sessions.filter(s => s.cashout && predicate(dayOf(s))).sort((a,b) => order(a,b,'startedAt'));
}
function addSafe(a, b, label) {
  requireValue(Number.isSafeInteger(a) && Number.isSafeInteger(b) && Number.isSafeInteger(a + b),
    label + 'が安全に扱える範囲を超えています。');
  return a + b;
}
const sumProfit = rows => rows.reduce((total, s) => addSafe(total, profit(s), '期間合計'), 0);
function limits(db, day, projected = 0) {
  const cfg = db.settings;
  function line(label, limit, net) {
    const consumed = Math.max(0, -(net - projected));
    return {label, limit, remaining:Math.max(0, limit - consumed), over:Math.max(0, consumed - limit)};
  }
  const daily = line('日次', cfg.dailyLossLimitKrw, sumProfit(settled(db.sessions, d => d === day)));
  const trip = line('旅行', cfg.tripLossLimitKrw, sumProfit(settled(db.sessions, d => inTrip(d, cfg))));
  return {daily, trip};
}
function handContent(h) {
  return h.holeCards.length || h.board.flop.length || h.board.turn || h.board.river || handDetails(h);
}
function handDetails(h) {
  return h.note.trim() || h.position ||
    h.stackKrw !== null || h.resultKrw !== null || Object.keys(streets).some(k => h.actions[k].trim()) || h.tags.length || h.reviewLater;
}
function validate(db) {
  const check = (ok, field, input) => requireValue(ok, field + 'が正しくありません。',input);
  const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const str = v => typeof v === 'string';
  const int = (v,min = 0) => Number.isSafeInteger(v) && v >= min;
  function timestamp(t) {
    check(obj(t) && str(t.zone) && str(t.local) && str(t.instant) &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(t.instant) &&
      dateOK(t.instant.slice(0,10)) && Number.isFinite(timeOf(t)) && localAt(t.instant,t.zone) === t.local, '記録日時');
  }
  const ids = new Set();
  function id(value) {
    check(str(value) && value.trim() && !ids.has(value), '記録ID（空欄・重複）');
    ids.add(value);
  }
  function table(t) {
    check(obj(t) && str(t.venueName) && t.venueName.trim() === t.venueName && t.venueName &&
      int(t.smallBlindKrw,1) && int(t.bigBlindKrw,t.smallBlindKrw), '店・レート');
  }
  check(obj(db) && db.schemaVersion === 1, 'データのバージョン');
  const cfg = db.settings;
  check(obj(cfg) && dateOK(cfg.tripStart) && dateOK(cfg.tripEnd) && cfg.tripStart <= cfg.tripEnd, '旅行期間');
  check(cfg.privacyMode === undefined || typeof cfg.privacyMode === 'boolean', '目隠し設定');
  check(int(cfg.dailyLossLimitKrw) && int(cfg.tripLossLimitKrw), '損切り額');
  check(cfg.jpyPer1000Krw === null || Number.isFinite(cfg.jpyPer1000Krw) && cfg.jpyPer1000Krw > 0, '円換算値');
  check(Array.isArray(cfg.minimumBuyIns), '最低バイイン目安');
  const tables = new Set();
  for (const t of cfg.minimumBuyIns) {
    table(t);
    check(int(t.minimumKrw,1) && !tables.has(tableKey(t)), '最低バイイン目安（額・重複）');
    tables.add(tableKey(t));
  }
  check(Array.isArray(db.sessions) && Array.isArray(db.hands), '記録一覧');
  const sessionIds = new Set();
  let openSessions = 0;
  for (const s of db.sessions) {
    table(s); id(s.id); sessionIds.add(s.id); timestamp(s.startedAt);
    check(str(s.memo) && Array.isArray(s.entries), 'セッション');
    if (s.cashout === null) openSessions++;
    else {
      check(obj(s.cashout) && int(s.cashout.amountKrw), '回収額');
      timestamp(s.cashout.at);
      check(timeOf(s.cashout.at) >= timeOf(s.startedAt), '精算日時（開始前）','at');
    }
    let initial = 0;
    for (const e of s.entries) {
      check(obj(e) && str(e.kind) && Object.hasOwn(entryNames,e.kind) && str(e.memo) && int(e.amountKrw,e.kind === 'stack' ? 0 : 1), '金額記録');
      id(e.id); timestamp(e.at);
      check(timeOf(e.at) >= timeOf(s.startedAt) && (!s.cashout || timeOf(e.at) <= timeOf(s.cashout.at)), '記録日時（セッション時間外）','at');
      if (e.kind === 'buyIn') initial++;
    }
    check(initial <= 1 && (initial || !(s.cashout || s.entries.some(e => e.kind === 'rebuy'))), '初回バイイン');
    check(int(invested(s)), '投入合計');
  }
  check(openSessions <= 1, '未精算セッション数');
  for (const h of db.hands) {
    check(obj(h), 'ハンド'); id(h.id); timestamp(h.playedAt);
    check(h.sessionId === null || sessionIds.has(h.sessionId), '所属セッション');
    check((h.position === null || positions.includes(h.position)) && str(h.note) && typeof h.reviewLater === 'boolean', '席・メモ');
    check(Array.isArray(h.holeCards) && h.holeCards.length <= 2 && obj(h.board) && Array.isArray(h.board.flop) &&
      h.board.flop.length <= 3 && (h.board.turn === null || h.board.flop.length === 3) &&
      (h.board.river === null || h.board.turn !== null), '手札・ボード');
    const cards = [...h.holeCards,...h.board.flop,...[h.board.turn,h.board.river].filter(c => c !== null)];
    check(cards.every(c => str(c) && /^[2-9TJQKA][shdc]$/.test(c)) && new Set(cards).size === cards.length, 'カード（内容・重複）');
    check((h.stackKrw === null || int(h.stackKrw)) && (h.resultKrw === null || Number.isSafeInteger(h.resultKrw)), 'ハンドの金額');
    check(obj(h.actions) && Object.keys(streets).every(k => str(h.actions[k])), 'ストリートメモ');
    check(Array.isArray(h.tags) && h.tags.every(t => tags.includes(t)) && new Set(h.tags).size === h.tags.length, 'タグ');
    check(handContent(h), '空のハンド');
  }
  try {
    for (const s of db.sessions) {
      if (s.cashout) addSafe(0, profit(s), 'セッション収支');
    }
    const days = new Set(db.sessions.filter(s => s.cashout).map(dayOf));
    for (const d of days) sumProfit(settled(db.sessions, x => x === d));
    sumProfit(settled(db.sessions, d => inTrip(d, cfg)));
  } catch {
    check(false, '期間合計');
  }
  return db;
}

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths = {
 bookmark:'<path d="M6 3h12v18l-6-4-6 4z" fill="currentColor"/>',
 eyeOff:'<path d="m3 3 18 18M9 5.5c1-.3 2-.5 3-.5 6.5 0 10 7 10 7a19 19 0 0 1-3.2 4M6 6.5A20 20 0 0 0 2 12s3.5 7 10 7c1.8 0 3.4-.5 4.8-1.2M10 10a3 3 0 0 0 4 4"/>',
 eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
 chip:'<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="6.5"/><path d="m12 8 3 4-3 4-3-4zM12 2.5v3M12 18.5v3M2.5 12h3m13 0h3M5.3 5.3l2 2m9.4 9.4 2 2M5.3 18.7l2-2m9.4-9.4 2-2"/>',
 home:'<path d="m3 10 9-7 9 7v10H15v-6H9v6H3z"/>',
 history:'<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l4 2"/>',
 settings:'<path d="M4 6h8m5 0h3M4 12h2m5 0h9M4 18h9m5 0h2"/><circle cx="14.5" cy="6" r="2.5"/><circle cx="8.5" cy="12" r="2.5"/><circle cx="15.5" cy="18" r="2.5"/>',
 cards:'<rect x="9" y="5" width="11" height="15" rx="2"/><path d="M6 17 3.6 5.6A2 2 0 0 1 5 3.2l7-1.5M14.5 9.5l2.3 3-2.3 3-2.3-3z"/>',
 plus:'<path d="M5 12h14M12 5v14"/>', close:'<path d="m6 6 12 12M18 6 6 18"/>',
 arrow:'<path d="m9 5 7 7-7 7"/>', calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v5m10-5v5M3 11h18"/>',
 shield:'<path d="M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5z"/><path d="m8 12 3 3 5-6"/>',
 bag:'<rect x="3" y="7" width="18" height="14" rx="3"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M8 11v6m8-6v6"/>',
 pen:'<path d="m4 16-1 5 5-1L20 8l-4-4zM14 6l4 4"/>',
 stack:'<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v5c0 4 16 4 16 0V6M4 11v5c0 4 16 4 16 0v-5"/>'
};
const icon = key => '<svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+paths[key]+'</svg>';
function btn(label, action, cls = '', value = '', symbol = '') {
  return '<button type="button" class="'+cls+'" data-act="'+action+'" data-value="'+esc(value)+'">'+(symbol ? icon(symbol) : '')+esc(label)+'</button>';
}
function options(items, value) {
  return items.map(([v,label]) => '<option value="'+esc(v)+'"'+(v === value ? ' selected' : '')+'>'+esc(label)+'</option>').join('');
}
const uid = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8,'0')).join('');
let db = fresh(), snapshot = null, storageProblem = '', page = 'home', sessionId = null, tab = 'profit', reviewOnly = false;
let sessionOrigin = null;
let tabPrivate = false;
const privacyKey = KEY + ':tab-private';
try { tabPrivate = sessionStorage.getItem(privacyKey) === 'true'; } catch { /* Memory still protects this view. */ }
function setTabPrivate(enabled) {
  tabPrivate = enabled;
  try {
    if (enabled) sessionStorage.setItem(privacyKey,'true');
    else sessionStorage.removeItem(privacyKey);
  } catch { /* Session storage can be unavailable in file mode. */ }
}
const isPrivate = () => tabPrivate || db.settings.privacyMode === true;
let sheetState = null, overlayCallback = null, pendingSave = false, noticeTimer, corruptData = false;
let offlineStatus = 'オフライン準備中', offlineDetail = '必要なファイルを確認しています。';
const sheet = $('#sheet'), overlay = $('#overlay'), curtain = $('#curtain');
const backupLabel = 'JSONを書き出す';
const session = id => db.sessions.find(s => s.id === id);
const hand = id => db.hands.find(h => h.id === id);
const current = () => db.sessions.find(s => !s.cashout);
function probeStorage() {
  try {
    const k = KEY + ':probe';
    localStorage.setItem(k, 'ok');
    const ok = localStorage.getItem(k) === 'ok';
    localStorage.removeItem(k);
    return ok;
  } catch { return false; }
}
function readStorage() {
  corruptData = false;
  try {
    snapshot = localStorage.getItem(KEY);
    db = snapshot === null ? fresh() : validate(JSON.parse(snapshot));
    if (db.settings.privacyMode === true) setTabPrivate(true);
    storageProblem = probeStorage() ? '' :
      'この環境では端末保存を確認できません。閉じる前にJSONを書き出してください。';
  } catch {
    db = fresh();
    corruptData = snapshot !== null;
    storageProblem = snapshot === null ? 'この環境では端末保存を確認できません。閉じる前にJSONを書き出してください。' :
      '端末の記録を読み込めません。元データを書き出すか、バックアップを復元してください。';
  }
}
function storageBanner() {
  $('#storage-alert').innerHTML = storageProblem && !(corruptData && page === 'home') ? '<div class="warning">'+esc(storageProblem)+btn('元データを書き出す','export')+'</div>' : '';
}
function clearNotice() {
  clearTimeout(noticeTimer);
  $('#notice').replaceChildren();
}
function toast(message) {
  clearNotice();
  $('#notice').textContent = message;
  noticeTimer = setTimeout(clearNotice,1500);
}
function openSheet(title, body, onSave = null, focusName = '') {
  const opener = sheet.open ? sheetState.opener : document.activeElement;
  if (sheet.open) sheet.close();
  sheetState = {base:snapshot, onSave, onInput:null, opener, original:db};
  $('#sheet-title').textContent = title;
  $('#close-sheet').setAttribute('aria-label',title+'を閉じる');
  $('#sheet-body').innerHTML = '<form id="editor" novalidate><div class="sheet-fields">'+body+'<div id="form-error" role="alert"></div></div></form>';
  let bar = $('.submit-bar',sheet);
  if (!bar) { bar = document.createElement('div'); bar.className = 'cover-bar'; }
  else bar.insertAdjacentHTML('afterbegin',btn('閉じる','close','footer-close'));
  bar.insertAdjacentHTML('beforeend',btn('隠す','cover','cover-button','','eyeOff'));
  editor().append(bar);
  sheetState.initialValues = formValues();
  const firstInput = focusName && editor().elements.namedItem(focusName);
  if (firstInput) firstInput.autofocus = true;
  sheet.showModal();
  if (firstInput && document.activeElement !== firstInput) firstInput.focus();
  sheet.scrollTop = 0;
}
let pendingFocus = null;
function rememberFocus(el) {
  if (!el || !el.getAttribute) return;
  pendingFocus = {id:el.id || '', act:el.dataset?.act || '', value:el.dataset?.value || '', name:el.getAttribute('name') || ''};
}
function restoreFocus() {
  const hook = pendingFocus; pendingFocus = null;
  if (!hook) return;
  const el = (hook.id && document.getElementById(hook.id)) ||
    (hook.act && document.querySelector((hook.value ? '[data-value="'+CSS.escape(hook.value)+'"]' : '')+'[data-act="'+CSS.escape(hook.act)+'"]')) ||
    (hook.name && document.querySelector('[name="'+CSS.escape(hook.name)+'"]'));
  if (el && typeof el.focus === 'function') el.focus({preventScroll:true});
  else focusPageTitle();
}
function closeSheet() {
  if (overlay.open) overlay.close();
  rememberFocus(sheetState?.opener);
  sheet.close(); sheetState = null;
  $('#sheet-body').replaceChildren();
}
function ask(title, body, accept, callback, cancel = '戻る', discard = false, concealParent = false) {
  overlay.classList.toggle('conceal-parent',concealParent);
  $('#overlay-title').textContent = title;
  $('#close-overlay').setAttribute('aria-label',title+'、確認を閉じる');
  $('#overlay-body').innerHTML = body+'<div class="actions">'+btn(cancel,'overlay-close',discard ? 'primary' : '')+btn(accept,'accept',discard ? 'danger' : 'primary')+'</div>';
  overlayCallback = callback;
  if (!overlay.open) overlay.showModal();
}
function formValues() {
  const fields = $$('input[name], textarea[name], select[name]',editor()).map(input => {
    if (input.type === 'checkbox') return input.checked;
    const box = input.closest('.amount');
    if (box) {
      try {
        const n = inputAmount(input,Number(box.dataset.min));
        return $('.sign',box)?.dataset.negative === 'true' && n !== null ? -Math.abs(n) : n;
      } catch { /* Compare incomplete input as typed. */ }
    }
    return input.value;
  });
  return JSON.stringify([fields,$('[data-act="position"][aria-pressed="true"]',sheet)?.dataset.value,sheetState.slots,sheetState.maskedRebuy]);
}
function editLocation(input) {
  const scroller = $('.sheet-fields',sheet);
  return {input,start:input.selectionStart,end:input.selectionEnd,direction:input.selectionDirection,scrollTop:scroller.scrollTop};
}
function requestClose() {
  if (pendingSave || !sheetState) return;
  if (!sheetState.compositionText && formValues() === sheetState.initialValues) return closeSheet();
  const input = document.activeElement;
  sheetState.discardLocation = input?.matches('#editor [name]') ? editLocation(input) :
    sheetState.lastEdit || editLocation(input);
  ask('入力を破棄しますか','<p>変更した内容はまだ保存されていません。</p>','破棄する',closeSheet,'入力に戻る',true);
}
function cancelOverlay() {
  if (pendingSave) return;
  if ($('[data-act="picker-back"]',overlay)) {
    renderPicker();
    $('[data-act="remove-card"]',overlay)?.focus();
    return;
  }
  const location = sheetState?.discardLocation;
  closePicker();
  if (location) {
    delete sheetState.discardLocation;
    location.input.focus({preventScroll:true});
    if (location.start != null) location.input.setSelectionRange(location.start,location.end,location.direction);
    $('.sheet-fields',sheet).scrollTop = location.scrollTop;
  }
}
function formError(message, actions = '') {
  const box = $('#form-error');
  if (!box) { toast(message); return; }
  box.innerHTML = esc(message)+(actions ? '<div class="actions">'+actions+'</div>' : '');
  box.scrollIntoView({block:'nearest'});
}
function showInputError(error, keepActions = false) {
  const input = error.amountInput || (error.fieldName && editor().elements.namedItem(error.fieldName));
  if (!input) {
    if (keepActions) $('#form-error').prepend(document.createTextNode(error.message+' '));
    else formError(error.message);
    return;
  }
  if (!keepActions) $('#form-error').replaceChildren();
  for (let node = input.parentElement; node !== sheet; node = node.parentElement) {
    if (node.tagName === 'DETAILS') node.open = true;
  }
  const group = input.closest('.amount, .field');
  if (error.amountInput) previewAmounts(input);
  else {
    let message = $('.field-error',group);
    if (!message) {
      message = document.createElement('small'); message.className = 'field-error warn-text';
      message.id = 'error-'+input.name;
      group.append(message);
    }
    input.setAttribute('aria-invalid','true');
    const ids = new Set((input.getAttribute('aria-describedby') || '').split(' ').filter(Boolean));
    ids.add(message.id);
    input.setAttribute('aria-describedby',[...ids].join(' '));
    message.textContent = error.message;
  }
  input.focus(); group.scrollIntoView({block:'nearest'});
}
const draftLabel = '今回の入力を含む全記録を書き出す';
const conflictMessage = '別の画面で記録が更新されました。';
function showConflict() {
  editor().dataset.recovery = 'conflict';
  const merge = sheetState.newHand ? btn('最新の記録にこのハンドを追加','merge-hand','primary') : '';
  formError(conflictMessage,merge+btn('入力を退避して最新を開く','recover-latest'));
}
function lockError(retryAt) {
  return Object.assign(new Error('別の画面が保存中です。少しお待ちください。'),{retryAt});
}
function storageLockedWrite(fn) {
  const lockKey = KEY + ':lock';
  const token = Date.now()+':'+uid();
  const prev = localStorage.getItem(lockKey);
  if (prev) {
    const ts = Number(prev.split(':')[0]);
    if (Number.isFinite(ts) && Date.now()-ts < 2000) throw lockError(Math.min(ts,Date.now())+2000);
  }
  localStorage.setItem(lockKey, token);
  try {
    if (localStorage.getItem(lockKey) !== token) throw lockError(Date.now()+2000);
    fn();
  } finally {
    if (localStorage.getItem(lockKey) === token) localStorage.removeItem(lockKey);
  }
}
async function persist(next, done, restoring = false, retryButton = null, base = sheetState ? sheetState.base : snapshot) {
  if (pendingSave) return;
  validate(next);
  const attempt = {next, done, restoring, original:sheetState?.original || db,
    source:persist.source || 'form', values:sheet.open ? formValues() : null};
  pendingSave = true;
  const button = retryButton || (overlay.open ? $('[data-act="accept"]',overlay) : sheet.open && $('[type="submit"]',sheet));
  const label = button?.innerHTML, disabled = button?.disabled;
  const fields = sheet.open && $('.sheet-fields',sheet);
  const barButtons = $$('.submit-bar button:enabled, #overlay[open] .actions button:enabled')
    .filter(b => b !== button && b.dataset.act !== 'cover');
  for (const b of barButtons) b.disabled = true;
  if (fields) fields.inert = true;
  if (button) {
    const rect = button.getBoundingClientRect();
    button.style.width = rect.width+'px';
    button.style.height = rect.height+'px';
    button.textContent = '保存中';
    button.setAttribute('aria-busy','true');
    button.disabled = true;
  }
  try {
    const write = () => {
      if (localStorage.getItem(KEY) !== base) throw Object.assign(new Error(conflictMessage),{conflict:true});
      requireValue(restoring || !corruptData, '元データの保護のため、設定からJSONを復元してください。');
      const raw = JSON.stringify(next);
      localStorage.setItem(KEY, raw);
      if (localStorage.getItem(KEY) !== raw) throw Object.assign(new Error(conflictMessage),{conflict:true});
      db = next; snapshot = raw; storageProblem = ''; corruptData = false;
      if (db.settings.privacyMode === true) setTabPrivate(true);
    };
    if (button && !document.hidden) {
      // Give the busy label a paint before synchronous storage, even on the fallback path.
      await new Promise(resolve => {
        const fallback = setTimeout(resolve,80);
        requestAnimationFrame(() => setTimeout(() => { clearTimeout(fallback); resolve(); },0));
      });
    }
    if (navigator.locks) await navigator.locks.request(KEY,{ifAvailable:true}, lock => {
      if (!lock) throw lockError(Date.now()+2000);
      write();
    });
    else storageLockedWrite(write);
  } catch (error) {
    if (overlay.open) overlay.close();
    if (!sheet.open) {
      openSheet('保存できませんでした','');
      Object.assign(sheetState,{base,original:attempt.original});
    }
    sheetState.failedWrite = attempt;
    if (error.conflict) showConflict();
    else {
      editor().dataset.recovery = 'retry';
      const full = error.name === 'QuotaExceededError';
      formError(full ? '端末の保存容量が不足しています。' : error.message,
        btn('もう一度保存','retry-save')+btn(draftLabel,'export-draft'));
      if (error.retryAt) {
        const retry = $('[data-act="retry-save"]',sheet);
        retry.disabled = true;
        setTimeout(() => { retry.disabled = false; },Math.max(0,error.retryAt-Date.now()));
      }
    }
    return;
  } finally {
    pendingSave = false;
    if (fields) fields.inert = false;
    for (const b of barButtons) b.disabled = false;
    if (button) {
      button.style.removeProperty('width');
      button.style.removeProperty('height');
      button.innerHTML = label;
      button.disabled = disabled;
      button.removeAttribute('aria-busy');
    }
  }
  closeSheet(); done(); restoreFocus();
}
function keepTime(original, text) {
  if (!original) return stamp(text);
  const entered = text.length === 16 ? text + ':00' : text;
  const shown = localAt(original.instant);
  return shown === entered ? original : stamp(text);
}
function modify(change, done) {
  const next = copy(sheetState?.original || db);
  change(next);
  return persist(next, done);
}
function refresh(message) {
  render();
  if (message) toast(message);
}
function markSaved(target,message = '保存しました') {
  if (!target) return;
  target.classList.add('saved-row');
  const status = document.createElement('small');
  status.className = 'sr-only';
  status.setAttribute('role','status');
  target.append(status);
  status.textContent = message;
  setTimeout(() => { target.classList.remove('saved-row'); status.remove(); },1500);
}
function focusPageTitle() {
  const title = $('#main h1');
  title.classList.add('navigation-focus');
  title.focus({preventScroll:true});
}
function navigate(to) {
  clearNotice();
  page = to; render(); window.scrollTo(0,0); focusPageTitle();
}
function viewSession(id) {
  if (!session(id)) return;
  if (page !== 'session') sessionOrigin = page === 'history' ? {tab,scrollY:window.scrollY} : null;
  sessionId = id; navigate('session');
}
function exchange(n) {
  const rate = db.settings.jpyPer1000Krw;
  if (rate === null) return '';
  const yen = Math.round(Math.abs(n) * rate / 1000);
  return '<small class="yen">約'+(n < 0 ? '−' : '')+num(yen)+'円</small>';
}
const won = (n,signed = false) => (signed ? sign(n) : n < 0 ? '−' : '')+num(Math.abs(n))+'ウォン';
function boundsWarning(s, lines) {
  const applicable = [lines.daily];
  if (inTrip(dayOf(s),db.settings)) applicable.push(lines.trip);
  const min = db.settings.minimumBuyIns.find(t => tableKey(t) === tableKey(s));
  const low = applicable.reduce((a,b) => a.remaining <= b.remaining ? a : b);
  if (!min || low.remaining >= min.minimumKrw) return '';
  return '<p class="warning">この卓の目安まであと'+won(min.minimumKrw-low.remaining)+'<br>'+low.label+'残り '+won(low.remaining)+' ／ 最低バイイン目安 '+won(min.minimumKrw)+'</p>';
}
function lineCard(line,day) {
  const privateMode = isPrivate();
  const daily = line.label === '日次', over = !privateMode && line.over > 0;
  const percent = line.limit ? Math.min(100,100*line.remaining/line.limit) : 0;
  const period = daily ? shortDay(day)+'開始分' : '旅行期間分'+(inTrip(day,db.settings) ? '' : '（'+tripPeriod(db.settings)+'）');
  const meter = privateMode ? '<span class="meter-mask" aria-label="非表示">•••</span>' : line.remaining === 0 ?
    '<small class="warn-text">'+(over ? '残り0' : '上限到達')+'</small>' : '<div class="meter"><i style="width:'+percent+'%"></i></div>';
  return '<div class="limit-card" data-limit="'+day+line.label+'"><div class="limit-label">'+icon(daily ? 'calendar' : 'bag')+line.label+'残り</div>'+
    '<small class="limit-period">'+period+'</small><strong>'+(over ? '<small class="warn-text">超過</small> ' : '')+
    '<span>'+masked(num((over ? line.over : line.remaining)/1000))+'</span><small>千ウォン</small></strong>'+
    '<div class="meter-line">'+meter+'</div><small>上限 '+masked(num(line.limit/1000))+'千ウォン</small></div>';
}
function limitSection(day, active, forSession = false) {
  const lines = limits(db,day);
  const start = active && dayOf(active);
  const overnight = start && start !== day;
  const startLines = overnight ? limits(db,start) : lines;
  return '<section><h2>損切り残り</h2><p class="sub limit-condition">精算済みのみ'+(active ? '・この卓の投入は未反映' : '')+'</p>'+
    '<div class="pair">'+(overnight ? lineCard(startLines.daily,start) : '')+lineCard(lines.daily,day)+
    (!forSession || inTrip(day,db.settings) ? lineCard(lines.trip,day) : '')+'</div>'+
    (!isPrivate() && active ? boundsWarning(active,startLines) : '')+'</section>';
}
const masked = text => isPrivate() ? '•••' : text;
function rateText(t) { return 'SB '+num(t.smallBlindKrw)+' / BB '+num(t.bigBlindKrw)+'ウォン'; }
function homeHTML() {
  if (corruptData) return '<div class="page-head"><h1>ホーム</h1></div><section class="panel"><h2>端末の記録を読み込めません</h2><p>元データを退避して、バックアップから復元できます。</p><div class="actions">'+
    btn('元データを書き出す','export')+btn('バックアップから復元','import','primary')+'</div></section>';
  const day = today(), active = current();
  const rows = settled(db.sessions,d => d === day), net = sumProfit(rows);
  const weekday = weekdayOf(day);
  const summary = rows.length ? '<section class="hero"><div class="hero-art" aria-hidden="true"></div><div class="hero-copy"><h2>今日開始の卓の確定収支</h2><div class="hero-value">'+masked(sign(net)+num(Math.abs(net)/1000)+'<small>千ウォン</small>')+'</div>'+
    (isPrivate() ? '' : '<div class="hero-won">'+sign(net)+num(Math.abs(net))+'ウォン '+exchange(net)+'</div>')+'<div class="hero-foot"><i></i>'+
    '精算済み '+rows.length+' セッション</div></div></section>' : '';
  const tileIcon = '<span class="tile-icon">'+icon('stack')+'</span>';
  const playing = '<section>'+(active ? '<h2>現在のセッション</h2><button type="button" class="session-tile" data-act="view-session" data-value="'+esc(active.id)+'">'+tileIcon+
    '<span><strong>'+masked(esc(active.venueName))+'で未精算</strong><small>'+shortDay(dayOf(active))+'開始分・投入 '+masked(money(invested(active)))+'</small></span>'+icon('arrow')+'</button>' :
    '<div class="session-tile idle-tile"><h2>'+icon('stack')+'セッション開始前</h2><p>ハンドは開始前でも記録できます</p></div>')+'</section>';
  const remaining = limitSection(day,active);
  return '<div class="page-head home-head"><h1>ホーム</h1><span>'+icon('calendar')+esc(day.replaceAll('-','/'))+'（'+weekday+'）</span></div>'+
    (rows.length ? '' : '<p class="sub today-empty">今日開始の卓はまだ精算されていません</p>')+
    (active ? playing+summary : summary+playing)+remaining;
}
// Older files retain array order within each record type. New records also carry
// their insertion order across the separate hand, entry and cashout collections.
function nextTimelineOrder(s,hands = (sheetState?.original || db).hands) {
  let last = 0;
  for (const record of [...s.entries,...hands.filter(h => h.sessionId === s.id),s.cashout]) {
    if (Number.isSafeInteger(record?.timelineOrder)) last = Math.max(last,record.timelineOrder);
  }
  return last+1;
}
function newestFirst(records) {
  const minute = at => Math.floor(timeOf(at)/60000);
  return records.reverse().sort((a,b) => minute(b.at)-minute(a.at) ||
    (b.timelineOrder || 0)-(a.timelineOrder || 0) || timeOf(b.at)-timeOf(a.at));
}
function latestStack(s,at = Infinity) {
  return s && newestFirst(s.entries.filter(e => e.kind === 'stack' && timeOf(e.at) <= at))[0];
}
function sessionHTML(s) {
  const stack = latestStack(s);
  const items = s.entries.map(e => ({...e,title:entryNames[e.kind],body:won(e.amountKrw),action:'edit-entry'}));
  for (const h of db.hands.filter(h => h.sessionId === s.id)) items.push({id:h.id,at:h.playedAt,timelineOrder:h.timelineOrder,title:'ハンド',body:handLabel(h),action:'view-hand'});
  if (s.cashout) items.push({...s.cashout,id:s.id,title:'精算',body:won(s.cashout.amountKrw),action:'cashout'});
  newestFirst(items);
  const initial = s.entries.some(e => e.kind === 'buyIn');
  const day = dayOf(s);
  let previousDay = day;
  function recordRow(i) {
    const local = localAt(i.at.instant), recordDay = local.slice(0,10);
    const daysLater = (Date.parse(recordDay)-Date.parse(day))/86400000;
    const relative = daysLater === 1 ? '翌日 ' : daysLater > 1 ? daysLater+'日後 ' : '';
    const heading = recordDay === previousDay ? '' : '<h3>'+relative+shortDay(recordDay)+'（'+weekdayOf(recordDay)+'）</h3>';
    previousDay = recordDay;
    const label = (i.kind === 'stack' ? '残りスタック ' : '')+masked(i.body);
    return heading+row(local.slice(11,16)+' ・ '+i.title,label,i.memo ? masked(i.memo) : '',i.action,i.id);
  }
  const latest = items.length > 1 ? '<section><h2>最新の記録</h2>'+recordRow(items.shift())+'</section>' : '';
  const records = items.map(recordRow).join('');
  return '<div class="section-head">'+btn(sessionOrigin ? '‹ 履歴' : '‹ ホーム','home','text')+'<span role="status" class="state'+(s.cashout ? ' settled' : '')+'">'+(s.cashout ? '精算済み' : '未精算')+'</span></div><h1 class="venue-title" aria-label="セッション詳細'+(isPrivate() ? '' : ' '+esc(s.venueName))+'">'+masked(esc(s.venueName))+'</h1>'+
    '<p class="hint">'+shortDay(day)+'（'+weekdayOf(day)+'）'+localAt(s.startedAt.instant).slice(11,16)+' 開始<br>'+masked(rateText(s))+'</p>'+
    '<div class="panel"><div class="investment"><div><span class="sub">'+(s.cashout ? '確定収支' : '投入合計')+'</span><h2>'+
    (s.cashout ? masked(won(profit(s),true)+' '+exchange(profit(s))) : masked(won(invested(s))))+'</h2></div>'+
    (!s.cashout && initial ? btn('精算','cashout') : '')+'</div>'+
    (!initial ? '<p>初回バイイン未入力</p>' : '')+(s.cashout ? '<p>投入合計 '+masked(won(invested(s)))+'</p>' : '')+
    (stack ? '<p>直近スタック '+masked(won(stack.amountKrw))+'<br><small>'+showAt(stack.at)+' 時点</small></p>' : '')+
    (s.memo ? '<p class="preserve">'+masked(esc(s.memo))+'</p>' : '')+'</div>'+
    latest+(!s.cashout ? limitSection(dayOf(s),s,true) : '')+
    '<section><div class="section-head"><h2>記録</h2>'+(!s.cashout ? btn('スタックメモ','new-entry','','stack') : '')+'</div>'+
    (records || '<p class="empty">記録はまだありません</p>')+'</section>'+
    '<div class="actions">'+btn('セッションを訂正','edit-session','text')+'</div>';
}
function row(meta,title,detail,action,value,bookmark = false) {
  return '<button type="button" class="list-row" data-act="'+action+'" data-value="'+esc(value)+'"><span>'+(meta ? '<small>'+esc(meta)+'</small>' : '')+'<b>'+esc(title)+'</b>'+
    (detail ? '<span>'+esc(detail)+'</span>' : '')+'</span>'+(bookmark ? '<span class="bookmark">'+icon('bookmark')+'<span class="sr-only">後で見返す</span></span>' : '')+icon(action === 'edit-entry' || action === 'cashout' ? 'pen' : 'arrow')+'</button>';
}
function handLabel(h) {
  return h.note.trim() || h.holeCards.map(cardText).join(' ') ||
    [...h.board.flop,h.board.turn,h.board.river].filter(Boolean).map(cardText).join(' ') || h.tags.join('・') || h.position || 'ハンド記録';
}
function historyHTML() {
  const cfg = db.settings;
  let html = '<div class="page-head"><h1>履歴</h1></div><div class="tabs">'+['収支','ハンド'].map((v,i) =>
    '<button data-act="tab" data-value="'+(i ? 'hands' : 'profit')+'" aria-pressed="'+(tab === (i ? 'hands' : 'profit'))+'">'+v+'</button>').join('')+'</div>';
  if (tab === 'hands') {
    const rows = db.hands.filter(h => !reviewOnly || h.reviewLater).sort((a,b) => order(b,a,'playedAt'));
    const emptyHands = !db.hands.length;
    return html+'<p class="sub">全期間のハンド</p><label class="check"><input id="review-only" type="checkbox" '+(reviewOnly ? 'checked' : '')+'>後で見返すハンドのみ</label>'+
      (rows.length ? rows.map(h => row(showAt(h.playedAt)+' ・ '+masked(session(h.sessionId)?.venueName || 'セッションなし'),masked(handLabel(h)),
      isPrivate() ? '' : h.tags.join(' ／ '),'view-hand',h.id,!isPrivate() && h.reviewLater)).join('') : '<div class="empty"><p>'+
      (emptyHands ? 'ハンドはまだありません' : '見返す印のついたハンドはありません')+'</p><div class="actions">'+
      (reviewOnly ? btn('すべてのハンドを表示','all-hands') : '')+(emptyHands ? btn('一言だけ残す','new-hand','primary') : '')+'</div></div>');
  }
  const rows = settled(db.sessions,d => inTrip(d,cfg));
  const total = sumProfit(rows);
  const active = current();
  html += '<div class="section-head"><small>'+tripPeriod(cfg)+'</small>'+btn('旅行期間を変更','period','text')+'</div>'+
    '<div class="panel"><span class="sub">旅行の確定収支</span><h2>'+(rows.length ? masked(won(total,true)) : active && inTrip(dayOf(active),cfg) ? '精算待ち' : '記録なし')+'</h2>'+
    (rows.length ? '<small class="settled-count">精算'+rows.length+'件</small>' : '')+'</div>';
  if (rows.length) {
    if (rows.length > 1) html += '<section><h2>累計収支</h2><div class="panel">'+masked(
      '<small>千ウォン</small><canvas id="graph" aria-label="開始順の累計収支。金額は下の明細に記載" role="img"></canvas>')+'</div></section>';
    html += '<section><h2>日別・セッション別明細</h2>'+(rows.length > 1 ? '<p class="sub">開始順の累計</p>' : '');
    const groups = new Map();
    for (const s of rows) { const d = dayOf(s); if (!groups.has(d)) groups.set(d,[]); groups.get(d).push(s); }
    let running = 0;
    for (const [day,sessions] of groups) {
      html += '<h3>'+shortDay(day)+'（'+weekdayOf(day)+'）・'+sessions.length+'セッション'+
        (sessions.length > 1 ? ' ・ '+masked(won(sumProfit(sessions),true)) : '')+'</h3>';
      for (const s of sessions) {
        running += profit(s);
        html += '<button type="button" class="list-row history-row" data-act="view-session" data-value="'+esc(s.id)+'">'+
          '<span><small>'+localAt(s.startedAt.instant,TOKYO).slice(11,16)+'</small><b>'+masked(esc(s.venueName))+'</b></span>'+
          '<span class="history-amounts"><b>収支 '+masked(won(profit(s),true))+'</b>'+(rows.length > 1 ? '<small>累計 '+masked(won(running,true))+'</small>' : '')+'</span></button>';
      }
    }
    html += '</section>';
  }
  if (active && (!rows.length || inTrip(dayOf(active),cfg))) {
    const status = inTrip(dayOf(active),cfg) ? '未精算' : '未精算（旅行期間外）';
    html += row(status+' ・ '+showAt(active.startedAt),masked(active.venueName),masked('投入 '+won(invested(active))),'view-session',active.id);
  }
  if (!rows.length) html += '<p class="empty">期間内に精算済みのセッションはありません</p>';
  return html;
}
function drawGraph() {
  const canvas = $('canvas#graph'); if (!canvas) return;
  const rows = settled(db.sessions,d => inTrip(d,db.settings));
  const values = [0];
  for (const s of rows) values.push(addSafe(values.at(-1), profit(s), '累計収支'));
  const lo = Math.min(...values), hi = Math.max(...values), pad = (hi-lo)*0.08 || 1000;
  const width = canvas.clientWidth, height = 180, dpr = window.devicePixelRatio || 1;
  canvas.width = width*dpr; canvas.height = height*dpr;
  const g = canvas.getContext('2d'); if (!g) return;
  g.scale(dpr,dpr); g.font = '12px system-ui'; g.fillStyle = '#bcc9be';
  const labels = [...new Set([hi,0,lo])];
  const axisLabel = v => sign(v)+num(Math.abs(v)/1000);
  const left = Math.max(...labels.map(v => g.measureText(axisLabel(v)).width))+10, right = width-13;
  const x = i => left+(right-left)*i/(values.length-1);
  const y = v => 12+(hi+pad-v)/(hi-lo+2*pad)*(height-38);
  for (const v of labels) {
    const yy = y(v);
    g.strokeStyle = v ? '#34453a' : '#6c826e'; g.beginPath(); g.moveTo(left,yy); g.lineTo(right,yy); g.stroke();
    if (v === 0 || Math.abs(yy-y(0)) >= 16) g.fillText(axisLabel(v),0,yy+4);
  }
  g.strokeStyle = '#cce89c'; g.lineWidth = 2.5; g.beginPath();
  values.forEach((v,i) => i ? g.lineTo(x(i),y(v)) : g.moveTo(x(i),y(v))); g.stroke();
  g.fillStyle = '#cce89c';
  const last = rows.length;
  const stride = Math.max(1,Math.ceil(last / Math.max(1,(right-left)/24)));
  values.forEach((v,i) => {
    if (i !== last && (i % stride || last-i < stride)) return;
    g.beginPath(); g.arc(x(i),y(v),i === last ? 5 : 2.5,0,2*Math.PI); g.fill();
  });
  g.fillStyle = '#bcc9be'; g.fillText('開始前',left,height-2); g.textAlign = 'right'; g.fillText(rows.length+'件目',right,height-2);
}
function settingsHTML() {
  const cfg = db.settings;
  return '<div class="page-head"><h1>設定・データ</h1></div><section><h2>旅行と金額</h2>'+
    row('旅行期間',tripPeriod(cfg),'','period','')+
    '<button type="button" data-act="settings" data-value="limits" class="list-row"><span class="limit-settings"><b>損切り上限</b>'+
    [['日次',cfg.dailyLossLimitKrw],['旅行',cfg.tripLossLimitKrw]].map(([label,n]) => '<span class="limit-setting">'+label+'<span>'+masked(num(n)+'ウォン')+'</span></span>').join('')+'</span>'+icon('arrow')+'</button>'+
    row('',cfg.jpyPer1000Krw === null ? '円換算を設定' : '1,000ウォン ≈ '+masked(cfg.jpyPer1000Krw+'円'),'','settings','yen')+'</section>'+
    (typeof navigator.vibrate === 'function' ? '<section><h2>ハンド入力</h2><button class="list-row" type="button" data-act="hand-haptics" aria-pressed="'+(cfg.handHaptics === true)+'"><b>手札2枚がそろったら振動</b><span>'+(cfg.handHaptics === true ? 'オン' : 'オフ')+'</span></button></section>' : '')+
    '<section><div class="section-head"><h2>最低バイイン目安</h2>'+(cfg.minimumBuyIns.length ? btn('追加','minimum','text','','plus') : '')+'</div>'+
    (cfg.minimumBuyIns.length ? cfg.minimumBuyIns.map((t,i) => row(masked(rateText(t)),masked(t.venueName),masked(money(t.minimumKrw)),'minimum',i)).join('') :
    btn('店とレートを選んで追加','minimum','empty minimum-entry','','plus'))+'</section>'+
    '<section><h2>バックアップ</h2><div class="panel"><p>全期間の記録と設定をJSONに保存</p><div class="actions">'+
    btn(backupLabel,'export')+btn('バックアップから復元','import')+'</div></div></section>'+
    '<section class="panel"><h2>オフライン準備状態</h2><strong id="offline-status">'+esc(offlineStatus)+'</strong><p class="hint" id="offline-detail">'+esc(offlineDetail)+'</p></section>';
}
function render() {
  storageBanner();
  document.body.classList.toggle('privacy-on',isPrivate());
  if (page === 'session' && !session(sessionId)) page = 'home';
  const active = current();
  const playing = page === 'session' && active?.id === sessionId;
  const canRebuy = playing && active.entries.some(e => e.kind === 'buyIn');
  // A long amount or a wrapped limit warning may occupy several lines.
  const limitSizes = new Map();
  if (isPrivate()) {
    for (const card of $$('.limit-card')) limitSizes.set(card.dataset.limit,card.getBoundingClientRect());
  }
  $('#main').innerHTML = page === 'home' ? homeHTML() : page === 'session' ? sessionHTML(session(sessionId)) : page === 'history' ? historyHTML() : settingsHTML();
  $('#main h1').tabIndex = -1;
  if (limitSizes.size) {
    for (const card of $$('.limit-card')) {
      const previous = limitSizes.get(card.dataset.limit);
      if (previous && previous.width === card.getBoundingClientRect().width) card.style.minHeight = previous.height+'px';
    }
  }
  $('#quick').innerHTML = (page === 'home' && !corruptData) || page === 'session' ? btn(page === 'session' && !playing ? 'この卓に追記' : 'ハンドを残す','new-hand','primary','','cards')+
    (page === 'home' ? btn(active ? 'セッションの続き' : 'セッション開始','start','secondary','',active ? 'arrow' : 'plus') : '')+
    (playing ? btn(canRebuy ? '買い足し' : '初回バイインを記録','new-entry','secondary',canRebuy ? 'rebuy' : 'buyIn','plus') : '') : '';
  const navPage = page === 'session' ? (sessionOrigin ? 'history' : 'home') : page;
  $('nav').innerHTML = [['home','ホーム'],['history','履歴'],['settings','設定']].map(([k,v]) =>
    '<button type="button" data-act="nav" data-value="'+k+'"'+(navPage === k ? ' aria-current="page"' : '')+'>'+icon(k)+'<span>'+v+'</span></button>').join('')+
    '<button type="button" id="privacy" data-act="privacy" aria-pressed="'+isPrivate()+'">'+icon(isPrivate() ? 'eyeOff' : 'eye')+'<span>'+(isPrivate() ? '表示する' : '目隠し')+'</span></button>';
  document.body.classList.toggle('has-quick',!!$('#quick').children.length);
  drawGraph();
  restoreFocus();
}
function field(label, name, type = 'text', value = '', attrs = '') {
  return '<label class="field">'+esc(label)+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></label>';
}
function area(label, name, value = '', placeholder = '') {
  return '<label class="field">'+esc(label)+'<textarea name="'+name+'" rows="2" placeholder="'+esc(placeholder)+'">'+esc(value)+'</textarea></label>';
}
function amt(label,name,value = null,min = 0,unit = '') {
  const units = unit ? '<div class="unit-switch" role="group" aria-label="入力単位">'+
    [['k','千ウォン'],['won','ウォン']].map(([key,title]) => '<button type="button" data-act="'+key+'" data-value="'+name+'" aria-pressed="'+(key === unit)+'">'+title+'</button>').join('')+'</div>' : '';
  return '<div class="amount" data-min="'+min+'" data-unit="'+unit+'"><div class="amount-label"><label for="amt-'+name+'">'+esc(label)+(unit ? '' : ' <small>ウォン</small>')+'</label>'+units+'</div><div class="amount-row">'+
    (min < 0 ? '<button type="button" class="sign" data-act="sign" data-value="'+name+'" data-negative="'+(value < 0)+'">'+(value < 0 ? '−損失' : '＋利益')+'</button>' : '')+'<div class="amount-input"><input id="amt-'+name+'" name="'+name+'" aria-describedby="converted-'+name+'" inputmode="decimal" placeholder="'+(unit === 'k' ? '例：300' : '例：300000')+'" value="'+esc(value)+'">'+
    (unit ? '<span class="unit-suffix">'+(unit === 'k' ? '千ウォン' : 'ウォン')+'</span>' : '')+'</div>'+
    (unit ? '' : btn('×1,000 (k)','k','k',name))+'</div><small class="converted" id="converted-'+name+'"></small></div>';
}
function setAmountUnit(input,unit) {
  const box = input.closest('.amount');
  box.dataset.unit = unit;
  $('.unit-suffix',box).textContent = unit === 'k' ? '千ウォン' : 'ウォン';
  for (const b of $$('.unit-switch button',box)) b.setAttribute('aria-pressed',String(b.dataset.act === unit));
  input.placeholder = unit === 'k' ? '例：300' : '例：300000';
}
function displayAmount(n,unit) {
  if (unit === 'won') return num(n);
  // Split the integer string so even the largest safe won amount round-trips.
  const digits = String(n).padStart(4,'0');
  const fraction = digits.slice(-3).replace(/0+$/,'');
  return digits.slice(0,-3)+(fraction ? '.'+fraction : '');
}
function inputAmount(input,min) {
  const value = input.value.normalize('NFKC').trim();
  const implicitK = input.closest('.amount').dataset.unit === 'k' && value && !/k$/i.test(value);
  return amount(implicitK ? value+'k' : value,min,input.closest('.amount').dataset.unit);
}
function pendingDecimal(input) {
  return /^[+−-]?(?:\d+|\d{1,3}(?:,\d{3})+)\.$/.test(input.value.normalize('NFKC').trim());
}
function selectAmountError(input) {
  const value = input.value.trim(), text = value.normalize('NFKC');
  const offset = input.value.indexOf(value);
  const badChar = /[^\d,.+−k-]+|[.,]$|k(?!$)/i.exec(text);
  const badComma = /,(?!\d{3}(?:,|\.|k?$))/i.exec(text);
  const dot = text.indexOf('.'), nextDot = text.indexOf('.',dot+1);
  let start = 0, end = value.length;
  if (badChar || badComma) {
    const match = badChar || badComma;
    start = match.index; end = start+match[0].length;
  } else if (nextDot >= 0) {
    start = nextDot; end = start+1;
  } else if (dot >= 0) {
    const inThousands = input.closest('.amount').dataset.unit === 'k' || /k$/i.test(text);
    end = text.replace(/k$/i,'').length;
    if (!inThousands || end > dot+4) start = inThousands ? dot+4 : dot;
  }
  input.focus();
  input.setSelectionRange(offset+start,offset+end);
}
function previewAmounts(committed = null) {
  for (const box of $$('.amount',sheet)) {
    const input = $('input',box), out = $('.converted',box);
    try {
      if (input !== committed && pendingDecimal(input)) {
        out.textContent = ''; input.setAttribute('aria-invalid','false'); continue;
      }
      let n = inputAmount(input,Number(box.dataset.min));
      if (n === null && input.dataset.emptyError) throw new Error(input.dataset.emptyError);
      delete input.dataset.emptyError;
      const signButton = $('.sign',box);
      if (signButton) {
        const prefix = input.value.normalize('NFKC').trim()[0];
        if (prefix === '+' || prefix === '-' || prefix === '−') signButton.dataset.negative = String(prefix !== '+');
        const negative = signButton.dataset.negative === 'true';
        signButton.textContent = negative ? '−損失' : '＋利益';
        if (negative && n !== null) n = -Math.abs(n);
      }
      const inThousands = box.dataset.unit === 'k' || /k$/i.test(input.value.normalize('NFKC').trim());
      out.textContent = n === null ? '' : inThousands ? won(n,!!signButton) :
        (signButton ? sign(n) : '')+displayAmount(Math.abs(n),'k')+'千ウォン';
      input.setAttribute('aria-invalid','false');
    } catch (e) {
      out.textContent = e.message; input.setAttribute('aria-invalid','true');
    }
  }
}
const editor = () => $('#editor');
const val = name => editor().elements.namedItem(name).value;
function getAmt(name,min = 0,required = true,emptyError = '金額を入力してください。') {
  const input = editor().elements.namedItem(name);
  try {
    const n = inputAmount(input,min);
    if (required && n === null) {
      input.dataset.emptyError = emptyError;
      throw new Error(emptyError);
    }
    return n;
  } catch (error) {
    error.amountInput = input;
    throw error;
  }
}
function tableFields(t = {}) {
  const preset = !t.venueName ? venues[0] : venues.includes(t.venueName) ? t.venueName : 'その他';
  const rate = t.smallBlindKrw ? rates.find(([sb,bb]) => sb === t.smallBlindKrw && bb === t.bigBlindKrw)?.join(',') || 'その他' : '1000,3000';
  return '<label class="field">店<select name="venue">'+options([...venues,'その他'].map(v => [v,v]),preset)+'</select></label><div id="custom-venue">'+
    field('店名','venueName','text',preset === 'その他' ? t.venueName : '')+'</div><label class="field">レート<select name="rate">'+
    options([...rates.map(([sb,bb]) => [[sb,bb].join(','),sb/1000+'-'+bb/1000+'（'+num(sb)+' / '+num(bb)+'ウォン）']),['その他','その他']], rate)+
    '</select></label><div id="custom-rate">'+amt('SB','sb',rate === 'その他' ? t.smallBlindKrw : null,1)+amt('BB','bb',rate === 'その他' ? t.bigBlindKrw : null,1)+'</div>';
}
function updateTableFields() {
  $('#custom-venue').hidden = val('venue') !== 'その他';
  $('#custom-rate').hidden = val('rate') !== 'その他';
}
function readTable() {
  const venueName = (val('venue') === 'その他' ? val('venueName') : val('venue')).trim();
  requireValue(venueName,'店名を入力してください。','venueName');
  const [smallBlindKrw,bigBlindKrw] = val('rate') === 'その他' ? [getAmt('sb',1),getAmt('bb',1)] : val('rate').split(',').map(Number);
  requireValue(bigBlindKrw >= smallBlindKrw,'BBにはSB以上の金額を入力してください。','bb');
  return {venueName,smallBlindKrw,bigBlindKrw};
}
const submit = label => '<div class="submit-bar"><button class="primary" type="submit">'+esc(label)+'</button></div>';
const timeField = (label, at) => field(label+'（仁川時間）','at','datetime-local', at ? localAt(at.instant) : nowLocal(),'step="1"');
function editSession(s = null) {
  if (!s && current()) { viewSession(current().id); return; }
  const id = s?.id || uid();
  const tableEditor = tableFields(s || {})+(s ? '' : amt('初回バイイン（任意）','buy',null,1,'k'))+area('メモ（任意）','memo',s?.memo);
  openSheet(s ? 'セッションを訂正' : 'セッション開始',timeField('開始日時',s?.startedAt)+
    (s && isPrivate() ? details('卓情報を表示して訂正',tableEditor) : tableEditor)+
    (s ? btn('セッションを削除','delete-session','danger-text') : '')+submit(s ? '訂正を保存' : '開始して記録'),() => {
    return modify(applySession,() => {
      viewSession(id);
      if (s) {
        const updated = session(id);
        const target = s.venueName !== updated.venueName ? '.venue-title' : s.memo !== updated.memo ? '.panel' : '.venue-title + .hint';
        markSaved($(target),'訂正を保存しました');
      } else {
        const badge = $('.state');
        badge.textContent = '開始しました';
        setTimeout(() => { badge.textContent = '未精算'; },1500);
      }
    });
  });
  function applySession(next) {
    const at = keepTime(s?.startedAt, val('at')), table = readTable(), memo = val('memo').trim();
    if (s) Object.assign(next.sessions.find(r => r.id === id),table,{startedAt:at,memo});
    else { const buy = getAmt('buy',1,false); next.sessions.push({id,startedAt:at,...table,memo,entries:buy === null ? [] : [{id:uid(),kind:'buyIn',at,amountKrw:buy,memo:''}],cashout:null}); }
  }
  sheetState.draft = () => { const next = copy(sheetState.original); applySession(next); return validate(next); };
  sheetState.onInput = updateTableFields; updateTableFields(); previewAmounts();
}
function entryForm(s,kind,existing = null,revealed = false) {
  const cash = kind === 'cashout', title = cash ? '精算' : entryNames[kind];
  const min = cash || kind === 'stack' ? 0 : 1;
  const record = cash ? s.cashout : existing;
  const recordId = cash ? s.id : existing?.id || uid();
  if (record && isPrivate() && !revealed) {
    openSheet(title+'を訂正','<p>'+showAt(record.at)+'</p>'+btn('金額を表示して訂正','reveal-entry','primary'));
    sheetState.revealEntry = () => {
      if (sheetState.base !== snapshot) return formError('別の画面で更新されました。最新の記録を開き直してください。');
      entryForm(s,kind,existing,true);
    };
    return;
  }
  const rebuy = kind === 'rebuy';
  const unit = 'k';
  // Entries entered in the same minute can share a timestamp.
  const previous = kind === 'rebuy' && !record ? s.entries.reduce((last,e) =>
    e.kind === 'rebuy' && (!last || timeOf(e.at) >= timeOf(last.at)) ? e : last,null) : null;
  const candidate = previous || (rebuy && !record && s.entries.find(e => e.kind === 'buyIn'));
  const latest = cash ? s.entries.reduce((last,e) => Math.max(last,timeOf(e.at)),timeOf(s.startedAt)) : timeOf(s.startedAt);
  const firstSecond = Math.ceil(latest/1000)*1000;
  const defaultAt = {instant:new Date(Math.max(Date.parse(nowLocal()+'+09:00'),firstSecond)).toISOString()};
  const dateInput = timeField('記録日時',record?.at || defaultAt);
  const amountInput = amt(cash ? '回収額' : title,'value',record ? displayAmount(record.amountKrw,unit) : null,min,unit);
  const saveLabel = record ? '訂正を保存' : cash ? (isPrivate() ? '入力額で精算' : '精算を確定') : title+'を記録';
  const dateRow = cash || rebuy ? details('記録日時・変更',dateInput+(cash ? '<small id="cash-time-error" class="warn-text" aria-live="polite"></small>' : '')) : dateInput;
  const previewBox = '<div id="entry-preview" class="preview" aria-live="polite"></div>';
  let projectionExpanded = null, confirmedEmptyCashout = false;
  const entryFields = cash ? amountInput+previewBox+dateRow : (rebuy ? amountInput+dateRow : dateRow+amountInput)+previewBox;
  openSheet(title+(record ? 'を訂正' : ''),entryFields+
    (cash ? '' : area('メモ（任意）','memo',record?.memo))+submit(saveLabel),() => saveEntry(),cash || rebuy ? 'value' : '');
  const atInput = editor().elements.namedItem('at');
  if (cash || rebuy) $('.submit-bar',sheet).classList.add('amount-confirm');
  const dateSummary = atInput.closest('details')?.querySelector('summary');
  if (cash) {
    atInput.min = localAt(firstSecond);
    atInput.setAttribute('aria-describedby','cash-time-error');
  }
  function saveEntry(explicitZero = false) {
    if (cash && previewTime()) {
      atInput.closest('details').open = true;
      atInput.focus();
      return;
    }
    const next = copy(sheetState.original), n = applyEntry(next,explicitZero);
    validate(next);
    const finish = () => {
      confirmedEmptyCashout = explicitZero;
      return persist(next,() => {
        render();
        markSaved($('#main .list-row[data-value="'+CSS.escape(recordId)+'"]'),record ? '訂正を保存しました' : cash ? '精算しました' : '保存しました');
      });
    };
    if (cash && n === 0) {
      const result = '<p class="zero-result">このセッションの収支 '+won(-invested(s))+'</p>';
      ask(record ? '回収0に訂正しますか' : '回収0で精算しますか',
        isPrivate() ? '<p>回収0で終了し、投入分が損失になります</p>'+details('具体額を表示',result) : result,
        record ? '訂正を保存' : '0ウォンで精算する',finish,'回収額を入力',false,true);
      $('[data-act="overlay-close"]',overlay).dataset.value = 'value';
    } else return finish();
  }
  if (candidate) {
    const same = previous ? '前回と同額' : '初回と同額';
    const timing = previous ? '（'+localAt(previous.at.instant).slice(11,16)+'）' : '';
    $('.submit-bar',sheet).insertAdjacentHTML('afterbegin',btn('','previous-rebuy','same-amount',candidate.amountKrw));
    const sameButton = $('[data-act="previous-rebuy"]',sheet);
    sameButton.setAttribute('aria-pressed','false');
    sameButton.innerHTML = '<b></b><span>✓ 入力済み</span>';
    const input = editor().elements.value;
    function labelCandidate() {
      sameButton.firstElementChild.textContent = same+timing+(isPrivate() ? '' : '　'+won(candidate.amountKrw));
    }
    sheetState.selectRebuy = () => {
      if (isPrivate()) {
        sheetState.maskedRebuy = same;
        input.value = '';
        input.placeholder = same;
        delete input.dataset.emptyError;
        const disclosure = $('.private-preview',sheet);
        if (disclosure) disclosure.open = false;
      } else input.value = displayAmount(candidate.amountKrw,input.closest('.amount').dataset.unit);
      sameButton.setAttribute('aria-pressed','true');
      inputChanged();
    };
    sheetState.onPrivate = () => {
      labelCandidate();
      if (sameButton.getAttribute('aria-pressed') === 'true') sheetState.selectRebuy();
      else preview();
    };
    labelCandidate();
  }
  if (rebuy) {
    $('.footer-close',sheet).insertAdjacentHTML('beforebegin','<small class="rebuy-total" aria-live="polite"></small>');
  }
  if (cash) {
    $('button[type="submit"]',sheet).insertAdjacentHTML('beforebegin',btn('回収0の確認へ','zero-cashout','primary zero-cashout'));
    sheetState.zeroCashout = () => saveEntry(true);
  }
  function entryAmount(required) {
    if (sheetState.maskedRebuy) return candidate.amountKrw;
    return getAmt('value',min,required,cash ? '回収額を入力してください。回収なしは 0' : title+'の金額を入力してください。');
  }
  function applyEntry(next,explicitZero = false) {
    const n = explicitZero ? 0 : entryAmount(true);
    const at = keepTime(record?.at, val('at'));
    const target = next.sessions.find(r => r.id === s.id);
    const orderField = record ? {} : {timelineOrder:nextTimelineOrder(s)};
    if (cash) target.cashout = {...record,...orderField,amountKrw:n,at};
    else {
      const item = {...existing,...orderField,id:recordId,kind,amountKrw:n,at,memo:val('memo').trim()};
      if (existing) target.entries[target.entries.findIndex(e => e.id === item.id)] = item;
      else target.entries.push(item);
    }
    return n;
  }
  function previewTime() {
    if (!dateSummary) return;
    const at = val('at');
    dateSummary.textContent = (at.slice(11,16) || '記録日時')+'・変更';
    if (cash) {
      const unchanged = record && localAt(record.at.instant) === (at.length === 16 ? at+':00' : at);
      const early = !unchanged && Date.parse(at+'+09:00') < latest;
      const lower = atInput.min;
      const clock = lower.endsWith(':00') ? lower.slice(11,16) : lower.slice(11);
      $('#cash-time-error').textContent = early ? '最後の記録は'+(at.slice(0,10) !== lower.slice(0,10) ? lower.slice(0,10)+' ' : '')+clock+'です。' : '';
      atInput.setAttribute('aria-invalid',String(!!early));
      return early;
    }
  }
  function preview() {
    if (pendingSave) return;
    let node = $('#entry-preview');
    const save = $('button[type="submit"]',sheet);
    save.textContent = saveLabel;
    save.disabled = cash || rebuy;
    if (cash) {
      save.hidden = !val('value').trim();
      $('[data-act="zero-cashout"]',sheet).hidden = !save.hidden;
    }
    const total = $('.rebuy-total',sheet);
    if (total) total.textContent = '';
    previewTime();
    try {
      const n = entryAmount(false);
      if (n === null) { node.textContent = cash ? '回収額を入力して精算します。' : ''; return; }
      save.disabled = false;
      if (sheetState.maskedRebuy) save.textContent = sheetState.maskedRebuy+'で買い足す';
      else if (rebuy && !record) amountLabel(save,n,'を買い足す');
      if (isPrivate() && (cash && !record || rebuy)) {
        let disclosure = node.querySelector('.private-preview');
        if (!disclosure) {
          node.innerHTML = '<details class="private-preview"><summary>'+(cash ? '収支を表示' : '追加後の金額を表示')+'</summary><div></div></details>';
          disclosure = node.firstElementChild;
          disclosure.ontoggle = preview;
        }
        if (cash) save.textContent = '入力額で精算';
        node = disclosure.lastElementChild;
        if (!disclosure.open) { node.replaceChildren(); return; }
      }
      const beforeAfter = !record ? '' : cash && n === record.amountKrw ? '<p>回収額は同額</p>' :
        '<p>変更前 '+won(record.amountKrw)+' → 変更後 '+won(n)+'</p>';
      const after = invested(s) - (record?.amountKrw || 0) + n;
      if (cash) {
        const net = n-invested(s), netText = net === 0 ? '0ウォン（差額なし）' : won(net,true);
        if (isPrivate() && !record) save.textContent = '入力額で精算';
        else if (n === 0) save.textContent = saveLabel;
        else amountLabel(save,n,record ? 'を回収（訂正）' : 'を回収');
        node.innerHTML = '<dl class="cash-equation"><dt>回収</dt><dd>'+won(n)+'</dd><dt>投入</dt><dd>'+won(invested(s))+
          '</dd><dt>収支</dt><dd>'+netText+'</dd></dl>'+beforeAfter;
      } else if (kind !== 'stack') {
        const totalText = (record ? '訂正' : '追加')+'後の投入 '+won(after);
        node.innerHTML = beforeAfter+(total ? '' : '<p>'+totalText+'</p>');
        if (total) total.textContent = totalText;
        if (!s.cashout && rebuy) {
          const projected = limits(db,dayOf(s),after), rows = [projected.daily];
          if (inTrip(dayOf(s),db.settings)) rows.push(projected.trip);
          const open = projectionExpanded ?? rows.some(l => l.remaining === 0);
          const excess = rows.filter(l => l.over).map(l => l.label+'上限を超過　'+won(l.over));
          node.innerHTML += '<details'+(open ? ' open' : '')+'><summary>全額を失った場合の残り</summary>'+
            (excess.length ? '<p class="warn-text">'+excess.join('<br>')+'</p>' : '')+
            '<p>'+rows.map(l => l.label+'残り '+won(l.remaining)+(l.remaining === 0 ? '・ライン到達' : '')).join('<br>')+'</p></details>'+boundsWarning(s,projected);
          node.querySelector('summary').onclick = event => { projectionExpanded = !event.currentTarget.parentElement.open; };
        }
        if (s.cashout) node.innerHTML += '<p>訂正後の確定収支 '+money(s.cashout.amountKrw-after,true)+'</p>';
      } else node.innerHTML = beforeAfter || '記録するスタック '+won(n);
    } catch {
      node.textContent = '';
      if (pendingDecimal(editor().elements.value)) save.disabled = false;
    }
  }
  sheetState.draft = () => { const d = copy(sheetState.original); applyEntry(d,confirmedEmptyCashout && !val('value').trim()); return validate(d); };
  sheetState.onInput = preview; preview(); previewAmounts();
}
function amountLabel(button,n,verb) {
  const digits = num(n);
  button.innerHTML = '<span class="confirm-amount" style="--label-width:'+(digits.length+5)+'">'+digits+'ウォン</span><span>'+verb+'</span>';
}
function settingsForm(mode) {
  const s = db.settings;
  const period = mode === 'period', yen = mode === 'yen';
  const title = period ? '旅行期間' : yen ? '円換算' : '損切り上限';
  let fields;
  if (period) {
    fields = field('旅行開始日','start','date',s.tripStart)+field('旅行終了日','end','date',s.tripEnd,'min="'+s.tripStart+'"');
  } else if (yen) {
    fields = field('1,000ウォンあたりの円','yen','text',s.jpyPer1000Krw,'inputmode="decimal" placeholder="未設定"');
    if (isPrivate()) fields = details('円換算を表示して編集',fields);
  } else {
    fields = amt('日次の損切り額','daily',displayAmount(s.dailyLossLimitKrw,'k'),0,'k')+
      amt('旅行の損切り額','trip',displayAmount(s.tripLossLimitKrw,'k'),0,'k')+
      '<p class="hint">上限が0のとき、残額は0として表示</p>';
    if (isPrivate()) fields = details('損切り上限を表示して編集',fields);
  }
  openSheet(title+'を変更',fields+submit(title+'を保存'),() => modify(applySettings,() => {
    render();
    markSaved($(period ? '[data-act="period"]' : '[data-act="settings"][data-value="'+mode+'"]'),'設定を保存しました');
  }),yen && !isPrivate() ? 'yen' : '');
  function applySettings(next) {
    const cfg = next.settings;
    if (period) {
      cfg.tripStart = val('start'); cfg.tripEnd = val('end');
      requireValue(dateOK(cfg.tripStart),'旅行開始日を入力してください。','start');
      requireValue(dateOK(cfg.tripEnd) && cfg.tripStart <= cfg.tripEnd,'旅行終了日は開始日以降を入力してください。','end');
    } else if (yen) {
      const rate = val('yen').normalize('NFKC').trim();
      requireValue(!rate || /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(rate) && Number.isFinite(Number(rate)) && Number(rate) > 0,'円換算値は正の数で入力してください。','yen');
      cfg.jpyPer1000Krw = rate ? Number(rate) : null;
    } else {
      cfg.dailyLossLimitKrw = getAmt('daily'); cfg.tripLossLimitKrw = getAmt('trip');
    }
  }
  if (period) {
    $('.submit-bar',sheet).insertAdjacentHTML('afterbegin','<small class="period-note">ホームの旅行残額にも反映</small>');
    sheetState.onInput = () => { editor().elements.end.min = val('start'); };
  }
  sheetState.draft = () => { const next = copy(sheetState.original); applySettings(next); return next; };
  previewAmounts();
}
function minimumForm(index,revealed = false) {
  const t = index === '' ? null : db.settings.minimumBuyIns[Number(index)];
  if (t && isPrivate() && !revealed) {
    openSheet('最低バイイン目安',btn('この目安を表示して編集','reveal-min','primary',index));
    return;
  }
  openSheet('最低バイイン目安',tableFields(t || {})+'<div id="duplicate-min" aria-live="polite"></div>'+amt('最低バイイン目安','min',t?.minimumKrw,1)+submit('設定を保存')+
    (t ? btn('目安を削除','remove-min','danger-text',index) : ''),() => modify(applyMin,() => {
      render();
      markSaved($('[data-act="minimum"][data-value="'+(t ? index : db.settings.minimumBuyIns.length-1)+'"]'),'目安を保存しました');
    }));
  function applyMin(next) {
    const rule = {...t,...readTable(),minimumKrw:getAmt('min',1)};
    if (t) next.settings.minimumBuyIns[index] = rule;
    else next.settings.minimumBuyIns.push(rule);
  }
  sheetState.draft = () => { const next = copy(sheetState.original); applyMin(next); return next; };
  function updateMinimum() {
    updateTableFields();
    let duplicate = -1;
    try {
      const key = tableKey(readTable());
      duplicate = sheetState.original.settings.minimumBuyIns.findIndex((rule,i) => String(i) !== String(index) && tableKey(rule) === key);
    } catch { /* An incomplete custom table cannot match a saved rule. */ }
    $('#duplicate-min').innerHTML = duplicate < 0 ? '' : '<p>この店とレートの目安は登録済みです。</p>'+btn('この目安を編集','minimum','',duplicate);
    $('[type="submit"]',sheet).disabled = duplicate >= 0;
  }
  sheetState.onInput = updateMinimum; updateMinimum(); previewAmounts();
}
const cardText = c => c ? (c[0] === 'T' ? '10' : c[0])+suits[c[1]] : '';
const cardName = c => suitNames[c[1]]+'の'+(rankNames[c[0]] || c[0]);
function handFields(h, forCopy = false) {
  const s = session(h.sessionId);
  const amountText = (n,signed) => n === null ? '' : n === 0 ? '0ウォン' : money(n,signed);
  const board = [['フロップ',h.board.flop.map(cardText).join(' ')],['ターン',cardText(h.board.turn)],['リバー',cardText(h.board.river)]];
  const boardFields = forCopy ? [['ボード',board.map(([k,v]) => k+' '+(v || '未記録')).join(' ／ ')]] : board.map(([k,v]) => ['ボード・'+k,v]);
  const note = [forCopy ? '自分の感想' : '一言メモ',h.note];
  return [...(forCopy ? [] : [note]),['日時',showAt(h.playedAt)+'（'+zoneLabel(h.playedAt.zone)+'）'],['店',s?.venueName],['レート',s && rateText(s)],
    ['自分の開始スタック',amountText(h.stackKrw)],['席',h.position],['手札',h.holeCards.map(cardText).join(' ')],...boardFields,
    ...Object.entries(streets).map(([k,label]) => [label,h.actions[k]]),['結果',amountText(h.resultKrw,true)],['タグ',h.tags.join('、')],
    ...(forCopy || h.reviewLater ? [['後で見返す',h.reviewLater ? 'はい' : 'いいえ']] : []),...(forCopy ? [note] : [])];
}
function handText(h) {
  return ['ライブキャッシュ・ハンド記録',...handFields(h,true).map(([k,v]) => k+'　'+(v || '未記録'))].join('\n');
}
function detailHand(h,reveal = false) {
  if (!h) return;
  const covered = isPrivate() && !reveal;
  const fields = covered ? [] : handFields(h);
  const filled = fields.filter(([,v]) => v).map(([k,v]) => k+'　'+v).join('\n');
  const missing = fields.filter(([,v]) => !v).map(([k]) => k);
  openSheet('ハンド記録',covered ? btn('このハンドを表示','reveal-hand','primary',h.id) : '<pre>'+esc(filled)+'</pre>'+
    (missing.length ? details('未記録の項目（'+missing.length+'）','<p>'+esc(missing.join('、'))+'</p>') : '')+'<div class="actions">'+btn('編集','edit-hand','primary',h.id,'pen')+
    btn('コピー','copy-hand','',h.id)+'<small id="copy-status" role="status"></small></div>'+btn('ハンドを削除','delete-hand','danger-text',h.id));
  sheetState.detailId = h.id;
}
async function copyHand(h) {
  if (!h) return;
  const text = handText(h);
  const status = $('#copy-status');
  try {
    await navigator.clipboard.writeText(text);
    if (status) status.textContent = 'コピー済み';
  } catch {
    $('#overlay-title').textContent = 'テキストをコピー';
    $('#close-overlay').setAttribute('aria-label','テキストのコピーを閉じる');
    $('#overlay-body').innerHTML = '<label class="field">全文を選択してコピーしてください<textarea rows="12" readonly></textarea></label>'+btn('閉じる','overlay-close');
    $('textarea',$('#overlay-body')).value = text;
    overlay.showModal(); $('textarea',$('#overlay-body')).select();
  }
}
const details = (title,body) => '<details><summary>'+esc(title)+'</summary><div class="detail-body">'+body+'</div></details>';
function handForm(h = null) {
  const id = h?.id || uid();
  const fromEmptyHistory = !h && page === 'history' && tab === 'hands' && !db.hands.length;
  const saved = () => handSaved(id,fromEmptyHistory);
  const sessionValue = h ? h.sessionId : page === 'session' ? sessionId : current()?.id;
  const appendAt = !h && page === 'session' ? session(sessionValue)?.cashout?.at : null;
  const sessionOptions = [['','セッションなし'],...db.sessions.slice().sort((a,b) => order(b,a,'startedAt')).map(s => [s.id,showAt(s.startedAt)+(isPrivate() ? '' : ' '+s.venueName)])];
  const position = '<p class="hint">8席の目安（プリフロップの行動順）<br>'+positions.join(' → ')+'</p><div class="seats">'+positions.map(p =>
    '<button type="button" data-act="position" data-value="'+p+'" aria-pressed="'+(p === h?.position)+'">'+p+'</button>').join('')+'</div>';
  const slotMap = {hole:[null,null],flop:[null,null,null],turn:[h?.board.turn || null],river:[h?.board.river || null]};
  (h?.holeCards || []).forEach((c,i) => slotMap.hole[i]=c);
  (h?.board.flop || []).forEach((c,i) => slotMap.flop[i]=c);
  openSheet(h ? 'ハンドを編集' : 'ハンドを残す',area('一言メモ','note',h?.note,'例：リバーでコール')+
    (h ? '' : '<p class="hint hand-session"></p>'+btn('手札・ボード','start-hole','card-entry','','cards'))+
    details('手札・ボード','<div id="slots"></div>')+details('席・開始スタック',position+
      amt('自分の開始スタック','stack',h?.stackKrw == null ? null : displayAmount(h.stackKrw,'k'),0,'k')+'<div id="stack-hint"></div>')+
    details('各ストリートのメモ',Object.entries(streets).map(([k,label]) => area(label,k,h?.actions[k])).join(''))+
    details('結果・タグ',amt('このハンド単体の差額','result',h?.resultKrw,-Infinity)+'<div class="tag-grid">'+tags.map(t =>
    '<label class="check"><input type="checkbox" name="tag" value="'+t+'" '+(h?.tags.includes(t) ? 'checked' : '')+'>'+t+'</label>').join('')+'</div>')+
    '<label class="check"><input type="checkbox" name="review" '+(h?.reviewLater ? 'checked' : '')+'>後で見返す</label>'+
    details('日時・所属セッション',timeField('プレイ日時',h?.playedAt || appendAt)+'<label class="field">所属セッション<select name="sessionId">'+options(sessionOptions,sessionValue || '')+'</select></label>')+
    submit('保存'),() => modify(applyHand,saved),h ? '' : 'note');
  sheetState.slots = slotMap;
  sheetState.initialValues = formValues();
  function applyHand(next) {
    const item = {...h,...readHand()};
    if (item.sessionId && item.sessionId !== h?.sessionId) item.timelineOrder = nextTimelineOrder(next.sessions.find(s => s.id === item.sessionId),next.hands);
    if (h) next.hands[next.hands.findIndex(x => x.id === h.id)] = item;
    else next.hands.push(item);
  }
  sheetState.draft = () => { const next = copy(sheetState.original); applyHand(next); return validate(next); };
  if (!h) Object.assign(sheetState,{newHand:readHand,handSaved:saved});
  function readHand() {
    let result = getAmt('result',-Infinity,false);
    if (result !== null && $('.sign',sheet).dataset.negative === 'true') result = -Math.abs(result);
    const cards = sheetState.slots;
    const playedAt = keepTime(h?.playedAt, val('at'));
    return {id,sessionId:val('sessionId') || null,playedAt,position:$('[data-act="position"][aria-pressed="true"]',sheet)?.dataset.value || null,
      holeCards:cards.hole.filter(Boolean),board:{flop:cards.flop.filter(Boolean),turn:cards.turn[0],river:cards.river[0]},stackKrw:getAmt('stack',0,false),
      actions:Object.fromEntries(Object.keys(streets).map(k => [k,val(k).trim()])),resultKrw:result,
      tags:$$('[name="tag"]:checked',sheet).map(input => input.value),reviewLater:editor().elements.review.checked,note:val('note').trim()};
  }
  function update() {
    const target = session(val('sessionId'));
    if (!h) {
      const membership = $('.hand-session',sheet);
      const date = target ? showAt(target.startedAt) : val('at').slice(0,16).replace('T',' ');
      membership.textContent = isPrivate() ? date : (target ? target.venueName+' ・ '+date+' 開始' : 'セッションなし ・ '+date);
      membership.title = membership.textContent;
    }
    const streetSummary = editor().elements.preflop.closest('details').querySelector('summary');
    const filledStreets = Object.entries(streets).filter(([k]) => val(k).trim()).map(([,label]) => label);
    streetSummary.textContent = '各ストリートのメモ'+(filledStreets.length ? ' ・ '+filledStreets.join('・') : '');
    if (appendAt) {
      $('#sheet-title').textContent = target ? 'この卓に追記・'+dayOf(target).replaceAll('-','/')+'開始分' : 'ハンドを残す・セッションなし';
      $('#close-sheet').setAttribute('aria-label','ハンドの追記を閉じる');
    }
    const save = $('button[type="submit"]',sheet);
    save.textContent = '保存';
    try {
      const item = readHand();
      save.disabled = !(handContent(item) || sheetState.compositionText);
      if (save.disabled) save.textContent = 'メモか札を入力';
      else if (!sheetState.compositionText && !handDetails({...item,reviewLater:false})) {
        const hasBoard = !!item.board.flop.length;
        if (item.reviewLater && !item.holeCards.length && !hasBoard) save.textContent = '見返す印を保存';
        else if (!item.reviewLater) save.textContent = hasBoard ? (item.holeCards.length ? '手札・ボードを保存' : 'ボードを保存') : '手札を保存';
      }
    } catch (error) { save.disabled = !error.fieldName && !(error.amountInput && pendingDecimal(error.amountInput)); }
    let stack;
    try {
      const at = timeOf(stamp(val('at')));
      stack = latestStack(session(val('sessionId')),at);
    } catch { /* Incomplete date input has no applicable prior stack. */ }
    $('#stack-hint').innerHTML = stack ? '<p>'+showAt(stack.at)+' 時点'+(isPrivate() ? '' : ' '+money(stack.amountKrw))+'</p>'+btn('この値を使う','use-stack','',stack.amountKrw) : '';
  }
  sheetState.onInput = update; drawSlots(); previewAmounts(); update();
  if (!h) {
    editor().classList.add('new-hand-form');
    $('#slots').closest('details').hidden = true;
  }
}
async function mergeNewHand(button) {
  if (!sheetState?.newHand) return;
  try {
    const item = sheetState.newHand();
    sheetState.merging = true;
    requireValue(handContent(item),'メモか札を入力してください。','note');
    const base = localStorage.getItem(KEY);
    const latest = base === null ? fresh() : validate(JSON.parse(base));
    if (!latest.hands.some(h => h.id === item.id)) {
      if (item.sessionId && !latest.sessions.some(s => s.id === item.sessionId)) {
        const choice = editor().elements.mergeSession;
        if (!choice || choice.selectedIndex < 1 || choice.value && !latest.sessions.some(s => s.id === choice.value)) {
          showConflict();
          const choices = [['','セッションなし'],...latest.sessions.map(s => [s.id,
            showAt(s.startedAt)+(isPrivate() || latest.settings.privacyMode ? '' : ' '+s.venueName)])];
          $('#form-error .actions').insertAdjacentHTML('beforebegin','<label class="field">元の卓が削除されました。所属を選び直してください<select name="mergeSession"><option selected disabled>選んでください</option>'+options(choices,null)+'</select></label>');
          editor().elements.mergeSession.focus();
          return;
        }
        item.sessionId = choice.value || null;
      }
      if (item.sessionId) item.timelineOrder = nextTimelineOrder(latest.sessions.find(s => s.id === item.sessionId),latest.hands);
      latest.hands.push(item);
    }
    await persist(latest,sheetState.handSaved,false,button,base);
  } catch (error) { showInputError(error,true); }
}
function handSaved(id,fromEmptyHistory) {
  clearNotice();
  if (fromEmptyHistory && !hand(id)?.reviewLater) reviewOnly = false;
  render();
  const button = $('#quick [data-act="new-hand"]');
  const row = $('#main [data-act="view-hand"][data-value="'+CSS.escape(id)+'"]');
  if (row) {
    markSaved(row);
    if (fromEmptyHistory) {
      row.focus({preventScroll:true});
      row.scrollIntoView({block:'nearest'});
    }
  }
  if (button || !row) {
    const feedback = document.createElement('small');
    feedback.className = 'saved-label';
    feedback.setAttribute('role','status');
    $('#quick').prepend(feedback);
    feedback.textContent = '✓ 保存済み';
    setTimeout(() => feedback.remove(),1500);
  }
}
function drawSlots() {
  const slots = sheetState.slots;
  $('#slots').innerHTML = Object.entries(groupNames).map(([g,title]) => {
    const reason = g === 'turn' && slots.flop.includes(null) ? 'フロップ3枚の後' :
      g === 'river' && !slots.turn[0] ? 'ターンの後' : '';
    const count = g === 'hole' ? ' '+slots.hole.filter(Boolean).length+'/2' : '';
    return '<div class="slot-group group-'+g+'"><b>'+title+count+'</b>'+slots[g].map((c,i) =>
      '<button type="button" class="slot '+(c ? 'suit-'+c[1] : '')+'" data-act="pick" data-value="'+g+':'+i+
      '" aria-label="'+title+' '+(i+1)+'枚目 '+(c ? cardName(c) : '未入力')+'"'+(reason ? ' disabled aria-describedby="locked-'+g+'"' : '')+'>'+
      (c ? cardText(c) : '＋')+'</button>').join('')+(reason ? '<small id="locked-'+g+'">'+reason+'</small>' : '')+
      (g === 'hole' && sheetState.holeUndo ? btn('1つ戻す','undo-hole','undo-hole') : '')+'</div>';
  }).join('');
}
function beginPick(group,index) {
  const slots = sheetState.slots;
  if (sheetState.holeUndo) {
    sheetState.holeUndo = null;
    drawSlots();
  }
  const cardFields = $('#slots').closest('details');
  if (cardFields.hidden) {
    $('[data-act="start-hole"]',sheet).hidden = true;
    cardFields.hidden = false;
    cardFields.open = true;
  }
  sheetState.picker = {group,index,suit:slots[group][index]?.[1] || 's',undo:[]};
  overlay.classList.add('conceal-parent');
  renderPicker(-1,!!slots[group][index]);
  if (!overlay.open) overlay.showModal();
}
function renderPicker(confirmed = -1, highlightSuit = false) {
  const p = sheetState.picker, slots = sheetState.slots;
  const used = new Map();
  for (const [g,cards] of Object.entries(slots)) cards.forEach((c,i) => {
    if (c && !(g === p.group && i === p.index)) used.set(c,g);
  });
  const title = $('#overlay-title');
  $('#close-overlay').setAttribute('aria-label','カード選択を閉じる');
  title.textContent = groupNames[p.group]+' '+(p.index+1)+'/'+slots[p.group].length;
  title.insertAdjacentHTML('beforeend','<span class="picker-hand" aria-label="'+groupNames[p.group]+'">'+slots[p.group].map((c,i) =>
    '<button type="button" class="picker-slot '+(c ? 'suit-'+c[1] : '')+(i === confirmed ? ' just-picked' : '')+'" data-act="picker-slot" data-value="'+i+
    '" aria-label="'+groupNames[p.group]+' '+(i+1)+'枚目 '+(c ? cardName(c) : '未入力')+'"'+(i === p.index ? ' aria-current="true"' : '')+'>'+
    (c ? cardText(c) : (i+1)+'枚目')+'</button>').join('')+'</span>');
  $('#overlay-body').innerHTML = '<div class="suits">'+Object.entries(suits).map(([s,v]) =>
    '<button type="button" data-act="suit" data-value="'+s+'" class="suit-'+s+(s === p.suit && highlightSuit ? ' just-switched' : '')+'" aria-label="'+suitNames[s]+'" aria-pressed="'+(s === p.suit)+'">'+v+'</button>').join('')+
    '</div><div class="ranks">'+[...ranks].map(r => {
      const card = r+p.suit, taken = used.get(card);
      return '<button type="button" data-act="rank" data-value="'+r+'" class="suit-'+p.suit+'" aria-label="'+cardName(card)+(taken ? '、'+groupNames[taken]+'で使用中' : '')+'"'+
        (taken ? ' disabled' : '')+'>'+(r === 'T' ? '10' : r)+'<small>'+suits[p.suit]+'</small>'+(taken ? '<span class="used-at">'+(taken === 'hole' ? '手札' : '場')+'</span>' : '')+'</button>';
    }).join('')+'<button type="button" data-act="undo-card" '+(p.undo.length ? '' : 'disabled')+'>1つ戻す</button></div><div class="actions">'+
    (slots[p.group][p.index] ? btn(cardText(slots[p.group][p.index])+'を外す','remove-card') : '')+
    (p.group === 'hole' && !slots[p.group][p.index] ? btn('ボードから入力','pick',slots.hole.some(Boolean) ? 'picker-spacer' : '','flop:0') : '')+'</div>';
}
function closePicker() {
  const p = sheetState?.picker;
  overlay.close();
  overlay.classList.remove('conceal-parent');
  if (!p) return;
  delete sheetState.picker;
  const entry = $('[data-act="start-hole"]',sheet);
  if (entry && !Object.values(sheetState.slots).some(cards => cards.some(Boolean))) {
    const fields = $('#slots').closest('details');
    fields.open = false; fields.hidden = true; entry.hidden = false;
    entry.focus({preventScroll:true});
    entry.scrollIntoView({block:'nearest'});
    return;
  }
  const slot = $('[data-value="'+p.group+':'+p.index+'"]',sheet);
  slot.focus({preventScroll:true});
  slot.closest('.slot-group').scrollIntoView({block:'nearest'});
}
function changeCard(action,rank) {
  const p = sheetState.picker, slots = sheetState.slots;
  const group = slots[p.group];
  function finish(close,confirmed = -1,moved = false) {
    drawSlots(); sheetState.onInput();
    if (close) {
      closePicker();
      if (p.group === 'hole') {
        const cards = $('#slots .slot-group');
        cards.classList.add('just-completed');
        setTimeout(() => cards.classList.remove('just-completed'),550);
      }
    } else renderPicker(confirmed,moved);
  }
  if (action === 'undo-card') {
    const prev = p.undo.pop();
    if (prev) {
      const moved = prev.index !== p.index;
      sheetState.slots = prev.slots;
      Object.assign(p,{group:prev.group,index:prev.index,suit:prev.suit});
      finish(false,-1,moved);
    }
    return;
  }
  function remember() { p.undo.push({slots:copy(slots),group:p.group,index:p.index,suit:p.suit}); }
  if (action === 'rank') {
    const confirmed = p.index;
    if (group[p.index] === rank+p.suit) {
      closePicker();
      const row = $('.group-'+p.group,sheet);
      row.insertAdjacentHTML('beforeend','<small role="status">変更なし</small>');
      const status = row.lastElementChild;
      setTimeout(() => status.remove(),1200);
      return;
    }
    const completesHole = p.group === 'hole' && !group[p.index] && group.filter(Boolean).length === 1;
    const previous = group[p.index];
    remember(); group[p.index] = rank+p.suit;
    const next = group.findIndex((c,i) => !c && i > p.index);
    const empty = next < 0 ? group.indexOf(null) : next;
    if (empty !== -1) p.index = empty;
    else if (p.group === 'hole') sheetState.holeUndo = {index:confirmed,card:previous};
    finish(empty === -1,confirmed,empty !== -1);
    if (completesHole && db.settings.handHaptics === true) navigator.vibrate?.(15);
  } else {
    const later = (p.group === 'flop' ? ['turn','river'] : p.group === 'turn' ? ['river'] : []).filter(g => slots[g][0]);
    const remove = () => {
      if (p.group === 'hole') sheetState.holeUndo = null;
      remember(); group[p.index] = null;
      later.forEach(g => slots[g][0] = null);
      finish(false);
    };
    if (!later.length) remove();
    else {
      $('#overlay-title').textContent = 'カードを外しますか';
      $('#close-overlay').setAttribute('aria-label','カード削除の確認を閉じる');
      $('#overlay-body').innerHTML = '<p>'+groupNames[p.group]+(p.group === 'flop' ? '1枚' : '')+'を外すと、'+later.map(g => groupNames[g]).join('・')+
        'も外れます。</p><div class="actions">'+btn('戻る','picker-back')+btn('外す','confirm-remove','primary')+'</div>';
      overlayCallback = remove;
    }
  }
}
function download(raw,name) {
  const url = URL.createObjectURL(new Blob([raw],{type:'application/json;charset=utf-8'}));
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url),30000);
}
async function exportData(draft = false, confirmed = false, openLatest = false) {
  if (isPrivate() && !confirmed) {
    ask('JSONを書き出しますか','<p>伏せた金額・ハンドも含む全期間のファイルを書き出します。</p>','書き出す',() => exportData(draft,true,openLatest));
    return;
  }
  let raw;
  if (draft) {
    try {
      const failed = sheetState.failedWrite;
      const useAttempt = failed && (failed.source === 'action' || !sheetState.draft || failed.values === formValues());
      const data = useAttempt ? failed.next : sheetState.draft?.();
      requireValue(data, '書き出せる入力がありません。');
      raw = JSON.stringify(validate(data), null, 2);
    } catch (e) {
      showInputError(e,true);
      return;
    }
  } else {
    raw = storageProblem && snapshot !== null ? snapshot : JSON.stringify(db,null,2);
  }
  const name = 'poker-log-'+localAt(Date.now()).replace(/[-:]/g,'').replace('T','-')+'.json';
  if (!openLatest && typeof File === 'function' && navigator.canShare) {
    const file = new File([raw],name,{type:'application/json'});
    if (navigator.canShare({files:[file]})) {
      try { await navigator.share({files:[file]}); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
  }
  download(raw,name);
  if (openLatest) {
    closeSheet(); readStorage(); render(); toast('入力をJSONに退避し、最新の記録を開きました');
  }
}
async function importFile(input) {
  const file = input.files[0]; input.value = '';
  if (!file) return;
  try {
    const next = validate(JSON.parse((await file.text()).replace(/^\uFEFF/,'')));
    const counts = [['sessions','セッション'],['hands','ハンド']].map(([key,label]) => '<tr><th scope="row">'+label+'</th><td>'+
      (corruptData ? '不明' : db[key].length+'件')+'</td><td>'+next[key].length+'件</td></tr>').join('');
    openSheet('バックアップを復元','<p>現在の記録と設定をすべて置き換えます。</p><div class="panel"><table class="restore-counts"><caption>'+esc(file.name)+
      '</caption><thead><tr><td></td><th scope="col">現在</th><th scope="col">復元後</th></tr></thead><tbody>'+counts+'</tbody></table></div>'+btn('現在分を書き出す','export','text')+
      '<div class="actions">'+btn('戻る','close')+'<button class="danger" type="submit">全記録を置き換える</button></div>',
      () => {
        if (isPrivate()) next.settings.privacyMode = true;
        return persist(next,() => refresh('バックアップを復元しました'),true);
      });
    sheetState.draft = () => next;
  } catch (e) {
    const message = e instanceof SyntaxError || e instanceof DOMException ? 'このファイルはバックアップとして読めません' : e.message;
    openSheet('読み込めませんでした','<p>'+esc(message)+'</p><div class="actions">'+btn('別のファイルを選ぶ','import','primary')+btn('戻る','close')+'</div>');
  }
}
function deleteRecord(kind,id) {
  const s = kind === 'session' ? session(id) : null, h = s ? null : hand(id);
  const summary = s ? (isPrivate() ? '' : s.venueName+' ／ ')+showAt(s.startedAt)+' ／ 収支記録 '+(s.entries.length+(s.cashout ? 1 : 0))+'件' : showAt(h.playedAt)+(isPrivate() ? '' : ' ／ '+(h.note || '一言メモなし'));
  const body = '<p class="preserve">'+esc(summary)+'</p>';
  function remove() {
    persist.source = 'action';
    const ret = modify(next => {
      if (s) {
        next.sessions = next.sessions.filter(x => x.id !== id);
        next.hands.filter(x => x.sessionId === id).forEach(x => x.sessionId = null);
      } else next.hands = next.hands.filter(x => x.id !== id);
    },() => { if (s) page = 'history'; refresh('削除しました'); });
    return Promise.resolve(ret).finally(() => { persist.source = 'form'; });
  }
  if (s) ask('セッションを削除しますか',body+'<p>所属ハンドは「セッションなし」に移して保持します。</p>','削除する',remove,'訂正に戻る',true,true);
  else ask('ハンドを削除しますか',body,'削除する',remove,'戻る',true,true);
}
function inputChanged(event) {
  if (!sheetState) return;
  const input = event?.target;
  const error = input?.closest('.field,.amount')?.querySelector('.field-error');
  if (error) {
    const described = input.getAttribute('aria-describedby')?.split(' ').filter(id => id !== error.id).join(' ');
    if (described) input.setAttribute('aria-describedby',described);
    else input.removeAttribute('aria-describedby');
    input.removeAttribute('aria-invalid'); error.remove();
  }
  if (event?.type === 'input' && input.name === 'value') {
    $('[data-act="previous-rebuy"]',sheet)?.setAttribute('aria-pressed','false');
    if (sheetState.maskedRebuy) {
      delete sheetState.maskedRebuy;
      setAmountUnit(input,input.closest('.amount').dataset.unit);
    }
  }
  if (input?.closest('.amount')?.dataset.unit && /k$/i.test(input.value.normalize('NFKC').trim())) setAmountUnit(input,'k');
  previewAmounts(); sheetState.onInput?.();
}
let coverFocus;
function coverScreen() {
  if (curtain.open) return;
  $('[data-act="uncover"]',curtain).textContent = sheetState?.onSave || sheetState?.picker ? '入力に戻る' : '画面に戻る';
  const input = document.activeElement;
  const scroller = input?.closest('.sheet-fields, #overlay-body');
  coverFocus = {input, start:input?.selectionStart, end:input?.selectionEnd, direction:input?.selectionDirection,
    scroller, scrollTop:scroller?.scrollTop};
  curtain.showModal();
}
document.addEventListener('visibilitychange',() => {
  if (document.hidden && isPrivate()) coverScreen();
});
window.addEventListener('pagehide',() => { if (isPrivate()) coverScreen(); });
let heldPointer = null, heldDialog = null;
function releaseBar() {
  if (heldDialog) {
    heldDialog.style.removeProperty('--held-top');
    heldDialog.style.removeProperty('--held-height');
    heldDialog.classList.remove('holding-action');
    heldDialog = null;
  }
  heldPointer = null;
  fitDialogs();
}
document.addEventListener('pointerdown',event => {
  document.body.classList.add('pointer-input');
  if (event.target.closest('#close-sheet') && document.activeElement?.matches('#editor [name]')) event.preventDefault();
  if (event.target.closest('.submit-bar button, [data-act="cover"]')) {
    // Keep the keyboard and its action row in place through the click.
    event.preventDefault();
    if (!event.isPrimary) return;
    heldPointer = event.pointerId;
    heldDialog = event.target.closest('dialog');
    // The footer counteracts the entry motion so its hit area is already at rest.
    heldDialog.getAnimations({subtree:true}).filter(animation =>
      animation.animationName === 'sheet-enter' || animation.animationName === 'footer-enter').forEach(animation => animation.finish());
    const rect = heldDialog.getBoundingClientRect();
    heldDialog.style.setProperty('--held-top',rect.top+'px');
    heldDialog.style.setProperty('--held-height',rect.height+'px');
    heldDialog.classList.add('holding-action');
  }
},true);
window.addEventListener('pointerup',event => {
  if (heldPointer === event.pointerId) requestAnimationFrame(() => {
    if (heldPointer === event.pointerId) releaseBar();
  });
},true);
window.addEventListener('pointercancel',releaseBar,true);
window.addEventListener('click',() => { if (heldPointer !== null) releaseBar(); });
document.addEventListener('keydown',() => {
  document.body.classList.remove('pointer-input');
  $('#main h1.navigation-focus')?.classList.remove('navigation-focus');
},true);
curtain.addEventListener('cancel',event => event.preventDefault());
document.addEventListener('click',event => {
  const button = event.target.closest('button[data-act]');
  if (!button || button.disabled) return;
  const {act,value} = button.dataset;
  if (act === 'cover') {
    coverScreen();
    return;
  }
  if (act === 'uncover') {
    curtain.close();
    const gate = $('[data-act="reveal-editor"]',sheet);
    if (gate) { gate.focus({preventScroll:true}); return; }
    const {input,start,end,direction,scroller,scrollTop} = coverFocus;
    if (input?.isConnected) {
      input.focus({preventScroll:true});
      if (start != null) input.setSelectionRange(start,end,direction);
      if (scroller?.isConnected) scroller.scrollTop = scrollTop;
    }
    return;
  }
  if (pendingSave) return;
  switch (act) {
    case 'nav': navigate(value); break;
    case 'privacy': {
      const enable = !isPrivate();
      // Keep the current screen covered even if the write fails or another tab updates it.
      if (enable) { setTabPrivate(true); render(); }
      modify(next => { next.settings.privacyMode = enable; },() => {
        setTabPrivate(enable);
        render(); $('#privacy').focus({preventScroll:true});
      });
      break;
    }
    case 'reveal-editor':
      editor().classList.remove('private-guard');
      button.remove();
      if (coverFocus?.input?.isConnected && sheet.contains(coverFocus.input)) coverFocus.input.focus({preventScroll:true});
      else $('#close-sheet').focus({preventScroll:true});
      break;
    case 'home':
      if (sessionOrigin) {
        tab = sessionOrigin.tab;
        navigate('history');
        $(`[data-act="view-session"][data-value="${CSS.escape(sessionId)}"]`)?.focus({preventScroll:true});
        window.scrollTo(0,sessionOrigin.scrollY);
      } else navigate('home');
      break;
    case 'start': editSession(); break;
    case 'view-session': viewSession(value); break;
    case 'edit-session': editSession(session(sessionId)); break;
    case 'new-entry': entryForm(session(sessionId),value); break;
    case 'edit-entry': {
      const s = session(sessionId), e = s.entries.find(item => item.id === value);
      entryForm(s,e.kind,e); break;
    }
    case 'reveal-entry': sheetState?.revealEntry?.(); break;
    case 'cashout': entryForm(session(sessionId),'cashout'); break;
    case 'new-hand': handForm(); break;
    case 'view-hand': detailHand(hand(value)); break;
    case 'reveal-hand': if (sheetState?.detailId === value) detailHand(hand(value),true); break;
    case 'copy-hand': copyHand(hand(value)); break;
    case 'edit-hand': handForm(hand(value)); break;
    case 'delete-session': deleteRecord('session',sessionId); break;
    case 'delete-hand': deleteRecord('hand',value); break;
    case 'tab': clearNotice(); tab = value; render(); break;
    case 'all-hands': reviewOnly = false; render(); $('#review-only').focus(); break;
    case 'period': settingsForm('period'); break;
    case 'settings': settingsForm(value || 'limits'); break;
    case 'hand-haptics':
      modify(next => { next.settings.handHaptics = next.settings.handHaptics !== true; },() => {
        render();
        $('[data-act="hand-haptics"]').focus({preventScroll:true});
      });
      break;
    case 'minimum': minimumForm(value); break;
    case 'reveal-min':
      if (sheetState.base === snapshot) minimumForm(value,true);
      else formError('別の画面で更新されました。最新の記録を開き直してください。');
      break;
    case 'remove-min': ask('目安を削除しますか','<p>'+(isPrivate() ? '選んだ目安1件を削除' : esc(db.settings.minimumBuyIns[value].venueName))+'</p>','削除する',() => {
      persist.source = 'action';
      Promise.resolve(modify(next => next.settings.minimumBuyIns.splice(Number(value),1),() => refresh('目安を削除しました')))
        .finally(() => { persist.source = 'form'; });
    },'戻る',true,true); break;
    case 'export': exportData(); break;
    case 'export-draft': exportData(true); break;
    case 'recover-latest': exportData(true,false,true); break;
    case 'merge-hand': mergeNewHand(button); break;
    case 'retry-save': {
      const failed = sheetState?.failedWrite;
      if (!failed || editor().dataset.recovery !== 'retry') break;
      if (sheetState.merging) { mergeNewHand(button); break; }
      delete editor().dataset.recovery;
      if (sheetState.draft && failed.source !== 'action' && failed.values !== formValues()) {
        editor().requestSubmit();
      } else {
        persist.source = failed.source;
        persist(failed.next,failed.done,failed.restoring,button).finally(() => { persist.source = 'form'; });
      }
      break;
    }
    case 'import': $('#json-file').click(); break;
    case 'close': requestClose(); break;
    case 'overlay-close':
      cancelOverlay();
      if (value === 'value') editor()?.elements.value?.focus();
      break;
    case 'accept': {
      overlayCallback?.();
      if (!pendingSave && overlay.open) overlay.close();
      break;
    }
    case 'previous-rebuy': sheetState.selectRebuy(); break;
    case 'zero-cashout':
      try { sheetState.zeroCashout(); } catch (error) { showInputError(error); }
      break;
    case 'won': case 'k': {
      const input = editor().elements.namedItem(value), str = input.value.normalize('NFKC').trim();
      if (input.closest('.amount').dataset.unit) {
        let n;
        try { n = inputAmount(input,0); }
        catch { previewAmounts(input); selectAmountError(input); break; }
        setAmountUnit(input,act);
        input.value = n === null ? '' : displayAmount(n,act);
        if (value === 'value' && sheetState.maskedRebuy) input.placeholder = sheetState.maskedRebuy;
      } else if (str) input.value = /k$/i.test(str) ? str.slice(0,-1) : str+'k';
      inputChanged(); break;
    }
    case 'sign': {
      const input = editor().elements.namedItem(value);
      button.dataset.negative = String(button.dataset.negative !== 'true');
      input.value = input.value.replace(/^\s*[+＋\-−－]/,'');
      inputChanged(); break;
    }
    case 'position': {
      const selected = button.getAttribute('aria-pressed') === 'true';
      $$('[data-act="position"]',sheet).forEach(b => b.setAttribute('aria-pressed','false'));
      button.setAttribute('aria-pressed',String(!selected)); inputChanged(); break;
    }
    case 'use-stack': {
      const input = editor().elements.stack;
      input.value = displayAmount(Number(value),input.closest('.amount').dataset.unit);
      inputChanged(); break;
    }
    case 'start-hole': beginPick('hole',0); break;
    case 'pick': { const [g,i] = value.split(':'); beginPick(g,Number(i)); break; }
    case 'picker-slot': {
      const picker = sheetState.picker, index = Number(value);
      const moved = index !== picker.index;
      Object.assign(picker,{index,suit:sheetState.slots[picker.group][index]?.[1] || picker.suit});
      renderPicker(-1,moved); $('.picker-slot[aria-current]',overlay).focus(); break;
    }
    case 'suit':
      sheetState.picker.suit = value; renderPicker();
      $('[data-act="suit"][aria-pressed="true"]',overlay).focus({preventScroll:true}); break;
    case 'undo-hole': {
      const {index,card} = sheetState.holeUndo;
      sheetState.slots.hole[index] = card;
      sheetState.holeUndo = null;
      drawSlots(); sheetState.onInput();
      $('[data-value="hole:'+index+'"]',sheet).focus({preventScroll:true});
      break;
    }
    case 'rank': case 'undo-card': case 'remove-card': changeCard(act,value); break;
    case 'picker-back': cancelOverlay(); break;
    case 'confirm-remove': overlayCallback(); break;
  }
});
sheet.addEventListener('input', inputChanged);
sheet.addEventListener('change', inputChanged);
sheet.addEventListener('focusout',event => {
  if (sheetState && event.target.matches('#editor [name]')) sheetState.lastEdit = editLocation(event.target);
});
sheet.addEventListener('compositionstart',event => {
  if (event.target.matches('textarea, input[type="text"], .amount input')) sheetState.composingInput = event.target;
});
sheet.addEventListener('compositionupdate',event => {
  if (sheetState?.composingInput !== event.target) return;
  sheetState.compositionText = event.data?.trim();
  sheetState.onInput?.();
});
sheet.addEventListener('compositionend',event => {
  if (sheetState?.composingInput !== event.target) return;
  sheetState.composingInput = null;
  sheetState.compositionText = '';
  sheetState.onInput?.();
});
sheet.addEventListener('submit', async e => {
  e.preventDefault(); if (pendingSave) return;
  const state = sheetState;
  if (!state || state.submitting || editor().dataset.recovery) return;
  state.submitting = true;
  try {
    if (state.composingInput) {
      // Blurring commits the native IME. Read after its final input event.
      const input = state.composingInput;
      await new Promise(resolve => {
        // Some keyboards commit on blur without dispatching compositionend.
        const finish = () => {
          clearTimeout(fallback);
          input.removeEventListener('compositionend',finish);
          requestAnimationFrame(resolve);
        };
        const fallback = setTimeout(finish,250);
        input.addEventListener('compositionend',finish,{once:true});
        input.blur();
      });
    }
    if (sheetState === state && !editor().classList.contains('private-guard')) await state.onSave?.();
  } catch (error) {
    showInputError(error);
  } finally { state.submitting = false; }
});
document.addEventListener('change',e => {
  if (e.target.id === 'json-file') importFile(e.target);
  if (e.target.id === 'review-only') { reviewOnly = e.target.checked; render(); $('#review-only').focus(); }
});
sheet.addEventListener('cancel',e => { e.preventDefault(); requestClose(); });
$('#close-sheet').onclick = requestClose;
$('#close-overlay').onclick = cancelOverlay;
overlay.addEventListener('cancel',event => {
  event.preventDefault();
  cancelOverlay();
});
window.addEventListener('storage',e => {
  if (e.key !== KEY && e.key !== null) return;
  const wasPrivate = isPrivate();
  // Use the notification as well as the latest snapshot: off can follow on
  // before this background tab gets to handle the first event.
  let privacyEnabled = false;
  try {
    privacyEnabled = JSON.parse(e.newValue)?.settings?.privacyMode === true &&
      JSON.parse(e.oldValue)?.settings?.privacyMode !== true;
  } catch { /* readStorage handles an unreadable snapshot. */ }
  if (privacyEnabled) setTabPrivate(true);
  readStorage();
  if ((privacyEnabled || !wasPrivate && isPrivate()) && sheet.open && !sheetState.detailId) {
    coverScreen();
    if (overlay.open) closePicker();
    sheetState.onPrivate?.();
    if (!editor().classList.contains('private-guard')) {
      editor().classList.add('private-guard');
      editor().insertAdjacentHTML('afterbegin',btn('表示して編集','reveal-editor','primary'));
    }
  }
  render();
  if (sheet.open && $('.hand-session',sheet)) sheetState.onInput?.();
  if (isPrivate() && sheetState?.detailId) {
    if (overlay.open) overlay.close();
    const saved = hand(sheetState.detailId);
    if (saved) $('.sheet-fields',sheet).innerHTML = btn('このハンドを表示','reveal-hand','primary',saved.id)+'<div id="form-error" role="alert"></div>';
    else closeSheet();
  }
  if (sheet.open && sheetState.base !== snapshot) {
    // A privacy toggle alone need not prevent saving the preserved draft.
    const original = sheetState.original;
    const withoutPrivacy = data => ({...data,settings:{...data.settings,privacyMode:false}});
    if (original.settings.privacyMode !== db.settings.privacyMode && !pendingSave &&
        !corruptData && !sheetState.failedWrite && !editor().dataset.recovery &&
        JSON.stringify(withoutPrivacy(original)) === JSON.stringify(withoutPrivacy(db))) {
      sheetState.original = db;
      sheetState.base = snapshot;
      return;
    }
    if (sheetState.draft || sheetState.failedWrite) {
      if (overlay.open) closePicker();
      showConflict();
    } else formError('別の画面で更新されました。最新の記録を開き直してください。');
  }
});
window.addEventListener('resize',drawGraph);
// iOS moves and resizes the visual viewport independently while the keyboard is open.
function fitDialogs() {
  const viewport = window.visualViewport;
  if (!viewport || heldPointer !== null) return;
  const style = document.documentElement.style;
  const inset = Math.max(0,document.documentElement.clientHeight-viewport.height-viewport.offsetTop);
  style.setProperty('--visible-height',viewport.height+'px');
  style.setProperty('--keyboard-inset',inset+'px');
  const keyboardOpen = inset > 0 && viewport.scale === 1;
  document.documentElement.classList.toggle('keyboard-open',keyboardOpen);
  if (keyboardOpen && document.activeElement?.name === 'note') {
    const entry = $('.new-hand-form [data-act="start-hole"]:not([hidden])',sheet);
    if (entry) {
      const fields = entry.closest('.sheet-fields');
      const clipped = entry.getBoundingClientRect().bottom - fields.getBoundingClientRect().bottom;
      if (clipped > 0) fields.scrollTop += clipped;
    }
  }
}
window.visualViewport?.addEventListener('resize',fitDialogs);
window.visualViewport?.addEventListener('scroll',fitDialogs);
fitDialogs();
function offline(status,detail) {
  offlineStatus = status; offlineDetail = detail;
  const target = $('#offline-status');
  if (target) { target.textContent = status; $('#offline-detail').textContent = detail; }
}
async function prepareOffline() {
  if (window.POKER_LOG_STANDALONE) {
    offline('単一ファイル版','端末に保存したHTMLを開いて使えます。記録はJSONに書き出せます。');
    return;
  }
  if (!['http:','https:'].includes(location.protocol) || !navigator.serviceWorker || !window.isSecureContext) {
    offline('準備失敗','初回準備にはHTTPS（開発時はlocalhost）で開いてください。'); return;
  }
  try {
    const sw = navigator.serviceWorker;
    const controlled = () => sw.controller?.scriptURL === new URL('./sw.js',location.href).href;
    const ready = () => controlled() ? offline('オフライン準備完了','接続を切っても記録できます。') :
      offline('要再読込','ファイルを準備しました。接続中に一度再読み込みしてください。');
    sw.addEventListener('controllerchange',ready);
    const reg = await sw.register('./sw.js');
    if (controlled()) ready();
    function watch(worker) {
      worker?.addEventListener('statechange',() => {
        if (worker.state === 'redundant' && !controlled()) offline('準備失敗','接続中に再読み込みしてください。');
      });
    }
    watch(reg.installing); reg.addEventListener('updatefound',() => watch(reg.installing));
    await sw.ready; ready();
  } catch { offline('準備失敗','接続中に再読み込みしてください。'); }
}

$('#brand-mark').innerHTML = icon('chip');
$('#close-sheet').innerHTML = $('#close-overlay').innerHTML = icon('close');
$('#overlay [data-act="cover"]').insertAdjacentHTML('afterbegin',icon('eyeOff'));
if (typeof ResizeObserver === 'function') {
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--dock-height',$('.dock').offsetHeight+'px');
  }).observe($('.dock'));
}
readStorage(); render(); prepareOffline();
let lastDay = today();
function checkDay() {
  if (today() !== lastDay) { lastDay = today(); render(); }
}
window.addEventListener('focus',checkDay);
setInterval(checkDay,60000);
