// app.js — boot、hash 路由、tab bar、SW 註冊、鎖定
import * as store from './store.js';
import { h } from './util.js';
import { toast, closeAllSheets, btn } from './ui.js';
import * as people from './view-people.js';
import * as person from './view-person.js';
import * as meetups from './view-meetups.js';
import * as settings from './view-settings.js';

const viewEl = document.getElementById('view');
const tabbar = document.getElementById('tabbar');
let cleanup = null;
let currentTab = 'people';
let navCount = 0;
window.__appNav = 0;

function safeDecode(s) { try { return decodeURIComponent(s); } catch { return s; } }

function parseHash() {
  const raw = (location.hash || '#/').slice(1);
  const qi = raw.indexOf('?');
  const path = qi >= 0 ? raw.slice(0, qi) : raw;
  const query = {};
  try { new URLSearchParams(qi >= 0 ? raw.slice(qi + 1) : '').forEach((v, k) => { query[k] = v; }); } catch { /* ignore */ }
  const seg = path.split('/').filter(Boolean).map(safeDecode);
  if (seg[0] === 'person' && seg[1]) return { view: person, tab: 'people', params: { id: seg[1], query } };
  if (seg[0] === 'meetups') return { view: meetups, tab: 'meetups', params: { query } };
  if (seg[0] === 'meetup' && seg[1]) return { view: meetups, tab: 'meetups', params: { id: seg[1], p: query.p || '', query } };
  if (seg[0] === 'settings') return { view: settings, tab: 'settings', params: { query } };
  return { view: people, tab: 'people', params: { query } };
}

function drawTabs() {
  const tabs = [['people', '#/', '👥', '人', 'tab-people'], ['meetups', '#/meetups', '📅', '聚會', 'tab-meetups'], ['settings', '#/settings', '⚙️', '設定', 'tab-settings']];
  const needs = store.needsBackup();
  tabbar.replaceChildren(...tabs.map(([k, href, ic, lb, tid]) => h('a', {
    class: ['tab', currentTab === k && 'is-active'], href, 'data-testid': tid,
    'aria-label': k === 'settings' && needs ? `${lb}（建議備份）` : lb, 'aria-current': currentTab === k ? 'page' : null,
  },
    h('span', { class: 'tab-icon', 'aria-hidden': 'true' }, ic, k === 'settings' && needs ? h('span', { class: 'tab-dot' }) : null),
    h('span', { class: 'tab-label' }, lb))));
}

function renderRoute() {
  closeAllSheets();
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } }
  cleanup = null;
  const r = parseHash();
  currentTab = r.tab;
  viewEl.replaceChildren();
  try {
    cleanup = r.view.render(viewEl, r.params) || null;
  } catch (e) {
    console.error(e);
    viewEl.replaceChildren(h('div', { class: 'empty' },
      h('div', { class: 'empty-art', 'aria-hidden': 'true' }, '😵'), h('p', { class: 'empty-text' }, '出了點問題'),
      btn('回首頁', () => { location.hash = '#/'; }, { variant: 'secondary' })));
  }
  drawTabs();
  window.scrollTo(0, 0);
}

/* ---------- 鎖定 ---------- */
let lockHandle = null;
let hiddenAt = 0;
function pinOn() {
  const s = store.getSettings();
  return !!(s.pin && s.lockOnLaunch && store.pinAvailable());
}
function lock() {
  if (lockHandle || !pinOn()) return;
  lockHandle = settings.renderLockScreen(() => { lockHandle = null; });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  try { store.syncLastMet(); } catch (e) { console.error(e); }
  if (hiddenAt && Date.now() - hiddenAt > 60000) lock();
  hiddenAt = 0;
});

/* ---------- Service Worker ---------- */
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  let requested = false, refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (requested && !refreshing) { refreshing = true; location.reload(); }
  });
  const prompt = w => {
    toast('有新版本，點此更新', { duration: 0, actionLabel: '🔄', onClick: () => { requested = true; w.postMessage({ type: 'SKIP_WAITING' }); } });
  };
  navigator.serviceWorker.register('./sw.js', { scope: './' }).then(reg => {
    if (reg.waiting && navigator.serviceWorker.controller) prompt(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) prompt(w); });
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(e => console.warn('SW register failed', e));
}

/* ---------- boot ---------- */
async function boot() {
  registerSW();
  try { await store.init(); } catch (e) { console.error(e); }
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch { /* ignore */ }
  if (pinOn()) lock();
  if (!location.hash) { try { history.replaceState(null, '', '#/'); } catch { /* ignore */ } }
  window.addEventListener('hashchange', () => { navCount++; window.__appNav = navCount; renderRoute(); });
  window.addEventListener('pageshow', ev => { if (ev.persisted) { store.syncLastMet(); drawTabs(); } });
  store.subscribe(() => drawTabs());
  renderRoute();
  document.body.classList.add('ready');
}

boot();
