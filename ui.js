// ui.js — 共用 UI 元件
// 匯出 API：
//   toast(msg, {undo?:fn, duration?:5000, onClick?:fn, actionLabel?:string}): {close}
//      DOM: .toast[data-testid=toast]，復原按鈕 data-testid=undo-btn
//   openSheet({title?, content: Node|Node[], onClose?, className?, full?, testid?}): {el, body, close}
//      DOM: .sheet-backdrop > .sheet(.sheet-full) > .sheet-handle, .sheet-header(.sheet-title, .sheet-close), .sheet-body
//   closeAllSheets()
//   confirmSheet({title, message?, confirmText='確定', cancelText='取消', danger?:bool, requireText?:string}): Promise<boolean>
//   iconBtn(emoji, label, onClick, attrs?): <button class="icon-btn">
//   btn(text, onClick, {variant:'primary'|'secondary'|'danger'|'ghost', testid, icon, attrs}): <button class="btn btn-*">
//   avatar(name, size='md'): <span class="avatar avatar-md">
//   chip(text, {onClick, active, removable, onRemove, className, attrs, small}): <button class="chip">
//   field(label, input, hint?): <label class="field">
//   dateInput({value, testid, onChange, clearable=true, max}): <div class="date-field">（.value getter）
//   haptic(): 輕震動（支援時）
//   reducedMotion(): boolean

import { h, avatarColor, initial } from './util.js';

let toastRoot = null;
function getToastRoot() {
  if (!toastRoot || !document.body.contains(toastRoot)) {
    toastRoot = h('div', { class: 'toast-root', 'aria-live': 'polite', role: 'status' });
    document.body.appendChild(toastRoot);
  }
  return toastRoot;
}

export function toast(msg, opts = {}) {
  const { undo, duration = 5000, onClick, actionLabel } = opts;
  const root = getToastRoot();
  root.replaceChildren();
  let timer = null, closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    el.classList.add('toast-out');
    if (reducedMotion()) el.remove(); else setTimeout(() => el.remove(), 200);
  };
  const el = h('div', { class: ['toast', onClick && 'toast-clickable'], 'data-testid': 'toast',
      onclick: onClick ? () => { close(); onClick(); } : null },
    h('span', { class: 'toast-msg' }, msg),
    undo ? h('button', { class: 'toast-action', type: 'button', 'data-testid': 'undo-btn', 'aria-label': '復原',
      onclick: ev => { ev.stopPropagation(); close(); undo(); } }, actionLabel || '↩︎ 復原') : null,
    onClick && actionLabel && !undo ? h('span', { class: 'toast-action' }, actionLabel) : null,
  );
  root.appendChild(el);
  if (duration > 0) timer = setTimeout(close, duration);
  return { close };
}

const sheetStack = [];
export function openSheet({ title, content, onClose, className, full, testid } = {}) {
  const prevFocus = document.activeElement;
  const body = h('div', { class: 'sheet-body' }, content);
  const sheet = h('div', { class: ['sheet', full && 'sheet-full', className], role: 'dialog', 'aria-modal': 'true', 'aria-label': title || '對話框', 'data-testid': testid, tabindex: '-1' },
    h('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
    title != null ? h('div', { class: 'sheet-header' },
      h('h2', { class: 'sheet-title' }, title),
      h('button', { class: 'icon-btn sheet-close', type: 'button', 'aria-label': '關閉', onclick: () => close() }, '✕')) : null,
    body);
  const backdrop = h('div', { class: 'sheet-backdrop', onclick: ev => { if (ev.target === backdrop) close(); } }, sheet);
  let closed = false;
  const onKey = ev => { if (ev.key === 'Escape' && sheetStack[sheetStack.length - 1] === api) { ev.preventDefault(); close(); } };
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    const i = sheetStack.indexOf(api);
    if (i >= 0) sheetStack.splice(i, 1);
    backdrop.classList.add('sheet-out');
    backdrop.style.pointerEvents = 'none';
    const rm = () => { try { backdrop.remove(); } catch { /* ignore */ } };
    let instant = false;
    try { instant = reducedMotion(); } catch { instant = false; }
    if (instant) rm(); else setTimeout(rm, 200);
    for (let j = sheetStack.length - 1; j >= 0; j--) {
      if (!document.body.contains(sheetStack[j].el)) sheetStack.splice(j, 1);
    }
    if (!sheetStack.length) document.body.classList.remove('sheet-open');
    try { onClose && onClose(); } catch (e) { console.error(e); }
    if (prevFocus && prevFocus.focus && document.body.contains(prevFocus)) { try { prevFocus.focus({ preventScroll: true }); } catch { /* ignore */ } }
  }
  const api = { el: sheet, body, close };
  sheetStack.push(api);
  document.addEventListener('keydown', onKey);
  document.body.appendChild(backdrop);
  document.body.classList.add('sheet-open');
  requestAnimationFrame(() => {
    backdrop.classList.add('sheet-in');
    if (!sheet.contains(document.activeElement)) {
      const af = sheet.querySelector('[autofocus]');
      try { (af || sheet).focus({ preventScroll: true }); } catch { /* ignore */ }
    }
  });
  return api;
}
export function closeAllSheets() { [...sheetStack].reverse().forEach(s => s.close()); }

export function confirmSheet({ title, message, confirmText = '確定', cancelText = '取消', danger = false, requireText } = {}) {
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (done) return; done = true; resolve(v); s.close(); };
    const ok = h('button', { class: ['btn', danger ? 'btn-danger' : 'btn-primary', 'btn-block'], type: 'button', disabled: !!requireText, onclick: () => finish(true) }, confirmText);
    const input = requireText ? h('input', { class: 'input', type: 'text', autocomplete: 'off', placeholder: `請輸入「${requireText}」`, 'aria-label': `輸入${requireText}以確認`,
      oninput: ev => { ok.disabled = ev.target.value.trim() !== requireText; } }) : null;
    const s = openSheet({
      title,
      onClose: () => { if (!done) { done = true; resolve(false); } },
      content: h('div', { class: 'confirm' },
        message ? h('p', { class: 'confirm-msg' }, message) : null,
        input,
        h('div', { class: 'btn-col' }, ok, h('button', { class: 'btn btn-secondary btn-block', type: 'button', onclick: () => finish(false) }, cancelText))),
    });
    if (input) setTimeout(() => input.focus(), 50);
  });
}

export function iconBtn(emoji, label, onClick, attrs = {}) {
  return h('button', { class: 'icon-btn', type: 'button', 'aria-label': label, title: label, onclick: onClick, ...attrs }, h('span', { 'aria-hidden': 'true' }, emoji));
}
export function btn(text, onClick, { variant = 'primary', testid, icon, attrs = {} } = {}) {
  return h('button', { class: ['btn', `btn-${variant}`], type: 'button', onclick: onClick, 'data-testid': testid, ...attrs },
    icon ? h('span', { class: 'btn-icon', 'aria-hidden': 'true' }, icon) : null, h('span', null, text));
}
export function avatar(name, size = 'md') {
  return h('span', { class: ['avatar', `avatar-${size}`], style: { background: avatarColor(name) }, 'aria-hidden': 'true' }, initial(name));
}
export function chip(text, { onClick, active, removable, onRemove, className, attrs = {}, small } = {}) {
  return h('button', { class: ['chip', active && 'chip-active', small && 'chip-sm', className], type: 'button', 'aria-pressed': active != null ? String(!!active) : null, onclick: onClick, ...attrs },
    h('span', { class: 'chip-text' }, text),
    removable ? h('span', { class: 'chip-x', 'aria-hidden': 'true', onclick: ev => { if (onRemove) { ev.stopPropagation(); onRemove(); } } }, '✕') : null);
}
export function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint ? h('span', { class: 'field-hint' }, hint) : null);
}
export function dateInput({ value = '', testid, onChange, clearable = true, max, label } = {}) {
  const input = h('input', { class: 'input', type: 'date', value: value || '', 'data-testid': testid, max, 'aria-label': label || '日期',
    onchange: () => { onChange && onChange(input.value); } });
  const clear = clearable ? h('button', { class: 'icon-btn date-clear', type: 'button', 'aria-label': '清除日期', onclick: () => { input.value = ''; onChange && onChange(''); } }, '✕') : null;
  const wrap = h('div', { class: 'date-field' }, input, clear);
  Object.defineProperty(wrap, 'value', { get: () => input.value, set: v => { input.value = v || ''; } });
  wrap.input = input;
  return wrap;
}
export function haptic() { try { navigator.vibrate && navigator.vibrate(15); } catch { /* ignore */ } }
export function reducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}
