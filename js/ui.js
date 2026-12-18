// עזרי DOM קטנים שמשותפים לכל המודולים.

import { TEXT } from './content.js';

// el('button', { class: 'btn', onclick: fn, 'aria-label': '...' }, 'טקסט', childNode)
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2), value);
    } else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, value);
  }
  append(node, children);
  return node;
}

function append(node, children) {
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

// אייקונים בקו דק. כולם מצוירים ב-viewBox של 24.
const ICONS = {
  guide: '<path d="M5 4.5h9.5a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h9.5"/>',
  tap: '<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="7.6" opacity=".55"/>',
  song: '<path d="M6.5 3.5h8l4 4v13h-12z"/><path d="M14.5 3.5v4h4"/><path d="M9.5 12.5h6M9.5 16h4"/>',
  settings:
    '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m19.5 19.5-4.2-4.2"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1.5"/>',
  sound:
    '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  muted: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="m15.5 9.5 5 5M20.5 9.5l-5 5"/>',
  check: '<path d="m5.5 12.5 4 4 9-9"/>',
  arrow: '<path d="M15 6l-6 6 6 6"/>',
};

export function icon(name, cls = 'icon') {
  const span = document.createElement('span');
  span.className = cls;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return span;
}

// ציר דו-שלבי: המקור הקלאסי ← האדפטציה להיום.
export function bridge({ classic, modern }, labels, extraClass = '') {
  return el(
    'div',
    { class: `bridge ${extraClass}`.trim() },
    el(
      'div',
      { class: 'bridge-step is-classic' },
      el('span', { class: 'bridge-tag' }, labels.classic),
      el('p', { class: 'bridge-text' }, classic)
    ),
    el(
      'div',
      { class: 'bridge-step is-modern' },
      el('span', { class: 'bridge-tag' }, labels.modern),
      el('p', { class: 'bridge-text' }, modern)
    )
  );
}

// דיאלוג אישור משותף. מחזיר Promise<boolean>.
export function confirmDialog({ title, body, ok = TEXT.common.ok, cancel = TEXT.common.cancel, danger = false }) {
  return new Promise((resolve) => {
    const dialog = el(
      'dialog',
      { class: 'sheet confirm', 'aria-labelledby': 'confirm-title' },
      el(
        'form',
        { method: 'dialog', class: 'sheet-inner' },
        el('h2', { class: 'sheet-title', id: 'confirm-title' }, title),
        body ? el('p', { class: 'sheet-text' }, body) : null,
        el(
          'div',
          { class: 'sheet-actions' },
          el('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, value: 'ok' }, ok),
          el('button', { class: 'btn btn-quiet', value: 'cancel', autofocus: true }, cancel)
        )
      )
    );
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'ok');
      dialog.remove();
    });
    // הקשה על הרקע סוגרת כביטול.
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close('cancel');
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

let toastTimer = null;
export function toast(message) {
  const region = document.getElementById('toast');
  if (!region) return;
  region.textContent = message;
  region.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => region.classList.remove('is-visible'), 2600);
}

// אחידות לחיפוש: גרש/מירכאות בכל צורה, מקף עברי, אותיות קטנות.
// כל החלפה היא תו-בתו, כך שהאינדקסים בטקסט המנורמל תואמים לטקסט המקורי.
const CHAR_MAP = { '׳': "'", '’': "'", '‘': "'", '`': "'", '״': '"', '”': '"', '“': '"', '־': '-', '–': '-', '—': '-' };
export function normalizeText(str) {
  let out = '';
  for (const ch of str) out += CHAR_MAP[ch] ?? ch.toLowerCase();
  return out;
}

// מסיר ניקוד וטעמים מהשאילתה (לא מהתוכן, כדי לשמור אינדקסים).
export function normalizeQuery(str) {
  return normalizeText(str.replace(/[֑-ׇ]/g, '')).trim().replace(/\s+/g, ' ');
}
