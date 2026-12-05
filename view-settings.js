// view-settings.js — 設定／備份／PIN／鎖定畫面
// 匯出：render(container) -> cleanup；renderLockScreen(onUnlock) -> {el, close}
import * as store from './store.js';
import { h, frag, todayStr, isStandalone } from './util.js';
import { toast, openSheet, confirmSheet, btn, haptic } from './ui.js';

function pinPad({ title, onComplete }) {
  let code = '', busy = false;
  const msg = h('p', { class: 'pin-title' }, title);
  const dots = h('div', { class: 'pin-dots', 'aria-hidden': 'true' });
  const drawDots = () => dots.replaceChildren(...[0, 1, 2, 3].map(i => h('span', { class: ['pin-dot', i < code.length && 'is-filled'] })));
  async function press(d) {
    if (busy || code.length >= 4) return;
    code += d; drawDots();
    if (code.length === 4) {
      busy = true;
      let ok = false;
      try { ok = await onComplete(code); } catch { ok = false; }
      busy = false;
      if (!ok) { wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake'); haptic(); }
      code = ''; drawDots();
    }
  }
  function back() { if (!busy) { code = code.slice(0, -1); drawDots(); } }
  const key = d => h('button', { class: 'pin-key', type: 'button', 'data-testid': `pin-key-${d}`, 'aria-label': String(d), onclick: () => press(String(d)) }, String(d));
  const wrap = h('div', { class: 'pin-pad' }, msg, dots,
    h('div', { class: 'pin-keys' }, [1, 2, 3, 4, 5, 6, 7, 8, 9].map(key), h('span', { class: 'pin-key-empty' }), key(0),
      h('button', { class: 'pin-key pin-key-back', type: 'button', 'aria-label': '刪除一碼', onclick: back }, '⌫')));
  wrap.setTitle = t => { msg.textContent = t; };
  wrap.press = press; wrap.back = back;
  drawDots();
  return wrap;
}

export function renderLockScreen(onUnlock) {
  let closed = false;
  const pad = pinPad({ title: '輸入 PIN', onComplete: async c => { const ok = await store.verifyPin(c); if (ok) close(); return ok; } });
  async function forgot() {
    const a = await confirmSheet({ title: '忘記 PIN？', message: '唯一的方式是清除這支手機上的全部資料並重置，無法復原。', confirmText: '繼續', danger: true });
    if (!a) return;
    const b = await confirmSheet({ title: '真的要清除全部資料？', message: '所有朋友、筆記與聚會都會永久刪除。', confirmText: '清除並重置', danger: true, requireText: '刪除' });
    if (!b) return;
    await store.wipeAll();
    location.hash = '#/';
    close();
    toast('已重置', { duration: 2500 });
  }
  const el = h('div', { class: 'lock-screen', 'data-testid': 'lock-screen', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'App 已鎖定' },
    h('div', { class: 'lock-inner' },
      h('div', { class: 'lock-icon', 'aria-hidden': 'true' }, '🔒'),
      h('h1', { class: 'lock-title' }, '好友小筆記'),
      pad,
      h('button', { class: 'btn btn-ghost lock-forgot', type: 'button', onclick: forgot }, '忘記 PIN？')));
  const onKey = ev => {
    if (document.querySelector('.sheet-backdrop')) return;
    if (/^\d$/.test(ev.key)) pad.press(ev.key); else if (ev.key === 'Backspace') pad.back();
  };
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    el.remove();
    document.body.classList.remove('locked');
    try { onUnlock && onUnlock(); } catch (e) { console.error(e); }
  }
  document.addEventListener('keydown', onKey);
  document.body.appendChild(el);
  document.body.classList.add('locked');
  return { el, close };
}

function fmtDate(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

async function doExport() {
  const json = JSON.stringify(store.exportData(), null, 2);
  const name = `好友小筆記-備份-${todayStr()}.json`;
  const blob = new Blob([json], { type: 'application/json' });
  try {
    if (navigator.share && navigator.canShare && typeof File !== 'undefined') {
      const f = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare({ files: [f] })) {
        await navigator.share({ files: [f], title: name });
        store.markExported();
        toast('已匯出備份', { duration: 2500 });
        return;
      }
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name, style: 'display:none' });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
  store.markExported();
  toast('已下載備份', { duration: 2500 });
}

function errorSheet(msg) {
  const s = openSheet({ title: '無法匯入', content: h('div', { class: 'confirm' }, h('p', { class: 'confirm-msg' }, msg),
    btn('知道了', () => s.close(), { variant: 'primary', attrs: { class: 'btn btn-primary btn-block' } })) });
}

async function onImportFile(ev) {
  const f = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  if (f.size > 50 * 1024 * 1024) { errorSheet('檔案太大，不像是備份檔。'); return; }
  let text;
  try { text = await f.text(); } catch { errorSheet('無法讀取檔案。'); return; }
  let parsed;
  try { parsed = store.parseImport(text); } catch (e) { errorSheet((e && e.message) || '檔案格式不正確。'); return; }
  async function run(mode) {
    if (mode === 'replace') {
      const ok = await confirmSheet({ title: '取代全部？', message: '目前手機上的資料會被備份檔完全取代。', confirmText: '取代', danger: true });
      if (!ok) return;
    }
    try {
      const r = await store.importData(text, mode);
      s.close();
      toast(`已匯入 ${r.people} 位朋友、${r.meetups} 筆聚會`, { duration: 3000 });
    } catch (e) { s.close(); errorSheet((e && e.message) || '匯入失敗'); }
  }
  const s = openSheet({ title: '匯入備份', testid: 'import-sheet', content: h('div', { class: 'confirm' },
    h('p', { class: 'confirm-msg' }, `${parsed.people.length} 位朋友、${parsed.meetups.length} 筆聚會`),
    h('div', { class: 'btn-col' },
      btn('合併（保留較新的）', () => run('merge'), { variant: 'primary', testid: 'import-merge-btn', attrs: { class: 'btn btn-primary btn-block' } }),
      btn('取代全部', () => run('replace'), { variant: 'danger', testid: 'import-replace-btn', attrs: { class: 'btn btn-danger btn-block' } }),
      btn('取消', () => s.close(), { variant: 'secondary', attrs: { class: 'btn btn-secondary btn-block' } }))) });
}

function pinSetup() {
  let first = null;
  const pad = pinPad({ title: '輸入新的 4 位數 PIN', onComplete: async c => {
    if (!first) { first = c; pad.setTitle('再輸入一次確認'); return true; }
    if (c === first) {
      try { await store.setPin(c); s.close(); toast('已開啟 App 鎖', { duration: 2500 }); return true; }
      catch (e) { pad.setTitle((e && e.message) || '設定失敗'); first = null; return false; }
    }
    first = null; pad.setTitle('兩次不一致，請重新輸入'); return false;
  } });
  const s = openSheet({ title: '🔒 設定 PIN', content: pad, testid: 'pin-sheet' });
}
function pinDisable() {
  const pad = pinPad({ title: '輸入目前的 PIN', onComplete: async c => {
    if (await store.verifyPin(c)) { await store.clearPin(); s.close(); toast('已關閉 App 鎖', { duration: 2500 }); return true; }
    pad.setTitle('PIN 不正確'); return false;
  } });
  const s = openSheet({ title: '關閉 App 鎖', content: pad, testid: 'pin-sheet' });
}

async function wipe() {
  const ok = await confirmSheet({ title: '清除所有資料？', message: '所有朋友、筆記、聚會與設定都會永久刪除，無法復原。建議先匯出備份。', confirmText: '清除全部', danger: true, requireText: '刪除' });
  if (!ok) return;
  await store.wipeAll();
  toast('已清除所有資料', { duration: 2500 });
  location.hash = '#/';
}

export function render(container) {
  const root = h('div', { class: 'view view-settings' });
  container.replaceChildren(root);

  function draw() {
    const st = store.getState();
    const set = store.getSettings();
    const n = st.people.length, m = st.meetups.length;
    const last = fmtDate(set.lastExportAt);
    const needs = store.needsBackup();
    const pinOk = store.pinAvailable();
    const fileInput = h('input', { class: 'file-input', type: 'file', accept: 'application/json,.json', 'data-testid': 'import-input', 'aria-label': '選擇備份檔', onchange: onImportFile });

    root.replaceChildren(frag(
      h('header', { class: 'top-bar' }, h('h1', { class: 'page-title' }, '⚙️ 設定')),
      h('section', { class: 'card' },
        h('h2', { class: 'card-title' }, '💾 備份'),
        h('p', { class: needs ? 'warn-text' : 'muted' }, needs ? '📌 資料只存在這支手機，建議定期備份。' : '資料只存在這支手機。'),
        h('p', { class: 'muted small' }, last ? `上次匯出：${last}` : '還沒匯出過'),
        h('div', { class: 'btn-col' },
          btn('匯出備份', doExport, { variant: 'primary', icon: '📤', testid: 'export-btn', attrs: { class: 'btn btn-primary btn-block' } }),
          h('label', { class: 'btn btn-secondary btn-block file-btn' }, h('span', { 'aria-hidden': 'true' }, '📥'), h('span', null, ' 匯入備份'), fileInput)),
        h('p', { class: 'muted small' }, '⚠️ 備份檔包含私密內容，是明文，請妥善保存。')),
      h('section', { class: 'card' },
        h('h2', { class: 'card-title' }, '📊 資料'),
        h('p', null, `👥 ${n} 位朋友 · 📅 ${m} 筆聚會`),
        n > store.SOFT_LIMIT ? h('p', { class: 'muted small' }, `超過 ${store.SOFT_LIMIT} 位也沒關係，只是提醒。`) : null,
        st.storageKind !== 'idb' ? h('p', { class: 'muted small' }, '目前使用備用儲存（localStorage）。') : null),
      h('section', { class: 'card' },
        h('h2', { class: 'card-title' }, '🔒 App 鎖'),
        !pinOk ? h('p', { class: 'muted' }, '此裝置／瀏覽器不支援 App 鎖。')
          : set.pin
            ? h('div', { class: 'btn-col' }, h('p', null, '✅ 已開啟'), btn('關閉 PIN', pinDisable, { variant: 'secondary', attrs: { class: 'btn btn-secondary btn-block' } }))
            : btn('設定 4 位數 PIN', pinSetup, { variant: 'primary', testid: 'pin-setup-btn', attrs: { class: 'btn btn-primary btn-block' } }),
        h('p', { class: 'muted small' }, 'PIN 只擋住別人直接打開 App，不是加密；備份檔是明文。')),
      isStandalone() ? null : h('section', { class: 'card' },
        h('h2', { class: 'card-title' }, '📲 安裝到主畫面'),
        h('p', null, 'iPhone：Safari 點「分享」⬆️ →「加入主畫面」。')),
      h('section', { class: 'card card-danger' },
        h('h2', { class: 'card-title' }, '🗑 危險區'),
        btn('清除所有資料', wipe, { variant: 'danger', attrs: { class: 'btn btn-danger btn-block' } })),
      h('p', { class: 'muted small center version' }, `好友小筆記 v${store.APP_VERSION} · 無追蹤、無網路`)));
  }
  draw();
  const unsub = store.subscribe(draw);
  return () => unsub();
}
