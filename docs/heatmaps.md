# Heatmaps für den Turm

Spieler sollen in der Turmansicht schnell sehen, welche Räume zum laufenden Ertrag beitragen und wo Kundschaft ankommt. Jede Heatmap beantwortet eine eigene Frage.

| Ansicht | Kennzahl | Vergleich |
| --- | --- | --- |
| Normal | Raumgrafiken und Bauwerkzeuge | Standardansicht |
| Ertrag | Laufender Raumbeitrag in €/h nach raumbezogenem Unterhalt | Rot für negative, neutral für null, grün für positive Werte. Raumdetails zeigen den Gesamtbetrag und €/Baufeld. |
| Besuche | Gemessene Ankünfte pro Lokal und Spieltag | Farbskala für Besuche relativ zum Tagesrichtwert. Raumdetails zeigen die absoluten Werte für heute und gestern sowie den Tagesrichtwert. |

Die Auswahl steht über der Turmansicht und gilt für den ganzen Turm. In einer Heatmap öffnet ein Tipp oder Enter die Raumdetails. „Normal“ führt zurück zum Bau. Farben lassen die Raumgrafik erkennen. Legende und Raumdetails liefern die Werte auch ohne Farbwahrnehmung. Ein neutrales Muster kennzeichnet fehlende Messwerte oder Räume, für die die Kennzahl nicht gilt. Gemessene null Besuche bekommen einen eigenen Farbwert.

## Reihenfolge

1. **Besuche umsetzen.** Bestehende Ankunftszähler für Läden, Cafés, Restaurants und Kinos verwenden. Die Vergleichsansicht startet mit dem letzten abgeschlossenen Spieltag, damit der Vergleich morgens aussagekräftig bleibt. Heute zeigt den Zwischenstand seit Mitternacht. Am ersten Tag und nach einem Neubau wird ein fehlender Messzeitraum kenntlich gemacht. Besuche pro Tag können den Tagesrichtwert übersteigen. Die Kennzahl beschreibt Ankünfte über einen Zeitraum.
2. **Ertrag umsetzen.** Die Raumbeiträge aus derselben Rechnung wie das Stundenergebnis ableiten, einschließlich Nachfrage, Tagesereignis, Hotelbetreuung, Zufriedenheit, Zuverlässigkeit und direktem Unterhalt. Solange Besuchsdaten fehlen, die betroffenen Einnahmen als geschätzt kennzeichnen. Etagen- und Aufzugskosten, Stadtprämien, Einmalverkäufe, Einbruchsverluste und Debug-Korrekturen gehören in die Turmsumme oder Chronik. Erst später Tagesverläufe speichern, falls ein Rückblick gebraucht wird.
3. **Anwesenheit ergänzen.** Für Wohnungen, Büros und Hotels eine eigene Ansicht mit „Personen jetzt vor Ort“ und gegebenenfalls einem Tagesdurchschnitt vorsehen. Dafür den Agentenzustand nach physischem Raum auswerten. Personen im Flur, auf dem Weg oder in einer Kabine zählen nicht als anwesend im Raum.

## Abnahme

- Auf 320 und 390 Pixeln passen Umschalter und Legende. Raumdetails lassen sich mit Touch und Tastatur öffnen. Bau- und Abrissaktionen erfordern die Normalansicht.
- Ein Testturm enthält ein gut besuchtes Lokal, ein Lokal mit gemessenen null Besuchen und ein neues Lokal ohne Messzeitraum. Nach einem Abriss und Neubau übernimmt der neue Raum keine Messwerte seines Vorgängers.
- Ein Testturm enthält einen Raum mit Unterhalt, ein Hotel mit eingeschränkter Betreuung und eine Eigentumswohnung vor und nach dem Verkauf. Die Beiträge erklären zusammen mit den Turmkosten das Stundenergebnis bis zur Rundung.
- Ein alter Spielstand lädt weiter. Fehlt der historische Messzeitraum, zeigt die Oberfläche „Keine Messdaten“ an.
