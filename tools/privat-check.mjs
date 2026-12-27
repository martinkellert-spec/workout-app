// Prüft, ob Persönliches in dieses öffentliche Repo geraten ist. Vor jedem Push: node tools/privat-check.mjs
// Läuft zusätzlich bei jedem Push auf GitHub (.github/workflows/privat-check.yml).
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' }).split('\0').filter((f) => f && existsSync(f));
const err = [];
// Diese Dateien gehören ins private Repo. Als Plan ist hier nur das Beispiel erlaubt.
const PRIVATE = [/(^|\/)(mein-plan|plan|backup|inbox)[^/]*\.json$/i, /workout-(backup|plan)/i, /(^|\/)(reviews|private|coach)\//i, /(^|\/)COACH\.md$/i, /\.(xlsx|csv|numbers)$/i];
const PLANS = ['plans/beispiel.json', 'plans/library.json'];
const TEXT = [
  [/github_pat_\w{20,}|gh[pousr]_\w{20,}|sk-[\w-]{20,}/, 'Zugangs-Token'],
  [/[\w.+-]+@(?!users\.noreply\.github\.com|anthropic\.com)[\w-]+\.[a-z]{2,}/i, 'E-Mail-Adresse'],
];
for (const f of files) {
  if (PRIVATE.some((r) => r.test(f)) || (f.startsWith('plans/') && !PLANS.includes(f))) err.push(`${f}: gehört ins private Repo`);
  if (/\.(png|jpe?g|ttf|woff2?)$/i.test(f)) continue;
  const text = readFileSync(f, 'utf8');
  for (const [r, was] of TEXT) if (r.test(text)) err.push(`${f}: enthält eine ${was}`.replace('eine Zugangs', 'ein Zugangs'));
  if (f.endsWith('.json')) {
    let d; try { d = JSON.parse(text); } catch { err.push(`${f}: kein gültiges JSON`); continue; }
    for (const k of ['history', 'sessions', 'meta', 'dayLog', 'coachAnswers']) if (d && k in d) err.push(`${f}: enthält Trainingsdaten ("${k}")`);
  }
}
if (err.length) { console.log(`NICHT PUSHEN:\n- ${err.join('\n- ')}`); process.exitCode = 1; } else console.log(`Nichts Persönliches gefunden (${files.length} Dateien geprüft).`);
