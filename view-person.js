// view-person.js — 人物詳細頁 + 記一筆 sheet + entry 編輯 sheet
// 匯出：render(container, params) -> cleanup；openAdd(personId, {sec, kind})；openEntryEditor(personId, entryId)
import { SECTIONS, FLAG_DEFS, findSection, findKind } from './schema.js';
import * as store from './store.js';
import { h, frag, relTime, birthdayLabel, todayStr, debounce, formatDT, parseDateStr } from './util.js';
import { toast, openSheet, iconBtn, btn, avatar, chip, field, dateInput, haptic, reducedMotion } from './ui.js';
import { openPersonEditor } from './view-people.js';

const TOP4 = [['food', 'like', '😋', '愛吃'], ['food', 'dislike', '🙅', '不愛吃'], ['hobby', 'topic', '💬', '話題'], ['value', 'care', '💛', '重視']];
const TOP4_KEYS = new Set(TOP4.map(t => `${t[0]}/${t[1]}`));
const OPEN_DEFAULT = new Set(['food', 'hobby', 'value']);
const PRIVATE_SECS = new Set(['intimate']);
const STRUCT = new Set(['job', 'friend', 'quote', 'miles', 'escalate', 'past', 'view', 'opinion']);
const FLAG_ORDER = ['unsure', 'private', 'danger', 'allergy'];

const go = hash => { location.hash = hash; };
function goBack(fallback) { if ((window.__appNav || 0) > 0) history.back(); else go(fallback); }
function autosize(el) { el.style.height = 'auto'; el.style.height = Math.max(el.scrollHeight, 48) + 'px'; }
const isStructured = k => STRUCT.has(k.id) || !!k.timeline;
const flagIcons = e => FLAG_ORDER.filter(f => e.flags && e.flags[f]).map(f => FLAG_DEFS[f].icon).join('');
const sortWhen = (a, b) => (!a.when && !b.when) ? 0 : !a.when ? 1 : !b.when ? -1 : b.when.localeCompare(a.when);

function openSection(pid, secId) {
  const all = store.getSettings().collapsed || {};
  const cur = all[pid] || {};
  if (cur[secId] === false) return;
  if (!(secId in cur) && OPEN_DEFAULT.has(secId)) return;
  store.setSettings({ collapsed: { ...all, [pid]: { ...cur, [secId]: false } } });
}
function scrollToSection(secId) {
  const el = document.querySelector(`[data-testid="section-card"][data-sec="${secId}"]`);
  if (!el) return;
  const r = el.getBoundingClientRect();
  const vh = window.innerHeight || document.documentElement.clientHeight;
  if (r.top >= 0 && r.top < vh - 160) return;
  try { el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }); } catch { el.scrollIntoView(); }
}

function flagToggles(flags, keys = FLAG_ORDER) {
  const wrap = h('div', { class: 'flag-toggles' });
  const draw = () => wrap.replaceChildren(...keys.map(f => h('button', {
    class: ['flag-toggle', `flag-${f}`, flags[f] && 'is-on'], type: 'button', 'data-testid': `flag-${f}`,
    'aria-pressed': String(!!flags[f]), 'aria-label': FLAG_DEFS[f].label,
    onclick: () => { if (flags[f]) delete flags[f]; else flags[f] = true; draw(); },
  }, h('span', { 'aria-hidden': 'true' }, FLAG_DEFS[f].icon), ' ', FLAG_DEFS[f].label)));
  draw();
  return wrap;
}

export function render(container, params = {}) {
  const pid = params.id;
  if (!store.getPerson(pid)) {
    container.replaceChildren(h('div', { class: 'view' }, h('div', { class: 'empty' },
      h('div', { class: 'empty-art', 'aria-hidden': 'true' }, '🤔'), h('p', { class: 'empty-text' }, '找不到這個人'),
      btn('回首頁', () => go('#/'), { variant: 'secondary' }))));
    return;
  }
  const revealed = new Set();
  let unsureOnly = false, showOther = false, showAllMeet = false, rawOpen = false;

  const top = h('div', { class: 'person-top-wrap' });
  const alertBox = h('div');
  const secBox = h('div', { class: 'sections' });
  const otherBox = h('div', { class: 'other-secs' });
  const meetBox = h('div');

  const rawTa = h('textarea', { class: 'input textarea raw-notes', 'data-testid': 'raw-notes', rows: '4', 'aria-label': '原始筆記',
    placeholder: '貼上整理前的筆記…之後再慢慢分類', oninput: () => { autosize(rawTa); saveRaw(); } });
  rawTa.value = store.getPerson(pid).raw || '';
  const saveRaw = debounce(() => { if (store.getPerson(pid)) store.updatePerson(pid, { raw: rawTa.value }); }, 600);
  const rawPreview = h('div', { class: 'raw-preview' });
  const rawBody = h('div', { class: 'raw-body', hidden: true }, rawTa, h('p', { class: 'muted small' }, '自動儲存，只存在這支手機'));
  const rawToggle = h('button', { class: 'section-toggle', type: 'button', 'aria-expanded': 'false',
    onclick: () => { rawOpen = !rawOpen; rawBody.hidden = !rawOpen; rawToggle.setAttribute('aria-expanded', String(rawOpen)); if (rawOpen) { autosize(rawTa); rawTa.focus(); } drawRawPreview(); } },
    h('span', { class: 'section-icon', 'aria-hidden': 'true' }, '📝'), h('span', { class: 'section-label' }, '原始筆記'));
  const rawCard = h('section', { class: 'card raw-card' }, h('div', { class: 'section-head' }, rawToggle), rawPreview, rawBody);
  function drawRawPreview() {
    const first = (rawTa.value || '').trim().split('\n')[0];
    rawPreview.textContent = !rawOpen && first ? first : '';
    rawPreview.hidden = rawOpen || !first;
  }

  const addBtn = h('button', { class: 'add-entry-btn', type: 'button', 'data-testid': 'add-entry-btn', 'aria-label': '記一筆',
    onclick: () => openAdd(pid, {}) }, h('span', { 'aria-hidden': 'true' }, '＋'), h('span', null, '記一筆'));

  container.replaceChildren(h('div', { class: 'view view-person' }, top, alertBox, secBox, otherBox, rawCard, meetBox, h('div', { class: 'bottom-spacer' }), addBtn));

  const isHidden = e => e.flags.private && !revealed.has(e.id);
  const tap = e => { if (isHidden(e)) { revealed.add(e.id); draw(); } else openEntryEditor(pid, e.id); };
  const flagCls = e => [e.flags.unsure && 'is-unsure', e.flags.allergy && 'is-allergy', e.flags.danger && 'is-danger', e.flags.private && 'is-private', isHidden(e) && 'is-blur'];
  const tattrs = e => ({ 'data-testid': 'chip', dataset: { sec: e.sec, kind: e.kind, entryId: e.id }, 'aria-label': isHidden(e) ? '私密，點一下顯示' : e.text, onclick: () => tap(e) });

  function entryChip(e) {
    const fi = flagIcons(e);
    return h('button', { class: ['chip', 'entry-chip', ...flagCls(e)], type: 'button', ...tattrs(e) },
      fi ? h('span', { class: 'chip-flags', 'aria-hidden': 'true' }, fi) : null,
      h('span', { class: 'chip-text' }, e.text),
      e.detail ? h('span', { class: 'chip-more', 'aria-hidden': 'true' }, '…') : null);
  }

  function renderKind(k, es) {
    if (k.id === 'quote') {
      return h('div', { class: 'quotes' }, [...es].sort(sortWhen).map(e => h('button', { class: ['quote-card', ...flagCls(e)], type: 'button', ...tattrs(e) },
        h('div', { class: 'quote-text chip-text' }, e.text),
        h('div', { class: 'quote-meta' }, flagIcons(e), e.when ? ' ' + e.when : ''))));
    }
    if (k.timeline) {
      return h('ol', { class: 'timeline' }, [...es].sort(sortWhen).map(e => h('li', null,
        h('button', { class: ['tl-row', ...flagCls(e)], type: 'button', ...tattrs(e) },
          h('span', { class: 'tl-when' }, e.when || '—'),
          h('span', { class: 'tl-main' },
            h('span', { class: 'tl-text chip-text' }, flagIcons(e) ? flagIcons(e) + ' ' : '', e.text),
            e.detail ? h('span', { class: 'tl-detail chip-text' }, e.detail) : null)))));
    }
    if (k.ordered) {
      return h('div', { class: 'steps' }, es.map((e, i) => [
        i ? h('span', { class: 'step-arrow', 'aria-hidden': 'true' }, '→') : null,
        h('button', { class: ['chip', 'entry-chip', 'step-chip', ...flagCls(e)], type: 'button', ...tattrs(e) },
          h('span', { class: 'step-num' }, String(i + 1)), h('span', { class: 'chip-text' }, e.text))]));
    }
    return h('div', { class: 'chips-wrap' }, es.map(entryChip));
  }

  function editLastMet(p) {
    const di = dateInput({ value: p.lastMet, label: '上次見面', max: todayStr() });
    const s = openSheet({ title: '🕰 上次見面', content: h('div', { class: 'form' }, di, h('div', { class: 'btn-col' },
      btn('今天', () => { store.updatePerson(pid, { lastMet: todayStr() }); s.close(); }, { variant: 'secondary', attrs: { class: 'btn btn-secondary btn-block' } }),
      btn('儲存', () => { store.updatePerson(pid, { lastMet: di.value || '' }); s.close(); }, { variant: 'primary', attrs: { class: 'btn btn-primary btn-block' } }))) });
  }

  function draw() {
    const p = store.getPerson(pid);
    if (!p) return;
    const lmd = parseDateStr(p.lastMet);
    top.replaceChildren(
      h('header', { class: 'top-bar person-bar' },
        iconBtn('←', '返回', () => goBack('#/'), { 'data-testid': 'person-back-btn' }),
        h('div', { class: 'spacer' }),
        h('button', { class: ['icon-btn', 'toggle-btn', unsureOnly && 'is-on'], type: 'button', 'data-testid': 'unsure-filter',
          'aria-pressed': String(unsureOnly), 'aria-label': '只看待確認', title: '只看待確認',
          onclick: () => { unsureOnly = !unsureOnly; draw(); } }, h('span', { 'aria-hidden': 'true' }, '❓')),
        iconBtn('✏️', '編輯', () => openPersonEditor(pid), { 'data-testid': 'person-edit-btn' })),
      h('div', { class: 'person-head' }, avatar(p.name, 'lg'),
        h('div', { class: 'person-head-main' },
          h('h1', { class: 'person-name' }, p.name),
          p.group ? h('div', { class: 'person-group' }, p.group) : null,
          p.birthday ? h('div', { class: 'person-meta' }, '🎂 ', birthdayLabel(p.birthday)) : null,
          h('button', { class: 'person-meta meta-btn', type: 'button', 'aria-label': '修改上次見面', onclick: () => editLastMet(p) },
            '🕰 ', lmd ? `${relTime(p.lastMet)}（${lmd.m}/${lmd.d}）` : '記錄上次見面'))));

    const al = p.entries.filter(e => e.flags.allergy || e.flags.danger);
    alertBox.replaceChildren();
    if (al.length) alertBox.append(h('div', { class: 'alert-band', 'data-testid': 'alert-band', role: 'note', 'aria-label': '過敏與地雷' }, al.map(entryChip)));

    const col = (store.getSettings().collapsed || {})[pid] || {};
    const isPrivSec = (s, es) => PRIVATE_SECS.has(s.id) || (es.length > 0 && es.every(e => e.flags.private));
    const isOpen = (s, es) => {
      if (s.id in col) return !col[s.id];
      if (isPrivSec(s, es)) return false;
      return OPEN_DEFAULT.has(s.id) || p.entries.length <= 10;
    };
    const toggle = (s, open) => {
      const all = store.getSettings().collapsed || {};
      store.setSettings({ collapsed: { ...all, [pid]: { ...(all[pid] || {}), [s.id]: open } } });
    };
    secBox.replaceChildren();
    const empty = [];
    for (const s of SECTIONS) {
      const all = p.entries.filter(e => e.sec === s.id);
      if (!all.length) { empty.push(s); continue; }
      const vis = unsureOnly ? all.filter(e => e.flags.unsure) : all;
      if (unsureOnly && !vis.length) continue;
      const open = isOpen(s, all);
      const body = open ? h('div', { class: 'section-body' }, s.kinds.map(k => {
        let es = store.entriesOf(p, s.id, k.id);
        if (unsureOnly) es = es.filter(e => e.flags.unsure);
        if (!es.length) return null;
        return h('div', { class: 'kind-block' }, h('h3', { class: 'kind-label' }, k.label), renderKind(k, es));
      })) : null;
      secBox.append(h('section', { class: ['card', 'section-card', open && 'is-open'], 'data-testid': 'section-card', dataset: { sec: s.id } },
        h('div', { class: 'section-head' },
          h('button', { class: 'section-toggle', type: 'button', 'data-testid': 'section-toggle', 'aria-expanded': String(open), onclick: () => toggle(s, open) },
            h('span', { class: 'section-icon', 'aria-hidden': 'true' }, s.icon),
            h('span', { class: 'section-label' }, s.label),
            h('span', { class: 'section-count' }, isPrivSec(s, all) && !open ? `🔒 ${vis.length} 筆` : String(vis.length)),
            h('span', { class: 'section-caret', 'aria-hidden': 'true' }, open ? '▾' : '▸')),
          iconBtn('＋', `在${s.label}新增`, () => {
            const r = store.recentKinds().find(x => x.sec === s.id);
            openAdd(pid, { sec: s.id, kind: r ? r.kind : s.kinds[0].id });
          }, { class: 'icon-btn section-add' })),
        body));
    }
    if (unsureOnly && !secBox.childElementCount) secBox.append(h('p', { class: 'muted center' }, '沒有待確認的筆記 👍'));

    otherBox.replaceChildren();
    if (empty.length && !unsureOnly) {
      otherBox.append(h('button', { class: 'btn btn-ghost btn-block', type: 'button', 'aria-expanded': String(showOther), onclick: () => { showOther = !showOther; draw(); } },
        showOther ? '－ 收起' : '＋ 其他分類'));
      if (showOther) otherBox.append(h('div', { class: 'other-grid' }, empty.map(s => h('button', { class: 'other-sec', type: 'button', 'aria-label': `新增${s.label}`,
        onclick: () => openAdd(pid, { sec: s.id, kind: s.kinds[0].id }) }, h('span', { class: 'other-icon', 'aria-hidden': 'true' }, s.icon), h('span', null, s.label)))));
    }

    if (document.activeElement !== rawTa && rawTa.value !== (p.raw || '') && !rawOpen) rawTa.value = p.raw || '';
    drawRawPreview();

    const ms = store.meetupsFor(pid);
    const shown = showAllMeet ? ms : ms.slice(0, 5);
    meetBox.replaceChildren(h('section', { class: 'card meet-card' },
      h('h2', { class: 'card-title' }, '📅 聚會'),
      ms.length ? h('div', { class: 'meet-mini-list' }, shown.map(m => h('button', { class: 'meet-mini', type: 'button', 'data-testid': 'meetup-row', dataset: { meetupId: m.id },
        onclick: () => go(`#/meetup/${m.id}`) }, h('span', { class: 'meet-mini-when' }, formatDT(m.start)), m.place ? h('span', { class: 'meet-mini-place' }, '📍 ', m.place) : null)))
        : h('p', { class: 'muted' }, '還沒有聚會'),
      ms.length > 5 ? btn(showAllMeet ? '收起' : `顯示全部 ${ms.length} 筆`, () => { showAllMeet = !showAllMeet; draw(); }, { variant: 'ghost' }) : null,
      btn('約他/她', () => go(`#/meetup/new?p=${encodeURIComponent(pid)}`), { variant: 'primary', icon: '📅', attrs: { class: 'btn btn-primary btn-block' } })));
  }

  draw();
  const unsub = store.subscribe(() => draw());
  return () => { unsub(); saveRaw.flush(); };
}

/* ---------- 記一筆 ---------- */
export function openAdd(pid, init = {}) {
  let cur = init.sec && findKind(init.sec, init.kind) ? { sec: init.sec, kind: init.kind } : null;
  let flags = {};
  const body = h('div', { class: 'add-sheet' });
  let lastSec = null;
  const s = openSheet({ title: '記一筆', content: body, testid: 'add-entry-sheet',
    onClose: () => { if (lastSec) { const sec = lastSec; setTimeout(() => scrollToSection(sec), 240); } } });

  const kb = (sec, kind, label, icon, big) => h('button', { class: ['kind-btn', big && 'kind-btn-big'], type: 'button', 'data-testid': 'kind-btn', dataset: { sec, kind },
    'aria-label': label, onclick: () => choose(sec, kind) }, icon ? h('span', { class: 'kind-icon', 'aria-hidden': 'true' }, icon) : null, h('span', null, label));

  function step1() {
    const rec = store.recentKinds();
    body.replaceChildren(frag(
      h('div', { class: 'kind-top4' }, TOP4.map(([sec, kind, icon, label]) => kb(sec, kind, label, icon, true))),
      rec.length ? h('div', { class: 'kind-group' }, h('div', { class: 'kind-group-title' }, '🕘 最近'),
        h('div', { class: 'kind-pills' }, rec.filter(r => findKind(r.sec, r.kind)).map(r => kb(r.sec, r.kind, findKind(r.sec, r.kind)?.label || r.kind, findSection(r.sec)?.icon || '')))) : null,
      SECTIONS.map(sec => {
        const ks = sec.kinds.filter(k => !TOP4_KEYS.has(`${sec.id}/${k.id}`));
        if (!ks.length) return null;
        return h('div', { class: 'kind-group' }, h('div', { class: 'kind-group-title' }, `${sec.icon} ${sec.label}`),
          h('div', { class: 'kind-pills' }, ks.map(k => kb(sec.id, k.id, k.label))));
      })));
  }

  function choose(sec, kind) { cur = { sec, kind }; flags = store.defaultFlagsFor(sec, kind); step2(); }

  function step2() {
    const sec = findSection(cur.sec), k = findKind(cur.sec, cur.kind);
    if (!sec || !k) { step1(); return; }
    const isQuote = k.id === 'quote';
    const structured = isStructured(k);
    let more = !!(k.timeline || isQuote);
    const input = isQuote
      ? h('textarea', { class: 'input textarea', 'data-testid': 'entry-input', rows: '4', placeholder: '貼上原文…', 'aria-label': k.label, oninput: () => autosize(input) })
      : h('input', { class: 'input entry-input', type: 'text', 'data-testid': 'entry-input', autocomplete: 'off', enterkeyhint: 'enter',
          placeholder: structured ? k.label : `${k.label}（可用、分隔多筆）`, 'aria-label': k.label,
          onkeydown: ev => { if (ev.key === 'Enter' && !ev.isComposing && ev.keyCode !== 229) { ev.preventDefault(); submit(); } } });
    const detail = h('input', { class: 'input', type: 'text', 'data-testid': 'entry-detail-input', autocomplete: 'off', placeholder: '補充說明', 'aria-label': '補充說明' });
    const when = h('input', { class: 'input', type: isQuote ? 'date' : 'text', 'data-testid': 'entry-when-input', autocomplete: 'off',
      placeholder: k.timeline ? '例：2019–2022' : '日期', 'aria-label': isQuote ? '日期' : (k.timeline ? '期間' : '日期'), value: isQuote ? todayStr() : '' });
    const adv = h('div', { class: 'entry-adv', hidden: !more },
      field('補充說明', detail),
      field(isQuote ? '日期' : (k.timeline ? '期間' : '日期／期間'), when),
      flagToggles(flags));
    const moreBtn = h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'entry-more-btn', 'aria-label': '更多選項', 'aria-expanded': String(more),
      onclick: () => { more = !more; adv.hidden = !more; moreBtn.setAttribute('aria-expanded', String(more)); } }, '⋯');
    const added = h('div', { class: 'chips-wrap added-list', 'aria-live': 'polite' });
    const sugg = h('div', { class: 'chips-wrap sugg' });

    function drawSugg() {
      const list = structured ? [] : store.suggestions(cur.sec, cur.kind, pid, 6);
      sugg.replaceChildren(...list.map(t => chip(t, { small: true, className: 'chip-sugg', attrs: { 'aria-label': `加入 ${t}` }, onClick: () => { addTexts([t]); input.focus(); } })));
      sugg.hidden = !list.length;
    }
    function addTexts(texts) {
      let n = 0;
      for (const t of texts) {
        const e = store.addEntry(pid, { sec: cur.sec, kind: cur.kind, text: t, detail: detail.value.trim(), when: when.value.trim(), flags: { ...flags } });
        if (e) { n++; added.prepend(h('span', { class: ['chip', 'chip-sm', 'chip-static', 'chip-added', !reducedMotion() && 'chip-pop'] }, '✓ ', t)); }
      }
      if (n) { lastSec = cur.sec; openSection(pid, cur.sec); store.recordKindUse(cur.sec, cur.kind); haptic(); detail.value = ''; if (!isQuote) when.value = ''; }
      drawSugg();
      return n;
    }
    function submit() {
      const v = input.value;
      const parts = (isQuote || structured ? [v.trim()] : v.split(/[,、，]/).map(x => x.trim())).filter(Boolean);
      if (!parts.length) return false;
      addTexts(parts);
      input.value = '';
      if (isQuote) autosize(input);
      input.focus();
      return true;
    }

    body.replaceChildren(
      h('div', { class: 'entry-kind-row' },
        h('button', { class: 'chip chip-active kind-pill', type: 'button', 'aria-label': '更換分類', onclick: () => step1() }, `${sec.icon} ${k.label}`, h('span', { class: 'chip-x', 'aria-hidden': 'true' }, '▾')),
        moreBtn),
      input, sugg, adv, added,
      h('div', { class: 'btn-col' },
        isQuote ? btn('儲存', () => submit(), { variant: 'primary', attrs: { class: 'btn btn-primary btn-block' } }) : null,
        btn('完成', () => { submit(); s.close(); }, { variant: isQuote ? 'secondary' : 'primary', testid: 'entry-done-btn', attrs: { class: `btn btn-${isQuote ? 'secondary' : 'primary'} btn-block` } })));
    drawSugg();
    setTimeout(() => { try { input.focus(); } catch { /* ignore */ } }, 60);
  }

  try {
    if (cur) choose(cur.sec, cur.kind); else step1();
  } catch (e) {
    console.error(e);
    s.close();
    throw e;
  }
  return s;
}

/* ---------- 編輯 entry ---------- */
export function openEntryEditor(pid, eid) {
  const p = store.getPerson(pid);
  const e = p && p.entries.find(x => x.id === eid);
  if (!e) return;
  const k = findKind(e.sec, e.kind);
  const flags = { ...e.flags };
  const isQuote = k && k.id === 'quote';
  const text = isQuote
    ? h('textarea', { class: 'input textarea', rows: '5', 'aria-label': '內容', oninput: () => autosize(text) })
    : h('input', { class: 'input', type: 'text', autocomplete: 'off', 'aria-label': '內容' });
  text.value = e.text;
  const detail = h('textarea', { class: 'input textarea', rows: '2', placeholder: '補充說明', 'aria-label': '補充說明', 'data-testid': 'entry-detail-input' });
  detail.value = e.detail || '';
  const when = h('input', { class: 'input', type: 'text', autocomplete: 'off', placeholder: 'YYYY-MM-DD 或期間', 'aria-label': '日期／期間', 'data-testid': 'entry-when-input', value: e.when || '' });
  const kindSel = h('select', { class: 'input', 'aria-label': '分類' },
    SECTIONS.map(s => h('optgroup', { label: `${s.icon} ${s.label}` }, s.kinds.map(kk => h('option', { value: `${s.id}/${kk.id}` }, kk.label)))));
  kindSel.value = `${e.sec}/${e.kind}`;
  const err = h('p', { class: 'form-error', role: 'alert' });

  function save() {
    const t = text.value.trim();
    if (!t) { err.textContent = '內容不能空白'; return; }
    const [sec, kind] = kindSel.value.split('/');
    const ok = store.updateEntry(pid, eid, { text: isQuote ? text.value.replace(/\s+$/, '') : t, detail: detail.value.trim(), when: when.value.trim(), sec, kind, flags: { ...flags } });
    if (ok) openSection(pid, ok.sec);
    s.close();
    if (ok) { const secId = ok.sec; setTimeout(() => scrollToSection(secId), 240); }
  }
  function del() {
    const undo = store.deleteEntry(pid, eid);
    s.close();
    toast('已刪除', { undo });
  }

  const s = openSheet({
    title: k ? `${findSection(e.sec)?.icon || ''} ${k.label}` : '編輯',
    testid: 'entry-edit-sheet',
    content: h('form', { class: 'form', onsubmit: ev => { ev.preventDefault(); save(); } },
      field('內容', text), field('補充說明', detail), field('日期／期間', when),
      flagToggles(flags), field('分類', kindSel),
      k && k.ordered ? h('div', { class: 'order-row' }, h('span', { class: 'field-label' }, '順序'),
        iconBtn('↑', '往前', () => store.moveEntry(pid, eid, -1)), iconBtn('↓', '往後', () => store.moveEntry(pid, eid, 1))) : null,
      err,
      h('div', { class: 'btn-col' },
        btn('儲存', save, { variant: 'primary', attrs: { class: 'btn btn-primary btn-block' } }),
        btn('刪除', del, { variant: 'danger', icon: '🗑', attrs: { class: 'btn btn-danger btn-block' } }))),
  });
  if (isQuote) requestAnimationFrame(() => autosize(text));
  return s;
}
