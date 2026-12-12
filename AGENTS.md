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
- Wochenrhythmus: Tag 1 ist ein Montag (`WEEKDAYS`, `weekdayOf`, `isWeekend` in `simulation.js`). Samstag und Sonntag: Büros bleiben leer (10 % Überstunden), Bewohner sind eher unterwegs oder gehen zum Brunch, Läden, Lokale und Hotels laufen wie gewohnt. Der Verkehr sinkt dann auf unter die Hälfte, Verwarnungen werden an Wochenenden weder vergeben noch geheilt (`endOfDay`). Dadurch dauert es bei Überlast bis zur Kündigung länger (ca. 5 Werktage). Die Wirtschaft (`advanceHour`, `venueDemand`) kennt keine Wochentage und rechnet mit dem Mittel.
- Wartung: Ab zwei Kabinen fällt mit 35 % Wahrscheinlichkeit pro Tag (`serviceChance`) eine Kabine für 3–5 Stunden zwischen 9 und 15 Uhr aus (`car.service = {from, until}`, Events `service` und `service-end`). Sie liefert Fahrgäste aus, nimmt keine neuen an und parkt; mit nur einer Kabine gibt es keine Wartung. Eine zweite oder dritte Kabine ist damit auch Ausfallsicherheit. In 12-Etagen-Türmen mit 2 Kabinen steigt der Spitzenstress an Ausfalltagen auf bis zu 75, Absprünge gab es in 10 Testtagen keine.
- Treppe: Wer in einer Warteschlange steht, bereits Stress ≥ `stairsStress` (30) hat und höchstens `stairsMax` (3) Etagen weit will (kein Umstieg über Sky-Lobby), läuft über die Treppe (`takeStairs`, `stairTicks` je Etage) statt weiter zu warten oder aufzugeben (`day.stairs` zählt, `stairsMax: 0` schaltet ab). Im Test mit 12 Etagen und 1 Kabine sinken die Absprünge von 205 auf 54, bei ruhigen Türmen ändert sich kaum etwas. Offen (UI): Die Figur läuft während der Treppe auf der Startetage zum Ziel-Feld und springt dann auf die Zieletage.
- `app.js` verarbeitet `traffic.events` (`warning`, `moveout`) in `handleTrafficEvents`.

Richtwerte (Seed 1, 3 Räume je Etage): 8 Etagen mit 1 Kabine laufen ruhig, 12 Etagen brauchen 2 Kabinen, 16 Etagen sind mit 3 Kabinen grenzwertig.

## Prüfstand, bekannte Lücken und nächste Schritte
1. **Browserprüfung:** Auf Rechnern ohne Playwright-Chromium läuft `npm run test:browser` mit dem installierten Chrome, wenn `HIGHRISE_CHROMIUM` auf die `chrome.exe` zeigt (zuletzt 5 von 5 grün). Playwright baut `dist/` vor dem Start selbst neu (die Tests laufen gegen `dist/`). Playwright prüft die Kabinenkapazität, die Auswahl einer Etage, Abriss mit Wiederherstellung und den Bau per Touch bei 320 Pixeln.
2. **Spielstand:** Kabinen, Personen, Warteschlangen, Stress und Zufallszustand werden zusammen mit dem Turm gespeichert. Fehlen die Verkehrsdaten oder passen sie nicht zum Turm, startet der Verkehr zur gespeicherten Spielstunde neu.
3. **Altes Stundenmodell** (`liftCapacity`, `else`-Zweig in `advanceHour`) ist nur noch für Tests da. Entweder entfernen und die Tests auf `live` umstellen oder bewusst behalten.
4. **Nachlauf:** Ein ausgeblendeter Spiel-Tab hält die Simulation an. Bei der Rückkehr rechnet sie in der bisherigen Geschwindigkeit bis zu drei Spielstunden nach. Die Spielpause bleibt dabei wirksam.
5. **Schnellaufzug / Sky-Lobbys** (umgesetzt): `upgradeExpress` (ab 8 Etagen; 1. Kabine 15.000 €, 2. Kabine 24.000 € laut `EXPRESS_COSTS`, je 6 €/h Unterhalt, `state.express` 0–2). Die Express-Wagen (`car.express`, `step` bis 4) hält nur an Sky-Lobbys (`isExpressStop`, jede 4. Etage). Nur Fahrten von/zur Lobby nutzen ihn: `routeVia` setzt `person.via`, die Person steigt dort in einen Lokalwagen um (`target(p)`, `canBoard`). Wartung betrifft nur Lokalwagen (mind. 2). Eine zweite Kabine bringt im Test etwas weniger Wartezeit (16 Etagen, 2 lokal: 2,6 → 2,3 min), eine dritte lokale Kabine mehr. Offen: zweiter Schacht, Treppen, Express-Fahrten zwischen Sky-Lobbys (nur Lobby-Verkehr), (Express-Button hat einen Playwright-Test.)
6. **Raumtypen:** Restaurant (frei nach Ziel 2) und Hotel (frei nach Ziel 3) sind umgesetzt, dazu ein viertes Stadtziel (16 Etagen) und als Endziel „Der Gipfel“ (16 Etagen, 340 Personen, 88 % Zufriedenheit, 100.000 € Prämie). Das Endziel verlangt einen dichten Turm (ca. 23 Personen je Etage); das ist nur mit drei Kabinen plus Schnellaufzug ruhig zu betreiben (Simulation: 375 Personen, 3 lokal + 2 Express 0 Absprünge, ohne Express 49). Alte Stände mit vier erreichten Zielen haben danach ein offenes Ziel. Hotelgäste reisen 7–10:30 ab und 14–18 Uhr an, Restaurants ziehen Mittags- und Abendgäste an (Gewichtung `VENUE_WEIGHTS` in `traffic.js`). Läden und Cafés haben nur Personal, Besucher kommen über `VENUE_WEIGHTS` (Gewichtung 3/2/1).
7. **Balancing der Wirtschaft:** Das Hotel kostet 10.800 € bei 30 € Basismiete je Spielstunde. Der 12-Etagen-Vergleich in `test/simulation.test.js` rechnet Bau und Aufzugsausbau in die Investition ein. Er schätzt die Amortisation aus sechs Tagen Nettoertrag nach einem Tag Anlauf, ohne Stadtprämien. Für die Seeds 1 und 9 wird jeweils die schnellste Variante mit einer bis drei Kabinen verglichen. Gastronomie (Laden, Café, Restaurant) hing vorher nicht von Kundschaft ab: Ein reiner Café-Turm brachte 1.650 €/h (Büroturm 792 €/h). Jetzt gewichtet `venueDemand` in `simulation.js` die Miete dieser Räume mit dem Anteil ihrer Besucherplätze (`visitors`: Laden 12, Café 16, Restaurant 24), den Büros, Wohnungen und Hotels über `VISIT_RATE` füllen. Ohne Kundschaft keine Gastro-Miete; ein Büro-Café-Block liegt je Feld etwa 15 % über einem reinen Büroturm, ein Büro-Restaurant-Block (2 Büros je Restaurant) gleichauf, Läden sind mit Nachfrage eher Lückenfüller. Die Auslastung steht im Panel „Aufzugsverkehr“. Der Verkehr zählt jetzt echte Besuche je Lokal (`day.visits`, Schlüssel `Etage:x`, `venueVisits`; „Besuche heute · gestern“ in den Raumdetails). Eigenes Personal zählt nicht. Die Miete der Lokale folgt den gemessenen Besuchen: `traffic.visitAvg` (gleitender Wochenmittelwert je Lokal, am Tagesende fortgeschrieben) geteilt durch `visitors` ergibt `liveStats().venueFill`, `hourlyNet(state, reliability, venueFill)` rechnet damit. Beliebte Lokale (Gewicht in `VENUE_WEIGHTS`) füllen sich, unbeliebte bleiben leer; Überlauf geht verloren (gemessen ca. 3–7 % unter der Erwartung). Ohne Messwert (erster Tag, neues Lokal) gilt weiter `venueDemand`. Offen: Die Raumdetails zeigen die Miete nach Erwartung, nicht nach Messung (UI).
8. **Mobile Ansicht:** Das Layout wurde bei 320 und 390 Pixeln geprüft. Die animierten Figuren sind klein. Im Aufzugsverkehr stehen pro Etage die Wartenden, ihre Ziele und die längste aktuelle Wartezeit.
9. **Barrierefreiheit:** Die Personen-Ebene ist `aria-hidden`. Die Verkehrskennzahlen stehen im Panel „Aufzugsverkehr“. Bei reduzierter Bewegung springen die Figuren und Kabinen zwischen ihrer Position pro Tick.

## Kino
`cinema` (Kino, 4 Felder, 14.000 €, Basismiete 60 €/h, 4 Mitarbeitende, 60 Besucherplätze) wird mit dem vierten Stadtziel frei (`available: 5`) und zählt zu den `AMENITIES`. Es ist kein Zufallsziel (`VENUE_WEIGHTS.cinema = 0`), sondern hat feste Vorstellungen (`SHOWS` in `traffic.js`: werktags 18:30 und 21:00, am Wochenende zusätzlich 13:00 und 16:00). Büros, Wohnungen und Hotels gehen mit `CINEMA_CHANCE` (0,18 / 0,25 / 0,3) hin, kommen in den 15 Minuten vor Beginn und bleiben 2 Stunden. Das erzeugt Besucherwellen am Aufzug. Büros besuchen nur die letzte Vorstellung und gehen danach nach Hause. Die Miete folgt den gemessenen Besuchen wie bei den anderen Lokalen. Beispiel: 231 Personen erzeugen ca. 50 Besuche pro Tag (Auslastung ca. 0,83). Offen (UI): eigene Kino-Figuren und eine Anzeige der nächsten Vorstellung.

## Tagesereignisse
`dayEvent(state, day)` in `simulation.js`: ab Tag 3 bringt etwa jeder dritte Tag eine Besonderheit (`DAY_EVENTS`: Messe, Straßenfest, Konjunkturflaute, Wohnungsmangel), die die Miete einzelner Raumarten um Faktoren ändert. Die Auswahl hängt nur von der Tagesnummer ab (Hash, kein Zufallszustand im Spielstand) und gilt nur, wenn der Turm eine betroffene Raumart hat. `hourlyNet` rechnet mit dem Faktor, `advanceHour` meldet das Ereignis zu Tagesbeginn in der Chronik. Über ein Jahr liegt der Durchschnitt etwa 2 % über dem ereignislosen Netto. `state.dayEvents = false` schaltet sie ab (Tests mit exakten Einnahmen). Offen (UI): Das heutige Ereignis steht nur in der Chronik, nicht dauerhaft in der Kopfzeile; dafür gibt es `dayEvent(state)`.

## Konventionen
- Neue Logik gehört in `simulation.js` oder `traffic.js` und bekommt einen Test. Keine DOM-Zugriffe dort.
- Zufall nur über `random(t)` in `traffic.js`, damit Tests mit festem Seed reproduzierbar bleiben.
- Änderungen am Spielstandformat: `version` erhöhen oder in `loadGame` abwärtskompatibel validieren, ungültige Daten fallen auf `newGame()` zurück.
- Nach Änderungen: `npm test`, `npm run build`, bei UI-Änderungen zusätzlich `npm run test:browser` und einmal im Browser ansehen.
