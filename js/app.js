// נקודת הכניסה: לשוניות, ניווט בין חלקים, service worker והודעת עדכון.

import { TEXT } from './content.js';
import { getState, update, requestPersistence } from './storage.js';
import { el, icon } from './ui.js';
import { setupAudio } from './audio.js';
import { initGuide } from './guide.js';
import { initTapTest } from './tap-test.js';
import { initWorksheet } from './worksheet.js';
import { initSettings } from './settings.js';

const TABS = ['guide', 'tap', 'song'];
const scrollByTab = {};
let current = null;

function buildTabbar() {
  const list = document.getElementById('tablist');
  for (const name of TABS) {
    const btn = el(
      'button',
      {
        class: 'tab',
        id: `tab-${name}`,
        type: 'button',
        role: 'tab',
        'aria-controls': `panel-${name}`,
        'aria-selected': 'false',
        tabindex: '-1',
        dataset: { tab: name },
        onclick: () => showTab(name),
      },
      icon(name, 'icon tab-icon'),
      el('span', { class: 'tab-label' }, TEXT.tabs[name])
    );
    list.append(btn);
  }
  // ניווט במקלדת בין לשוניות (חצים, Home/End). ב-RTL חץ שמאלה מתקדם.
  list.addEventListener('keydown', (e) => {
    const idx = TABS.indexOf(current);
    let next = null;
    if (e.key === 'ArrowLeft') next = TABS[(idx + 1) % TABS.length];
    else if (e.key === 'ArrowRight') next = TABS[(idx - 1 + TABS.length) % TABS.length];
    else if (e.key === 'Home') next = TABS[0];
    else if (e.key === 'End') next = TABS[TABS.length - 1];
    if (!next) return;
    e.preventDefault();
    showTab(next);
    document.getElementById(`tab-${next}`).focus();
  });
}

export function showTab(name, { scroll = 'restore' } = {}) {
  if (!TABS.includes(name)) name = 'guide';
  if (current === name) return;
  if (current) scrollByTab[current] = window.scrollY;
  const previous = current;
  current = name;

  for (const t of TABS) {
    const active = t === name;
    document.getElementById(`panel-${t}`).hidden = !active;
    const btn = document.getElementById(`tab-${t}`);
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
  }
  if (scroll === 'restore') window.scrollTo(0, scrollByTab[name] ?? 0);
  update((s) => {
    s.prefs.tab = name;
  });
  window.dispatchEvent(new CustomEvent('app:tabchange', { detail: { tab: name, previous } }));
}

export function currentTab() {
  return current;
}

// ניווט בין חלקים: app:navigate עם { tab, chapter }.
window.addEventListener('app:navigate', (e) => {
  const { tab, chapter } = e.detail || {};
  showTab(tab, { scroll: chapter ? 'none' : 'restore' });
  if (chapter) window.dispatchEvent(new CustomEvent('guide:open-chapter', { detail: { chapter } }));
});

// ---------- service worker ----------

function showUpdateBar() {
  const bar = document.getElementById('update-bar');
  bar.replaceChildren(
    el('span', {}, TEXT.common.updateReady),
    el('button', { class: 'btn btn-small btn-primary', type: 'button', onclick: () => location.reload() }, TEXT.common.refresh)
  );
  bar.hidden = false;
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // בהתקנה הראשונה אין מה לרענן; רק בהחלפת גרסה.
    if (hadController) showUpdateBar();
  });
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  } catch (err) {
    console.warn('רישום ה-service worker נכשל', err);
  }
}

// ---------- אתחול ----------

function init() {
  document.getElementById('settings-open').append(icon('settings'));
  buildTabbar();
  setupAudio();
  initGuide(document.getElementById('panel-guide'));
  initTapTest(document.getElementById('panel-tap'));
  initWorksheet(document.getElementById('panel-song'));
  initSettings();
  showTab(getState().prefs.tab);
  requestPersistence();
  registerServiceWorker();
}

init();
