# CLAUDE.md

Trainings-App (PWA) für einen einzelnen Nutzer auf dem iPhone: geführtes Training, Trainingsgedächtnis, Steigerungsvorschläge, Leistungstests. Oberfläche, Kommentare und Commit-Nachrichten sind **deutsch**.

Reines HTML, CSS und JavaScript (ES-Module): kein Framework, kein Build, kein `package.json`, keine Abhängigkeiten. Das soll so bleiben.

> **Dieses Repo ist öffentlich, und `main` ist live.** Jeder Push auf `main` geht nach etwa einer Minute an das iPhone.
>
> **Hier liegt nur das Programm.** Alles über den Nutzer gehört ins private Repo `workout-data`: Plan, Trainings, Gesundheit, Termine, Vereinbarungen, Coach. Das gilt auch für diese Datei, Testdaten, Commit-Nachrichten und Pull Requests.

## Checkliste vor jedem Push

0. **Immer:** `node tools/privat-check.mjs` ausführen. Es findet private Dateien, Trainingsdaten, Tokens und E-Mail-Adressen, aber keine persönlichen Sätze. Texte deshalb selbst gegenlesen.
1. **App-Datei geändert** (alles, was in `sw.js` unter `FILES` steht, außer `plans/`): `VERSION` in `sw.js` **und** `APP_VERSION` in `js/app.js` auf denselben Stand erhöhen. Ohne neue `VERSION` bleibt das iPhone auf der alten Version.
2. **Neue Datei**: in `sw.js` unter `FILES` eintragen, sonst fehlt sie offline.
3. **Plan des Nutzers geändert**: `plan.json` in `workout-data` bearbeiten, Feld `version` erhöhen und dort auf `main` pushen. Neue Planfelder erst nutzen, wenn die App-Version live ist, die sie kennt.
4. **Logik geändert**: Test in `tests/tests.html` ergänzen und alle Tests ausführen.
5. **Gespeicherte Datenformate geändert**: Alte Sessions, Entwürfe und Backups müssen lesbar bleiben. Es gibt keine Migrationen.

## Lokal starten und testen

```bash
python3 -m http.server 8123
# App:   http://localhost:8123
# Tests: http://localhost:8123/tests/tests.html
```

Auf `localhost` lädt der Service Worker immer zuerst aus dem Netz, Änderungen sind also sofort sichtbar. Tests ohne sichtbaren Browser (Server muss laufen, Playwright muss vorhanden sein):

```bash
node -e "const{chromium}=require('playwright');(async()=>{const b=await chromium.launch(),p=await b.newPage();await p.goto('http://localhost:8123/tests/tests.html');console.log(await p.innerText('#summary'),await p.locator('div.fail').allInnerTexts());await b.close()})()"
```

Die Tests decken nur `js/logic.js` ab. Für Oberfläche, Datenbank und Sicherung gibt es keine automatischen Tests und keine CI: solche Änderungen im Browser durchspielen (Ansicht 390 × 844).

## Aufbau

| Pfad | Inhalt |
|---|---|
| `index.html` | App-Hülle: `#app`, `#tabbar`, versteckte Datei-Eingaben |
| `js/app.js` | Gesamte Oberfläche (ca. 2300 Zeilen): Zustand, Routing, Screens, Timer, Aktionen, Start |
| `js/logic.js` | Reine Logik ohne DOM und Datenbank |
| `js/db.js` | IndexedDB-Zugriff, Export und Import |
| `js/sync.js` | Sicherung zu GitHub, Abruf von Review und Coach-Inbox |
| `js/charts.js` | Linien- und Balkendiagramme als SVG |
| `js/nosleep-media.js` | Stummes Mini-Video als Ersatz für Wake Lock (NoSleep.js, MIT) |
| `css/app.css` | Design mit CSS-Variablen, hell und dunkel nach Systemeinstellung |
| `sw.js` | Service Worker: Offline-Cache und Updates |
| `plans/library.json` | Übungsbibliothek (85 Übungen) mit Muskeln und Bewegungsmustern |
| `plans/beispiel.json` | Beispielplan |
| `tools/privat-check.mjs` | Prüft auf Persönliches, läuft auch bei jedem Push auf GitHub |
| `design/`, `tools/xlsx_dump.py` | Entwürfe und Hilfsskript, von der App nicht benutzt |

### So funktioniert `js/app.js`

- **Zustand:** ein globales Objekt `S`. `load()` füllt es aus IndexedDB.
- **Rendern:** `render()` wählt über den URL-Hash (`#/train`, `#/history` …) eine `view…()`-Funktion. Sie gibt einen HTML-String zurück, der `#app` komplett ersetzt.
- **Klicks:** `data-a="name"` ruft `actions.name(element)` auf. In Bottom-Dialogen (`sheet()`) gilt `data-s` mit eigenen Handlern.
- **Zeit:** `tick()` läuft alle 250 ms. Timer speichern Endzeitpunkte statt Restsekunden und stimmen deshalb auch nach Standby.
- **Texte escapen:** Alles aus Plan, Notizen oder Coach-Inbox muss durch `esc()`.
- **Rechenregeln gehören nach `logic.js`**, damit sie testbar sind.

## Funktionen

- **Start:** Wochenleiste, Tagestraining, Serie, „Perfekte Woche“, Hinweise, Tagesnotiz (Schlaf, Energie, Beschwerden)
- **Geführtes Training:** `buildFlow()` erzeugt eine Schrittliste aus Warm-up, Sätzen, Pausen, Cool-down und Feedback. Dazu Supersätze und Circuits, Zeit-Übungen, Tempo-Zähler, RIR pro Satz und RPE pro Einheit.
- **Steigerung (`suggest()`):** Alle Sätze am oberen Ende des Bereichs → nächstes Gewicht, sonst eine Wdh. mehr. Zweimal unter dem Bereich → Hinweis zum Reduzieren. Cardio ist ausgenommen.
- **Plan anpassen:** Übungen nur heute oder dauerhaft tauschen, hinzufügen, entfernen; Bibliothek; Archiv der letzten 20 Planstände
- **Verpasste Einheiten:** nachholen (freier Termin) oder bewusst auslassen
- **Leistungstest:** MAX-Tests mit Countdown, Aphrodite mit Zwischenzeiten. Er ersetzt die Einheit des Tages. `tests.notBefore` (`YYYY-MM-DD`) im Plan verschiebt den nächsten Termin.
- **Auswertung:** Verlauf, Rekorde, geschätztes 1RM (Epley), Monatskalender, Wochenstatistik, regelbasierte Hinweise (`insights()`)
- **Coach:** zeigt Wochenreview, Fragen und Planvorschläge an, die von außen ins Daten-Repo gelegt werden

## Datenspeicherung

Es gibt keinen eigenen Server. Führend sind die Daten auf dem iPhone in **IndexedDB** (`workout-app`, Version 1).

**Store `sessions`** (Schlüssel `id`): alles Abgeschlossene.
- Training: `startedAt`, `endedAt`, `planName`, `dayId`, `dayName`, `rpe`, `note`, `cooldown`, `exercises[{ key, name, type, unit, note, sets[{ weight, reps, rir, done }] }]`
- `kind: 'test'`: Leistungstest mit `results[{ id, value, splits? }]`
- `kind: 'activity'`: z. B. Yoga; `imported: true`: aus `history` eines Plans

**Store `meta`** (Schlüssel → Wert):

| Schlüssel | Inhalt | Im Backup |
|---|---|---|
| `planBase` / `planEdits` / `plan` | Originalplan / eigene Änderungen / Ergebnis aus beiden | ja |
| `planArchive`, `settings`, `daySwap` | frühere Pläne, Standard-Pause, Tausch „nur heute“ | ja |
| `dayLog` | Tagesnotizen, Auslassen, Nachholtermine; Schlüssel `YYYY-MM-DD` | ja |
| `coachAnswers` | Antworten an den Coach | ja |
| `draft`, `testDraft` | laufendes Training bzw. laufender Test | ja |
| `sync` | GitHub-Zugang **inkl. Token** | **nie** |
| `review`, `coachInbox` | Zwischenspeicher aus dem Daten-Repo | nein |

`localStorage` enthält nur `awakeStatus` (Diagnose zum Display).

- **Historie hängt am Übungsnamen** (`slug(name)`). Wer eine Übung umbenennt, trennt sie von ihrer Historie.
- **Neue geheime oder gerätebezogene `meta`-Schlüssel** gehören in `LOCAL_ONLY` in `js/db.js`, sonst landen sie im Backup.
- **Plan-Update:** Pläne mit `source: 'mine'` vergleicht `autoUpdateMyPlan()` bei jedem App-Start mit `plan.json` im privaten Repo. Übernommen wird eine höhere `version` oder bei gleicher Version ein abweichender Inhalt. `keepEdits()` übernimmt dabei die eigenen Änderungen. Coach-Werte (`set`) bleiben, außer der neue Plan ändert genau diesen Wert selbst.

### Sicherung und Coach (privates Repo `workout-data`)

| Datei | Richtung | Inhalt |
|---|---|---|
| `backup.json` | App schreibt | Vollständiger Export, nach den meisten Änderungen im Hintergrund |
| `plan.json` | App liest bei jedem Start | Trainingsplan des Nutzers, Format wie in `normalizePlan()` |
| `reviews/latest.json` | App liest, höchstens alle 3 Std. | `{ title, date, summary, text }`, `text` in einfachem Markdown |
| `coach/inbox.json` | App liest, höchstens alle 20 Min. | `{ updatedAt, items[{ id, type, text, options?, allowText?, change? }] }` |

- `type` ist `question`, `proposal` oder `message`. `change` ist `{ dayId, exKey, sets?, repsMin?, repsMax?, weight?, replace? }` und wird von `validateChange()` geprüft; unpassende Vorschläge blendet die App aus.
- Review und Inbox schreibt der Coach. Seine Anleitung (`COACH.md`) und die Projektnotizen (`PROJEKT.md`) liegen in `workout-data`. **Vor Arbeiten am Plan oder Coach dort nachlesen.**
- `change.weight` wirkt nur, solange es für die Übung keine Historie gibt: `suggest()` rechnet sonst mit dem letzten Training.
- Antworten des Nutzers stehen in `backup.json` unter `meta.coachAnswers`.
- Die Sicherung ersetzt immer die ganze Datei, ohne Zusammenführen. **Zwei Geräte gleichzeitig überschreiben sich gegenseitig.** Ältere Stände stecken in der Git-Historie von `workout-data`.
- **`sync.undecided`:** Findet `connect()` schon eine Sicherung im Repo, lädt die App nichts hoch, bis der Nutzer in `syncChoice()` gewählt hat (`useLocal()` oder `restore()`). Diese Sperre nicht umgehen, sonst überschreibt ein leeres Gerät die Sicherung.
- **Nach jeder Datenänderung `backupSoon()` aufrufen, und zwar erst nach dem Speichern in IndexedDB.** Kommt während des Hochladens etwas dazu, lädt `push()` direkt noch einmal hoch.
- Zusätzlich gibt es Export und Import als Datei unter „Mehr“.

## Hosting und Deployment

- **GitHub Pages**, Branch `main`: <https://martinkellert-spec.github.io/workout-app/>
- Push auf `main` startet GitHubs eingebauten Pages-Workflow. Der eigene Workflow `privat-check.yml` warnt nur, er hält die Veröffentlichung nicht auf. Testumgebung und Branch-Schutz gibt es nicht. Push auf andere Branches veröffentlicht nichts.
- **Update auf dem iPhone:** Der neue Service Worker lädt alle Dateien, dann erscheint „Neue Version verfügbar – Neu laden“. `plans/` kommt immer zuerst aus dem Netz und braucht keine neue `VERSION`.
- **Zurückrollen:** Commit rückgängig machen, `VERSION` trotzdem weiter erhöhen, pushen.
- Alle Pfade relativ halten, die App liegt im Unterordner `/workout-app/`.
- Einrichtung auf dem iPhone: `INSTALL.md`.

## Offene Baustellen

Stand App 4.6.0. Mit ✔ markierte Punkte wurden im Browser nachgestellt, die übrigen ergeben sich aus dem Code.

### Fehler

1. ✔ **Start hängt bei schlechtem Netz.** `load()` wartet vor dem ersten Rendern auf `plans/library.json`, ohne Zeitlimit. Bis dahin bleibt der Bildschirm leer.
2. ✔ **Im geführten Training fehlen Funktionen der alten Ansicht:** Notiz pro Übung, „Auf x kg reduzieren“ und „Satz hinzufügen“. Notizen zu Übungen lassen sich dadurch gar nicht mehr erfassen.
3. ✔ **Gelöschte importierte Trainings kommen zurück**, sobald ein Plan mit `history` neu geladen wird.
4. ✔ **Coach-Vorschläge für selbst hinzugefügte Übungen bleiben wirkungslos**, obwohl „Plan angepasst“ erscheint: `applyEdits()` wendet `set` vor `add` an.
5. ✔ **Sekunden werden wie Wiederholungen gerechnet.** Farmer Carry erzeugt 1RM-Rekorde und zählt Gewicht × Sekunden ins Volumen.
6. **Standard-Pause und Tausch „nur heute“ lösen keine Sicherung aus.**

### Datenschutz

7. **Der Token liegt unverschlüsselt in IndexedDB.** Alle Pages-Projekte desselben Kontos teilen sich die Herkunft `martinkellert-spec.github.io` und könnten ihn lesen. Er sollte deshalb nur Zugriff auf `workout-data` haben. Nach der Anleitung läuft er nach 365 Tagen ab.

### Aufräumen und Doku

8. **Toter Code:** `viewTrainLegacy()` mit zugehörigen Aktionen. Abschluss-Screen `#/done` und separates Cool-down `#/cooldown` sind über die Oberfläche nicht mehr erreichbar. Vor dem Löschen Punkt 2 klären.
9. **`README.md` ist unvollständig:** In der Beschreibung des Plan-Formats fehlen Tests, Cool-downs, Tempo und weitere Felder.
