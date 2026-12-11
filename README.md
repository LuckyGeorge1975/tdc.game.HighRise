# HighRise

Eine eigenständige Hochhaus-Simulation für den Browser. Baue Büros, Wohnungen und Läden, verdiene Miete und passe die Aufzugskapazität an die Nachfrage an. Erreichte Stadtziele bringen Bauprämien. Das erste Ziel schaltet Cafés frei.

## Spielen

Mit Node.js ab Version 22 im Projektordner `npm start` ausführen und [http://localhost:3000](http://localhost:3000) öffnen. Der Entwicklungsserver braucht keine npm-Abhängigkeiten. Das Spiel speichert seinen Fortschritt im Browser.

`npm run build` erzeugt die statischen Dateien in `dist/`. Sie können unter einem beliebigen URL-Unterpfad ausgeliefert werden. Am Ziel reicht ein statischer Webserver. Node.js dient der lokalen Entwicklung, dem Build und den Prüfungen.

## Prüfen und veröffentlichen

Bei Änderungen an der Simulation reicht für eine schnelle Prüfung `npm test`. Browser-Tests prüfen die Bedienung und den statischen Build unter dem GitHub-Pages-Unterpfad.

```sh
npm ci
npx playwright install chromium
npm run verify
```

Für ein GitHub-Pages-Release in den Repository-Einstellungen unter **Settings → Pages → Source** einmalig **GitHub Actions** wählen. Dann unter **Actions → GitHub Pages → Run workflow** den Standardbranch wählen. Der manuelle Workflow führt die Logiktests, den statischen Build und die Browser-Tests aus. Er veröffentlicht den geprüften Build erst, wenn alle Prüfungen erfolgreich waren.
