// view-people.js — 首頁（人物列表、搜尋、篩選、提示）+ 新增／編輯人物 sheet
// 匯出：render(container, params) -> cleanup；openPersonEditor(personId|null)
import { findSection, findKind } from './schema.js';
import * as store from './store.js';
import { h, highlight, snippet, relTime, birthdayInfo, formatMD, isDateStr, isMonthDayStr, todayStr } from './util.js';
import { toast, openSheet, confirmSheet, iconBtn, btn, avatar, chip, field, dateInput } from './ui.js';

const ui = { q: '', group: '', unsureOnly: false };

function go(hash) { location.hash = hash; }

export function render(container) {
  const searchInput = h('input', {
    class: 'input search-input', type: 'search', placeholder: '搜尋人或筆記', 'data-testid': 'search-input',
    'aria-label': '搜尋人或筆記', autocomplete: 'off', enterkeyhint: 'search', value: ui.q,
    oninput: () => { ui.q = searchInput.value; draw(); },
  });
  const unsureBtn = h('button', { class: 'icon-btn toggle-btn', type: 'button', 'aria-label': '只看有待確認的人', title: '只看待確認',
    onclick: () => { ui.unsureOnly = !ui.unsureOnly; draw(); } }, h('span', { 'aria-hidden': 'true' }, '❓'));
  const sortBtn = h('button', { class: 'btn btn-ghost sort-btn', type: 'button', 'aria-label': '切換排序',
    onclick: () => { store.setSettings({ sortMode: store.getSettings().sortMode === 'lastMet' ? 'name' : 'lastMet' }); } });

  const chipsRow = h('div', { class: 'chips-row', role: 'tablist', 'aria-label': '群組篩選' });
  const hints = h('div', { class: 'hints' });
  const list = h('div', { class: 'person-list', role: 'list' });
  const fab = h('button', { class: 'fab', type: 'button', 'aria-label': '新增朋友', 'data-testid': 'add-person-btn',
    onclick: () => openPersonEditor(null) }, h('span', { 'aria-hidden': 'true' }, '＋'));

  const root = h('div', { class: 'view view-people' },
    h('header', { class: 'top-bar' },
      h('div', { class: 'search-wrap' }, h('span', { class: 'search-icon', 'aria-hidden': 'true' }, '🔍'), searchInput),
      unsureBtn, sortBtn),
    chipsRow, hints, list, fab);
  container.replaceChildren(root);

  function draw() {
    const st = store.getState();
    const settings = store.getSettings();
    const mode = settings.sortMode === 'lastMet' ? 'lastMet' : 'name';
    sortBtn.replaceChildren(h('span', { 'aria-hidden': 'true' }, mode === 'lastMet' ? '🕰' : '🔤'), h('span', { class: 'sort-label' }, mode === 'lastMet' ? '久沒見' : '姓名'));
    unsureBtn.classList.toggle('is-on', ui.unsureOnly);
    unsureBtn.setAttribute('aria-pressed', String(ui.unsureOnly));

    // group chips
    const gs = store.groups();
    if (ui.group && !gs.includes(ui.group)) ui.group = '';
    chipsRow.replaceChildren();
    if (gs.length) {
      chipsRow.append(chip('全部', { active: !ui.group, onClick: () => { ui.group = ''; draw(); } }));
      gs.forEach(g => chipsRow.append(chip(g, { active: ui.group === g, onClick: () => { ui.group = ui.group === g ? '' : g; draw(); } })));
    }
    chipsRow.hidden = !gs.length;

    // hints
    hints.replaceChildren();
    const q = ui.q.trim();
    if (!q && !ui.unsureOnly && st.people.length) {
      const bd = store.upcomingBirthdays(30).slice(0, 3);
      if (bd.length) {
        hints.append(h('div', { class: 'hint-row', role: 'group', 'aria-label': '即將生日' },
          h('span', { class: 'hint-icon', 'aria-hidden': 'true' }, '🎂'),
          h('div', { class: 'hint-chips' },
            bd.map(({ person, info }) => h('button', { class: 'hint-chip', type: 'button', onclick: () => go(`#/person/${person.id}`) },
              h('span', { class: 'hint-chip-name' }, person.name),
              h('span', { class: 'hint-chip-sub' }, `${formatMD(info.m, info.d)} · ${info.daysUntil === 0 ? '今天' : `${info.daysUntil}天`}`))))));
      }
      const lm = store.longNoMeet(3);
      if (lm.length) {
        hints.append(h('div', { class: 'hint-row', role: 'group', 'aria-label': '好久沒見' },
          h('span', { class: 'hint-icon', 'aria-hidden': 'true' }, '🕰'),
          h('div', { class: 'hint-chips' },
            lm.map(p => h('button', { class: 'hint-chip', type: 'button', onclick: () => go(`#/person/${p.id}`) },
              h('span', { class: 'hint-chip-name' }, p.name),
              h('span', { class: 'hint-chip-sub' }, p.lastMet ? relTime(p.lastMet, todayStr()) : '好久沒見'))))));
      }
    }
    hints.hidden = !hints.childElementCount;

    // list
    list.replaceChildren();
    if (!st.people.length) {
      list.append(h('div', { class: 'empty' },
        h('div', { class: 'empty-art', 'aria-hidden': 'true' }, '🫶'),
        h('p', { class: 'empty-text' }, '記住身邊重要的人'),
        btn('新增第一位朋友', () => openPersonEditor(null), { variant: 'primary', icon: '＋' })));
      return;
    }
    const results = store.search(ui.q, { unsureOnly: ui.unsureOnly, group: ui.group });
    const hitMap = new Map(results.map(r => [r.person.id, r.hit]));
    const sorted = store.sortPeople(results.map(r => r.person), mode);
    if (!sorted.length) {
      list.append(h('div', { class: 'empty empty-sm' }, h('div', { class: 'empty-art', 'aria-hidden': 'true' }, '🔎'), h('p', { class: 'empty-text' }, '找不到')));
      return;
    }
    const today = todayStr();
    const sq = ui.q.trim() === '?' || ui.q.trim() === '？' ? '' : ui.q.trim();
    for (const p of sorted) {
      const hit = hitMap.get(p.id);
      const b = birthdayInfo(p.birthday, today);
      const soon = b && b.daysUntil <= 14;
      const sub = [p.group, p.lastMet ? relTime(p.lastMet, today) : ''].filter(Boolean).join(' · ');
      let hitLine = null;
      if (hit) {
        let label;
        if (hit.type === 'entry') {
          const s = findSection(hit.sec), k = findKind(hit.sec, hit.kind);
          label = `${s ? s.icon : ''} ${k ? k.label : ''}`;
        } else if (hit.type === 'raw') label = '📝 筆記';
        else label = '📍 聚會';
        hitLine = h('div', { class: 'row-hit' }, h('span', { class: 'row-hit-label' }, label + ' '), highlight(snippet(hit.text, sq), sq));
      }
      list.append(h('button', {
        class: 'person-row', type: 'button', role: 'listitem', 'data-testid': 'person-row', dataset: { personId: p.id },
        'aria-label': p.name, onclick: () => go(`#/person/${p.id}`),
      },
        avatar(p.name, 'md'),
        h('div', { class: 'row-main' },
          h('div', { class: 'row-name' }, sq ? highlight(p.name, sq) : p.name, soon ? h('span', { class: 'row-bday', 'aria-label': '生日將近' }, ' 🎂') : null),
          sub ? h('div', { class: 'row-sub' }, sub) : null,
          hitLine),
        h('span', { class: 'row-chev', 'aria-hidden': 'true' }, '›')));
    }
  }

  draw();
  const unsub = store.subscribe(() => draw());
  return () => unsub();
}

/* ---------- 新增／編輯人物 ---------- */
export function openPersonEditor(personId) {
  const person = personId ? store.getPerson(personId) : null;
  const pad = n => String(n).padStart(2, '0');

  const nameInput = h('input', { class: 'input', type: 'text', 'data-testid': 'person-name-input', autofocus: true,
    autocomplete: 'off', enterkeyhint: 'done', value: person ? person.name : '', 'aria-label': '姓名', placeholder: '名字',
    onkeydown: ev => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); save(); } } });
  const groupInput = h('input', { class: 'input', type: 'text', 'data-testid': 'person-group-input', autocomplete: 'off',
    value: person ? person.group : '', 'aria-label': '群組', placeholder: '同事、大學、家人…', oninput: () => drawGroupChips() });
  const groupChips = h('div', { class: 'chips-wrap' });
  function drawGroupChips() {
    groupChips.replaceChildren(...store.groups().map(g => chip(g, { small: true, active: groupInput.value.trim() === g,
      onClick: () => { groupInput.value = groupInput.value.trim() === g ? '' : g; drawGroupChips(); } })));
  }
  drawGroupChips();

  const bd = person ? person.birthday : '';
  const noYear = h('input', { type: 'checkbox', checked: isMonthDayStr(bd), 'aria-label': '不知道年份', onchange: () => syncBd() });
  const bdFull = dateInput({ value: isDateStr(bd) ? bd : '', testid: 'person-birthday-input', label: '生日', max: todayStr() });
  const mSel = h('select', { class: 'input', 'aria-label': '月' }, h('option', { value: '' }, '月'),
    Array.from({ length: 12 }, (_, i) => h('option', { value: pad(i + 1) }, `${i + 1} 月`)));
  const dSel = h('select', { class: 'input', 'aria-label': '日' }, h('option', { value: '' }, '日'),
    Array.from({ length: 31 }, (_, i) => h('option', { value: pad(i + 1) }, `${i + 1} 日`)));
  if (isMonthDayStr(bd)) { mSel.value = bd.slice(2, 4); dSel.value = bd.slice(5, 7); }
  else if (isDateStr(bd)) { mSel.value = bd.slice(5, 7); dSel.value = bd.slice(8, 10); }
  const mdWrap = h('div', { class: 'md-selects' }, mSel, dSel);
  function syncBd() {
    if (noYear.checked) {
      const v = bdFull.value;
      if (isDateStr(v)) { mSel.value = v.slice(5, 7); dSel.value = v.slice(8, 10); }
    }
    bdFull.hidden = noYear.checked; mdWrap.hidden = !noYear.checked;
  }
  syncBd();

  const lastMet = dateInput({ value: person ? person.lastMet : '', testid: 'person-lastmet-input', label: '上次見面', max: todayStr() });

  const err = h('p', { class: 'form-error', role: 'alert' });

  function readBirthday() {
    if (noYear.checked) {
      if (!mSel.value || !dSel.value) return '';
      const s = `--${mSel.value}-${dSel.value}`;
      return isMonthDayStr(s) ? s : null;
    }
    return bdFull.value || '';
  }

  function save() {
    const name = nameInput.value.trim();
    if (!name) { err.textContent = '請輸入姓名'; nameInput.focus(); return; }
    const birthday = readBirthday();
    if (birthday === null) { err.textContent = '生日日期不正確'; return; }
    const data = { name, group: groupInput.value.trim(), birthday, lastMet: lastMet.value || '' };
    try {
      if (person) {
        store.updatePerson(person.id, data);
        s.close();
        toast('已儲存', { duration: 2000 });
      } else {
        const p = store.addPerson(data);
        s.close();
        go(`#/person/${p.id}`);
      }
    } catch (e) { err.textContent = e.message || '儲存失敗'; }
  }

  async function del() {
    const ok = await confirmSheet({ title: `刪除「${person.name}」？`, message: '所有筆記都會刪除，相關聚會也會移除此人。', confirmText: '刪除', danger: true });
    if (!ok) return;
    const name = person.name;
    const undo = store.deletePerson(person.id);
    s.close();
    go('#/');
    toast(`已刪除 ${name}`, { undo: () => { undo(); } });
  }

  const s = openSheet({
    title: person ? '編輯' : '新增朋友',
    testid: 'person-sheet',
    content: h('form', { class: 'form', onsubmit: ev => { ev.preventDefault(); save(); } },
      field('姓名', nameInput),
      field('群組', groupInput),
      groupChips,
      h('div', { class: 'field' },
        h('span', { class: 'field-label' }, '🎂 生日'),
        bdFull, mdWrap,
        h('label', { class: 'check' }, noYear, h('span', null, '不知道年份'))),
      field('🕰 上次見面', lastMet),
      err,
      h('div', { class: 'btn-col' },
        btn('儲存', save, { variant: 'primary', testid: 'person-save-btn', attrs: { class: 'btn btn-primary btn-block' } }),
        person ? btn('刪除這個人', del, { variant: 'danger', icon: '🗑', attrs: { class: 'btn btn-danger btn-block' } }) : null)),
  });
  return s;
}
