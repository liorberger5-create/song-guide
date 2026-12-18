// מסך הגדרות קטן: ייצוא/ייבוא גיבוי, מצב האחסון והגרסה.

import { TEXT } from './content.js';
import { exportData, importData, isPersisted } from './storage.js';
import { el, icon, confirmDialog, toast } from './ui.js';

const T = TEXT.settings;

function fileName() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `song-guide-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
}

async function exportBackup() {
  const name = fileName();
  const json = JSON.stringify(exportData(), null, 2);
  const file = new File([json], name, { type: 'application/json' });
  // בטלפון: גיליון השיתוף ("שמור בקבצים"). במחשב: הורדה רגילה.
  const touch = window.matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = el('a', { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast(T.exportDone);
}

async function importBackup(file) {
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    toast(T.importError);
    return;
  }
  const ok = await confirmDialog({
    title: T.importConfirmTitle,
    body: T.importConfirmBody,
    ok: T.importConfirmOk,
    danger: true,
  });
  if (!ok) return;
  try {
    importData(parsed);
  } catch {
    toast(T.importError);
    return;
  }
  // טעינה מחדש מציגה את הנתונים המיובאים בכל הלשוניות.
  location.reload();
}

// הגרסה נקראת מה-service worker הפעיל, ואם אין כזה, ישירות מ-sw.js. מקור אחד בלבד.
function getVersion() {
  return new Promise((resolve) => {
    const sw = navigator.serviceWorker?.controller;
    const fromFile = () =>
      fetch('./sw.js', { cache: 'no-store' })
        .then((r) => r.text())
        .then((text) => resolve(text.match(/VERSION = '([^']+)'/)?.[1] ?? null))
        .catch(() => resolve(null));
    if (!sw) return fromFile();
    const channel = new MessageChannel();
    const timeout = setTimeout(fromFile, 1500);
    channel.port1.onmessage = (e) => {
      clearTimeout(timeout);
      resolve(e.data);
    };
    sw.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
  });
}

export function initSettings() {
  const dialog = document.getElementById('settings-dialog');
  const opener = document.getElementById('settings-open');

  const fileInput = el('input', {
    type: 'file',
    accept: 'application/json,.json',
    class: 'visually-hidden',
    tabindex: '-1',
    'aria-hidden': 'true',
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) {
      dialog.close();
      importBackup(file);
    }
  });

  const storageLine = el('p', { class: 'muted small' });
  const versionLine = el('p', { class: 'muted small' });

  dialog.append(
    el(
      'div',
      { class: 'sheet-inner' },
      el(
        'div',
        { class: 'sheet-head' },
        el('h2', { class: 'sheet-title', id: 'settings-title' }, T.title),
        el(
          'button',
          { class: 'icon-btn', type: 'button', 'aria-label': T.close, onclick: () => dialog.close() },
          icon('close')
        )
      ),
      el('h3', { class: 'sheet-subtitle' }, T.backupTitle),
      el('p', { class: 'sheet-text' }, T.backupHint),
      el(
        'div',
        { class: 'sheet-actions is-row' },
        el('button', { class: 'btn btn-primary', type: 'button', onclick: exportBackup }, T.export),
        el('button', { class: 'btn', type: 'button', onclick: () => fileInput.click() }, T.import)
      ),
      fileInput,
      el('h3', { class: 'sheet-subtitle' }, T.storageTitle),
      storageLine,
      versionLine
    )
  );

  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });

  opener.addEventListener('click', async () => {
    dialog.showModal();
    const persisted = await isPersisted();
    storageLine.textContent = persisted === null ? T.persistUnknown : persisted ? T.persisted : T.notPersisted;
    const version = await getVersion();
    versionLine.textContent = `${T.version}: ${version ?? T.versionUnknown}`;
  });
}
