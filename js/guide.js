// לשונית המדריך: פרקים מתקפלים, תמצית קלאסי ← היום, הצצה מהירה, נעיצה וחיפוש.

import { META, LABELS, CHAPTERS, TEXT } from './content.js';
import { getState, update } from './storage.js';
import { el, icon, bridge, normalizeText, normalizeQuery } from './ui.js';

const T = TEXT.guide;

let root;
let pinnedBox;
let pinnedList;
let emptyMsg;
let searchInput;
let clearBtn;
let peekBtn;
let query = '';

const lookup = new Map(); // principleId → { p, ch }
const chapterNodes = new Map(); // chapterId → { article, head, list }
let chapterItems = []; // צמתי העקרונות בתוך הפרקים
let pinnedItems = []; // צמתי העקרונות בקבוצת הנעוצים

const prefs = () => getState().prefs;
const pinned = () => getState().guide.pinned.filter((id) => lookup.has(id));

// ---------- טקסט והדגשת תוצאות חיפוש ----------

function highlight(text, terms) {
  if (!terms.length) return [text];
  const hay = normalizeText(text);
  const ranges = [];
  for (const term of terms) {
    let from = 0;
    for (;;) {
      const i = hay.indexOf(term, from);
      if (i === -1) break;
      ranges.push([i, i + term.length]);
      from = i + term.length;
    }
  }
  if (!ranges.length) return [text];
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [ranges[0]];
  for (const r of ranges.slice(1)) {
    const last = merged[merged.length - 1];
    if (r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push(r);
  }
  const out = [];
  let pos = 0;
  for (const [a, b] of merged) {
    if (a > pos) out.push(text.slice(pos, a));
    out.push(el('mark', {}, text.slice(a, b)));
    pos = b;
  }
  if (pos < text.length) out.push(text.slice(pos));
  return out;
}

function fillText(node, p, terms) {
  node.replaceChildren(
    el('strong', { class: 'pr-title' }, ...highlight(p.title, terms)),
    el('span', { class: 'pr-colon' }, ': '),
    el('span', { class: 'pr-body' }, ...highlight(p.body, terms))
  );
}

// ---------- עיקרון בודד ----------

function principleItem(p, ch, { inPinned = false } = {}) {
  const textEl = el('p', { class: 'pr-text' });
  fillText(textEl, p, []);

  const link =
    p.link === 'tap'
      ? el(
          'button',
          {
            class: 'btn-link pr-link',
            type: 'button',
            onclick: () => window.dispatchEvent(new CustomEvent('app:navigate', { detail: { tab: 'tap' } })),
          },
          T.openTap,
          icon('arrow')
        )
      : null;

  const pinBtn = el(
    'button',
    {
      class: 'icon-btn pin',
      type: 'button',
      'aria-pressed': String(pinned().includes(p.id)),
      'aria-label': `${T.pin}: ${p.title}`,
      dataset: { pin: p.id },
      onclick: () => togglePin(p.id),
    },
    icon('pin')
  );

  const main = el(
    'div',
    { class: 'pr-main' },
    inPinned ? el('span', { class: 'pr-chapter' }, `${T.chapterLabel} ${ch.num} · ${ch.title}`) : null,
    textEl,
    link
  );

  // במצב הצצה, הקשה על עיקרון פותחת אותו בתצוגה המלאה.
  main.addEventListener('click', (e) => {
    if (!root.classList.contains('is-peek') || e.target.closest('button')) return;
    reveal(p.id);
  });

  const li = el('li', { class: 'principle', dataset: { id: p.id } }, main, pinBtn);
  const hay = normalizeText(`${p.title} ${p.body} ${ch.title} ${ch.subtitle}`);
  return { li, textEl, p, ch, hay };
}

// ---------- נעיצה ----------

function togglePin(id) {
  update((s) => {
    const list = s.guide.pinned;
    const i = list.indexOf(id);
    if (i === -1) list.push(id);
    else list.splice(i, 1);
  });
  const isPinned = pinned().includes(id);
  root.querySelectorAll(`[data-pin="${id}"]`).forEach((b) => b.setAttribute('aria-pressed', String(isPinned)));
  renderPinned();
  applyFilter();
}

function renderPinned() {
  const ids = pinned();
  pinnedItems = ids.map((id) => {
    const { p, ch } = lookup.get(id);
    return principleItem(p, ch, { inPinned: true });
  });
  pinnedList.replaceChildren(...pinnedItems.map((n) => n.li));
  pinnedBox.hidden = ids.length === 0;
}

// ---------- פרקים ----------

function isOpen(id) {
  return prefs().openChapters.includes(id);
}

function setOpen(id, open) {
  update((s) => {
    const list = s.prefs.openChapters.filter((x) => x !== id);
    if (open) list.push(id);
    s.prefs.openChapters = list;
  });
  syncChapter(id);
}

function syncChapter(id) {
  const node = chapterNodes.get(id);
  const forced = root.classList.contains('is-peek') || root.classList.contains('is-searching');
  node.article.classList.toggle('is-open', isOpen(id));
  node.head.setAttribute('aria-expanded', String(forced || isOpen(id)));
}

function chapterCard(ch) {
  const bodyId = `ch-body-${ch.id}`;
  const head = el(
    'button',
    { class: 'ch-head', type: 'button', 'aria-controls': bodyId, id: `ch-head-${ch.id}` },
    el('span', { class: 'ch-num', 'aria-hidden': 'true' }, ch.num),
    el(
      'span',
      { class: 'ch-titles' },
      el('span', { class: 'ch-title' }, ch.title),
      ch.subtitle ? el('span', { class: 'ch-sub' }, ch.subtitle) : null
    ),
    icon('chevron')
  );
  head.addEventListener('click', () => {
    if (root.classList.contains('is-peek')) {
      setPeek(false);
      setOpen(ch.id, true);
      scrollToNode(chapterNodes.get(ch.id).article);
      return;
    }
    if (root.classList.contains('is-searching')) return;
    setOpen(ch.id, !isOpen(ch.id));
  });

  const items = ch.principles.map((p) => principleItem(p, ch));
  chapterItems.push(...items);
  const list = el('ul', { class: 'principles' }, items.map((n) => n.li));

  const article = el(
    'article',
    { class: 'chapter', id: `ch-${ch.id}`, 'aria-labelledby': `ch-head-${ch.id}` },
    el('h2', { class: 'visually-hidden' }, `${T.chapterLabel} ${ch.num}: ${ch.title}`),
    head,
    bridge(ch.summary, LABELS, 'ch-bridge'),
    el('div', { class: 'ch-body', id: bodyId }, ch.intro ? el('p', { class: 'ch-intro' }, ch.intro) : null, list)
  );
  chapterNodes.set(ch.id, { article, head, list });
  return article;
}

// ---------- הצצה מהירה ----------

function setPeek(on) {
  update((s) => {
    s.prefs.peek = on;
  });
  applyPeek();
}

function applyPeek() {
  const on = prefs().peek;
  root.classList.toggle('is-peek', on);
  peekBtn.setAttribute('aria-pressed', String(on));
  chapterNodes.forEach((_, id) => syncChapter(id));
}

// ---------- חיפוש ----------

function applyFilter() {
  const terms = query ? query.split(' ') : [];
  const searching = terms.length > 0;
  root.classList.toggle('is-searching', searching);

  const run = (nodes) => {
    let visible = 0;
    for (const n of nodes) {
      const match = !searching || terms.every((t) => n.hay.includes(t));
      n.li.hidden = !match;
      fillText(n.textEl, n.p, match ? terms : []);
      if (match) visible += 1;
    }
    return visible;
  };

  let total = 0;
  for (const [id, node] of chapterNodes) {
    const nodes = chapterItems.filter((n) => n.ch.id === id);
    const visible = run(nodes);
    node.article.hidden = searching && visible === 0;
    total += visible;
    syncChapter(id);
  }
  const pinnedVisible = run(pinnedItems);
  pinnedBox.hidden = pinnedItems.length === 0 || (searching && pinnedVisible === 0);
  emptyMsg.hidden = !(searching && total === 0);
  clearBtn.hidden = !query;
}

// ---------- גלילה וחשיפה ----------

function scrollToNode(node, flash = false) {
  requestAnimationFrame(() => {
    const header = document.querySelector('.app-header')?.offsetHeight ?? 0;
    const tools = root.querySelector('.guide-tools')?.offsetHeight ?? 0;
    const top = node.getBoundingClientRect().top + window.scrollY - header - tools - 12;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    if (flash) {
      node.classList.add('is-flash');
      setTimeout(() => node.classList.remove('is-flash'), 1400);
    }
  });
}

function resetView() {
  if (query) {
    query = '';
    searchInput.value = '';
    applyFilter();
  }
  if (prefs().peek) setPeek(false);
}

function reveal(principleId) {
  const { ch } = lookup.get(principleId);
  resetView();
  setOpen(ch.id, true);
  const li = chapterNodes.get(ch.id).list.querySelector(`[data-id="${principleId}"]`);
  scrollToNode(li, true);
}

function openChapter(chapterId) {
  if (!chapterNodes.has(chapterId)) return;
  resetView();
  setOpen(chapterId, true);
  scrollToNode(chapterNodes.get(chapterId).article, true);
}

// ---------- בנייה ----------

export function initGuide(panel) {
  root = panel;
  root.classList.add('guide');
  CHAPTERS.forEach((ch) => ch.principles.forEach((p) => lookup.set(p.id, { p, ch })));

  const hero = el(
    'div',
    { class: 'hero' },
    el('p', { class: 'eyebrow' }, META.eyebrow),
    el('h1', { class: 'hero-title' }, META.title),
    el('p', { class: 'hero-sub' }, META.subtitle),
    bridge(META.frame, LABELS)
  );

  searchInput = el('input', {
    class: 'search-input',
    type: 'search',
    placeholder: T.searchPlaceholder,
    'aria-label': T.searchLabel,
    enterkeyhint: 'search',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  searchInput.addEventListener('input', () => {
    query = normalizeQuery(searchInput.value);
    applyFilter();
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') searchInput.blur();
    if (e.key === 'Escape') {
      searchInput.value = '';
      query = '';
      applyFilter();
    }
  });
  clearBtn = el(
    'button',
    {
      class: 'icon-btn search-clear',
      type: 'button',
      'aria-label': T.clearSearch,
      hidden: true,
      onclick: () => {
        searchInput.value = '';
        query = '';
        applyFilter();
        searchInput.focus();
      },
    },
    icon('close')
  );

  peekBtn = el(
    'button',
    { class: 'toggle', type: 'button', 'aria-pressed': 'false', onclick: () => setPeek(!prefs().peek) },
    T.peek
  );

  const tools = el(
    'div',
    { class: 'guide-tools' },
    el('div', { class: 'search', role: 'search' }, icon('search'), searchInput, clearBtn),
    peekBtn
  );

  pinnedList = el('ul', { class: 'principles' });
  pinnedBox = el(
    'section',
    { class: 'pinned', 'aria-labelledby': 'pinned-title', hidden: true },
    el('h2', { class: 'group-label', id: 'pinned-title' }, icon('pin'), T.pinnedTitle),
    pinnedList
  );

  const chapters = el('div', { class: 'chapters' }, CHAPTERS.map(chapterCard));
  emptyMsg = el('p', { class: 'empty', hidden: true }, T.noResults);

  root.append(hero, tools, pinnedBox, chapters, emptyMsg);

  renderPinned();
  applyPeek();
  applyFilter();

  window.addEventListener('guide:open-chapter', (e) => openChapter(e.detail.chapter));
}
