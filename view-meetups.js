// view-meetups.js — 聚會列表 + 新增／編輯聚會（含 .ics 產生與開啟）
// 匯出：render(container, params) -> cleanup；showIcsHelp(ics, meetupId)
import * as store from './store.js';
import { buildIcs, openIcs, downloadIcs, canShareIcs, shareIcs, ALL_DAY_MIN } from './ics.js';
import { h, frag, formatDT, nextSaturdayNoon, nowLocalDT, norm } from './util.js';
import { toast, openSheet, confirmSheet, btn, avatar, chip, field, iconBtn } from './ui.js';

function go(hash) { location.hash = hash; }

export function render(container, params = {}) {
  const id = params.id;
  if (id) return renderEditor(container, id, params.p || (params.query && params.query.p) || '');
  return renderList(container);
}

/* ---------- 列表 ---------- */
function renderList(container) {
  const list = h('div', { class: 'meetup-list' });
  const root = h('div', { class: 'view view-meetups' },
    h('header', { class: 'top-bar' }, h('h1', { class: 'page-title' }, '📅 聚會')),
    h('div', { class: 'page-actions' },
      btn('新聚會', () => go('#/meetup/new'), { variant: 'primary', icon: '＋', testid: 'new-meetup-btn', attrs: { class: 'btn btn-primary btn-block btn-lg' } })),
    list);
  container.replaceChildren(root);

  function row(m) {
    const st = store.getState();
    const ps = m.personIds.map(pid => st.people.find(p => p.id === pid)).filter(Boolean);
    return h('button', { class: 'meetup-row', type: 'button', 'data-testid': 'meetup-row', dataset: { meetupId: m.id },
      onclick: () => go(`#/meetup/${m.id}`) },
      h('div', { class: 'meetup-when' }, formatDT(m.start) + (m.durationMin >= ALL_DAY_MIN ? ' 全天' : '')),
      m.place ? h('div', { class: 'meetup-place' }, '📍 ', m.place) : null,
      h('div', { class: 'meetup-people' }, ps.map(p => h('span', { class: 'mini-person' }, avatar(p.name, 'sm'), h('span', null, p.name)))));
  }

  function draw() {
    const now = nowLocalDT();
    const all = store.getState().meetups;
    const up = all.filter(m => m.start > now).sort((a, b) => a.start.localeCompare(b.start));
    const past = all.filter(m => m.start <= now).sort((a, b) => b.start.localeCompare(a.start));
    list.replaceChildren();
    if (!all.length) {
      list.append(h('div', { class: 'empty' }, h('div', { class: 'empty-art', 'aria-hidden': 'true' }, '🍽'), h('p', { class: 'empty-text' }, '還沒有聚會')));
      return;
    }
    if (up.length) list.append(frag(h('h2', { class: 'list-head' }, '即將到來'), up.map(row)));
    if (past.length) list.append(frag(h('h2', { class: 'list-head' }, '過去'), past.map(row)));
  }
  draw();
  const unsub = store.subscribe(draw);
  return () => unsub();
}

/* ---------- 編輯 ---------- */
function renderEditor(container, id, preselect) {
  const existing = id !== 'new' ? store.getMeetup(id) : null;
  if (id !== 'new' && !existing) {
    container.replaceChildren(h('div', { class: 'view' },
      h('div', { class: 'empty' }, h('div', { class: 'empty-art', 'aria-hidden': 'true' }, '🤔'), h('p', { class: 'empty-text' }, '找不到這個聚會'),
        btn('回聚會列表', () => go('#/meetups'), { variant: 'secondary' }))));
    return;
  }
  const selected = new Set(existing ? existing.personIds : []);
  if (!existing && preselect && store.getPerson(preselect)) selected.add(preselect);

  const selWrap = h('div', { class: 'chips-wrap selected-people' });
  const search = h('input', { class: 'input', type: 'search', placeholder: '🔍 找人', 'data-testid': 'meetup-person-search', 'aria-label': '搜尋人', autocomplete: 'off',
    oninput: () => drawOptions() });
  const options = h('div', { class: 'chips-wrap person-options' });
  const dt = h('input', { class: 'input', type: 'datetime-local', 'data-testid': 'meetup-date-input', 'aria-label': '日期時間',
    value: existing ? existing.start : nextSaturdayNoon() });
  const dur = h('select', { class: 'input', 'aria-label': '時長' },
    [[60, '1 小時'], [120, '2 小時'], [180, '3 小時'], [240, '半天（4 小時）'], [ALL_DAY_MIN, '全天']].map(([v, t]) => h('option', { value: String(v) }, t)));
  const durVal = existing ? existing.durationMin : 120;
  dur.value = [60, 120, 180, 240, ALL_DAY_MIN].includes(durVal) ? String(durVal) : (dur.append(h('option', { value: String(durVal) }, `${durVal} 分鐘`)), String(durVal));
  const place = h('input', { class: 'input', type: 'text', 'data-testid': 'meetup-place-input', placeholder: '餐廳、地點', autocomplete: 'off', value: existing ? existing.place : '', 'aria-label': '地點' });
  const note = h('textarea', { class: 'input textarea', 'data-testid': 'meetup-note-input', rows: '3', placeholder: '備註', 'aria-label': '備註' });
  note.value = existing ? existing.note : '';
  const foodBox = h('div', { class: 'food-preview' });
  const err = h('p', { class: 'form-error', role: 'alert' });

  function drawSelected() {
    const st = store.getState();
    selWrap.replaceChildren(...[...selected].map(pid => st.people.find(p => p.id === pid)).filter(Boolean).map(p =>
      chip(p.name, { active: true, removable: true, attrs: { 'aria-label': `移除 ${p.name}` },
        onClick: () => { selected.delete(p.id); drawAll(); }, onRemove: () => { selected.delete(p.id); drawAll(); } })));
    if (!selected.size) selWrap.append(h('span', { class: 'muted' }, '選擇要約的人'));
    addCalBtn.disabled = !selected.size;
    addCalBtn.setAttribute('aria-disabled', String(!selected.size));
    actionHint.textContent = selected.size ? '' : '先選人';
  }
  function drawOptions() {
    const q = norm(search.value);
    const ppl = store.sortPeople(store.getState().people, 'name').filter(p => !selected.has(p.id) && (!q || norm(p.name).includes(q) || norm(p.group).includes(q)));
    options.replaceChildren(...ppl.slice(0, q ? 50 : 30).map(p =>
      chip(p.name, { attrs: { 'data-testid': 'meetup-person-option', 'data-person-id': p.id, 'aria-label': `加入 ${p.name}` },
        onClick: () => { selected.add(p.id); search.value = ''; drawAll(); } })));
  }
  function drawFood() {
    foodBox.replaceChildren();
    const st = store.getState();
    const ps = [...selected].map(pid => st.people.find(p => p.id === pid)).filter(Boolean);
    const many = ps.length > 1;
    const blocks = [];
    for (const p of ps) {
      const pick = kind => p.entries.filter(e => e.sec === 'food' && e.kind === kind && !e.flags.private).slice(0, 8);
      const rows = [['like', '😋 愛吃', ''], ['dislike', '🙅 不愛吃', ''], ['allergy', '🚨 過敏', 'chip-allergy']]
        .map(([k, label, cls]) => { const es = pick(k); return es.length ? h('div', { class: 'food-row' }, h('span', { class: 'food-label' }, label),
          es.map(e => h('span', { class: ['chip', 'chip-sm', 'chip-static', cls || (e.flags.allergy ? 'chip-allergy' : '')] }, e.text))) : null; })
        .filter(Boolean);
      if (rows.length) blocks.push(h('div', { class: 'food-person' }, many ? h('div', { class: 'food-name' }, p.name) : null, rows));
    }
    if (blocks.length) foodBox.append(frag(h('h3', { class: 'food-title' }, '🍜 選餐廳參考'), blocks));
    foodBox.hidden = !blocks.length;
  }
  function drawAll() { drawSelected(); drawOptions(); drawFood(); }

  function collect() {
    if (!selected.size) { err.textContent = '請至少選一個人'; return null; }
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(dt.value)) { err.textContent = '請選擇日期時間'; return null; }
    err.textContent = '';
    return { personIds: [...selected], start: dt.value.slice(0, 16), durationMin: +dur.value || 120, place: place.value.trim(), note: note.value.trim() };
  }
  function persist() {
    const data = collect();
    if (!data) return null;
    try {
      let m;
      if (existing) m = store.updateMeetup(existing.id, { ...data, sequence: (existing.sequence || 0) + 1 });
      else m = store.addMeetup(data);
      store.syncLastMet();
      return m;
    } catch (e) { err.textContent = e.message || '儲存失敗'; return null; }
  }
  function saveOnly() {
    const m = persist();
    if (!m) return;
    toast('已儲存聚會', { duration: 2500 });
    go('#/meetups');
  }
  function addCal() {
    const m = persist();
    if (!m) return;
    const ics = buildIcs(m, store.getState().people);
    go('#/meetups');
    setTimeout(() => {
      openIcs(ics, m.id);
      setTimeout(() => showIcsHelp(ics, m.id), 600);
    }, 150);
  }
  async function del() {
    const ok = await confirmSheet({ title: '刪除這個聚會？', confirmText: '刪除', danger: true });
    if (!ok) return;
    const undo = store.deleteMeetup(existing.id);
    go('#/meetups');
    toast('已刪除聚會', { undo });
  }

  const addCalBtn = btn('加到行事曆', addCal, { variant: 'primary', icon: '📅', testid: 'meetup-add-cal-btn', attrs: { class: 'btn btn-primary btn-block btn-lg' } });
  const actionHint = h('span', { class: 'actionbar-hint' });
  const root = h('div', { class: 'view view-meetup-edit' },
    h('header', { class: 'top-bar' },
      iconBtn('←', '返回', () => { if (history.length > 1) history.back(); else go('#/meetups'); }, { 'data-testid': 'meetup-back-btn' }),
      h('h1', { class: 'page-title' }, existing ? '編輯聚會' : '新聚會')),
    h('form', { class: 'form', onsubmit: ev => { ev.preventDefault(); addCal(); } },
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, '👥 誰'), selWrap, search, options),
      field('🕒 時間', dt),
      field('⏳ 時長', dur),
      field('📍 地點', place),
      field('📝 備註', note),
      foodBox,
      err,
      existing ? h('div', { class: 'btn-col' },
        btn('刪除聚會', del, { variant: 'danger', icon: '🗑', attrs: { class: 'btn btn-danger btn-block' } })) : null),
    h('div', { class: 'meetup-actionbar' },
      h('div', { class: 'actionbar-main' }, addCalBtn, actionHint),
      btn('只儲存', saveOnly, { variant: 'secondary', testid: 'meetup-save-only-btn', attrs: { class: 'btn btn-secondary btn-lg' } })));
  container.replaceChildren(root);
  drawAll();
  const unsub = store.subscribe(() => { drawSelected(); drawOptions(); drawFood(); });
  return () => unsub();
}

export function showIcsHelp(ics, meetupId) {
  const s = openSheet({
    title: '沒跳出行事曆？',
    testid: 'ics-help-sheet',
    content: h('div', { class: 'btn-col' },
      btn('再試一次', () => { s.close(); openIcs(ics, meetupId); }, { variant: 'primary', icon: '🔁', attrs: { class: 'btn btn-primary btn-block' } }),
      btn('下載 .ics', () => { downloadIcs(ics, 'meetup.ics'); }, { variant: 'secondary', icon: '⬇️', attrs: { class: 'btn btn-secondary btn-block' } }),
      canShareIcs() ? btn('分享檔案', async () => { await shareIcs(ics, 'meetup.ics'); }, { variant: 'secondary', icon: '📤', attrs: { class: 'btn btn-secondary btn-block' } }) : null,
      btn('完成', () => s.close(), { variant: 'ghost', attrs: { class: 'btn btn-ghost btn-block' } })),
  });
  return s;
}
