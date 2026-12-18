// לשונית מבחן ההקשה.
//
// מצבים: idle (אין הקשה, מוכן) → recording → done (הקשה שמורה).
// "התחלה מחדש" מעביר ל-armed: ההקשה הקודמת נשארת עד המכה הראשונה של ההקלטה החדשה.
// אורך מכה = משך ההחזקה. שקט = הזמן בין שחרור ללחיצה הבאה. הזמנים במילישניות מהמכה הראשונה.

import { TEXT } from './content.js';
import { getState, update } from './storage.js';
import { el, icon, confirmDialog } from './ui.js';
import * as audio from './audio.js';

const T = TEXT.tap;
const SILENCE_STOP = 3000;
const MIN_STRIKE = 15;
const MIN_WINDOW = 4000; // רוחב מינימלי של ציר הזמן בזמן הקלטה

let mode = 'idle';
let take = null; // { strikes: [{ t, d }], length, recordedAt }
let rec = null; // { t0, strikes, holdStart }
let voice = null;
let silenceTimer = null;
let raf = null;
let activePointer = null;
let spaceDown = false;
let active = false;

let pad;
let padLabel;
let padHint;
let recDot;
let timeline;
let track;
let emptyNote;
let head;
let statCount;
let statTime;
let btnFinish;
let btnLoop;
let btnRestart;
let btnClear;
let btnMute;

const strikePool = [];
const restPool = [];

const desktop = window.matchMedia('(hover: hover) and (pointer: fine)');

// זמן האירוע (מדויק יותר מזמן הטיפול בו), עם נפילה ל-performance.now().
function stamp(e) {
  const now = performance.now();
  const t = e?.timeStamp;
  return t > 0 && Math.abs(now - t) < 1000 ? t : now;
}

function validTake(v) {
  return v && Array.isArray(v.strikes) && v.strikes.length > 0 && v.length > 0 ? v : null;
}

// ---------- הקלטה ----------

function press(ts) {
  if (mode === 'done') return;
  if (rec && rec.holdStart !== null) return; // מכה אחת בכל פעם
  if (mode === 'idle' || mode === 'armed') {
    audio.stopLoop();
    rec = { t0: ts, strikes: [], holdStart: null };
    mode = 'recording';
  }
  rec.holdStart = Math.max(0, ts - rec.t0);
  clearTimeout(silenceTimer);
  voice = audio.startStrike();
  pad.classList.add('is-down');
  render();
}

function release(ts) {
  if (!rec || rec.holdStart === null) return;
  const start = rec.holdStart;
  const d = Math.max(MIN_STRIKE, ts - rec.t0 - start);
  rec.strikes.push({ t: Math.round(start), d: Math.round(d) });
  rec.holdStart = null;
  voice?.stop();
  voice = null;
  pad.classList.remove('is-down');
  clearTimeout(silenceTimer);
  silenceTimer = setTimeout(() => finish('auto'), SILENCE_STOP);
  render();
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// סיום ידני: נקודת הסוף היא רגע הלחיצה (אתה קובע את השקט שבסוף).
// עצירה אוטומטית: בלי 3 שניות ההמתנה. הסוף הוא מכה אחרונה + המרווח הטיפוסי
// בין תחילות מכות, כדי שהלופ יחזור בנשימה טבעית ולא מיד אחרי השחרור.
function finish(how) {
  if (mode !== 'recording') return;
  const now = performance.now();
  if (rec.holdStart !== null) release(now);
  clearTimeout(silenceTimer);
  const strikes = rec.strikes;
  const lastEnd = Math.max(...strikes.map((s) => s.t + s.d));
  let length = lastEnd;
  if (how === 'manual') {
    length = Math.max(now - rec.t0, lastEnd);
  } else if (strikes.length > 1) {
    const gaps = strikes.slice(1).map((s, i) => s.t - strikes[i].t);
    length = Math.max(lastEnd, strikes[strikes.length - 1].t + median(gaps));
  }
  take = { strikes, length: Math.round(Math.max(length, 100)), recordedAt: Date.now() };
  rec = null;
  mode = 'done';
  update((s) => {
    s.tap.last = take;
  });
  render();
}

function cancelHold() {
  activePointer = null;
  spaceDown = false;
  pad?.classList.remove('is-down');
}

function restart() {
  audio.stopLoop();
  clearTimeout(silenceTimer);
  voice?.stop();
  voice = null;
  cancelHold();
  rec = null;
  mode = take ? 'armed' : 'idle';
  render();
}

async function clearAll() {
  if (take && mode !== 'recording') {
    const ok = await confirmDialog({ title: T.clearConfirmTitle, body: T.clearConfirmBody, ok: T.clearConfirmOk, danger: true });
    if (!ok) return;
  }
  audio.stopLoop();
  clearTimeout(silenceTimer);
  voice?.stop();
  voice = null;
  cancelHold();
  rec = null;
  take = null;
  mode = 'idle';
  update((s) => {
    s.tap.last = null;
  });
  render();
}

function toggleLoop() {
  if (audio.isLooping()) {
    audio.stopLoop();
  } else if (mode === 'done' && take) {
    audio.startLoop(take);
  }
  render();
}

function toggleMute() {
  const muted = !getState().prefs.muted;
  update((s) => {
    s.prefs.muted = muted;
  });
  audio.setMuted(muted);
  render();
}

// ---------- ציר הזמן ----------

function poolGet(pool, cls, index) {
  if (!pool[index]) {
    pool[index] = el('div', { class: cls });
    track.append(pool[index]);
  }
  pool[index].hidden = false;
  return pool[index];
}

function place(node, a, b, total) {
  node.style.insetInlineStart = `${(a / total) * 100}%`;
  node.style.inlineSize = `${(Math.max(0, b - a) / total) * 100}%`;
}

function drawTimeline() {
  let strikes = [];
  let total = 1;
  let live = null; // מכה מוחזקת: [start, now]
  let tailEnd = null;

  if (mode === 'recording' && rec) {
    const elapsed = performance.now() - rec.t0;
    strikes = rec.strikes;
    total = Math.max(MIN_WINDOW, elapsed * 1.1);
    if (rec.holdStart !== null) live = [rec.holdStart, elapsed];
    else tailEnd = elapsed;
  } else if (take) {
    strikes = take.strikes;
    total = take.length;
    tailEnd = take.length;
  }

  const hasData = strikes.length > 0 || live;
  emptyNote.hidden = Boolean(hasData);
  track.hidden = !hasData;
  timeline.classList.toggle('is-stale', mode === 'armed');

  let si = 0;
  let ri = 0;
  let cursor = 0; // סוף המכה הקודמת
  for (const s of strikes) {
    if (s.t > cursor) place(poolGet(restPool, 'tl-rest', ri++), cursor, s.t, total);
    const node = poolGet(strikePool, 'tl-strike', si++);
    node.classList.remove('is-live');
    place(node, s.t, s.t + s.d, total);
    cursor = Math.max(cursor, s.t + s.d);
  }
  if (live) {
    if (live[0] > cursor) place(poolGet(restPool, 'tl-rest', ri++), cursor, live[0], total);
    const node = poolGet(strikePool, 'tl-strike', si++);
    node.classList.add('is-live');
    place(node, live[0], live[1], total);
  } else if (tailEnd !== null && tailEnd > cursor && strikes.length) {
    place(poolGet(restPool, 'tl-rest', ri++), cursor, tailEnd, total);
  }
  for (let i = si; i < strikePool.length; i++) strikePool[i].hidden = true;
  for (let i = ri; i < restPool.length; i++) restPool[i].hidden = true;

  const progress = audio.loopProgress();
  head.hidden = progress === null;
  if (progress !== null) head.style.insetInlineStart = `${progress * 100}%`;

  // נתונים מספריים
  const count = strikes.length + (live ? 1 : 0);
  const ms = mode === 'recording' && rec ? performance.now() - rec.t0 : take?.length ?? 0;
  statCount.textContent = hasData ? `${count} ${T.strikes}` : '';
  statTime.textContent = hasData ? `${(ms / 1000).toFixed(1)} ${T.seconds}` : '';
}

function frame() {
  raf = null;
  drawTimeline();
  if (active && (mode === 'recording' || audio.isLooping())) raf = requestAnimationFrame(frame);
}

function ensureFrame() {
  if (raf === null) raf = requestAnimationFrame(frame);
}

// ---------- תצוגה ----------

function render() {
  const looping = audio.isLooping();
  const muted = getState().prefs.muted;

  pad.classList.toggle('is-recording', mode === 'recording');
  pad.classList.toggle('is-locked', mode === 'done');
  recDot.hidden = mode !== 'recording';
  const labels = {
    idle: [T.padIdle, desktop.matches ? T.padIdleHint : ''],
    recording: [T.padRecording, T.padRecordingHint],
    done: [T.padDone, T.padDoneHint],
    armed: [T.padArmed, T.padArmedHint],
  }[mode];
  padLabel.textContent = labels[0];
  padHint.textContent = labels[1];
  padHint.hidden = !labels[1];

  btnFinish.disabled = mode !== 'recording';
  btnFinish.classList.toggle('btn-primary', mode === 'recording');
  btnLoop.disabled = mode !== 'done';
  btnLoop.classList.toggle('btn-primary', mode === 'done');
  btnLoop.replaceChildren(icon(looping ? 'stop' : 'play'), looping ? T.stop : T.loop);
  btnLoop.setAttribute('aria-pressed', String(looping));
  btnRestart.disabled = mode === 'idle' || mode === 'armed';
  btnClear.disabled = !take && mode !== 'recording';

  btnMute.replaceChildren(icon(muted ? 'muted' : 'sound'));
  btnMute.setAttribute('aria-pressed', String(muted));
  btnMute.setAttribute('aria-label', muted ? T.unmute : T.mute);

  if (take && mode === 'done') {
    timeline.setAttribute('aria-label', `${T.title}: ${take.strikes.length} ${T.strikes}, ${(take.length / 1000).toFixed(1)} ${T.seconds}`);
  } else {
    timeline.setAttribute('aria-label', T.title);
  }

  drawTimeline();
  if (mode === 'recording' || looping) ensureFrame();
}

// ---------- קלט ----------

function bindInput() {
  pad.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePointer !== null || mode === 'done') return;
    activePointer = e.pointerId;
    try {
      pad.setPointerCapture(e.pointerId);
    } catch {
      /* לא קריטי */
    }
    press(stamp(e));
  });
  const up = (e) => {
    if (e.pointerId !== activePointer) return;
    activePointer = null;
    release(stamp(e));
  };
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', up);
  pad.addEventListener('lostpointercapture', up);
  pad.addEventListener('contextmenu', (e) => e.preventDefault());

  const isSpace = (e) => e.code === 'Space' || e.key === ' ';
  const typing = (t) => t?.closest?.('input, textarea, select, [contenteditable="true"]');

  document.addEventListener('keydown', (e) => {
    if (!active || !isSpace(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (typing(e.target) || document.querySelector('dialog[open]')) return;
    e.preventDefault(); // בלי גלילה ובלי הפעלה של כפתור ממוקד
    if (e.repeat || spaceDown) return;
    if (mode === 'done') return;
    spaceDown = true;
    press(stamp(e));
  });
  document.addEventListener('keyup', (e) => {
    if (!isSpace(e) || !spaceDown) return;
    e.preventDefault();
    spaceDown = false;
    release(stamp(e));
  });
  window.addEventListener('blur', () => {
    if (spaceDown) {
      spaceDown = false;
      release(performance.now());
    }
  });
}

// יציאה מהלשונית או מהאפליקציה: סוגרים הקלטה פתוחה ועוצרים לופ.
function suspend() {
  if (mode === 'recording') finish('auto');
  if (audio.isLooping()) audio.stopLoop();
  cancelHold();
  render();
}

// ---------- בנייה ----------

export function initTapTest(panel) {
  take = validTake(getState().tap.last);
  mode = take ? 'done' : 'idle';
  audio.setMuted(getState().prefs.muted);

  const source = el(
    'button',
    {
      class: 'btn-link tap-source',
      type: 'button',
      onclick: () => window.dispatchEvent(new CustomEvent('app:navigate', { detail: { tab: 'guide', chapter: 'motif' } })),
    },
    T.source,
    icon('arrow')
  );

  emptyNote = el('p', { class: 'tl-empty' }, T.timelineEmpty);
  head = el('div', { class: 'tl-head', hidden: true });
  track = el('div', { class: 'tl-track' }, head);
  timeline = el('div', { class: 'timeline', role: 'img', 'aria-label': T.title }, emptyNote, track);

  statCount = el('span');
  statTime = el('span');
  btnMute = el('button', { class: 'icon-btn', type: 'button', onclick: toggleMute });
  const stats = el(
    'div',
    { class: 'tap-stats' },
    el('span', { class: 'tap-numbers', 'aria-live': 'off' }, statCount, ' ', el('span', { 'aria-hidden': 'true' }, ' · '), ' ', statTime),
    btnMute
  );

  recDot = el('span', { class: 'rec-dot', hidden: true, 'aria-hidden': 'true' });
  padLabel = el('span', { class: 'pad-label' });
  padHint = el('span', { class: 'pad-hint' });
  pad = el('div', { class: 'pad', role: 'group', 'aria-label': T.padIdle }, recDot, padLabel, padHint);

  btnFinish = el('button', { class: 'btn', type: 'button', onclick: () => finish('manual') }, T.finish);
  btnLoop = el('button', { class: 'btn', type: 'button', onclick: toggleLoop });
  btnRestart = el('button', { class: 'btn', type: 'button', onclick: restart }, T.restart);
  btnClear = el('button', { class: 'btn', type: 'button', onclick: clearAll }, T.clear);

  panel.append(
    el('div', { class: 'panel-head tap-head' }, el('h1', { class: 'panel-title' }, T.title), el('p', { class: 'panel-lead' }, T.lead), source),
    timeline,
    stats,
    pad,
    el('div', { class: 'tap-controls' }, btnFinish, btnLoop, btnRestart, btnClear)
  );

  bindInput();
  render();

  window.addEventListener('app:tabchange', (e) => {
    active = e.detail.tab === 'tap';
    if (!active && e.detail.previous === 'tap') suspend();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') suspend();
  });
}
