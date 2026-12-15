// Balancing-Hilfe: simuliert einen Turm kopflos und gibt Verkehrskennzahlen je Tag aus.
//   node scripts/traffic-sim.js --floors 8 --cars 1 --capacity 8 --days 3 --seed 1 [--rooms office,office,flat]
import { newGame, buildFloor, buildRoom, MAX_SHAFT_SPAN, GOALS, WEEKDAYS, weekdayOf } from '../game/simulation.js';
import { TICKS_PER_DAY, createTraffic, runTicks, summary, checkInvariants } from '../game/traffic.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, all) =>
  value.startsWith('--') ? [...pairs, [value.slice(2), all[index + 1] ?? 'true']] : pairs, []));
const floors = Number(args.floors ?? 8);
const days = Number(args.days ?? 3);
const capacity = Number(args.capacity ?? 8);
const seed = Number(args.seed ?? 1);
const cars = Number(args.cars ?? 1);
const columns = [0, 6, 9];
const mix = (args.rooms ?? 'office,office,flat').split(',');

const game = newGame();
game.cash = 1e9;
game.milestone = GOALS.length; // alle Raumtypen frei
while (game.floors.length < floors) buildFloor(game);
if (floors > MAX_SHAFT_SPAN) game.shafts = [{ column: 3, from: MAX_SHAFT_SPAN - 2, to: floors - 1 }];   // Zwischenaufzug über der Reichweite des Hauptschachts
for (let floor = 1; floor < floors; floor++) {
  game.floors[floor] = [];
  mix.forEach((type, index) => buildRoom(game, type, floor, columns[index]));
}
const traffic = createTraffic(game, { seed, carCapacity: capacity, cars });
console.log(`Etagen ${floors}, Personen ${traffic.persons.length}, Kabinen ${cars} × ${capacity}, Seed ${seed}`);
console.log('Tag    Fahrten  Ø Wartezeit  max Wartezeit  max Schlange  Spitzenstress  Absprünge');
for (let day = 1; day <= days; day++) {
  runTicks(traffic, TICKS_PER_DAY - 1);
  const s = summary(traffic);
  runTicks(traffic, 1);
  checkInvariants(traffic);
  console.log([
    `${String(day).padStart(3)} ${WEEKDAYS[weekdayOf(day - 1)]}`, String(s.boardings).padStart(7),
    `${s.avgWaitMinutes.toFixed(1)} min`.padStart(11), `${s.maxWaitMinutes.toFixed(1)} min`.padStart(13),
    String(s.maxQueue).padStart(12), s.peakStress.toFixed(0).padStart(13), String(s.giveUps).padStart(10),
  ].join('  '));
}
