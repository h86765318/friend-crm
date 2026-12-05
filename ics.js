// ics.js — .ics 產生（純函式可在 Node 使用；瀏覽器函式以 typeof window 保護）
// 匯出 API（純）：
//   escapeText(s): string                    RFC 5545 TEXT 轉義
//   foldLine(line): string                   75 octets 折行（CRLF + 空白）
//   taipeiToUtcStamp(localStr): "YYYYMMDDTHHMMSSZ"（Asia/Taipei = UTC+8）
//   utcStamp(date: Date): "YYYYMMDDTHHMMSSZ"
//   meetupTitle(meetup, people): string
//   meetupDescription(meetup, people): string
//   buildIcs(meetup, people, {now?: Date}?): string（CRLF 結尾）
//   ALL_DAY_MIN = 1440（durationMin >= 1440 視為全天）
//   base64urlEncode(str) / base64urlDecode(str)
// 匯出 API（瀏覽器）：
//   icsUrl(meetupId, ics): string            "./cal/{id}.ics?d=..."
//   openIcs(ics, meetupId): 'sw'|'download'
//   downloadIcs(ics, filename='meetup.ics')
//   canShareIcs(): boolean; shareIcs(ics, filename='meetup.ics'): Promise<boolean>

export const ALL_DAY_MIN = 1440;

export function escapeText(s) {
  return String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

const enc = new TextEncoder();
export function foldLine(line) {
  const out = [];
  let cur = '', bytes = 0, limit = 75;
  for (const ch of String(line)) {
    const b = enc.encode(ch).length;
    if (bytes + b > limit) {
      out.push(cur);
      cur = ''; bytes = 0; limit = 74;
    }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const p2 = n => String(n).padStart(2, '0');
export function utcStamp(date) {
  return `${date.getUTCFullYear()}${p2(date.getUTCMonth() + 1)}${p2(date.getUTCDate())}T${p2(date.getUTCHours())}${p2(date.getUTCMinutes())}${p2(date.getUTCSeconds())}Z`;
}
function parseLocal(localStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(String(localStr || ''));
  if (!m) throw new Error('invalid local datetime');
  return { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0) };
}
function taipeiMs(localStr) {
  const { y, mo, d, h, mi } = parseLocal(localStr);
  return Date.UTC(y, mo - 1, d, h, mi) - 8 * 3600 * 1000;
}
export function taipeiToUtcStamp(localStr) { return utcStamp(new Date(taipeiMs(localStr))); }

function dateCompact(y, mo, d) {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return `${dt.getUTCFullYear()}${p2(dt.getUTCMonth() + 1)}${p2(dt.getUTCDate())}`;
}

function participants(meetup, people) {
  const map = new Map((people || []).map(p => [p.id, p]));
  return (meetup.personIds || []).map(id => map.get(id)).filter(Boolean);
}

export function meetupTitle(meetup, people) {
  const names = participants(meetup, people).map(p => p.name);
  if (!names.length) return '聚會';
  if (names.length > 3) return `與${names[0]}等${names.length}人聚會`;
  return `與${names.join('、')}聚會`;
}

export function meetupDescription(meetup, people) {
  const lines = [];
  if (meetup.note && String(meetup.note).trim()) lines.push(String(meetup.note).trim());
  const ps = participants(meetup, people);
  const many = ps.length > 1;
  for (const p of ps) {
    const pick = kind => (p.entries || []).filter(e => e.sec === 'food' && e.kind === kind && !(e.flags && e.flags.private)).map(e => e.text.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const pre = many ? `${p.name} ` : '';
    const like = pick('like'), dislike = pick('dislike'), allergy = pick('allergy');
    if (like.length) lines.push(`${pre}愛吃：${like.join('、')}`);
    if (dislike.length) lines.push(`${pre}不愛吃：${dislike.join('、')}`);
    if (allergy.length) lines.push(`${pre}過敏：${allergy.join('、')}`);
  }
  return lines.join('\n');
}

export function buildIcs(meetup, people, { now = new Date() } = {}) {
  const title = meetupTitle(meetup, people);
  const desc = meetupDescription(meetup, people);
  const dur = Number(meetup.durationMin) > 0 ? Number(meetup.durationMin) : 120;
  const L = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//friend-crm//zh-TW//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${meetup.id}@friend-crm`,
    `SEQUENCE:${Number.isFinite(+meetup.sequence) ? +meetup.sequence : 0}`,
    `DTSTAMP:${utcStamp(now)}`,
  ];
  if (dur >= ALL_DAY_MIN) {
    const { y, mo, d } = parseLocal(meetup.start);
    L.push(`DTSTART;VALUE=DATE:${dateCompact(y, mo, d)}`);
    L.push(`DTEND;VALUE=DATE:${dateCompact(y, mo, d + 1)}`);
  } else {
    const s = taipeiMs(meetup.start);
    L.push(`DTSTART:${utcStamp(new Date(s))}`);
    L.push(`DTEND:${utcStamp(new Date(s + dur * 60000))}`);
  }
  L.push(`SUMMARY:${escapeText(title)}`);
  if (desc) L.push(`DESCRIPTION:${escapeText(desc)}`);
  if (meetup.place && String(meetup.place).trim()) L.push(`LOCATION:${escapeText(String(meetup.place).trim())}`);
  L.push('BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(title)}`, 'END:VALARM');
  L.push('END:VEVENT', 'END:VCALENDAR');
  return L.map(foldLine).join('\r\n') + '\r\n';
}

export function base64urlEncode(str) {
  const bytes = enc.encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function base64urlDecode(s) {
  let b64 = String(s).replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/* ---------- browser only ---------- */
const hasWindow = typeof window !== 'undefined' && typeof document !== 'undefined';

export function icsUrl(meetupId, ics) {
  const safe = String(meetupId).replace(/[^a-zA-Z0-9_-]/g, '') || 'meetup';
  return `./cal/${safe}.ics?d=${base64urlEncode(ics)}`;
}
export function downloadIcs(ics, filename = 'meetup.ics') {
  if (!hasWindow) return;
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener'; a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
}
export function openIcs(ics, meetupId) {
  if (!hasWindow) return 'none';
  try {
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      window.location.href = icsUrl(meetupId, ics);
      return 'sw';
    }
  } catch { /* fall through */ }
  downloadIcs(ics);
  return 'download';
}
export function canShareIcs() {
  if (!hasWindow || !navigator.share || !navigator.canShare || typeof File === 'undefined') return false;
  try { return navigator.canShare({ files: [new File(['x'], 'meetup.ics', { type: 'text/calendar' })] }); } catch { return false; }
}
export async function shareIcs(ics, filename = 'meetup.ics') {
  if (!canShareIcs()) { downloadIcs(ics, filename); return false; }
  try {
    await navigator.share({ files: [new File([ics], filename, { type: 'text/calendar' })] });
    return true;
  } catch (e) {
    if (e && e.name === 'AbortError') return false;
    downloadIcs(ics, filename);
    return false;
  }
}
