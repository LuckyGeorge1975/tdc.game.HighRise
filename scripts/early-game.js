// Einfacher Spieler-Bot zum Messen der Frühphase (Balancing): baut Büros und Wohnungen, sobald Geld da ist,
// erweitert den Aufzug bei Stress und baut Stockwerke für die Stadtziele. Zeigt, in welcher Spielstunde die Ziele fallen.
import { newGame, buildFloor, buildRoom, buildExtraShaft, extraShafts, mainShaftTop, COLUMNS, MAX_SHAFT_SPAN, upgradeLift, advanceHour, hourlyNet, population, GOALS, ROOM_TYPES, FLOOR_COST, LIFT_COST, MAX_FLOORS } from '../game/simulation.js';
import { createTraffic, runTicks, liveStats, setCars, syncPopulation, TICKS_PER_HOUR } from '../game/traffic.js';

// Einfacher Spieler: baut Büros/Wohnungen, wenn Geld da ist, Aufzug bei Bedarf, Stockwerke für Ziele.
export function play(hours, seed = 1, mult = 1) {
  const g = newGame(); const t = createTraffic(g, { seed, minute: g.hour * 60, cars: g.lift, express: g.express });
  const reached = [];
  for (let h = 0; h < hours; h++) {
    let built = true;
    while (built) {
      built = false;
      const goal = GOALS[g.milestone];
      const wantFloors = goal ? goal.floors : MAX_FLOORS;
      const live = liveStats(t);
      if (g.lift < 3 && live.meanPeak > 45 && g.cash >= LIFT_COST * (g.lift) + 3000) { if (!upgradeLift(g)) { } setCars(t, g.lift, g.express); built = true; continue; }
      // über der Reichweite des Hauptschachts braucht der Turm Zwischenaufzüge (Umstieg in der obersten Etage des vorigen Schachts)
      const covered = Math.max(mainShaftTop(g), ...extraShafts(g).map(shaft => shaft.to));
      if (g.floors.length - 1 >= covered + 2 && extraShafts(g).length < 3) {
        const from = covered - 1;
        const to = Math.min(g.floors.length - 1, from + MAX_SHAFT_SPAN - 1);
        for (let c = COLUMNS - 1; c >= 0 && !built; c--) if (g.cash >= 14000 + 1500 + 1000 * (to - from) && buildExtraShaft(g, c, from, to) === '') built = true;
        if (built) continue;
      }
      // freien Platz suchen: Büro bevorzugt, jede dritte Wohnung
      const wantType = (population(g) % 13 < 8) ? 'office' : 'flat';
      for (let f = 1; f < g.floors.length && !built; f++) for (const c of [0, 6, 9]) {
        const type = c === 9 ? 'flat' : wantType === 'flat' && c === 6 ? 'flat' : 'office';
        if (g.cash >= ROOM_TYPES[type].cost + 1500 && buildRoom(g, type, f, c) === '') { built = true; break; }
      }
      if (!built && g.floors.length < wantFloors && g.cash >= FLOOR_COST + 1500) { buildFloor(g); built = true; }
      if (!built && g.floors.length < MAX_FLOORS && g.floors.every((fl, i) => i === 0 || fl.length >= 3) && g.cash >= FLOOR_COST + 1500) { buildFloor(g); built = true; }
    }
    syncPopulation(t, g);
    runTicks(t, TICKS_PER_HOUR);
    const before = g.milestone;
    advanceHour(g, liveStats(t), { incomeMultiplier: mult });
    if (g.milestone !== before) reached.push([before + 1, h + 1, g.floors.length, population(g)]);
  }
  return { g, reached };
}
// Aufruf: npm run early -- [--hours 960] [--seed 1] [--mult 1]
const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 ? Number(process.argv[index + 1]) : fallback;
};
if (process.argv[1].endsWith('early-game.js')) {
  const { g, reached } = play(arg('hours', 960), arg('seed', 1), arg('mult', 1));
  console.log('Ziele (Nr / Spielstunde / Etagen / Personen):', reached.map(r => r.join(' / ')).join('   '));
  console.log(`Nach ${arg('hours', 960)} Stunden: Kasse ${g.cash} €, Etagen ${g.floors.length}, Personen ${population(g)}, Zufriedenheit ${g.satisfaction} %, Netto ${hourlyNet(g, 1)} €/h`);
}
