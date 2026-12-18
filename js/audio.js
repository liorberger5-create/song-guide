// סאונד: Web Audio API בלבד.
//
// - ה-AudioContext נוצר (או מתחדש) רק באירוע מגע או מקלדת.
// - navigator.audioSession.type = 'playback' כדי שהצליל יישמע גם כשמתג ההשתקה באייפון פועל.
// - צליל ההקשה: התקפה רכה, החזקה כל עוד המכה מוחזקת, ודעיכה. בלי קליקים.
// - Loop: מתזמן עם lookahead שקובע צלילים מראש לפי audioContext.currentTime.

const FREQ = 660;
const PEAK = 0.42;
const SUSTAIN = 0.2;
const ATTACK = 0.004;
const DECAY_TC = 0.05; // קבוע זמן לירידה מהשיא לרמת ההחזקה
const RELEASE_TC = 0.03; // קבוע זמן לדעיכה בסוף המכה
const MIN_SOUND = 0.035; // מכה קצרה מאוד עדיין נשמעת

const LOOKAHEAD = 0.12; // כמה שניות קדימה קובעים צלילים
const TICK_MS = 25; // כל כמה זמן המתזמן מתעורר
const START_DELAY = 0.06;

let ctx = null;
let master = null;
let muted = false;
let loop = null;

function ensureContext() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC({ latencyHint: 'interactive' });
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  return ctx;
}

// נקרא פעם אחת בעליית האפליקציה.
export function setupAudio() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
  } catch {
    /* לא נתמך */
  }
  // ספארי מאפשר להפעיל סאונד רק בתוך פעולת משתמש (שחרור מגע, לחיצה, מקש).
  // המאזינים נשארים, כדי לחדש הקשר שנקטע (אחרי הפרעה של המערכת).
  const wake = () => {
    if (!ctx || ctx.state !== 'running') ensureContext();
  };
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click']) {
    window.addEventListener(type, wake, { capture: true, passive: true });
  }
}

export function setMuted(value) {
  muted = value;
  if (!ctx) return;
  const now = ctx.currentTime;
  master.gain.cancelScheduledValues(now);
  master.gain.setValueAtTime(master.gain.value, now);
  master.gain.linearRampToValueAtTime(muted ? 0 : 1, now + 0.03);
}

// קול אחד: שני מתנדים, מעטפת התקפה/ירידה, ושלב דעיכה נפרד שמופעל ב-stop.
function voice(at) {
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = FREQ;
  const overtone = ctx.createOscillator();
  overtone.type = 'sine';
  overtone.frequency.value = FREQ * 2;
  const overtoneGain = ctx.createGain();
  overtoneGain.gain.value = 0.18;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(PEAK, at + ATTACK);
  env.gain.setTargetAtTime(SUSTAIN, at + ATTACK, DECAY_TC);

  const release = ctx.createGain();
  release.gain.value = 1;

  osc.connect(env);
  overtone.connect(overtoneGain).connect(env);
  env.connect(release).connect(master);
  osc.start(at);
  overtone.start(at);

  let stopped = false;
  return {
    stop(when) {
      if (stopped) return;
      stopped = true;
      const t = Math.max(when ?? ctx.currentTime, at + MIN_SOUND);
      release.gain.setValueAtTime(1, t);
      release.gain.setTargetAtTime(0, t, RELEASE_TC);
      const end = t + RELEASE_TC * 10;
      osc.stop(end);
      overtone.stop(end);
      osc.onended = () => {
        release.disconnect();
      };
    },
  };
}

// הקשה חיה: הצליל מתחיל עכשיו ונמשך עד stop().
export function startStrike() {
  const c = ensureContext();
  // גם אם resume עדיין בדרך, הצליל ייקבע ויישמע ברגע שהקשר ירוץ.
  if (!c || c.state === 'closed') return { stop() {} };
  return voice(c.currentTime);
}

// ---------- Loop ----------

// pattern: { strikes: [{ t, d }], length } במילישניות.
export function startLoop(pattern) {
  stopLoop();
  const c = ensureContext();
  if (!c || !pattern?.strikes?.length) return false;
  const strikes = pattern.strikes;
  const lengthSec = Math.max(pattern.length, 100) / 1000;
  const state = {
    origin: c.currentTime + START_DELAY,
    cycleStart: c.currentTime + START_DELAY,
    index: 0,
    lengthSec,
    timer: null,
  };

  const schedule = () => {
    const horizon = c.currentTime + LOOKAHEAD;
    // הגנה: אם הקשר נעצר (מסך כבוי), מדלגים קדימה בלי להציף צלילים.
    if (state.cycleStart + lengthSec < c.currentTime) {
      const skipped = Math.floor((c.currentTime - state.cycleStart) / lengthSec);
      state.cycleStart += skipped * lengthSec;
      state.index = 0;
    }
    for (;;) {
      if (state.index >= strikes.length) {
        state.index = 0;
        state.cycleStart += lengthSec;
      }
      const s = strikes[state.index];
      const at = state.cycleStart + s.t / 1000;
      if (at >= horizon) break;
      if (at >= c.currentTime - 0.01) voice(at).stop(at + s.d / 1000);
      state.index += 1;
    }
  };

  schedule();
  state.timer = setInterval(schedule, TICK_MS);
  loop = state;
  return true;
}

export function stopLoop() {
  if (!loop) return;
  clearInterval(loop.timer);
  loop = null;
}

export function isLooping() {
  return Boolean(loop);
}

// מיקום בתוך הלופ בין 0 ל-1, בהתחשב בהשהיית הפלט. null אם אין לופ.
export function loopProgress() {
  if (!loop || !ctx) return null;
  const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  const elapsed = ctx.currentTime - latency - loop.origin;
  if (elapsed < 0) return 0;
  return (elapsed % loop.lengthSec) / loop.lengthSec;
}
