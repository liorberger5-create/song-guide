// שכבת האחסון היחידה של האפליקציה. אף מודול אחר לא נוגע ב-localStorage.
//
// - מפתח אחד שכולל את גרסת הסכמה.
// - שמירה אוטומטית עם debounce, ושמירה מיידית כשהדף מוסתר או נסגר.
// - שינוי מבנה נתונים: מעלים SCHEMA ומוסיפים פונקציה ל-MIGRATIONS.

const SCHEMA = 1;
const KEY = `song-guide:v${SCHEMA}`;
// מפתחות של סכמות קודמות, לקריאה חד-פעמית לפני מעבר (מהישן לחדש).
const LEGACY_KEYS = [];
const SAVE_DELAY = 400;

// MIGRATIONS[n] ממיר נתונים מסכמה n לסכמה n+1.
const MIGRATIONS = {
  // 1: (data) => { ...; data.schema = 2; return data; },
};

function defaults() {
  return {
    schema: SCHEMA,
    prefs: {
      tab: 'guide',
      muted: false,
      peek: false,
      openChapters: [],
    },
    guide: {
      pinned: [],
    },
    tap: {
      last: null, // { strikes: [{ t, d }], length, recordedAt } במילישניות
    },
    worksheet: {
      current: emptyDraft(),
      backup: null,
      backupAt: null,
    },
  };
}

export function emptyDraft() {
  return { tactic: null, sections: {}, checks: {}, updatedAt: null };
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// ממזג נתונים שמורים עם ברירות המחדל: שדות חסרים מתמלאים, שדות מסוג שגוי מוחלפים.
function merge(def, val) {
  if (isObj(def)) {
    const src = isObj(val) ? val : {};
    const out = {};
    for (const k of Object.keys(def)) out[k] = merge(def[k], src[k]);
    // מפות פתוחות (sections, checks וכו') שומרות גם מפתחות שאין בברירת המחדל.
    for (const k of Object.keys(src)) if (!(k in def)) out[k] = src[k];
    return out;
  }
  if (Array.isArray(def)) return Array.isArray(val) ? val : def;
  if (def === null) return val === undefined ? null : val;
  return typeof val === typeof def ? val : def;
}

function migrate(data) {
  let d = data;
  let v = Number.isInteger(d.schema) ? d.schema : SCHEMA;
  while (v < SCHEMA && MIGRATIONS[v]) {
    d = MIGRATIONS[v](d);
    v += 1;
  }
  d.schema = SCHEMA;
  return d;
}

function normalize(data) {
  if (!isObj(data)) return defaults();
  return merge(defaults(), migrate(structuredClone(data)));
}

function readRaw() {
  for (const key of [KEY, ...LEGACY_KEYS]) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch {
      /* מפתח פגום: ממשיכים לבא */
    }
  }
  return null;
}

let state = normalize(readRaw());
let timer = null;
const listeners = new Set();

export function getState() {
  return state;
}

// שינוי נתונים: update(s => { s.prefs.muted = true; })
export function update(mutator) {
  mutator(state);
  scheduleSave();
  listeners.forEach((fn) => fn(state));
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function scheduleSave() {
  clearTimeout(timer);
  timer = setTimeout(flush, SAVE_DELAY);
}

export function flush() {
  clearTimeout(timer);
  timer = null;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('השמירה נכשלה', err);
  }
}

// באייפון beforeunload לא אמין, לכן שומרים גם ב-pagehide ובהסתרת הדף.
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flush();
});

export async function requestPersistence() {
  if (!navigator.storage?.persist) return null;
  try {
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function isPersisted() {
  if (!navigator.storage?.persisted) return null;
  try {
    return await navigator.storage.persisted();
  } catch {
    return null;
  }
}

export function exportData() {
  flush();
  return {
    app: 'song-guide',
    exportedAt: new Date().toISOString(),
    schema: SCHEMA,
    data: state,
  };
}

// מקבל קובץ גיבוי (או את הנתונים עצמם). זורק שגיאה אם המבנה לא מוכר.
export function importData(obj) {
  const data = isObj(obj) && obj.app === 'song-guide' ? obj.data : obj;
  if (!isObj(data) || !isObj(data.prefs) || !isObj(data.worksheet)) {
    throw new Error('invalid backup');
  }
  state = normalize(data);
  flush();
  listeners.forEach((fn) => fn(state));
}
