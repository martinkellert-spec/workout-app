// Sicherung der Trainingsdaten in ein privates GitHub-Repo (Datei backup.json).
// Der Token liegt nur auf diesem Gerät (meta "sync") und landet nie im Backup selbst.
import * as db from './db.js';

const API = 'https://api.github.com';
const FILE = 'backup.json';
let running = null;
let changes = 0; // zählt Datenänderungen, damit push() merkt, wenn während des Hochladens etwas dazukam

export async function getConfig() {
  return (await db.getMeta('sync')) || null;
}
// Schreibzugriffe nacheinander ausführen, sonst überschreiben sich gleichzeitige Änderungen (z. B. pending).
// patch darf eine Funktion sein: Sie wird erst beim Schreiben ausgewertet.
let saving = Promise.resolve();
function saveConfig(patch) {
  const run = saving.then(async () => {
    const cur = await getConfig(), p = typeof patch === 'function' ? patch() : patch;
    if (!cur && !p.token) return; // Verbindung wurde inzwischen getrennt
    await db.setMeta('sync', { ...(cur || {}), ...p });
  });
  saving = run.catch(() => {});
  return run;
}

const headers = (token, raw = false) => ({
  Authorization: `Bearer ${token}`,
  Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
});
const fileUrl = (c) => `${API}/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/contents/${FILE}`;

// UTF-8-sicheres Base64 (für Umlaute)
function toBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function explain(res) {
  if (res.status === 401) return 'Token ungültig oder abgelaufen.';
  if (res.status === 403) return 'Token hat keine Schreibrechte für das Repo (Contents: Read and write).';
  if (res.status === 404) return 'Repo nicht gefunden – Name prüfen und ob der Token Zugriff darauf hat.';
  let msg = '';
  try { msg = (await res.json()).message; } catch { /* egal */ }
  return `GitHub-Fehler ${res.status}${msg ? `: ${msg}` : ''}`;
}

/** Verbindung prüfen. Gibt { ok, private, hasBackup } zurück oder wirft Error mit verständlicher Meldung. */
export async function connect({ owner, repo, token }) {
  owner = owner.trim(); repo = repo.trim(); token = token.trim();
  if (!owner || !repo || !token) throw new Error('Bitte Benutzername, Repo und Token ausfüllen.');
  let res;
  try { res = await fetch(`${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, { headers: headers(token) }); }
  catch { throw new Error('Keine Verbindung zu GitHub – bist du online?'); }
  if (!res.ok) throw new Error(await explain(res));
  const info = await res.json();
  if (info.permissions && !info.permissions.push) throw new Error('Token darf in dieses Repo nicht schreiben (Contents: Read and write).');
  let head;
  try { head = await fetch(fileUrl({ owner, repo }), { headers: headers(token), cache: 'no-store' }); }
  catch { throw new Error('Keine Verbindung zu GitHub – bist du online?'); }
  // Nur ein echtes 404 heißt „keine Sicherung da“. Bei anderen Fehlern nicht verbinden, sonst würde sie überschrieben.
  if (!head.ok && head.status !== 404) throw new Error(await explain(head));
  const hasBackup = head.ok;
  // undecided: Im Repo liegt schon eine Sicherung → nichts hochladen, bis der Nutzer gewählt hat (useLocal oder restore)
  await saveConfig({ owner, repo, token, undecided: hasBackup, pending: !hasBackup, lastError: '' });
  return { private: !!info.private, hasBackup };
}

/** Entscheidung nach connect(): Die Daten dieses Geräts gelten und ersetzen die Sicherung im Repo. */
export async function useLocal() {
  await saveConfig({ undecided: false, pending: true });
  return push();
}

export async function disconnect() {
  await db.delMeta('sync');
}

/** Merkt vor, dass gesichert werden muss, und versucht es sofort (still im Hintergrund). */
export async function schedule() {
  changes++; // vor dem ersten await, damit ein laufendes push() die Änderung sicher sieht
  const c = await getConfig();
  if (!c) return;
  await saveConfig({ pending: true });
  return push().catch(() => {});
}

/** Sichert jetzt. Wirft bei Fehler; vermerkt Fehler/Erfolg in der Konfiguration. */
export function push() {
  if (running) return running;
  running = (async () => {
    let seen, sha;
    do {
      const c = await getConfig();
      if (!c) throw new Error('GitHub-Sicherung ist nicht eingerichtet.');
      if (c.undecided) throw new Error('Erst wählen, welche Daten gelten sollen.');
      if (!navigator.onLine) throw new Error('Offline – wird automatisch nachgeholt.');
      seen = changes;
      try {
        sha = await upload(c, sha);
        await saveConfig(() => ({ pending: changes !== seen, lastSyncAt: Date.now(), lastError: '' }));
      } catch (e) {
        const msg = e instanceof TypeError ? 'Keine Verbindung zu GitHub – wird automatisch nachgeholt.' : e.message;
        await saveConfig({ lastError: msg });
        throw new Error(msg);
      }
    } while (changes !== seen); // während des Hochladens kam etwas dazu → gleich noch einmal
  })().finally(() => { running = null; });
  return running;
}

/** Aktuellen Stand als backup.json hochladen. sha = Version der Datei im Repo (falls bekannt); gibt die neue sha zurück. */
async function upload(c, sha) {
  const data = await db.exportAll();
  const body = JSON.stringify(data, null, 1);
  if (!sha) {
    // aktuelle Version (sha) holen, sonst lehnt GitHub das Überschreiben ab
    const cur = await fetch(fileUrl(c), { headers: headers(c.token), cache: 'no-store' });
    if (cur.ok) sha = (await cur.json()).sha;
    else if (cur.status !== 404) throw new Error(await explain(cur));
  }
  const res = await fetch(fileUrl(c), {
    method: 'PUT',
    headers: { ...headers(c.token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `Backup ${new Date().toLocaleString('de-DE')} · ${data.sessions.filter((s) => s.endedAt).length} Trainings`,
      content: toBase64(body),
      ...(sha ? { sha } : {}),
    }),
  });
  if (!res.ok) throw new Error(await explain(res));
  return (await res.json().catch(() => null))?.content?.sha;
}

/** Lädt backup.json von GitHub und ersetzt die Daten auf diesem Gerät. */
export async function restore() {
  const c = await getConfig();
  if (!c) throw new Error('GitHub-Sicherung ist nicht eingerichtet.');
  let res;
  try { res = await fetch(fileUrl(c), { headers: headers(c.token, true), cache: 'no-store' }); }
  catch { throw new Error('Keine Verbindung zu GitHub.'); }
  if (res.status === 404) throw new Error('Im Repo gibt es noch keine Sicherung.');
  if (!res.ok) throw new Error(await explain(res));
  const data = await res.json();
  await db.importAll(data);
  await saveConfig({ undecided: false, pending: false, lastSyncAt: Date.now(), lastError: '' });
  return data.sessions.filter((s) => s.endedAt).length;
}

// Ausstehende Sicherung nachholen, sobald wieder Netz da ist / App wieder im Vordergrund
export function autoRetry() {
  const retry = async () => { const c = await getConfig(); if (c?.pending && !c.undecided) push().catch(() => {}); };
  window.addEventListener('online', retry);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retry(); });
  retry();
}

/** Eigenen Trainingsplan aus dem privaten Repo laden (plan.json). Wirft Error mit verständlicher Meldung. */
export async function fetchPlan() {
  const c = await getConfig();
  if (!c) throw new Error('Verbinde zuerst die GitHub-Sicherung. Dein Plan liegt in deinem privaten Repo.');
  const url = `${API}/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/contents/plan.json`;
  let res;
  try { res = await fetch(url, { headers: headers(c.token, true), cache: 'no-store' }); }
  catch { throw new Error('Keine Verbindung zu GitHub – bist du online?'); }
  if (res.status === 404) throw new Error('In deinem privaten Repo liegt kein Plan (plan.json).');
  if (!res.ok) throw new Error(await explain(res));
  try { return await res.json(); } catch { throw new Error('plan.json im privaten Repo ist kein gültiges JSON.'); }
}

/** Neuestes Claude-Wochenreview aus dem Repo laden (reviews/latest.json). null, wenn keins da ist. */
export async function fetchReview() {
  const c = await getConfig();
  if (!c || !navigator.onLine) return null;
  const url = `${API}/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/contents/reviews/latest.json`;
  try {
    const res = await fetch(url, { headers: headers(c.token, true), cache: 'no-store' });
    if (!res.ok) return null;
    const r = await res.json();
    return r && r.text ? { title: r.title || '', date: r.date || '', summary: r.summary || '', text: r.text, fetchedAt: Date.now() } : null;
  } catch { return null; }
}

/** Coach-Inbox aus dem Repo laden (coach/inbox.json): Fragen, Vorschläge, Nachrichten. null, wenn keine da ist. */
export async function fetchInbox() {
  const c = await getConfig();
  if (!c || !navigator.onLine) return null;
  const url = `${API}/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/contents/coach/inbox.json`;
  try {
    const res = await fetch(url, { headers: headers(c.token, true), cache: 'no-store' });
    if (res.status === 404) return { updatedAt: '', items: [], fetchedAt: Date.now() };
    if (!res.ok) return null;
    const r = await res.json();
    const items = Array.isArray(r?.items) ? r.items.filter((x) => x && typeof x.id === 'string' && typeof x.text === 'string') : [];
    return { updatedAt: r?.updatedAt || '', items, fetchedAt: Date.now() };
  } catch { return null; }
}
