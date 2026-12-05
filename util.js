// util.js — 共用小工具（無外部依賴）
// 匯出 API：
//   todayStr(): "YYYY-MM-DD"（本地）
//   toDateStr(date: Date): "YYYY-MM-DD"（本地）
//   isDateStr(s): boolean      isMonthDayStr(s): boolean ("--MM-DD")
//   parseDateStr(s): {y,m,d}|null
//   dayNum(s): number（自 epoch 的日數，時區無關）
//   daysBetween(a, b): number（b - a，日）
//   addDays(s, n): "YYYY-MM-DD"
//   relTime(dateStr, today?): "今天"/"昨天"/"N 天前"/"N 週前"/"N 個月前"/"N 年前"（未來：明天/N 天後）
//   birthdayInfo(bday, today?): {m,d,year|null,next,daysUntil,turning|null} | null
//   formatMD(m,d): "12/10"
//   birthdayLabel(bday, today?): "12/10 · 滿 30 歲（還有 6 天）" | ""
//   esc(s): HTML escape 字串
//   h(tag, attrs, ...children): HTMLElement
//   frag(...children): DocumentFragment
//   highlight(text, q): Node[]（<mark> 高亮，文字節點安全）
//   snippet(text, q, radius=14): string
//   avatarColor(name): "hsl(...)"    initial(name): string
//   uid(): string
//   debounce(fn, ms): fn（含 .flush() / .cancel()）
//   nowLocalDT(): "YYYY-MM-DDTHH:mm"
//   nextSaturdayNoon(now?): "YYYY-MM-DDTHH:mm"
//   formatDT(localStr): "12/10（六）12:00"
//   weekdayZh(dateStr): "日".."六"
//   norm(s): 小寫、去頭尾空白
//   isStandalone(): boolean

const pad = n => String(n).padStart(2, '0');

export function toDateStr(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function todayStr() { return toDateStr(new Date()); }

export function isDateStr(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const p = parseDateStr(s);
  return !!p;
}
export function isMonthDayStr(s) {
  if (typeof s !== 'string' || !/^--\d{2}-\d{2}$/.test(s)) return false;
  const m = +s.slice(2, 4), d = +s.slice(5, 7);
  return m >= 1 && m <= 12 && d >= 1 && d <= [31,29,31,30,31,30,31,31,30,31,30,31][m - 1];
}
export function parseDateStr(s) {
  if (typeof s !== 'string') return null;
  const mt = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!mt) return null;
  const y = +mt[1], m = +mt[2], d = +mt[3];
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}
const isLeap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
function daysInMonth(y, m) { return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; }

export function dayNum(s) {
  const p = parseDateStr(s);
  if (!p) return NaN;
  return Math.round(Date.UTC(p.y, p.m - 1, p.d) / 86400000);
}
export function daysBetween(a, b) { return dayNum(b) - dayNum(a); }
export function addDays(s, n) {
  const p = parseDateStr(s);
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d) + n * 86400000);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function relTime(dateStr, today = todayStr()) {
  if (!isDateStr(dateStr)) return '';
  const diff = daysBetween(dateStr, today);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  if (diff === -1) return '明天';
  if (diff < 0) return `${-diff} 天後`;
  if (diff < 7) return `${diff} 天前`;
  if (diff < 30) return `${Math.floor(diff / 7)} 週前`;
  if (diff < 365) return `${Math.floor(diff / 30)} 個月前`;
  return `${Math.floor(diff / 365)} 年前`;
}

export function formatMD(m, d) { return `${m}/${d}`; }

export function birthdayInfo(bday, today = todayStr()) {
  let year = null, m, d;
  if (isDateStr(bday)) { const p = parseDateStr(bday); year = p.y; m = p.m; d = p.d; }
  else if (isMonthDayStr(bday)) { m = +bday.slice(2, 4); d = +bday.slice(5, 7); }
  else return null;
  const t = parseDateStr(today);
  const occ = y => {
    let dd = d;
    if (m === 2 && d === 29 && !isLeap(y)) dd = 28;
    return `${y}-${pad(m)}-${pad(dd)}`;
  };
  let ny = t.y;
  let next = occ(ny);
  if (dayNum(next) < dayNum(today)) { ny += 1; next = occ(ny); }
  return { m, d, year, next, daysUntil: daysBetween(today, next), turning: year != null ? ny - year : null };
}

export function birthdayLabel(bday, today = todayStr()) {
  const b = birthdayInfo(bday, today);
  if (!b) return '';
  let s = formatMD(b.m, b.d);
  if (b.turning != null && b.turning >= 0) s += ` · 滿 ${b.turning} 歲`;
  s += b.daysUntil === 0 ? '（就是今天！）' : `（還有 ${b.daysUntil} 天）`;
  return s;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const PROP_ATTRS = new Set(['value', 'checked', 'disabled', 'selected', 'hidden', 'readOnly', 'required', 'autofocus', 'multiple']);

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false && !PROP_ATTRS.has(k)) continue;
      if (k === 'class' || k === 'className') el.className = Array.isArray(v) ? v.filter(Boolean).join(' ') : v;
      else if (k === 'dataset') Object.entries(v).forEach(([dk, dv]) => { if (dv != null) el.dataset[dk] = dv; });
      else if (k === 'style') {
        if (typeof v === 'string') el.style.cssText = v;
        else Object.entries(v).forEach(([sk, sv]) => { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; });
      } else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (PROP_ATTRS.has(k)) el[k] = v;
      else if (k === 'text') el.textContent = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  appendChildren(el, children);
  return el;
}
function appendChildren(el, children) {
  for (const c of children) {
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) appendChildren(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}
export function frag(...children) {
  const f = document.createDocumentFragment();
  appendChildren(f, children);
  return f;
}

export function norm(s) { return String(s ?? '').trim().toLowerCase(); }

export function highlight(text, q) {
  const t = String(text ?? '');
  const nq = norm(q);
  if (!nq) return [document.createTextNode(t)];
  const lower = t.toLowerCase();
  const out = [];
  let i = 0;
  while (i < t.length) {
    const j = lower.indexOf(nq, i);
    if (j < 0) { out.push(document.createTextNode(t.slice(i))); break; }
    if (j > i) out.push(document.createTextNode(t.slice(i, j)));
    const mk = document.createElement('mark');
    mk.textContent = t.slice(j, j + nq.length);
    out.push(mk);
    i = j + nq.length;
  }
  return out;
}

export function snippet(text, q, radius = 14) {
  const t = String(text ?? '').replace(/\s+/g, ' ');
  const nq = norm(q);
  const j = nq ? t.toLowerCase().indexOf(nq) : -1;
  if (j < 0) return t.length > radius * 2 ? t.slice(0, radius * 2) + '…' : t;
  const s = Math.max(0, j - radius), e = Math.min(t.length, j + nq.length + radius);
  return (s > 0 ? '…' : '') + t.slice(s, e) + (e < t.length ? '…' : '');
}

export function avatarColor(name) {
  let hsh = 0;
  for (const ch of String(name || '')) hsh = (hsh * 31 + ch.codePointAt(0)) >>> 0;
  return `hsl(${hsh % 360} 60% 72%)`;
}
export function initial(name) {
  const s = String(name || '').trim();
  return s ? Array.from(s)[0].toUpperCase() : '?';
}

export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function debounce(fn, ms) {
  let t = null, lastArgs = null;
  const d = (...args) => { lastArgs = args; clearTimeout(t); t = setTimeout(() => { t = null; fn(...lastArgs); }, ms); };
  d.flush = () => { if (t) { clearTimeout(t); t = null; fn(...lastArgs); } };
  d.cancel = () => { clearTimeout(t); t = null; };
  return d;
}

export function nowLocalDT() {
  const n = new Date();
  return `${toDateStr(n)}T${pad(n.getHours())}:${pad(n.getMinutes())}`;
}
export function nextSaturdayNoon(now = new Date()) {
  const day = now.getDay();
  let add = (6 - day + 7) % 7;
  if (add === 0 && (now.getHours() > 12 || (now.getHours() === 12 && now.getMinutes() > 0) || now.getHours() === 12)) add = 7;
  if (day === 6 && now.getHours() < 12) add = 0;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add);
  return `${toDateStr(d)}T12:00`;
}
const WD = ['日', '一', '二', '三', '四', '五', '六'];
export function weekdayZh(dateStr) {
  const n = dayNum(dateStr);
  return WD[((n % 7) + 7 + 4) % 7]; // 1970-01-01 為週四
}
export function formatDT(localStr) {
  if (typeof localStr !== 'string') return '';
  const ds = localStr.slice(0, 10);
  const p = parseDateStr(ds);
  if (!p) return '';
  const time = localStr.slice(11, 16);
  return `${p.y !== new Date().getFullYear() ? p.y + '/' : ''}${p.m}/${p.d}（${weekdayZh(ds)}）${time}`;
}

export function isStandalone() {
  try {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  } catch { return false; }
}
