# HighRise – Übergabe und Arbeitsregeln

Sim-Tower-Nachbau im Browser (reines JavaScript, ES-Module, kein Framework). Sprache der UI, Texte und Kommentare: Deutsch.

## Befehle
- `npm test` – Logiktests (`node --test`, kein Browser nötig). Müssen vor jeder Änderung grün sein.
- `npm start` – Entwicklungsserver auf <http://localhost:3000> (`PORT`, `HOST`, `BASE_PATH` als Umgebungsvariablen).
- `npm run build` – statische Dateien nach `dist/`.
- `npm run test:browser` / `npm run verify` – Playwright (braucht `npx playwright install chromium`).
- `npm run traffic -- --floors 12 --cars 2 --days 3 [--capacity 8 --seed 1 --rooms office,office,flat]` – Verkehr ohne UI simulieren, Kennzahlen je Tag. Das ist das Werkzeug zum Balancing.

## Aufbau
| Datei | Aufgabe |
|---|---|
| `game/simulation.js` | Raster, Bau/Abriss, Wirtschaft pro Spielstunde (`advanceHour`), Stadtziele, Laden/Validieren von Spielständen |
| `game/traffic.js` | Personen- und Aufzugssimulation in Ticks (1 Tick = 10 Spielsekunden, 360 Ticks = 1 Stunde). Reine Logik, JSON-serialisierbar, Seeded-PRNG im Zustand |
| `game/app.js` | UI, eine Animationsschleife für alles (Ticks → `traffic.tick`, jede volle Stunde → `advanceHour`) |
| `scripts/traffic-sim.js` | kopfloses Balancing |
| `test/*.test.js` | Logiktests; `test/highrise.spec.js` = Playwright |

Zusammenspiel: `traffic.js` liest nur `state.floors` und liefert über `liveStats()` Wartende, mittleren Spitzenstress und Zuverlässigkeit. `advanceHour(state, live)` verwendet das für Zufriedenheit und Mieteinnahmen. Ohne `live` läuft das alte abstrakte Stundenmodell (nur noch für die Tests der Simulation).

## Regeln des Verkehrsmodells (Phase 2, umgesetzt)
- Jeder Raum erzeugt `ROOM_TYPES[type].people` Personen mit Tagesplan (Büro, Wohnung, Laden/Café). Pläne werden um Mitternacht mit Zufallsversatz neu erzeugt.
- Eine Warteschlange je Etage, Kabinen im selben Schacht (`state.lift` = Anzahl Kabinen, je 8 Plätze). Ruf wird der nächsten Kabine mit Platz zugeordnet (`assignCalls`), Fahrt nach SCAN-Prinzip.
- Stress: wächst beim Warten und in voller Kabine, sinkt in Ruhe. Wer in der Lobby ab 70 wartet, geht wieder („Absprung“, kostet Zuverlässigkeit).
- Tagesabschluss (`endOfDay`): mittlerer Spitzenstress eines Raums ≥ 75 = Verwarnung. Drei in Folge: Mieter ziehen aus (`evictRoom`). Ruhige Tage heilen eine Verwarnung. Verwarnungen stehen in `state.strikes` und werden gespeichert.
- `app.js` verarbeitet `traffic.events` (`warning`, `moveout`) in `handleTrafficEvents`.

Richtwerte (Seed 1, 3 Räume je Etage): 8 Etagen mit 1 Kabine laufen ruhig, 12 Etagen brauchen 2 Kabinen, 16 Etagen sind mit 3 Kabinen grenzwertig.

## Prüfstand, bekannte Lücken und nächste Schritte
1. **Browserprüfung:** Auf Rechnern ohne Playwright-Chromium läuft `npm run test:browser` mit dem installierten Chrome, wenn `HIGHRISE_CHROMIUM` auf die `chrome.exe` zeigt (zuletzt 5 von 5 grün). Playwright prüft die Kabinenkapazität, die Auswahl einer Etage, Abriss mit Wiederherstellung und den Bau per Touch bei 320 Pixeln.
2. **Spielstand:** Kabinen, Personen, Warteschlangen, Stress und Zufallszustand werden zusammen mit dem Turm gespeichert. Fehlen die Verkehrsdaten oder passen sie nicht zum Turm, startet der Verkehr zur gespeicherten Spielstunde neu.
3. **Altes Stundenmodell** (`liftCapacity`, `else`-Zweig in `advanceHour`) ist nur noch für Tests da. Entweder entfernen und die Tests auf `live` umstellen oder bewusst behalten.
4. **Hintergrund-Tabs pausieren das Spiel** (requestAnimationFrame). Gewünscht wäre ein begrenzter Nachlauf beim Zurückkehren.
5. **Express-/Lokalzonen, zweiter Schacht, Treppen, Sky-Lobby** sind nicht umgesetzt. Der Schacht liegt fest auf Spalte `SHAFT`.
6. **Raumtypen:** Restaurant (frei nach Ziel 2) und Hotel (frei nach Ziel 3) sind umgesetzt, dazu ein viertes Stadtziel (16 Etagen). Hotelgäste reisen 7–10:30 ab und 14–18 Uhr an, Restaurants ziehen Mittags- und Abendgäste an (Gewichtung `VENUE_WEIGHTS` in `traffic.js`). Offen: Läden und Cafés haben nur Personal.
7. **Balancing der Wirtschaft:** Einzelräume amortisieren sich nach ca. 180–240 Spielstunden, der Aufzugsausbau kostet 9.000/18.000 €. Maßstab ist der ganze Turm, nicht der Einzelraum: Ein 12-Etagen-Turm nur aus Hotels brachte mit der ersten Fassung (38 €/h, 7.500 €) 1.254 €/h mit einer Kabine und amortisierte sich nach 278 h. Ein Büroturm brauchte 2–3 Kabinen bei 792 €/h und 301–339 h. Das Hotel hat jetzt 30 €/h und 6.500 € (Turm ca. 990 €/h, etwa 315 h) und liegt damit knapp über dem Büro. Der Test „Wirtschaftsrichtwerte“ hält das Verhältnis fest. Offen: Café und Restaurant bringen je Feld das Doppelte eines Büros bei geringer Aufzuglast und sollten ähnlich geprüft werden.
8. **Mobile Ansicht:** Das Layout wurde bei 320 und 390 Pixeln geprüft. Die animierten Figuren sind klein. Im Aufzugsverkehr stehen pro Etage die Wartenden, ihre Ziele und die längste aktuelle Wartezeit.
9. **Barrierefreiheit:** Die Personen-Ebene ist `aria-hidden`. Die Verkehrskennzahlen stehen im Panel „Aufzugsverkehr“. Bei reduzierter Bewegung springen die Figuren und Kabinen zwischen ihrer Position pro Tick.

## Konventionen
- Neue Logik gehört in `simulation.js` oder `traffic.js` und bekommt einen Test. Keine DOM-Zugriffe dort.
- Zufall nur über `random(t)` in `traffic.js`, damit Tests mit festem Seed reproduzierbar bleiben.
- Änderungen am Spielstandformat: `version` erhöhen oder in `loadGame` abwärtskompatibel validieren, ungültige Daten fallen auf `newGame()` zurück.
- Nach Änderungen: `npm test`, `npm run build`, bei UI-Änderungen zusätzlich `npm run test:browser` und einmal im Browser ansehen.
