# HighRise – Übergabe und Arbeitsregeln

Sim-Tower-Nachbau im Browser (reines JavaScript, ES-Module, kein Framework). Sprache der UI, Texte und Kommentare: Deutsch.

## Befehle
- `npm test` – Logiktests (`node --test` über `test/simulation.test.js`, `traffic.test.js`, `settings.test.js`, kein Browser nötig). Müssen vor jeder Änderung grün sein.
- `npm start` – Entwicklungsserver auf <http://localhost:3000> (`PORT`, `HOST`, `BASE_PATH` als Umgebungsvariablen).
- `npm run build` – statische Dateien nach `dist/`.
- `npm run test:browser` / `npm run verify` – Playwright (braucht `npx playwright install chromium`).
- `npm run early -- --hours 960 --seed 1 --mult 1` – Bot-Spieler für die Frühphase (`scripts/early-game.js`): zeigt, in welcher Spielstunde welches Stadtziel fällt. Werkzeug für das Balancing der Wirtschaft.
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

## Frühphase (Balance)
Die Basismieten wurden um 50 % angehoben (Büro 36, Wohnung 28, Laden 26, Café 45, Restaurant 69, Hotel 45, Kino 90, Nebenkosten verkaufter Wohnungen 12 €/h), Baukosten und Unterhalt blieben gleich, die Verhältnisse der Raumarten untereinander ebenfalls. Gemessen mit `npm run early` (Seed 1): Stadtziel 2 fällt statt in Stunde 201 in Stunde 132, Ziel 3 und 4 statt in 474 in 306 (bei normalem Tempo ca. 9 beziehungsweise 21 Minuten Echtzeit, bei dreifachem Tempo ein Drittel). Der Debug-Faktor (Einstellungen) vervielfacht zusätzlich.

## Einstellungen und Debug
`game/settings.js` (reine Logik) beschreibt alle Einstellungen in `SETTINGS_SECTIONS` (Abschnitt → Felder mit Typ `range` oder `toggle`, Grenzen, Standardwert), prüft beim Laden (`loadSettings`) und liest mit `getSetting(settings, 'abschnitt.schluessel')`. `game/settings-ui.js` baut die Einstellungsseite (`<dialog id="settings">`) automatisch aus dieser Liste: Neue Abschnitte (z. B. Ton, Anzeige, Barrierefreiheit) oder Felder brauchen nur einen Eintrag in `SETTINGS_SECTIONS`. Ab zwei Abschnitten erscheint eine Tab-Leiste. Gespeichert wird unter `highrise.settings.v1`, getrennt vom Spielstand (Zurücksetzen des Spielstands lässt Einstellungen unberührt). Erreichbar über den Regler-Knopf in der Kopfzeile, auf schmalen Bildschirmen (≤ 720 px) über die Spielhilfe.

Abschnitt **Debug**: `incomeMultiplier` (0,5 bis 10, Schritt 0,5, Standard 1) wird als `advanceHour(state, live, { incomeMultiplier })` übergeben und vervielfacht positive Stundennettos, Stadtziel-Prämien und Wohnungsverkäufe, nie Ausgaben oder Verluste. Die Anzeige in der Kopfzeile rechnet mit und nennt den Faktor („Debug ×2,5“). Der Faktor liegt nicht im Spielstand, sondern nur in den Einstellungen.

## Sicherheit und Einbrüche
`security` (Sicherheitszentrale, 2 Felder, 5.000 €, 8 €/h Unterhalt, 2 Mitarbeitende, frei mit dem Hotel) deckt `SECURITY_FLOORS` (6) Etagen ab (`securityCoverage`). `burglary(state, day)` in `simulation.js`: an etwa jedem zehnten Tag ab Tag 4 (eigener Hash, unabhängig von `dayEvent`, damit die Tagesereignisse unverändert bleiben) bricht jemand nachts in Büros, Läden, Lokale, Hotels oder Kinos ein: 400 € je betroffenem Raum, höchstens 8.000 €, mal (1 − Abdeckung). Mit voller Abdeckung steht in der Chronik, dass der Sicherheitsdienst die Täter gestellt hat. `advanceHour` bucht den Verlust zu Tagesbeginn. `state.dayEvents = false` schaltet auch Einbrüche ab. Im Verkehr macht der Sicherheitsdienst drei Streifengänge pro Tag zu zufälligen Räumen des Turms (15–30 Minuten). Offen (UI): Abdeckung und Einbruchsmeldung nur in der Chronik.

## Eigentumswohnungen (Condo)
`condo` (3 Felder, 6.000 €, 5 Bewohner, frei nach dem ersten Stadtziel) bringt keine Miete, sondern wird einmalig verkauft: 30 Spielstunden nach dem Bau (`room.since`), solange Zufriedenheit ≥ 72 und Zuverlässigkeit ≥ 0,9. Der Preis (`condoPrice`) startet bei 20.000 € und sinkt mit jedem Verkauf um 1.500 € (`state.condoSales`, Untergrenze 4.000 € unter den Baukosten), damit sich der Bau nicht beliebig wiederholen lässt (maximal ca. 70.000 € Gewinn insgesamt). Verkaufte Wohnungen (`room.soldAt`) zahlen 8 €/h Nebenkosten, geben beim Abriss kein Geld zurück und bleiben beim Rückgängigmachen verkauft. Die Bewohner verhalten sich im Verkehr wie Wohnungsmieter. Der Verkauf steht in der Chronik. Offen (UI): Verkaufsstatus und Preis in den Raumdetails.

## Hausmeister (Housekeeping)
`housekeeping` (Hausmeister, 2 Felder, 4.000 €, 6 €/h Unterhalt über `upkeep`, 2 Mitarbeitende) wird zusammen mit dem Hotel frei. Ein Raum betreut `HOTELS_PER_HOUSEKEEPING` (4) Hotels; `serviceCoverage(state)` liefert die Abdeckung 0–1, die Hotelmiete liegt bei `HOTEL_MIN_SERVICE` (60 %) plus 40 % mal Abdeckung. Wer ohne Hausmeister ein Hotel baut, bekommt einen Hinweis in der Chronik. Bestehende Hoteltürme verlieren bis zum Bau eines Hausmeisters 40 % der Hotelmiete. Im Verkehr machen die Mitarbeitenden vier Kontrollgänge pro Tag zu zufälligen Hotels (30–45 Minuten, 9:30–16:30), das ergibt Verkehr zwischen den Hotelgeschossen. Hotels stehen dafür als Ziele ohne Gewicht in `t.venues`; Besuche und Auslastung zählen nur Räume mit `visitors`. Offen (UI): Der Hinweis „Hotels brauchen Hausmeister“ steht nur in der Chronik, nicht im Hotel-Detail.

## Kino
`cinema` (Kino, 4 Felder, 14.000 €, Basismiete 60 €/h, 4 Mitarbeitende, 60 Besucherplätze) wird mit dem vierten Stadtziel frei (`available: 5`) und zählt zu den `AMENITIES`. Es ist kein Zufallsziel (`VENUE_WEIGHTS.cinema = 0`), sondern hat feste Vorstellungen (`SHOWS` in `traffic.js`: werktags 18:30 und 21:00, am Wochenende zusätzlich 13:00 und 16:00). Büros, Wohnungen und Hotels gehen mit `CINEMA_CHANCE` (0,18 / 0,25 / 0,3) hin, kommen in den 15 Minuten vor Beginn und bleiben 2 Stunden. Das erzeugt Besucherwellen am Aufzug. Büros besuchen nur die letzte Vorstellung und gehen danach nach Hause. Die Miete folgt den gemessenen Besuchen wie bei den anderen Lokalen. Beispiel: 231 Personen erzeugen ca. 50 Besuche pro Tag (Auslastung ca. 0,83). Offen (UI): eigene Kino-Figuren und eine Anzeige der nächsten Vorstellung.

## Tagesereignisse
`dayEvent(state, day)` in `simulation.js`: ab Tag 3 bringt etwa jeder dritte Tag eine Besonderheit (`DAY_EVENTS`: Messe, Straßenfest, Konjunkturflaute, Wohnungsmangel), die die Miete einzelner Raumarten um Faktoren ändert. Die Auswahl hängt nur von der Tagesnummer ab (Hash, kein Zufallszustand im Spielstand) und gilt nur, wenn der Turm eine betroffene Raumart hat. `hourlyNet` rechnet mit dem Faktor, `advanceHour` meldet das Ereignis zu Tagesbeginn in der Chronik. Über ein Jahr liegt der Durchschnitt etwa 2 % über dem ereignislosen Netto. `state.dayEvents = false` schaltet sie ab (Tests mit exakten Einnahmen). Offen (UI): Das heutige Ereignis steht nur in der Chronik, nicht dauerhaft in der Kopfzeile; dafür gibt es `dayEvent(state)`.

## Konventionen
- Neue Logik gehört in `simulation.js` oder `traffic.js` und bekommt einen Test. Keine DOM-Zugriffe dort.
- Zufall nur über `random(t)` in `traffic.js`, damit Tests mit festem Seed reproduzierbar bleiben.
- Änderungen am Spielstandformat: `version` erhöhen oder in `loadGame` abwärtskompatibel validieren, ungültige Daten fallen auf `newGame()` zurück.
- Nach Änderungen: `npm test`, `npm run build`, bei UI-Änderungen zusätzlich `npm run test:browser` und einmal im Browser ansehen.

## Penthouse

- `penthouse` (28000 €, 3 breit, 150 €/h, 3 Bewohner) ist das Luxus-Geldsenken-Gebäude: Belohnung von Stadtziel 4 (zusammen mit dem Kino), nur ab Etage 10 baubar (`minFloor`, Meldung in `roomProblem`).
- Miete skaliert mit `penthouseFactor(satisfaction)`: 0,2 bei ≤ 65 % … 1,0 ab 85 % Zufriedenheit (`PENTHOUSE_FULL_SATISFACTION`).
- Verkehr: Bewohnerart `penthouse` (Werktags 9–11 Uhr außer Haus, 16–19 Uhr zu Hause, 60 % Essen im Haus, Kino-Chance 0,4).
- Sprite `room-penthouse.png` ist vorerst eine Kopie des Kino-Bildes (Codex: eigenes zeichnen) – in `game/graphics/linie-farbe/pack.js` eintragen.

## Sterne-Wertung

- `starRating(state)` (0–5) aus `STAR_LEVELS` (Etagen, Belegung, Zufriedenheit); jeder Stern gibt +4 % auf positive Stundenerträge (`starBonus`, angewandt in `advanceHour`).
- `state.stars` merkt den höchsten erreichten Wert (nur für das Ereignis „Dein Turm hat jetzt N Sterne“); optionales Feld, wird in `loadGame` normalisiert.
- HUD: Kennzahl „Sterne“ (`#stars`) in `index.html`/`app.js`. Codex darf das Styling anpassen.

## VIP-Besuch

- `vipVisit(state, day)` (zustandslos wie `burglary`): ~8 % der Tage ab Tag 5, nur mit ≥ 2 Sternen und Hotel/Penthouse. Zufriedenheit ≥ 75 % → Bonus (500 €/Hotel, 1200 €/Penthouse, max 12000 €, mit Debug-Faktor), sonst schlechte Presse (−3 Zufriedenheit). Meldung im Ereignisverlauf (kein UI-Element). Abschaltbar über `state.dayEvents`.

## Feuer

- `fire(state, day)` (zustandslos): ~6 % der Tage ab Tag 6 und ab 4 Etagen; Schaden `min(12000, Räume × 350)`, gemindert um `securityCoverage` (die Sicherheitszentrale dient auch als Brandwache, volle Abdeckung = sofort gelöscht). Bei Schaden −2 Zufriedenheit. Nur Meldung im Verlauf; abschaltbar über `state.dayEvents`.

## Spielstart

- `newGame()` liefert nur Erdgeschoss (mit Lobby neben dem Aufzugsschacht) und 40000 € Startkapital; Etagen und Räume baut der Spieler selbst (Bot `npm run early`: erstes Ziel ca. Stunde 110).
- Tests nutzen einen eingerichteten Beispielturm (`newGame` in den Testdateien baut auf `emptyGame` auf). Playwright seedet ihn per `beforeEach`; eigene Spielstände setzen `sessionStorage['eigener-stand']`, damit nur der erste Seitenaufruf überschreibt.

## Tagesereignisse (7)

- Zusätzlich zu Messe/Straßenfest/Flaute/Wohnungsmangel: Regentag (Kino/Cafés/Restaurants hoch, Läden −15 %), Start-up-Boom (Büros +30 %), Hochzeitssaison (Hotel/Restaurant/Penthouse +30 %). Reine Daten in `DAY_EVENTS`, UI zeigt sie generisch.

## Dispo

- Negative Kasse kostet täglich um Mitternacht 3 % Zinsen auf die Schulden (`overdraftInterest`), Meldung im Verlauf. Gegenmaßnahme für den Spieler: Einnahmen steigern bzw. Räume abreißen.

## Nachtclub

- `club` (11000 €, 3 breit, 75 €/h, 3 Personal, 40 Besucher/Tag als Referenz, ab Stadtziel 3, auch im Untergeschoss). Gäste (Büro 10 %, Wohnung/Eigentum 20 %, Hotel 25 %, Penthouse 30 %) kommen 20:30–22:00 für 1,5–2 h; Personal 19:30–23:50. Einnahmen wie bei Läden über Besuche (`visitors`). Sprite `room-club.png` ist vorerst eine Kopie des Kinobilds, Icon `club` neu.

## Lärm

- Ein Nachtclub senkt die Miete von Wohnungen, Eigentumswohnungen, Hotels und Penthäusern auf seiner sowie den direkt angrenzenden Etagen um 15 % (`NOISE_RADIUS`, `NOISE_FACTOR`, `noisyFloors`; `roomEconomy` liefert `noisy` je Raum). Im Untergeschoss ist der Club für die Obergeschosse unschädlich – Standortentscheidung für den Spieler. UI-Hinweis in den Raumdetails (Codex) fehlt noch.

## Tiefgarage

- `parking` (8000 €, 4 breit, 30 €/h, 1 Personal, ab Stadtziel 2, `basementOnly`): nur in Untergeschossen. Jede (max. 3 zählen) steigert Büro-, Hotel- und Penthausmieten um 4 % (`parkingFactor` in `roomEconomy`). Sprite `room-parking.png` vorerst Platzhalter-Kopie. `loadGame` verwirft Tiefgaragen über der Erde.

## Tagesbilanz

- Um Mitternacht meldet das Spiel „Tagesbilanz: ±X € gegenüber gestern“ (Kassenänderung seit dem letzten Mitternachtsstand `state.dayStartCash`; `state.lastDayNet` hält den Wert für eine spätere Anzeige, z. B. im HUD). Beide Felder sind optional und werden in `loadGame` validiert.

## Bankkredit

- `takeLoan`/`repayLoan` (Button „Bankkredit“ im Ausbau-Panel): 25000 € sofort, zurückzuzahlen 27500 € (10 % Gebühr) in Tagesraten à 1500 € um Mitternacht, nur ein Kredit gleichzeitig, Sondertilgung jederzeit bei genügend Kasse. `state.loan` (optional, validiert).

## Werbekampagne

- `startAd` (Button „Werbekampagne“ im Ausbau-Panel): 4000 €, 48 Stunden lang +20 % Miete für Läden, Cafés, Restaurants, Kino, Hotel und Club (`AD_TYPES`, in `roomEconomy`). Nur eine Kampagne gleichzeitig, Ablaufmeldung im Verlauf. `state.adUntil` (optional, validiert).

## Mietpolitik

- `cycleRentPolicy` (Button „Mietpolitik“ im Ausbau-Panel, wechselt niedrig → normal → hoch): Miete ×0,85 / ×1 / ×1,2 in `roomEconomy`, Ziel-Zufriedenheit in `advanceHour` +8 / 0 / −15. `state.rentPolicy` (optional, validiert).

## Versicherung

- `toggleInsurance` (Button „Versicherung“ im Ausbau-Panel): Prämie 5 € + 0,70 € je Raum und Stunde (in `hourlyNet`), dafür trägt die Versicherung 60 % der Schäden aus Feuer und Einbruch (`insuredLoss`, angewendet in `advanceHour`). `state.insured` (optional, validiert).

## Steuer

- Alle 7 Tage (Mitternacht, `TAX_PERIOD_DAYS`) werden 8 % von `state.taxBase` fällig (`taxDue`, Meldung „Steuerbescheid“). `taxBase` sammelt Betriebsergebnis und Bauausgaben (beides in `statistics.js` `recordOperating`/`recordConstruction`), Verlustwochen zahlen nichts, kein Verlustvortrag. Optional validiert.

## Spielstand übertragen

- Im Hilfedialog: „Spielstand kopieren“ (Zwischenablage, sonst Prompt) und „Spielstand einfügen“ (`importGame`, nutzt die strenge Prüfung von `loadGame` mit Fallback `null`; ersetzt den Turm, ungültiger Text ändert nichts). `loadGame(raw, fallback)` nimmt dafür einen optionalen Fallback.

## Dekoration und offene Bereiche

- Boulevard (`buildBoulevard`, Button im Ausbau-Panel): drei Stufen (6000/10000/16000 €) vor dem Empfang, +6 % Miete je Stufe für Läden, Cafés, Restaurants, +1 Ziel-Zufriedenheit je Stufe. Dargestellt über `.lobby.boulevard-N` (CSS, Bäume). `state.boulevard` 1…3, optional.
- Dachterrasse (`buildTerrace`): einmalig, ab 6 Etagen, 14000 €, +50 €/h Eintritt (−10 € Unterhalt), +2 Ziel-Zufriedenheit; Darstellung über Klasse `.floor.terrace` auf der obersten Etage. `state.terrace` optional.
- Beides sind Zustandswerte, keine Räume (das Erdgeschoss bleibt der Empfang). Geplant: Treppen, ungewöhnliche Seitenansichten, weitere Dekoration.

## Komfort-Treppenhaus

- `buildStairwell` (Button „Treppenhaus“ im Ausbau-Panel, einmalig, ab 4 Etagen, 12000 €): `state.stairwell` setzt per `stairConfig` (traffic.js) `stairsMax` 5, `stairsStress` 18, `stairTicks` 2. Wirkt bei `createTraffic`, `restoreTraffic` und per `applyStairs` nach dem Bau. Optional validiert. Offen (UI): sichtbare Treppen in der Turmansicht.

## Aussparungen und Verkehrswege

- `toggleVoid`/`voidProblem` (Werkzeug „Aussparung“ im Bereich „Grundriss erweitern“, 300 € je Wechsel): einzelne Rasterfelder einer Etage bleiben als Loch in der Fassade frei (`state.voids`: `{ Etage: [Spalten] }`, validiert in `loadGame`). Darauf lässt sich nichts bauen, der Schacht bleibt erhalten, und jeder Raum braucht einen durchgehenden Weg zum Schacht (`walkDistance`, `spanDistance`; `placementProblem`, `shaftProblem` und `voidProblem` prüfen das). Je 6 Aussparungen +1 Ziel-Zufriedenheit (max. +3, in `decorationMood`).
- Analyse: Heatmap-Ansicht „Wege“ (`heatmaps.js`, Gehweg in Feldern je Raum) und `pathAnalysis(state)` (je Etage Räume, weiteste Strecke, Aussparungen).
- Bewusste Grenze: Mit nur einem Schacht dürfen Aussparungen keinen Raum abschneiden, echte Löcher mitten im Turm brauchen einen weiteren Schacht oder Treppen als versetzte Verkehrswege (nächster Schritt: zweiter Schacht/Treppen als Etagenverbindung, Verkehrsmodell mit Umstiegen). Offen (UI): Raumdetails mit Gehweg, Grafik der Aussparung durch Codex.

## Zwischenaufzüge (mehrere Schächte)

- `state.shafts`: `[{ column, from, to }]` (höchstens `MAX_EXTRA_SHAFTS` = 3). Jeder Zwischenaufzug bedient die Etagen `from…to` (mindestens 3, ab Etage 1) in einer eigenen Spalte mit einer eigenen Kabine (`car.shaft` = 1, 2, …). Bau über das Werkzeug „Zwischenaufzug“ (zwei Klicks: unteres und oberes Ende in derselben Spalte), Abbau mit dem Abriss-Werkzeug (50 % Gutschrift, nicht möglich, wenn dadurch Räume abgeschnitten würden). Kosten `shaftCost` (8000 € + 1000 € je Etage), 4 €/h Unterhalt je Schacht (`SHAFT_UPKEEP`).
- Regeln (`extraShaftProblem`): Mindestabstand `SHAFT_MIN_GAP` (3 Spalten) zum Hauptschacht und zu jedem Schacht, der sich in der Höhe überschneidet (gestapelt in derselben Spalte ist erlaubt, z. B. 2–6 und 8–12). Über dem Schacht (Etage `to + 1`, `shaftCapFloor`) belegt das Aufzughäuschen ein Feld, sofern dort noch eine Etage liegt, sonst sitzt es auf dem Dach. Schacht und Häuschen blockieren Räume und Aussparungen (`isShaftCell`). Der Hauptschacht bleibt über alle Etagen (auch Untergeschosse); `moveShaft` hält den Mindestabstand ein.
- Wege: `walkDistance`/`pathAnalysis`/Heatmap „Wege“ und die Aussparungsprüfung nehmen den nächsten Schacht, der die Etage bedient (`shaftColumnsAt`). Dadurch sind Räume hinter einer Aussparung erlaubt, wenn ein Zwischenaufzug sie erschließt.
- Verkehr (`traffic.js`): Warteschlangen je Schacht (`wkey`: Hauptschacht `"Etage"`, Zwischenaufzüge `"k@Etage"`), `t.cols`/`t.ranges` (Spalten und Bereiche), Personen mit `ride` (aktuelle Fahrt `{ shaft, to }`) und `rest` (zweite Fahrt bei Umstieg). Routenwahl `planRoute`: Hauptschacht allein, Zwischenaufzug direkt (beide Etagen im Bereich) oder Umstieg über den Hauptschacht, jeweils mit Gehweg zwischen den Schachtspalten und einem Zuschlag je Wartendem; ohne Vorteil bleibt es beim Hauptschacht. Der Schnellaufzug (`via`) gilt weiter nur im Hauptschacht. Beim Abbau eines Schachts steigen Wartende und Fahrgäste aus und laufen weiter (`syncShaftCars`).
- Maximale Schachthöhe: `MAX_SHAFT_SPAN` (10 Etagen) gilt für jede Kabine. Der Hauptschacht reicht vom tiefsten Geschoss `MAX_SHAFT_SPAN` Etagen hoch (`mainShaftTop`, `floorServed`); darüber lassen sich Räume nur bauen, wenn ein Zwischenaufzug die Etage bedient (`placementProblem`), und ein Zwischenaufzug mit mehr Etagen wird abgelehnt (auch beim Laden). Die Routenwahl (`planRoute`, jetzt Dijkstra über „Schacht, Etage“, `t.mainRange`) kann beliebig viele Umstiege planen; `p.rest` ist daher eine Liste weiterer Fahrten (ältere Stände mit einem Objekt werden beim Laden umgewickelt). Übergangsregel: Etagen ohne bedienenden Schacht (ältere Türme) behalten den Hauptschacht in Geometrie und Verkehr (`shaftColumnsAt`, `planRoute` liefert dann `null`). Der Hauptschacht oberhalb seiner Reichweite wird blass gezeichnet (`.shaft.blind`).
- Offen: Teilschacht ab Sky-Lobby für den Hauptschacht in der Mitte, mehrere Kabinen je Zwischenaufzug, Grafik für Schacht/Häuschen (nur CSS), Statistik je Schacht.
