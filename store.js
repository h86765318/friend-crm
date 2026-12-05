// store.js — 資料層（IndexedDB，fallback localStorage）
// 匯出 API：
//   init(): Promise<void>                 載入資料、persist()、syncLastMet()
//   getState(): {people, meetups, settings, storageKind}
//   subscribe(fn): unsubscribe            資料變更時呼叫 fn(state)
//   getPerson(id), addPerson(data)->person, updatePerson(id, patch)->person
//   deletePerson(id) -> undo()            同步移除 meetup.personIds；空的 meetup 一併刪除
//   addEntry(personId, entry)->entry      自動補 id/at/flags/order（套用 kind/section 預設旗標若未給 flags）
//   updateEntry(personId, entryId, patch)->entry
//   deleteEntry(personId, entryId) -> undo()
//   moveEntry(personId, entryId, dir:-1|1)  有序 kind 調整 order
//   defaultFlagsFor(secId, kindId): {flagName:true}
//   entriesOf(person, secId, kindId?): Entry[]（有序 kind 依 order）
//   getMeetup(id), addMeetup(data)->meetup, updateMeetup(id, patch)->meetup, deleteMeetup(id)->undo()
//   meetupsFor(personId): Meetup[]（新到舊）
//   syncLastMet(): boolean（是否有變更）
//   suggestions(secId, kindId, personId, limit=6): string[]
//   search(query, {unsureOnly, group}): [{person, hit|null}]，hit = {type:'entry',sec,kind,text,entryId}|{type:'raw',text}|{type:'place',text}
//   sortPeople(list, mode:'name'|'lastMet'): Person[]
//   groups(): string[]
//   upcomingBirthdays(days=30): [{person, info}]
//   longNoMeet(limit=3): Person[]
//   recordKindUse(secId, kindId); recentKinds(): [{sec,kind}]（最多 5）
//   exportData(): object; markExported(); needsBackup(): boolean
//   parseImport(jsonOrText): {people, meetups}（驗證+v1 轉換，錯誤 throw Error(中文)）
//   importData(jsonOrText, mode:'merge'|'replace'): Promise<{people:number, meetups:number}>
//   getSettings(), setSettings(patch)
//   pinAvailable(): boolean; setPin(pin): Promise; verifyPin(pin): Promise<boolean>; clearPin(): Promise
//   wipeAll(): Promise<void>
//   APP_VERSION, SOFT_LIMIT

import { SECTIONS, findSection, findKind } from './schema.js';
import { uid, todayStr, isDateStr, isMonthDayStr, daysBetween, birthdayInfo, dayNum } from './util.js';

export const APP_VERSION = '1.1.0';
export const SOFT_LIMIT = 100;

const DB_NAME = 'friend-crm';
const STORE = 'kv';
const LS_PREFIX = 'friend-crm:';

const DEFAULT_SETTINGS = { lastExportAt: null, pin: null, lockOnLaunch: false, sortMode: 'name', lastKind: null, recentKinds: [], collapsed: {} };

// 舊（v2）sec/kind → 新（v3）[sec, kind, 標籤?]
const LEGACY_MAP = {
  'topic/interest': ['hobby', 'topic'],
  'topic/talked': ['chat', 'talked'],
  'mine/never': ['value', 'never'],
  'mine/topicno': ['value', 'never', '雷話題'],
  'hobby/sport': ['hobby', 'play', '運動'],
  'hobby/collect': ['hobby', 'play', '收藏'],
  'hobby/cook': ['hobby', 'play', '做菜'],
  'hobby/nature': ['hobby', 'play', '自然'],
  'hobby/otherhobby': ['hobby', 'play'],
  'value/report': ['value', 'space', '報備'],
  'value/goout': ['value', 'space', '出門意願'],
  'value/othervalue': ['value', 'care'],
  'basic/zodiac': ['basic', 'basic', '星座'],
  'basic/origin': ['basic', 'basic', '出生成長地'],
  'basic/parents': ['basic', 'family', '父母'],
  'work/job': ['basic', 'job'],
  'work/proud': ['basic', 'work', '成就感'],
  'work/status': ['basic', 'work', '現況'],
  'love/past': ['social', 'past'],
  'love/view': ['social', 'view'],
  'love/miles': ['social', 'miles'],
  'life/routine': ['person', 'habit', '作息'],
  'life/clean': ['person', 'habit', '清潔'],
  'life/habit': ['person', 'habit'],
  'life/body': ['person', 'body'],
  'life/weak': ['person', 'weak'],
  'money/finance': ['basic', 'big', '財務分攤'],
  'money/pet': ['basic', 'big', '寵物'],
  'money/big': ['basic', 'big'],
};
let migratedCount = 0;

function migrateEntry(e) {
  if (!e || typeof e !== 'object') return e;
  if (findKind(e.sec, e.kind)) return e;
  const m = LEGACY_MAP[`${e.sec}/${e.kind}`];
  if (!m) return e;
  const [sec, kind, tag] = m;
  let detail = typeof e.detail === 'string' ? e.detail : (e.detail == null ? '' : String(e.detail));
  if (tag && !detail.startsWith(tag)) detail = tag + (detail ? '｜' + detail : '');
  migratedCount++;
  return { ...e, sec, kind, detail };
}

function migrateKindKey(k) {
  if (typeof k !== 'string') return null;
  const [s, kd] = k.split('/');
  if (findKind(s, kd)) return k;
  const m = LEGACY_MAP[k];
  return m && findKind(m[0], m[1]) ? `${m[0]}/${m[1]}` : null;
}
function migrateSettings(s) {
  let changed = false;
  const rk = Array.isArray(s.recentKinds) ? s.recentKinds : [];
  const nrk = [...new Set(rk.map(migrateKindKey).filter(Boolean))].slice(0, 5);
  if (JSON.stringify(nrk) !== JSON.stringify(s.recentKinds)) { s.recentKinds = nrk; changed = true; }
  const lk = s.lastKind ? migrateKindKey(s.lastKind) : null;
  if (lk !== (s.lastKind ?? null)) { s.lastKind = lk; changed = true; }
  if (!s.collapsed || typeof s.collapsed !== 'object' || Array.isArray(s.collapsed)) { s.collapsed = {}; changed = true; }
  return changed;
}

const state = { people: [], meetups: [], settings: { ...DEFAULT_SETTINGS }, storageKind: 'idb' };
const subs = new Set();
let db = null;

/* ---------- persistence ---------- */
function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no idb'));
    let req;
    try { req = indexedDB.open(DB_NAME, 1); } catch (e) { return reject(e); }
    req.onupgradeneeded = () => { const d = req.result; if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('idb error'));
    req.onblocked = () => reject(new Error('idb blocked'));
  });
}
function idbGet(key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function idbPut(key, val) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(val, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
async function load(key) {
  if (db) return idbGet(key);
  try { const s = localStorage.getItem(LS_PREFIX + key); return s ? JSON.parse(s) : undefined; } catch { return undefined; }
}
async function save(key, val) {
  const plain = JSON.parse(JSON.stringify(val));
  if (db) {
    try { await idbPut(key, plain); return; } catch (e) { console.warn('idb save failed', e); }
  }
  try { localStorage.setItem(LS_PREFIX + key, JSON.stringify(plain)); } catch (e) { console.warn('ls save failed', e); }
}

function emit() { subs.forEach(fn => { try { fn(state); } catch (e) { console.error(e); } }); }
function commit(...keys) {
  keys.forEach(k => { save(k, state[k]); });
  emit();
}

export async function init() {
  try { db = await openDb(); state.storageKind = 'idb'; }
  catch { db = null; state.storageKind = 'localStorage'; }
  try {
    const [p, m, s] = await Promise.all([load('people'), load('meetups'), load('settings')]);
    migratedCount = 0;
    state.people = Array.isArray(p) ? p.map(sanitizePerson).filter(Boolean) : [];
    const didMigrate = migratedCount > 0;
    state.meetups = Array.isArray(m) ? m.map(sanitizeMeetup).filter(Boolean) : [];
    state.settings = { ...DEFAULT_SETTINGS, ...(s && typeof s === 'object' ? s : {}) };
    const setChanged = migrateSettings(state.settings);
    if (didMigrate) save('people', state.people);
    if (setChanged) save('settings', state.settings);
  } catch (e) { console.warn('load failed', e); }
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch { /* ignore */ }
  syncLastMet();
  emit();
}

export const getState = () => state;
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }

/* ---------- sanitize ---------- */
const str = (v, max = 5000) => typeof v === 'string' ? v.slice(0, max) : (v == null ? '' : String(v).slice(0, max));
const FLAG_KEYS = ['unsure', 'private', 'danger', 'allergy'];

function sanitizeFlags(f) {
  const out = {};
  if (f && typeof f === 'object') FLAG_KEYS.forEach(k => { if (f[k]) out[k] = true; });
  return out;
}
function sanitizeEntry(e) {
  if (!e || typeof e !== 'object') return null;
  e = migrateEntry(e);
  const sec = str(e.sec, 40), kind = str(e.kind, 40);
  if (!findKind(sec, kind)) return null;
  const text = str(e.text, 20000);
  if (!text.trim()) return null;
  const now = new Date().toISOString();
  return {
    id: str(e.id, 64) || uid(), sec, kind, text,
    detail: str(e.detail, 20000), when: str(e.when, 60),
    flags: sanitizeFlags(e.flags),
    order: Number.isFinite(+e.order) ? +e.order : 0,
    at: str(e.at, 40) || now, updatedAt: str(e.updatedAt, 40) || str(e.at, 40) || now,
  };
}
function sanitizePerson(p) {
  if (!p || typeof p !== 'object') return null;
  const name = str(p.name, 200).trim();
  if (!name) return null;
  const now = new Date().toISOString();
  const entries = [];
  let rawExtra = '';
  if (Array.isArray(p.entries)) {
    for (const e of p.entries) {
      const se = sanitizeEntry(e);
      if (se) entries.push(se);
      else if (e && typeof e === 'object' && typeof e.text === 'string' && e.text.trim()) rawExtra += `\n[${str(e.sec, 40)}/${str(e.kind, 40)}] ${e.text}`;
    }
  }
  const bd = str(p.birthday, 12);
  const lm = str(p.lastMet, 12);
  return {
    id: str(p.id, 64) || uid(), name, group: str(p.group, 100).trim(),
    birthday: isDateStr(bd) || isMonthDayStr(bd) ? bd : '',
    lastMet: isDateStr(lm) ? lm : '',
    entries, raw: str(p.raw, 100000) + rawExtra,
    createdAt: str(p.createdAt, 40) || now, updatedAt: str(p.updatedAt, 40) || now,
  };
}
function sanitizeMeetup(m) {
  if (!m || typeof m !== 'object') return null;
  const start = str(m.start, 20);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(start)) return null;
  const ids = Array.isArray(m.personIds) ? m.personIds.map(x => str(x, 64)).filter(Boolean) : [];
  const dur = +m.durationMin;
  return {
    id: str(m.id, 64) || uid(), personIds: [...new Set(ids)], start,
    durationMin: Number.isFinite(dur) && dur > 0 ? Math.min(dur, 1440) : 120,
    place: str(m.place, 500), note: str(m.note, 5000),
    sequence: Number.isFinite(+m.sequence) ? +m.sequence : 0,
    createdAt: str(m.createdAt, 40) || new Date().toISOString(),
    updatedAt: str(m.updatedAt, 40) || str(m.createdAt, 40) || new Date().toISOString(),
  };
}

/* ---------- people ---------- */
export const getPerson = id => state.people.find(p => p.id === id) || null;

export function addPerson(data) {
  const now = new Date().toISOString();
  const p = sanitizePerson({ ...data, id: uid(), entries: [], raw: data.raw || '', createdAt: now, updatedAt: now });
  if (!p) throw new Error('請輸入姓名');
  state.people.push(p);
  commit('people');
  return p;
}
export function updatePerson(id, patch) {
  const p = getPerson(id);
  if (!p) return null;
  for (const k of ['name', 'group', 'birthday', 'lastMet', 'raw']) {
    if (k in patch) p[k] = k === 'name' || k === 'group' ? str(patch[k], 200).trim() : str(patch[k], 100000);
  }
  if (!p.name) p.name = '（未命名）';
  if (p.birthday && !isDateStr(p.birthday) && !isMonthDayStr(p.birthday)) p.birthday = '';
  if (p.lastMet && !isDateStr(p.lastMet)) p.lastMet = '';
  p.updatedAt = new Date().toISOString();
  commit('people');
  return p;
}
export function deletePerson(id) {
  const snapP = JSON.parse(JSON.stringify(state.people));
  const snapM = JSON.parse(JSON.stringify(state.meetups));
  state.people = state.people.filter(p => p.id !== id);
  state.meetups = state.meetups
    .map(m => m.personIds.includes(id) ? { ...m, personIds: m.personIds.filter(x => x !== id) } : m)
    .filter(m => m.personIds.length > 0);
  commit('people', 'meetups');
  return () => { state.people = snapP; state.meetups = snapM; commit('people', 'meetups'); };
}

/* ---------- entries ---------- */
export function defaultFlagsFor(secId, kindId) {
  const out = {};
  const s = findSection(secId), k = findKind(secId, kindId);
  (s?.defaultFlags || []).forEach(f => { out[f] = true; });
  (k?.flags || []).forEach(f => { out[f] = true; });
  return out;
}
export function entriesOf(person, secId, kindId) {
  const list = (person?.entries || []).filter(e => e.sec === secId && (!kindId || e.kind === kindId));
  const k = kindId ? findKind(secId, kindId) : null;
  if (k?.ordered) return list.sort((a, b) => a.order - b.order);
  return list;
}
export function addEntry(personId, entry) {
  const p = getPerson(personId);
  if (!p) return null;
  const now = new Date().toISOString();
  const k = findKind(entry.sec, entry.kind);
  const maxOrder = p.entries.filter(e => e.sec === entry.sec && e.kind === entry.kind).reduce((m, e) => Math.max(m, e.order || 0), 0);
  const e = sanitizeEntry({
    ...entry, id: uid(), at: now, updatedAt: now,
    flags: entry.flags ? entry.flags : defaultFlagsFor(entry.sec, entry.kind),
    order: k?.ordered ? maxOrder + 1 : (entry.order || 0),
  });
  if (!e) return null;
  p.entries.push(e);
  p.updatedAt = now;
  commit('people');
  return e;
}
export function updateEntry(personId, entryId, patch) {
  const p = getPerson(personId);
  const e = p?.entries.find(x => x.id === entryId);
  if (!e) return null;
  const next = sanitizeEntry({ ...e, ...patch, flags: patch.flags ? patch.flags : e.flags, id: e.id, at: e.at });
  if (!next) return null;
  if (next.sec !== e.sec || next.kind !== e.kind) {
    const k = findKind(next.sec, next.kind);
    if (k?.ordered) next.order = p.entries.filter(x => x.sec === next.sec && x.kind === next.kind).reduce((m, x) => Math.max(m, x.order || 0), 0) + 1;
  }
  next.updatedAt = new Date().toISOString();
  Object.assign(e, next);
  p.updatedAt = next.updatedAt;
  commit('people');
  return e;
}
export function deleteEntry(personId, entryId) {
  const p = getPerson(personId);
  if (!p) return () => {};
  const idx = p.entries.findIndex(e => e.id === entryId);
  if (idx < 0) return () => {};
  const [removed] = p.entries.splice(idx, 1);
  p.updatedAt = new Date().toISOString();
  commit('people');
  return () => {
    const pp = getPerson(personId);
    if (!pp || pp.entries.some(e => e.id === removed.id)) return;
    pp.entries.splice(Math.min(idx, pp.entries.length), 0, removed);
    pp.updatedAt = new Date().toISOString();
    commit('people');
  };
}
export function moveEntry(personId, entryId, dir) {
  const p = getPerson(personId);
  const e = p?.entries.find(x => x.id === entryId);
  if (!e) return;
  const list = entriesOf(p, e.sec, e.kind);
  list.forEach((x, i) => { x.order = i + 1; });
  const i = list.indexOf(e), j = i + dir;
  if (j < 0 || j >= list.length) return;
  const t = list[i].order; list[i].order = list[j].order; list[j].order = t;
  p.updatedAt = new Date().toISOString();
  commit('people');
}

/* ---------- meetups ---------- */
export const getMeetup = id => state.meetups.find(m => m.id === id) || null;
export function addMeetup(data) {
  const now = new Date().toISOString();
  const m = sanitizeMeetup({ ...data, id: uid(), createdAt: now, updatedAt: now, sequence: 0 });
  if (!m) throw new Error('日期時間格式不正確');
  state.meetups.push(m);
  commit('meetups');
  return m;
}
export function updateMeetup(id, patch) {
  const m = getMeetup(id);
  if (!m) return null;
  const next = sanitizeMeetup({ ...m, ...patch, id: m.id, createdAt: m.createdAt });
  if (!next) throw new Error('日期時間格式不正確');
  next.updatedAt = new Date().toISOString();
  Object.assign(m, next);
  commit('meetups');
  return m;
}
export function deleteMeetup(id) {
  const snap = JSON.parse(JSON.stringify(state.meetups));
  state.meetups = state.meetups.filter(m => m.id !== id);
  commit('meetups');
  return () => { state.meetups = snap; commit('meetups'); };
}
export function meetupsFor(personId) {
  return state.meetups.filter(m => m.personIds.includes(personId)).sort((a, b) => b.start.localeCompare(a.start));
}

export function syncLastMet() {
  const today = todayStr();
  let changed = false;
  for (const m of state.meetups) {
    const d = m.start.slice(0, 10);
    if (!isDateStr(d) || dayNum(d) > dayNum(today)) continue;
    for (const pid of m.personIds) {
      const p = getPerson(pid);
      if (p && (!p.lastMet || dayNum(d) > dayNum(p.lastMet))) { p.lastMet = d; changed = true; }
    }
  }
  if (changed) commit('people');
  return changed;
}

/* ---------- queries ---------- */
export function suggestions(secId, kindId, personId, limit = 6) {
  const own = new Set((getPerson(personId)?.entries || []).filter(e => e.sec === secId && e.kind === kindId).map(e => e.text.trim().toLowerCase()));
  const count = new Map();
  for (const p of state.people) {
    for (const e of p.entries) {
      if (e.sec !== secId || e.kind !== kindId || e.flags.private) continue;
      const t = e.text.trim();
      if (!t || t.length > 30 || t.includes('\n')) continue;
      const key = t.toLowerCase();
      if (own.has(key)) continue;
      const c = count.get(key) || { text: t, n: 0 };
      c.n++; count.set(key, c);
    }
  }
  return [...count.values()].sort((a, b) => b.n - a.n || a.text.localeCompare(b.text, 'zh-Hant')).slice(0, limit).map(c => c.text);
}

export function search(query, { unsureOnly = false, group = '' } = {}) {
  let q = String(query || '').trim();
  if (q === '?' || q === '？') { unsureOnly = true; q = ''; }
  const nq = q.toLowerCase();
  const res = [];
  for (const p of state.people) {
    if (group && p.group !== group) continue;
    if (unsureOnly && !p.entries.some(e => e.flags.unsure)) continue;
    if (!nq) { res.push({ person: p, hit: null }); continue; }
    if (p.name.toLowerCase().includes(nq) || p.group.toLowerCase().includes(nq)) { res.push({ person: p, hit: null }); continue; }
    let hit = null;
    for (const e of p.entries) {
      if (e.flags.private) continue;
      if (e.text.toLowerCase().includes(nq)) { hit = { type: 'entry', sec: e.sec, kind: e.kind, text: e.text, entryId: e.id }; break; }
      if (e.detail && e.detail.toLowerCase().includes(nq)) { hit = { type: 'entry', sec: e.sec, kind: e.kind, text: e.detail, entryId: e.id }; break; }
    }
    if (!hit && p.raw && p.raw.toLowerCase().includes(nq)) hit = { type: 'raw', text: p.raw };
    if (!hit) {
      const m = state.meetups.find(m => m.personIds.includes(p.id) && m.place.toLowerCase().includes(nq));
      if (m) hit = { type: 'place', text: m.place };
    }
    if (hit) res.push({ person: p, hit });
  }
  return res;
}

const coll = typeof Intl !== 'undefined' ? new Intl.Collator('zh-Hant') : null;
const cmpName = (a, b) => coll ? coll.compare(a.name, b.name) : a.name.localeCompare(b.name);
export function sortPeople(list, mode = 'name') {
  const arr = [...list];
  if (mode === 'lastMet') {
    return arr.sort((a, b) => {
      if (!a.lastMet && !b.lastMet) return cmpName(a, b);
      if (!a.lastMet) return -1;
      if (!b.lastMet) return 1;
      return a.lastMet.localeCompare(b.lastMet) || cmpName(a, b);
    });
  }
  const today = todayStr();
  const soon = p => { const b = birthdayInfo(p.birthday, today); return b && b.daysUntil <= 14 ? b.daysUntil : null; };
  return arr.sort((a, b) => {
    const sa = soon(a), sb = soon(b);
    if (sa != null && sb != null) return sa - sb || cmpName(a, b);
    if (sa != null) return -1;
    if (sb != null) return 1;
    return cmpName(a, b);
  });
}

export function groups() {
  const set = new Set(state.people.map(p => p.group).filter(Boolean));
  return [...set].sort((a, b) => coll ? coll.compare(a, b) : a.localeCompare(b));
}
export function upcomingBirthdays(days = 30) {
  const today = todayStr();
  return state.people
    .map(p => ({ person: p, info: birthdayInfo(p.birthday, today) }))
    .filter(x => x.info && x.info.daysUntil <= days)
    .sort((a, b) => a.info.daysUntil - b.info.daysUntil);
}
export function longNoMeet(limit = 3) {
  const today = todayStr();
  return state.people.filter(p => {
    if (p.lastMet) return daysBetween(p.lastMet, today) > 60;
    const created = (p.createdAt || '').slice(0, 10);
    const cd = isDateStr(created) ? created : today;
    return daysBetween(cd, today) > 14;
  }).sort((a, b) => (a.lastMet || '').localeCompare(b.lastMet || '')).slice(0, limit);
}

export function recordKindUse(secId, kindId) {
  const key = `${secId}/${kindId}`;
  const list = (state.settings.recentKinds || []).filter(k => k !== key);
  list.unshift(key);
  setSettings({ lastKind: key, recentKinds: list.slice(0, 5) });
}
export function recentKinds() {
  return (state.settings.recentKinds || []).map(k => { const [sec, kind] = k.split('/'); return { sec, kind }; }).filter(x => findKind(x.sec, x.kind));
}

/* ---------- settings ---------- */
export const getSettings = () => state.settings;
export function setSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  commit('settings');
}

/* ---------- export / import ---------- */
export function exportData() {
  return { app: 'friend-crm', version: 3, exportedAt: new Date().toISOString(), people: JSON.parse(JSON.stringify(state.people)), meetups: JSON.parse(JSON.stringify(state.meetups)) };
}
export function markExported() { setSettings({ lastExportAt: new Date().toISOString() }); }
export function needsBackup() {
  if (!state.people.length) return false;
  const t = state.settings.lastExportAt;
  if (!t) return true;
  const last = Date.parse(t);
  return !Number.isFinite(last) || Date.now() - last > 30 * 86400000;
}

function convertV1Person(p) {
  if (!p || typeof p !== 'object') return p;
  const entries = Array.isArray(p.entries) ? [...p.entries] : [];
  const map = [['topics', 'hobby', 'topic'], ['likes', 'food', 'like'], ['dislikes', 'food', 'dislike'], ['values', 'value', 'care']];
  for (const [key, sec, kind] of map) {
    if (Array.isArray(p[key])) p[key].forEach(t => {
      const text = typeof t === 'string' ? t : (t && typeof t.text === 'string' ? t.text : '');
      if (text.trim()) entries.push({ id: uid(), sec, kind, text: text.trim(), flags: {} });
    });
  }
  let raw = typeof p.raw === 'string' ? p.raw : '';
  if (typeof p.note === 'string' && p.note.trim()) raw = raw ? raw + '\n' + p.note : p.note;
  return { ...p, entries, raw };
}

export function parseImport(input) {
  let data = input;
  if (typeof input === 'string') {
    try { data = JSON.parse(input); } catch { throw new Error('檔案不是有效的 JSON，可能已損壞。'); }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('檔案格式不正確。');
  if (data.app !== 'friend-crm') throw new Error('這不是「好友小筆記」的備份檔。');
  if (!Array.isArray(data.people)) throw new Error('備份檔缺少朋友資料。');
  if (data.meetups != null && !Array.isArray(data.meetups)) throw new Error('備份檔的聚會資料格式不正確。');
  if (data.people.length > 10000) throw new Error('備份檔資料量異常。');
  const v = +data.version || 1;
  const people = data.people.map(p => sanitizePerson(v < 2 ? convertV1Person(p) : p)).filter(Boolean);
  const ids = new Set(people.map(p => p.id));
  const meetups = (data.meetups || []).map(sanitizeMeetup).filter(Boolean);
  return { people, meetups, ids };
}

export async function importData(input, mode = 'merge') {
  const { people, meetups } = parseImport(input);
  if (mode === 'replace') {
    state.people = people;
    state.meetups = meetups;
  } else {
    const newer = (a, b) => (Date.parse(a.updatedAt) || 0) >= (Date.parse(b.updatedAt) || 0);
    for (const p of people) {
      const i = state.people.findIndex(x => x.id === p.id);
      if (i < 0) state.people.push(p);
      else if (newer(p, state.people[i])) state.people[i] = p;
    }
    for (const m of meetups) {
      const i = state.meetups.findIndex(x => x.id === m.id);
      if (i < 0) state.meetups.push(m);
      else if (newer(m, state.meetups[i])) state.meetups[i] = m;
    }
  }
  const valid = new Set(state.people.map(p => p.id));
  state.meetups = state.meetups.map(m => ({ ...m, personIds: m.personIds.filter(id => valid.has(id)) })).filter(m => m.personIds.length);
  commit('people', 'meetups');
  syncLastMet();
  return { people: people.length, meetups: meetups.length };
}

/* ---------- PIN ---------- */
export function pinAvailable() {
  return typeof crypto !== 'undefined' && !!crypto.subtle && typeof crypto.getRandomValues === 'function' && (typeof isSecureContext === 'undefined' || isSecureContext);
}
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function hashPin(pin, salt) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
  return hex(buf);
}
export async function setPin(pin) {
  if (!pinAvailable()) throw new Error('此裝置不支援 App 鎖');
  if (!/^\d{4}$/.test(pin)) throw new Error('PIN 需為 4 位數字');
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await hashPin(pin, salt);
  setSettings({ pin: { salt, hash }, lockOnLaunch: true });
}
export async function verifyPin(pin) {
  const p = state.settings.pin;
  if (!p || !pinAvailable()) return false;
  try { return (await hashPin(String(pin), p.salt)) === p.hash; } catch { return false; }
}
export async function clearPin() { setSettings({ pin: null, lockOnLaunch: false }); }

export async function wipeAll() {
  state.people = [];
  state.meetups = [];
  state.settings = { ...DEFAULT_SETTINGS };
  await Promise.all([save('people', []), save('meetups', []), save('settings', state.settings)]);
  try { Object.keys(localStorage).filter(k => k.startsWith(LS_PREFIX)).forEach(k => localStorage.removeItem(k)); } catch { /* ignore */ }
  emit();
}

export { SECTIONS };
