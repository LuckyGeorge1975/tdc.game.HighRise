# HighRise

Eine eigenständige Hochhaus-Simulation für den Browser. Baue Büros, Wohnungen und Läden, verdiene Miete und passe die Aufzugskapazität an die Nachfrage an. Erreichte Stadtziele bringen Bauprämien. Das erste Ziel schaltet Cafés frei.

## Spielen

Mit Node.js ab Version 22 im Projektordner `npm start` ausführen und [http://localhost:3000](http://localhost:3000) öffnen. Der Entwicklungsserver braucht keine npm-Abhängigkeiten. Das Spiel speichert seinen Fortschritt im Browser.

`npm run build` erzeugt die statischen Dateien in `dist/`. Sie können unter einem beliebigen URL-Unterpfad ausgeliefert werden. Am Ziel reicht ein statischer Webserver. Node.js dient der lokalen Entwicklung, dem Build und den Prüfungen.

## Grundriss und Analyse

Unter **Turmausbau → Grundriss erweitern** kann der Turm nach links und rechts wachsen. Bis zu drei Untergeschosse bieten Platz für Handel, Gastronomie, Kino und Service. Standardkabinen fahren ins Untergeschoss. Zum Versetzen des gemeinsamen Aufzugsschachts muss die Zielspalte durchgehend frei sein.

In der Turmansicht wechselt das Menü **Ansicht** zwischen Normal, Ertrag, Besuchen und Anwesenheit. Die Ertragsansicht zeigt den laufenden Beitrag je Raum nach direktem Unterhalt. Besuche zeigt Ankünfte ohne eigenes Personal für heute oder gestern. Anwesenheit zeigt Personen vor Ort in Büros, Wohnungen, Hotels und Penthäusern. Raumdetails erklären die Zahlen und kennzeichnen fehlende Messdaten. Zum Bauen und Abreißen geht es zurück zur Normalansicht.

## Grafiksets

„Linie & Farbe“ ist das Standardset. Seine Grafiken und die Figuren liegen in `game/graphics/linie-farbe/`. Das Spiel und die Figurengalerie verwenden dieselbe Auswahl.

Für ein weiteres Set einen Ordner unter `game/graphics/` anlegen, dessen `pack.js` in `game/graphics.js` registrieren und das Spiel mit `?grafik=<set-id>` öffnen. Die Auswahl wird auf dem Weg zur Figurengalerie und zurück mitgegeben. Der Spielstand ist unabhängig vom Grafikset.

- `rooms` ordnet Raum-IDs den Bilddateien zu. Räume ohne Eintrag zeigen `placeholder`. Fehlt auch dieses Bild im Manifest, greift der Platzhalter des Standardsets.
- `tower` enthält Empfang, Sky-Lobby, Schacht, Standardkabine, Schnellkabine, Dachaufbau und Skyline. Einzelne fehlende Einträge sowie ausgelassene Farben kommen aus dem Standardset.
- `residents` beschreibt die Bilddatei, Zellgröße und Figurenprofile in Zeilenreihenfolge. Pro Zeile folgen sechs gleich große Zellen mit Stehen, vier Gehposen und Warten. Alternativ übernimmt das Set den Figurenatlas des Standardsets. Über `icons` lassen sich bei Bedarf die Pfade einzelner Bedien- und Raumsymbole ersetzen.

## Prüfen und veröffentlichen

Bei Änderungen an der Simulation reicht für eine schnelle Prüfung `npm test`. Browser-Tests prüfen die Bedienung und den statischen Build unter dem GitHub-Pages-Unterpfad.

```sh
npm ci
npx playwright install chromium
npm run verify
```

Für ein GitHub-Pages-Release in den Repository-Einstellungen unter **Settings → Pages → Source** einmalig **GitHub Actions** wählen. Dann unter **Actions → GitHub Pages → Run workflow** den Standardbranch wählen. Der manuelle Workflow führt die Logiktests, den statischen Build und die Browser-Tests aus. Er veröffentlicht den geprüften Build erst, wenn alle Prüfungen erfolgreich waren.
