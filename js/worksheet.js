// לשונית "שיר חדש": טקטיקה אחת כעוגן, מפת מתח, בקרה עצמית, ואיפוס עם גיבוי אחרון.

import { LABELS, CHAPTERS, SECTIONS, TEXT } from './content.js';
import { getState, update, emptyDraft } from './storage.js';
import { el, icon, bridge, confirmDialog, toast } from './ui.js';

const T = TEXT.song;
const TACTICS = CHAPTERS.filter((c) => c.isTactic);
const CONTROL = CHAPTERS.filter((c) => !c.isTactic);
const LEVELS = [1, 2, 3, 4, 5];

let changing = false;

let anchorWrap;
let anchorTitle;
let anchorBridge;
let chooser;
let chooserCancel;
let chart;
let checklist;
let btnReset;
let restoreBox;
let restoreMeta;
const sectionNodes = new Map(); // sectionId → { card, segs: [], note }

const draft = () => getState().worksheet.current;
const chapterById = (id) => CHAPTERS.find((c) => c.id === id);
const sectionData = (id) => ({ energy: null, note: '', ...(draft().sections[id] || {}) });

function editDraft(fn) {
  update((s) => {
    fn(s.worksheet.current);
    s.worksheet.current.updatedAt = Date.now();
  });
}

function setSection(id, patch) {
  editDraft((d) => {
    d.sections[id] = { energy: null, note: '', ...(d.sections[id] || {}), ...patch };
  });
}

function isEmpty(d) {
  if (!d) return true;
  if (d.tactic) return false;
  if (Object.values(d.checks || {}).some(Boolean)) return false;
  return !Object.values(d.sections || {}).some((s) => s && (s.energy || (s.note && s.note.trim())));
}

function formatDate(ms) {
  try {
    return new Intl.DateTimeFormat('he-IL', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

// ---------- עוגן ובחירת טקטיקה ----------

function chooseTactic(id) {
  const prev = draft().tactic;
  editDraft((d) => {
    d.tactic = id;
  });
  changing = false;
  renderAnchor();
  renderChecklist();
  renderReset();
  if (prev !== id) revealAnchor();
}

function revealAnchor() {
  const ch = chapterById(draft().tactic);
  if (ch) anchorWrap.scrollIntoView({ block: 'nearest' });
}

function renderAnchor() {
  const ch = chapterById(draft().tactic);
  anchorWrap.hidden = !ch;
  chooser.hidden = Boolean(ch) && !changing;
  chooserCancel.hidden = !ch;
  if (ch) {
    anchorTitle.textContent = `${TEXT.guide.chapterLabel} ${ch.num} · ${ch.title}`;
    anchorBridge.replaceChildren(bridge(ch.summary, LABELS));
  }
  chooser.querySelectorAll('input').forEach((input) => {
    input.checked = input.value === draft().tactic;
  });
}

function buildAnchor() {
  anchorTitle = el('span', { class: 'anchor-title' });
  const btnChange = el(
    'button',
    {
      class: 'btn btn-small',
      type: 'button',
      onclick: () => {
        changing = true;
        renderAnchor();
        chooser.querySelector('input:checked, input')?.focus();
      },
    },
    T.changeTactic
  );
  anchorBridge = el('div');
  const toChapter = el(
    'button',
    {
      class: 'btn-link',
      type: 'button',
      onclick: () => window.dispatchEvent(new CustomEvent('app:navigate', { detail: { tab: 'guide', chapter: draft().tactic } })),
    },
    T.toChapter,
    icon('arrow')
  );
  anchorWrap = el(
    'section',
    { class: 'anchor-section', 'aria-label': T.anchorLabel },
    el(
      'div',
      { class: 'anchor' },
      el(
        'div',
        { class: 'anchor-row' },
        el('div', { class: 'anchor-text' }, el('span', { class: 'anchor-label' }, T.anchorLabel), anchorTitle),
        btnChange
      )
    ),
    el('div', { class: 'anchor-card' }, anchorBridge, toChapter)
  );
  return anchorWrap;
}

function buildChooser() {
  const list = el(
    'div',
    { class: 'tactic-list' },
    TACTICS.map((ch) =>
      el(
        'label',
        { class: 'tactic' },
        el('input', { type: 'radio', name: 'tactic', value: ch.id }),
        el('span', { class: 'tactic-mark', 'aria-hidden': 'true' }),
        el(
          'span',
          {},
          el('span', { class: 'tactic-title' }, `${TEXT.guide.chapterLabel} ${ch.num} · ${ch.title}`),
          el('span', { class: 'tactic-modern' }, ch.summary.modern)
        )
      )
    )
  );
  list.addEventListener('change', (e) => {
    if (e.target.name === 'tactic') chooseTactic(e.target.value);
  });
  chooserCancel = el(
    'button',
    {
      class: 'btn btn-quiet btn-small',
      type: 'button',
      onclick: () => {
        changing = false;
        renderAnchor();
      },
    },
    T.cancelChange
  );
  chooser = el(
    'fieldset',
    { class: 'tactics block-first' },
    el('legend', { class: 'section-title' }, T.tacticLegend),
    el('p', { class: 'section-hint' }, T.tacticHint),
    list,
    el('div', { class: 'tactic-actions' }, chooserCancel)
  );
  return chooser;
}

// ---------- מפת מתח ----------

function renderChart() {
  chart.querySelectorAll('.chart-col').forEach((col) => {
    const { energy } = sectionData(col.dataset.section);
    const bar = col.querySelector('.chart-bar');
    const value = col.querySelector('.chart-value');
    const name = SECTIONS.find((s) => s.id === col.dataset.section).name;
    bar.classList.toggle('is-unset', !energy);
    bar.style.blockSize = energy ? `${(energy / 5) * 100}%` : '';
    value.textContent = energy ? String(energy) : '–';
    col.setAttribute('aria-label', `${name}: ${energy ? `${energy}/5` : T.energyUnset}`);
  });
}

function renderSegs(id) {
  const { energy } = sectionData(id);
  sectionNodes.get(id).segs.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.level) === energy)));
}

function autosize(textarea) {
  textarea.style.blockSize = 'auto';
  textarea.style.blockSize = `${textarea.scrollHeight + 2}px`;
}

function buildMap() {
  chart = el(
    'div',
    { class: 'chart' },
    SECTIONS.map((s) =>
      el(
        'button',
        {
          class: 'chart-col',
          type: 'button',
          dataset: { section: s.id },
          onclick: () => {
            const { card, segs } = sectionNodes.get(s.id);
            card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            segs[0].focus({ preventScroll: true });
          },
        },
        el('span', { class: 'chart-value', 'aria-hidden': 'true' }),
        el('span', { class: 'chart-bar-wrap', 'aria-hidden': 'true' }, el('span', { class: 'chart-bar' })),
        el('span', { class: 'chart-name', 'aria-hidden': 'true' }, s.short)
      )
    )
  );

  const cards = SECTIONS.map((s) => {
    const segs = LEVELS.map((level) =>
      el(
        'button',
        {
          class: 'seg',
          type: 'button',
          'aria-pressed': 'false',
          'aria-label': `${s.name}: ${level}`,
          dataset: { level },
          onclick: () => {
            const current = sectionData(s.id).energy;
            setSection(s.id, { energy: current === level ? null : level });
            renderSegs(s.id);
            renderChart();
            renderReset();
          },
        },
        level
      )
    );
    const note = el('textarea', { class: 'note', rows: '1', placeholder: T.notePlaceholder, 'aria-label': `${s.name}: ${T.notePlaceholder}` });
    note.addEventListener('input', () => {
      setSection(s.id, { note: note.value });
      autosize(note);
      renderReset();
    });
    const card = el(
      'div',
      { class: 'section-card', id: `section-${s.id}` },
      el('h3', { class: 'section-name' }, s.name),
      el('p', { class: 'section-role' }, s.role),
      el('span', { class: 'energy-label', id: `energy-${s.id}` }, T.energyLabel),
      el('div', { class: 'segmented', role: 'group', 'aria-labelledby': `energy-${s.id}` }, segs),
      note
    );
    sectionNodes.set(s.id, { card, segs, note });
    return card;
  });

  return el(
    'section',
    { class: 'block', 'aria-labelledby': 'map-title' },
    el('h2', { class: 'section-title', id: 'map-title' }, T.mapTitle),
    el('p', { class: 'section-hint' }, T.mapHint),
    chart,
    el('div', { class: 'sections' }, cards)
  );
}

// ---------- בקרה עצמית ----------

function checkGroup(label, principles) {
  const checks = draft().checks;
  const done = principles.filter((p) => checks[p.id]).length;
  return el(
    'div',
    { class: 'check-group' },
    el('h3', { class: 'group-label' }, label, ' ', el('span', { class: 'check-progress' }, `${done}/${principles.length}`)),
    el(
      'ul',
      { class: 'checklist' },
      principles.map((p) => {
        const input = el('input', { type: 'checkbox', checked: Boolean(checks[p.id]) });
        input.addEventListener('change', () => {
          editDraft((d) => {
            if (input.checked) d.checks[p.id] = true;
            else delete d.checks[p.id];
          });
          renderChecklist(p.id);
          renderReset();
        });
        return el(
          'li',
          { class: 'check' },
          el(
            'label',
            {},
            input,
            el('span', { class: 'check-box', 'aria-hidden': 'true' }, icon('check')),
            el(
              'span',
              { class: 'check-text' },
              el('strong', { class: 'pr-title' }, p.title),
              ': ',
              el('span', { class: 'pr-body' }, p.body)
            )
          )
        );
      })
    )
  );
}

// focusId: אחרי בנייה מחדש, מחזירים את הפוקוס לתיבה שסומנה.
function renderChecklist(focusId) {
  const groups = CONTROL.map((ch) => checkGroup(`${TEXT.guide.chapterLabel} ${ch.num} · ${ch.title}`, ch.principles));
  const tactic = chapterById(draft().tactic);
  if (tactic) groups.push(checkGroup(`${T.tacticGroup} · ${TEXT.guide.chapterLabel} ${tactic.num} · ${tactic.title}`, tactic.principles));
  else groups.push(el('p', { class: 'section-hint' }, T.checklistNoTactic));
  checklist.replaceChildren(...groups);
  if (focusId) {
    const all = [...CONTROL.flatMap((c) => c.principles), ...(tactic?.principles || [])];
    const index = all.findIndex((p) => p.id === focusId);
    checklist.querySelectorAll('input[type="checkbox"]')[index]?.focus({ preventScroll: true });
  }
}

// ---------- איפוס ושחזור ----------

async function reset() {
  if (isEmpty(draft())) {
    toast(T.resetEmpty);
    return;
  }
  const ok = await confirmDialog({ title: T.resetConfirmTitle, body: T.resetConfirmBody, ok: T.resetConfirmOk, danger: true });
  if (!ok) return;
  update((s) => {
    s.worksheet.backup = s.worksheet.current;
    s.worksheet.backupAt = Date.now();
    s.worksheet.current = emptyDraft();
  });
  changing = false;
  renderAll();
  window.scrollTo({ top: 0 });
  toast(T.resetDone);
}

function restore() {
  update((s) => {
    const w = s.worksheet;
    if (!w.backup) return;
    const current = w.current;
    w.current = w.backup;
    // החלפה: הטיוטה הנוכחית הופכת לגיבוי, כך שאפשר לחזור אליה. טיוטה ריקה לא נשמרת כגיבוי.
    w.backup = isEmpty(current) ? null : current;
    w.backupAt = isEmpty(current) ? null : Date.now();
  });
  changing = false;
  renderAll();
  window.scrollTo({ top: 0 });
  toast(T.restoreDone);
}

function renderReset() {
  const w = getState().worksheet;
  btnReset.disabled = isEmpty(w.current);
  restoreBox.hidden = !w.backup;
  restoreMeta.textContent = w.backupAt ? `${T.backupFrom}${formatDate(w.backupAt)}. ${T.restoreHint}` : T.restoreHint;
}

function buildReset() {
  btnReset = el('button', { class: 'btn btn-danger', type: 'button', onclick: reset }, T.reset);
  restoreMeta = el('p', { class: 'muted small' });
  restoreBox = el(
    'div',
    { class: 'restore' },
    el('button', { class: 'btn', type: 'button', onclick: restore }, T.restore),
    restoreMeta
  );
  return el(
    'section',
    { class: 'block', 'aria-labelledby': 'reset-title' },
    el('h2', { class: 'section-title', id: 'reset-title' }, T.resetTitle),
    el('div', { class: 'reset-area' }, btnReset, restoreBox)
  );
}

// ---------- הכול ----------

function renderAll() {
  renderAnchor();
  for (const s of SECTIONS) {
    renderSegs(s.id);
    const { note } = sectionNodes.get(s.id);
    note.value = sectionData(s.id).note || '';
    autosize(note);
  }
  renderChart();
  renderChecklist();
  renderReset();
}

export function initWorksheet(panel) {
  checklist = el('div', { class: 'checks' });
  panel.append(
    el('div', { class: 'panel-head' }, el('h1', { class: 'panel-title' }, T.title)),
    buildAnchor(),
    buildChooser(),
    buildMap(),
    el(
      'section',
      { class: 'block', 'aria-labelledby': 'checklist-title' },
      el('h2', { class: 'section-title', id: 'checklist-title' }, T.checklistTitle),
      checklist
    ),
    buildReset()
  );
  renderAll();

  // גובה שדות ההערה נמדד רק כשהלשונית גלויה.
  window.addEventListener('app:tabchange', (e) => {
    if (e.detail.tab === 'song') sectionNodes.forEach(({ note }) => autosize(note));
  });
}
