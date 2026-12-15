import test from 'node:test';
import assert from 'node:assert/strict';
import { SimulationClock } from '../game/simulation-clock.js';
import { TrafficPresentation } from '../game/traffic-presentation.js';
import { newGame as emptyGame, extendWidth, digBasement, moveShaft, buildFloor, buildRoom, demolishRoom, evictRoom, advanceHour, loadGame, SHAFT, WEEKDAYS, weekdayOf, isWeekend, isExpressStop, MAX_SHAFT_SPAN } from '../game/simulation.js';
import {
  TICKS_PER_DAY, TICKS_PER_MINUTE, createTraffic, applyStairs, stairConfig, STAIRWELL_CONFIG, syncPopulation, tick, runTicks, summary, checkInvariants, liveStats, setCars, inService,
  queueOnFloor, venueVisits, venueMeasurement, restoreTraffic, planRoute, elapsedTrafficTicks, MAX_CATCH_UP_TICKS, TICKS_PER_HOUR,
} from '../game/traffic.js';

// Eingerichteter Beispielturm (früher der Startzustand); das neue Spiel beginnt nur mit Erdgeschoss und Lobby.
const newGame = () => ({
  ...emptyGame(), cash: 42000,
  floors: [[], [{ type: 'office', start: 0 }, { type: 'flat', start: 7 }], [{ type: 'office', start: 6 }]],
});

// Hohe Türme brauchen einen Zwischenaufzug (Spalte 3, neben dem Hauptschacht) für alle Etagen über der Reichweite des Hauptschachts.
const serveUpperFloors = game => {
  if (game.floors.length > MAX_SHAFT_SPAN) game.shafts = [{ column: 3, from: MAX_SHAFT_SPAN - 2, to: game.floors.length - 1 }];
};

function tower(floors, rooms = [['office', 0], ['office', 6], ['flat', 9]]) {
  const game = newGame();
  game.cash = 1e9;
  while (game.floors.length < floors) buildFloor(game);
  serveUpperFloors(game);
  for (let floor = 1; floor < floors; floor++) {
    game.floors[floor] = [];
    for (const [type, column] of rooms) buildRoom(game, type, floor, column);
  }
  return game;
}
const run = (traffic, ticks, check = false) => {
  for (let i = 0; i < ticks; i++) {
    tick(traffic);
    if (check) checkInvariants(traffic);
  }
};
const at = (hour, minute = 0) => Math.round((hour * 60 + minute) * TICKS_PER_MINUTE);

test('Das Zeitbudget verschiebt Ticks in geordneter Folge einschließlich Tempowechsel', () => {
  const clock = new SimulationClock();
  clock.add(4200, 1);
  clock.add(1400, 3);
  const timestamps = [];
  let cpu = 0;
  assert.equal(clock.drain(time => timestamps.push(time), () => cpu++), 4);
  assert.equal(clock.pending, 716);
  assert.equal(clock.drain(time => timestamps.push(time), () => 0), 24);
  while (clock.pending) clock.drain(time => timestamps.push(time), () => 0);
  assert.equal(timestamps.length, 720);
  assert.ok(timestamps.every((time, index) => !index || time > timestamps[index - 1]));
  assert.ok(Math.abs(timestamps[359] - 4200) < .001);
  assert.ok(Math.abs(timestamps[719] - 5600) < .001);
  clock.add(60000, 3, { hidden: true });
  assert.equal(clock.pending, MAX_CATCH_UP_TICKS);
  assert.equal(clock.time, 5600);
});

test('Ein- und Ausstieg wechseln erst am sichtbaren Halt den Zustand der Figuren', () => {
  const traffic = createTraffic(newGame());
  const view = new TrafficPresentation();
  const person = traffic.persons[0];
  const car = traffic.cars[0];
  Object.assign(person, { state: 'waiting', floor: 2, x: SHAFT });
  traffic.waiting[2] = [person.id];
  view.reset(traffic, 0);

  traffic.tick++;
  car.floor = 2;
  car.load.push(person.id);
  person.state = 'riding';
  traffic.waiting[2] = [];
  view.record(traffic, 10);
  traffic.tick++;
  car.floor = 1;
  car.load.length = 0;
  Object.assign(person, { state: 'walking', floor: 1, stage: 'final', timer: 2, leg: { floor: 1, x: 8 } });
  view.record(traffic, 20);

  const waiting = view.render(200, 50, 1);
  assert.ok(waiting.floors[0] < 2);
  assert.equal(waiting.persons.find(p => p.id === person.id).state, 'waiting');
  let last;
  for (let ms = 250; ms <= 1100; ms += 50) {
    const frame = view.render(ms, 50, 1);
    if (frame.cars[0].load.includes(person.id)) assert.ok(!frame.persons.some(p => p.id === person.id));
    if (last && last.cars[0].load.length !== frame.cars[0].load.length) {
      assert.equal(frame.floors[0], frame.cars[0].load.length ? 2 : 1);
    }
    last = frame;
  }
  assert.equal(last.persons.find(p => p.id === person.id).floor, 1);
});

test('Bei großem Rückstau springen Kabine und Fahrgast in denselben Zustand', () => {
  const traffic = createTraffic(newGame());
  const view = new TrafficPresentation();
  const person = traffic.persons[0];
  view.reset(traffic, 0);
  traffic.tick++;
  traffic.cars[0].floor = 2;
  traffic.cars[0].load.push(person.id);
  person.state = 'riding';
  view.record(traffic, 10);
  const frame = view.render(2000, 50, 1);
  assert.equal(frame.snap, true);
  assert.equal(frame.floors[0], 2);
  assert.deepEqual(frame.cars[0].load, [person.id]);
  assert.ok(!frame.persons.some(p => p.id === person.id));
});

test('Verstrichene Zeit berücksichtigt das Spieltempo und die Grenze des Nachlaufs', () => {
  assert.equal(elapsedTrafficTicks(4200, 1), TICKS_PER_HOUR);
  assert.equal(elapsedTrafficTicks(1400, 3), TICKS_PER_HOUR);
  assert.equal(elapsedTrafficTicks(60000, 0, MAX_CATCH_UP_TICKS), 0);
  assert.equal(elapsedTrafficTicks(-20, 1), 0);
  assert.equal(elapsedTrafficTicks(60000, 3, MAX_CATCH_UP_TICKS), 3 * TICKS_PER_HOUR);
});

test('Gleicher Seed ergibt gleiche Tage, anderer Seed andere', () => {
  const game = tower(6);
  const a = createTraffic(game, { seed: 7 });
  const b = createTraffic(game, { seed: 7 });
  const c = createTraffic(game, { seed: 8 });
  runTicks(a, TICKS_PER_DAY);
  runTicks(b, TICKS_PER_DAY);
  runTicks(c, TICKS_PER_DAY);
  assert.deepEqual(a, b);
  assert.notDeepEqual(summary(a), summary(c));
});

test('Der Zustand ist serialisierbar und läuft nach dem Laden identisch weiter', () => {
  const game = tower(5);
  const a = createTraffic(game, { seed: 3 });
  runTicks(a, at(10));
  game.hour = 10;
  const b = restoreTraffic(game, JSON.parse(JSON.stringify(a)));
  assert.deepEqual(b, a);
  assert.equal(b.strikes, game.strikes);
  runTicks(a, at(5));
  runTicks(b, at(5));
  assert.deepEqual(a, b);
});

test('Unpassende oder beschädigte Verkehrsdaten werden verworfen', () => {
  const game = newGame();
  const traffic = createTraffic(game, { minute: game.hour * 60 });
  assert.equal(restoreTraffic(game, undefined), null);
  assert.equal(restoreTraffic(game, { ...traffic, tick: at(9) }), null);
  assert.equal(restoreTraffic(game, { ...traffic, waiting: { 0: [traffic.nextId] } }), null);
  assert.equal(restoreTraffic(game, { ...traffic, persons: [] }), null);
});

test('Eine Person fährt in ihr Büro, wartet dabei und geht abends wieder', () => {
  const game = newGame();
  game.floors[1] = [];
  game.floors[2] = [];
  const traffic = createTraffic(game, { seed: 1 });
  syncPopulation(traffic, { floors: [[], [], [{ type: 'office', start: 0 }]] });
  const person = traffic.persons[0];
  assert.equal(person.state, 'away');
  runTicks(traffic, at(10));
  assert.equal(person.state, 'idle');
  assert.equal(person.floor, 2);
  assert.equal(person.x, 1);
  assert.ok(traffic.day.boardings >= 1 && traffic.day.waitSum >= 0);
  runTicks(traffic, at(20) - traffic.tick);
  assert.equal(person.state, 'away');
  assert.equal(person.floor, 0);
});

test('Über zwei Tage bleibt jede Person an genau einem Ort, die Kabine nie überladen', () => {
  const traffic = createTraffic(tower(8), { seed: 5 });
  run(traffic, 2 * TICKS_PER_DAY, true);
  assert.ok(summary(traffic).boardings > 0);
  assert.equal(summary(traffic, { currentDay: true }).boardings, 0);
});

test('Etagenübersicht gruppiert Ziele und zeigt die längste aktuelle Wartezeit', () => {
  const traffic = createTraffic(tower(3, [['office', 0]]), { minute: 480 });
  const waiting = [traffic.persons[0], traffic.persons[1], traffic.persons[8]];
  waiting.forEach((person, index) => {
    person.state = 'waiting';
    person.floor = 0;
    person.waitFrom = traffic.tick - (index + 1) * TICKS_PER_MINUTE;
    person.leg = { floor: person.roomFloor };
  });
  traffic.waiting[0] = waiting.map(person => person.id);
  checkInvariants(traffic);
  assert.deepEqual(queueOnFloor(traffic, 0), {
    waiting: 3, longestWaitMinutes: 3, destinations: [[1, 2], [2, 1]],
  });
  assert.deepEqual(queueOnFloor(traffic, 1), { waiting: 0, longestWaitMinutes: 0, destinations: [] });
});

test('Nach Dienstschluss ist niemand mehr unterwegs und keine Schlange übrig', () => {
  const game = tower(8);
  const traffic = createTraffic(game, { seed: 11 });
  for (let day = 0; day < 3; day++) {
    runTicks(traffic, (day + 1) * TICKS_PER_DAY - 1 - traffic.tick + 1 - 1);
    assert.deepEqual(Object.values(traffic.waiting).flat(), []);
    assert.ok(traffic.cars.every(car => car.load.length === 0));
    for (const p of traffic.persons) {
      assert.ok(p.state === 'idle' || p.state === 'away', `${p.kind} ${p.id}: ${p.state}`);
      if (p.kind === 'office') assert.equal(p.state, 'away');
    }
    runTicks(traffic, 1);
  }
});

test('Größere Kabinen verkürzen die Wartezeit, mehr Etagen verlängern sie', () => {
  const measure = (floors, carCapacity) => {
    const traffic = createTraffic(tower(floors), { seed: 2, carCapacity });
    runTicks(traffic, TICKS_PER_DAY - 1);
    const result = summary(traffic);
    runTicks(traffic, 1);
    return result;
  };
  const small = measure(8, 4);
  const large = measure(8, 16);
  assert.ok(small.avgWaitMinutes > large.avgWaitMinutes, `${small.avgWaitMinutes} vs ${large.avgWaitMinutes}`);
  assert.ok(small.maxQueue > large.maxQueue);
  assert.ok(measure(12, 8).avgWaitMinutes > measure(4, 8).avgWaitMinutes);
});

test('Neue Räume bekommen Personen, abgerissene verlieren sie samt Warteplatz', () => {
  const game = tower(4);
  const traffic = createTraffic(game, { seed: 4 });
  const before = traffic.persons.length;
  assert.equal(buildRoom(game, 'shop', 1, 3), '');
  syncPopulation(traffic, game);
  assert.equal(traffic.persons.length, before + 3);
  assert.equal(traffic.venues.length, 1);
  run(traffic, at(8, 30), true);
  assert.equal(demolishRoom(game, 1, 0), '');
  assert.equal(demolishRoom(game, 2, 6), '');
  syncPopulation(traffic, game);
  assert.equal(traffic.persons.length, before + 3 - 16);
  run(traffic, at(10), true);
  assert.ok(traffic.persons.every(p => p.roomStart !== SHAFT));
});

test('Start mitten am Tag stellt die Personen nach ihrem Tagesplan auf', () => {
  const traffic = createTraffic(tower(4), { seed: 9, minute: 11 * 60 });
  const states = summary(traffic).states;
  assert.ok(states.idle > 0 && states.away > 0);
  assert.ok(traffic.persons.filter(p => p.kind === 'office').every(p => p.state === 'idle' && p.floor > 0));
  run(traffic, at(24, 0), true);
});

const dayMeasure = (floors, options) => {
  const traffic = createTraffic(tower(floors), { seed: 2, ...options });
  runTicks(traffic, TICKS_PER_DAY - 1);
  const result = summary(traffic);
  runTicks(traffic, 1);
  return { traffic, ...result };
};

test('Mehrere Kabinen verkürzen die Wartezeit und halten die Regeln ein', () => {
  const one = dayMeasure(10, { cars: 1 });
  const three = dayMeasure(10, { cars: 3 });
  assert.ok(three.avgWaitMinutes < one.avgWaitMinutes / 2, `${three.avgWaitMinutes} vs ${one.avgWaitMinutes}`);
  const traffic = createTraffic(tower(10), { seed: 6, cars: 3 });
  run(traffic, TICKS_PER_DAY, true);
  assert.ok(traffic.cars.every(car => car.floor >= 0 && car.floor < 10));
});

test('Kabinen lassen sich im Betrieb nachrüsten', () => {
  const traffic = createTraffic(tower(6), { seed: 3 });
  run(traffic, at(7), true);
  setCars(traffic, 3);
  assert.equal(traffic.cars.length, 3);
  assert.equal(traffic.config.cars, 3);
  run(traffic, at(6), true);
});

test('Wer in der Lobby zu lange wartet, gibt auf; ein ausreichender Aufzug verhindert das', () => {
  const crowded = dayMeasure(12, { cars: 1 });
  assert.ok(crowded.giveUps > 0);
  assert.ok(liveStats(crowded.traffic).reliability < 1);
  const fine = dayMeasure(12, { cars: 3 });
  assert.equal(fine.giveUps, 0);
  assert.equal(liveStats(fine.traffic).reliability, 1);
});

test('Dauerhaft überlastete Räume warnen, dann ziehen die Mieter aus', () => {
  const game = tower(15);
  delete game.shafts;                                                    // ältere Türme ohne Zwischenaufzug: alles hängt an einer Kabine
  const traffic = createTraffic(game, { seed: 2, cars: 1 });
  const events = [];
  for (let day = 0; day < 8; day++) {
    runTicks(traffic, TICKS_PER_DAY);
    const fresh = traffic.events.splice(0);
    events.push(...fresh);
    for (const event of fresh) if (event.type === 'moveout') evictRoom(game, event.floor, event.start);
    syncPopulation(traffic, game);
    checkInvariants(traffic);
  }
  assert.ok(events.some(event => event.type === 'warning'));
  const moved = events.filter(event => event.type === 'moveout');
  assert.ok(moved.length > 0);
  assert.ok(game.floors.flat().length < 14 * 3);
  assert.equal(new Set(moved.map(event => `${event.floor}:${event.start}`)).size, moved.length, 'kein Raum zieht zweimal aus');
});

test('Ein ruhiger Turm bekommt keine Verwarnungen', () => {
  const traffic = createTraffic(tower(6), { seed: 2, cars: 2 });
  runTicks(traffic, 4 * TICKS_PER_DAY);
  assert.deepEqual(traffic.events.filter(event => event.type === 'warning' || event.type === 'moveout'), []);
  assert.deepEqual(traffic.strikes, {});
});

test('Wirtschaft nutzt die Verkehrsdaten: Stau senkt Zufriedenheit und Einnahmen', () => {
  const income = live => {
    const game = tower(6);
    game.satisfaction = 76;
    const before = game.cash;
    advanceHour(game, live);
    return { game, gain: game.cash - before };
  };
  const calm = income({ waiting: 0, meanPeak: 0, reliability: 1 });
  const jammed = income({ waiting: 40, meanPeak: 100, reliability: 0.5 });
  assert.equal(jammed.game.queue, 40);
  assert.ok(jammed.game.satisfaction < calm.game.satisfaction);
  assert.ok(jammed.gain < calm.gain);
  assert.ok(Number.isInteger(jammed.game.satisfaction));
});

test('Verwarnungen überstehen das Speichern, kaputte Einträge werden verworfen', () => {
  const game = newGame();
  game.strikes = { '1:0': 2 };
  assert.deepEqual(loadGame(JSON.stringify(game)).strikes, { '1:0': 2 });
  game.strikes = { x: 1 };
  assert.deepEqual(loadGame(JSON.stringify(game)).strikes, {});
  delete game.strikes;
  assert.deepEqual(loadGame(JSON.stringify(game)).strikes, {});
});

function mixedTower() {
  const game = newGame();
  game.cash = 1e9;
  game.milestone = 4;
  while (game.floors.length < 7) buildFloor(game);
  for (let floor = 1; floor < 7; floor++) game.floors[floor] = [];
  buildRoom(game, 'restaurant', 1, 0);
  buildRoom(game, 'hotel', 2, 0);
  buildRoom(game, 'hotel', 3, 0);
  buildRoom(game, 'office', 4, 0);
  buildRoom(game, 'flat', 5, 0);
  buildRoom(game, 'cafe', 6, 0);
  return game;
}

test('Hotelgäste übernachten im Haus, reisen morgens ab und kommen nachmittags an', () => {
  const traffic = createTraffic(mixedTower(), { seed: 4, cars: 2 });
  const guests = traffic.persons.filter(p => p.kind === 'hotel');
  assert.equal(guests.length, 12);
  assert.ok(guests.every(p => p.state === 'idle' && p.floor > 0));
  run(traffic, at(11, 30), true);
  assert.ok(guests.every(p => p.state === 'away'));
  run(traffic, at(18, 30) - traffic.tick, true);
  assert.ok(guests.every(p => p.state === 'idle' || p.state === 'walking' || p.state === 'waiting' || p.state === 'riding'));
  run(traffic, at(23, 59) - traffic.tick, true);
  assert.ok(guests.every(p => p.state === 'idle' && p.floor > 0));
});

test('Gäste eines tagsüber gebauten Hotels fahren für den Check-in vom Erdgeschoss nach oben', () => {
  for (const [builtAt, checkBy] of [[at(12), at(18, 30)], [at(19), at(19, 20)]]) {
    const game = newGame();
    game.milestone = 3;
    game.floors = [[], [], []];
    const traffic = createTraffic(game, { seed: 1, minute: builtAt / TICKS_PER_MINUTE });
    assert.equal(buildRoom(game, 'hotel', 2, 0), '');
    syncPopulation(traffic, game);
    assert.equal(traffic.persons.length, 6);
    assert.ok(traffic.persons.every(p => p.floor === 0));
    if (builtAt === at(12)) {
      run(traffic, at(14) - 1 - traffic.tick, true);
      assert.ok(traffic.persons.every(p => p.state === 'away'));
    }
    run(traffic, checkBy - traffic.tick, true);
    assert.equal(traffic.day.boardings, 6);
    assert.ok(traffic.persons.every(p => p.state === 'idle' && p.floor === 2));
  }
});

test('Restaurantpersonal arbeitet bis in den späten Abend, Gäste besuchen das Restaurant', () => {
  const game = mixedTower();
  const traffic = createTraffic(game, { seed: 4, cars: 2 });
  const staff = traffic.persons.filter(p => p.kind === 'restaurant');
  assert.equal(staff.length, 5);
  assert.equal(traffic.venues.filter(v => v.kind === 'restaurant').length, 1);
  run(traffic, at(15), true);
  assert.ok(staff.every(p => p.state === 'idle'));
  run(traffic, at(21, 59) - traffic.tick, true);
  assert.ok(staff.every(p => p.state !== 'away'));
  run(traffic, at(23, 59) - traffic.tick, true);
  assert.ok(staff.every(p => p.state === 'away'));
  const visits = new Set();
  const again = createTraffic(game, { seed: 5, cars: 2 });
  for (let i = 0; i < 2 * TICKS_PER_DAY; i++) {
    tick(again);
    for (const p of again.persons) if (p.kind === 'office' && p.state === 'idle' && p.floor === 1) visits.add(p.id);
  }
  assert.ok(visits.size > 0, 'Büropersonal geht zum Mittagessen ins Restaurant');
});

test('Eine Kabine in Wartung liefert ihre Fahrgäste aus, nimmt keine neuen an und parkt', () => {
  const traffic = createTraffic(tower(10), { seed: 3, cars: 2, serviceChance: 0 });
  run(traffic, at(7), true);
  const car = traffic.cars[1];
  car.service = { from: traffic.tick + 1, until: traffic.tick + 1 + at(4) };
  run(traffic, at(1), true);
  assert.ok(inService(traffic, car));
  assert.equal(car.load.length, 0);
  const parked = car.floor;
  run(traffic, at(2), true);
  assert.equal(car.floor, parked, 'geparkt');
  assert.equal(car.phase, 'idle');
  assert.ok(traffic.cars[0].floor !== 0 || traffic.cars[0].load.length || traffic.cars[0].phase !== 'idle' || traffic.day.boardings > 0);
  const types = traffic.events.map(event => event.type);
  assert.ok(types.includes('service'));
  run(traffic, at(2) + 1, true);
  assert.ok(!car.service);
  assert.ok(traffic.events.some(event => event.type === 'service-end'));
  run(traffic, at(6), true);
  assert.ok(traffic.day.boardings > 0);
});

test('Ein Ausfall verlängert die Wartezeit, mit einer Kabine gibt es keine Wartung', () => {
  const measure = service => {
    const traffic = createTraffic(tower(10), { seed: 3, cars: 2, serviceChance: 0 });
    if (service) traffic.cars[1].service = { from: at(8), until: at(15) };
    runTicks(traffic, TICKS_PER_DAY - 1);
    return summary(traffic);
  };
  assert.ok(measure(true).avgWaitMinutes > measure(false).avgWaitMinutes);
  const single = createTraffic(tower(6), { seed: 1, cars: 1, serviceChance: 1 });
  runTicks(single, 5 * TICKS_PER_DAY);
  assert.ok(single.cars.every(car => !car.service));
  assert.ok(single.events.every(event => event.type !== 'service'));
  const pair = createTraffic(tower(6), { seed: 1, cars: 2, serviceChance: 1 });
  runTicks(pair, 3 * TICKS_PER_DAY);
  assert.ok(pair.events.some(event => event.type === 'service'));
});

test('Ein laufender Wartungsausfall übersteht Speichern und Laden, kaputte Werte werden abgelehnt', () => {
  const game = tower(6);
  const traffic = createTraffic(game, { seed: 3, cars: 2, serviceChance: 0 });
  run(traffic, at(9));
  traffic.cars[1].service = { from: traffic.tick, until: traffic.tick + at(3) };
  game.hour = Math.floor(traffic.tick / TICKS_PER_MINUTE / 60);
  game.lift = 2;
  const saved = JSON.parse(JSON.stringify(traffic));
  const restored = restoreTraffic(game, saved);
  assert.ok(restored);
  assert.deepEqual(restored.cars[1].service, traffic.cars[1].service);
  saved.cars[1].service = { from: 10, until: 5 };
  assert.equal(restoreTraffic(game, saved), null);
});

test('Wochenende: Büros bleiben leer, Wohnungen sind lebhafter, und Verwarnungen ruhen', () => {
  const game = tower(15);
  const traffic = createTraffic(game, { seed: 2, cars: 1 });
  const boardings = [];
  const strikesAtEnd = [];
  for (let day = 0; day < 7; day++) {
    runTicks(traffic, TICKS_PER_DAY - 1);
    boardings.push(traffic.day.boardings);
    runTicks(traffic, 1);
    strikesAtEnd.push(JSON.stringify(traffic.strikes));
  }
  assert.ok(boardings[5] < boardings[2] / 2, `Samstag ${boardings[5]} vs Mittwoch ${boardings[2]}`);
  assert.ok(boardings[6] < boardings[2] / 2);
  assert.equal(strikesAtEnd[5], strikesAtEnd[4], 'Samstag ändert keine Verwarnungen');
  assert.equal(strikesAtEnd[6], strikesAtEnd[4], 'Sonntag ändert keine Verwarnungen');
});

test('Samstags arbeiten fast keine Büropersonen, Bewohner sind tagsüber unterwegs', () => {
  const traffic = createTraffic(tower(6), { seed: 4, cars: 2, minute: 5 * 1440 + 11 * 60 });
  assert.equal(weekdayOf(5), 5);
  run(traffic, at(2), true);
  const offices = traffic.persons.filter(p => p.kind === 'office');
  assert.ok(offices.filter(p => p.state !== 'away').length <= offices.length * 0.25);
  const flats = traffic.persons.filter(p => p.kind === 'flat');
  assert.ok(flats.some(p => p.state === 'away'));
});

test('Wochentage zählen ab Montag', () => {
  assert.deepEqual([0, 1, 4, 5, 6, 7].map(day => WEEKDAYS[weekdayOf(day)]), ['Mo', 'Di', 'Fr', 'Sa', 'So', 'Mo']);
  assert.ok(isWeekend(5) && isWeekend(6) && !isWeekend(4) && !isWeekend(7));
});

test('Der Schnellaufzug hält nur in Sky-Lobbys, nimmt nur passende Fahrgäste mit und ermöglicht Umstiege', () => {
  const game = tower(13);
  game.express = 1;
  const traffic = createTraffic(game, { seed: 2, cars: 1, express: 1, serviceChance: 0 });
  const express = traffic.cars.find(car => car.express);
  assert.equal(traffic.cars.filter(car => !car.shaft).length, 2);
  let transfers = 0;
  for (let i = 0; i < 2 * TICKS_PER_DAY; i++) {
    tick(traffic);
    if (i % 7 === 0) checkInvariants(traffic);
    if (express.phase === 'doors') assert.ok(isExpressStop(express.floor), `Halt in Etage ${express.floor}`);
    for (const id of express.load) {
      const p = traffic.persons.find(person => person.id === id);
      assert.ok(isExpressStop(p.ride?.to ?? p.via ?? p.leg.floor), 'Fahrgast will zu einer Sky-Lobby');
      if (p.via !== null) transfers++;
    }
  }
  assert.ok(transfers > 0, 'es gab Umsteiger in Sky-Lobbys');
});

test('Ein Schnellaufzug entlastet hohe Türme stärker als gar keiner', () => {
  const measure = express => {
    const traffic = createTraffic(tower(16), { seed: 2, cars: 1, express, serviceChance: 0 });
    runTicks(traffic, TICKS_PER_DAY - 1);
    return summary(traffic);
  };
  const without = measure(0);
  const withExpress = measure(1);
  assert.ok(withExpress.giveUps < without.giveUps, `${withExpress.giveUps} vs ${without.giveUps}`);
});

test('Wartung trifft nie den Schnellaufzug, und mit nur einer normalen Kabine gibt es keine', () => {
  const traffic = createTraffic(tower(9), { seed: 1, cars: 1, express: 1, serviceChance: 1 });
  runTicks(traffic, 4 * TICKS_PER_DAY);
  assert.ok(traffic.cars.every(car => !car.service));
  const more = createTraffic(tower(9), { seed: 1, cars: 2, express: 1, serviceChance: 1 });
  runTicks(more, 4 * TICKS_PER_DAY);
  assert.ok(more.events.some(event => event.type === 'service'));
  assert.ok(more.cars.filter(car => car.express).every(car => !car.service));
});

test('Schnellaufzug und Umsteiger überstehen Speichern und Laden, falsche Kabinenzahl wird abgelehnt', () => {
  const game = tower(13);
  game.express = 1;
  const traffic = createTraffic(game, { seed: 2, cars: 1, express: 1, serviceChance: 0 });
  runTicks(traffic, at(8));
  game.hour = Math.floor(traffic.tick / TICKS_PER_HOUR);
  const saved = JSON.parse(JSON.stringify(traffic));
  const restored = restoreTraffic(game, saved);
  assert.ok(restored);
  assert.equal(restored.cars.filter(car => car.express).length, 1);
  runTicks(restored, at(1));
  game.express = 0;
  assert.equal(restoreTraffic(game, JSON.parse(JSON.stringify(traffic))), null);
  game.express = 1;
  const broken = JSON.parse(JSON.stringify(traffic));
  broken.cars[1].step = 9;
  assert.equal(restoreTraffic(game, broken), null);
});

test('Besuche je Lokal werden gezählt, eigenes Personal zählt nicht', () => {
  const game = mixedTower();
  const traffic = createTraffic(game, { seed: 4, cars: 2 });
  run(traffic, at(23, 59) - traffic.tick, true);
  const restaurant = game.floors[1][0];
  const cafe = game.floors[6][0];
  const visits = venueVisits(traffic, 1, restaurant);
  const total = Object.values(traffic.day.visits).reduce((n, count) => n + count, 0);
  assert.ok(total > 0);
  assert.equal(total, visits.today + venueVisits(traffic, 6, cafe).today);
  assert.ok(visits.today <= traffic.persons.filter(p => p.kind !== 'restaurant').length);
  run(traffic, 60, true);
  assert.equal(venueVisits(traffic, 1, restaurant).yesterday, visits.today);

  const staffOnly = newGame();
  staffOnly.milestone = 4;
  staffOnly.cash = 1e9;
  staffOnly.floors = [[], []];
  buildRoom(staffOnly, 'restaurant', 1, 0);
  const lonely = createTraffic(staffOnly, { seed: 1, cars: 1 });
  run(lonely, at(23, 59), true);
  assert.deepEqual(lonely.day.visits, {});
});

test('Besuchszähler überstehen Speichern, Spielstände ohne Zähler laden weiter', () => {
  const game = mixedTower();
  const traffic = createTraffic(game, { seed: 4, cars: 2 });
  run(traffic, at(14), true);
  game.hour = 14;
  game.lift = 2;
  const saved = JSON.parse(JSON.stringify(traffic));
  assert.deepEqual(restoreTraffic(game, saved).day.visits, traffic.day.visits);
  delete saved.day.visits;
  assert.ok(restoreTraffic(game, saved));
  saved.day.visits = { '1:2': -1 };
  assert.equal(restoreTraffic(game, saved), null);
});

test('Auslastung der Lokale wächst mit den Besuchen und fehlt vor dem ersten Tag', () => {
  const game = mixedTower();
  const traffic = createTraffic(game, { seed: 4, cars: 2 });
  assert.deepEqual(liveStats(traffic).venueFill, {});
  run(traffic, TICKS_PER_DAY * 3, true);
  const fill = liveStats(traffic).venueFill;
  assert.deepEqual(Object.keys(fill).sort(), ['1:1', '6:0.5']);
  assert.ok(Object.values(fill).every(value => value >= 0 && value <= 1));
  assert.ok(fill['1:1'] > 0);
  demolishRoom(game, 6, 0);
  syncPopulation(traffic, game);
  assert.deepEqual(Object.keys(traffic.visitAvg), ['1:1']);
});

test('Gemittelte Besuche überstehen das Speichern, alte Stände ohne Mittelwerte laden weiter', () => {
  const game = mixedTower();
  game.lift = 2;
  const traffic = createTraffic(game, { seed: 4, cars: 2 });
  run(traffic, TICKS_PER_DAY * 2 + at(14), true);
  game.hour = Math.floor(traffic.tick / TICKS_PER_HOUR);
  const saved = JSON.parse(JSON.stringify(traffic));
  assert.deepEqual(restoreTraffic(game, saved).visitAvg, traffic.visitAvg);
  delete saved.visitAvg;
  assert.ok(restoreTraffic(game, saved));
  saved.visitAvg = { '1:1': -2 };
  assert.equal(restoreTraffic(game, saved), null);
});

test('Zwei Schnellkabinen halten nur in Sky-Lobbys, werden nie gewartet und lassen sich speichern', () => {
  const game = tower(13);
  game.express = 2;
  game.lift = 2;
  const traffic = createTraffic(game, { seed: 2, cars: 2, express: 2, serviceChance: 1 });
  const express = traffic.cars.filter(car => car.express);
  assert.equal(express.length, 2);
  assert.equal(traffic.cars.filter(car => !car.shaft).length, 4);
  for (let i = 0; i < 2 * TICKS_PER_DAY; i++) {
    tick(traffic);
    for (const car of express) {
      assert.ok(!car.service);
      if (car.phase === 'doors') assert.equal(car.floor % 4, 0);
    }
    if (i % 600 === 0) checkInvariants(traffic);
  }
  assert.ok(express.every(car => car.load.length >= 0));
  game.hour = Math.floor(traffic.tick / TICKS_PER_HOUR);
  const restored = restoreTraffic(game, JSON.parse(JSON.stringify(traffic)));
  assert.equal(restored.cars.filter(car => car.express).length, 2);
  game.express = 1;
  assert.equal(restoreTraffic(game, JSON.parse(JSON.stringify(traffic))), null);
  setCars(traffic, 2, 1);
  assert.equal(traffic.cars.filter(car => car.express).length, 2);
});

test('Zwei Schnellkabinen sind im Verkehr nicht schlechter als eine', () => {
  const stats = express => {
    const game = tower(16);
    game.lift = 2;
    game.express = express;
    const traffic = createTraffic(game, { seed: 2, cars: 2, express, serviceChance: 0 });
    run(traffic, 2 * TICKS_PER_DAY);
    return summary(traffic);
  };
  const one = stats(1);
  const two = stats(2);
  assert.ok(two.avgWaitMinutes <= one.avgWaitMinutes, `${two.avgWaitMinutes} > ${one.avgWaitMinutes}`);
  assert.ok(two.giveUps <= one.giveUps);
});

test('Genervte Wartende laufen kurze Strecken über die Treppe, lange nie', () => {
  const game = tower(12);
  const traffic = createTraffic(game, { seed: 1, cars: 1 });
  let stairs = 0;
  for (let i = 0; i < 2 * TICKS_PER_DAY; i++) {
    const before = traffic.day.stairs;
    const waiting = new Map(Object.values(traffic.waiting).flat().map(id => [id, traffic.persons.find(p => p.id === id)]));
    tick(traffic);
    if (traffic.day.stairs > before) {
      for (const [id, person] of waiting) {
        if (person.state === 'walking' && person.stage === 'final' && person.floor !== person.leg.floor) {
          stairs++;
          assert.ok(Math.abs(person.leg.floor - person.floor) <= traffic.config.stairsMax);
          assert.ok(person.stress >= traffic.config.stairsStress, `Stress ${person.stress}`);
          assert.ok(!traffic.waiting[person.floor]?.includes(id));
        }
      }
    }
    if (i % 400 === 0) checkInvariants(traffic);
  }
  assert.ok(stairs > 0);
  checkInvariants(traffic);
});

test('Die Treppe entlastet überlastete Türme und lässt sich abschalten', () => {
  const stats = stairsMax => {
    const traffic = createTraffic(tower(12), { seed: 1, cars: 1, stairsMax });
    run(traffic, 2 * TICKS_PER_DAY);
    return { ...summary(traffic), stairs: traffic.day.stairs + (traffic.lastDay?.stairs ?? 0) };
  };
  const off = stats(0);
  const on = stats(3);
  assert.equal(off.stairs, 0);
  assert.ok(on.stairs > 0);
  assert.ok(on.giveUps < off.giveUps, `${on.giveUps} >= ${off.giveUps}`);
});

test('Das Komfort-Treppenhaus senkt die Absprünge weiter und wirkt auch nach dem Laden', () => {
  const stats = stairwell => {
    const game = tower(12);
    if (stairwell) game.stairwell = true;
    const traffic = createTraffic(game, { seed: 1, cars: 1 });
    run(traffic, 2 * TICKS_PER_DAY);
    return { ...summary(traffic), stairs: traffic.day.stairs + (traffic.lastDay?.stairs ?? 0), config: traffic.config };
  };
  const base = stats(false);
  const comfort = stats(true);
  assert.equal(comfort.config.stairsMax, STAIRWELL_CONFIG.stairsMax);
  assert.ok(comfort.stairs > base.stairs, `${comfort.stairs} <= ${base.stairs}`);
  assert.ok(comfort.giveUps <= base.giveUps);
  const game = tower(6);
  const traffic = createTraffic(game, { seed: 2, cars: 1 });
  game.stairwell = true;
  applyStairs(traffic, game);
  assert.equal(traffic.config.stairsStress, STAIRWELL_CONFIG.stairsStress);
  delete game.stairwell;
  applyStairs(traffic, game);
  assert.equal(traffic.config.stairsMax, 3);
  assert.deepEqual(stairConfig({}), {});
});

test('Alte Verkehrsstände ohne Treppenzähler laden weiter', () => {
  const game = tower(5);
  const traffic = createTraffic(game, { seed: 3, cars: 1 });
  run(traffic, at(10), true);
  game.hour = Math.floor(traffic.tick / TICKS_PER_HOUR);
  const saved = JSON.parse(JSON.stringify(traffic));
  delete saved.day.stairs;
  assert.ok(restoreTraffic(game, saved));
  saved.day.stairs = -1;
  assert.equal(restoreTraffic(game, saved), null);
});

function cinemaTower(floors = 8) {
  const game = tower(floors);
  game.milestone = 5;
  game.floors[floors - 1] = [];
  assert.equal(buildRoom(game, 'cinema', floors - 1, 0), '');
  return game;
}

test('Das Kino lockt Gäste zu festen Vorstellungen, nicht zum Mittagessen', () => {
  const game = cinemaTower();
  const traffic = createTraffic(game, { seed: 2, cars: 2 });
  const cinema = traffic.venues.find(v => v.kind === 'cinema');
  const staff = traffic.persons.filter(p => p.kind === 'cinema');
  assert.equal(staff.length, 4);
  const arrivals = [];
  for (let i = 0; i < TICKS_PER_DAY; i++) {
    const before = traffic.persons.map(p => p.state === 'walking' || p.state === 'waiting' || p.state === 'riding');
    tick(traffic);
    traffic.persons.forEach((p, index) => {
      if (!before[index] || p.kind === 'cinema') return;
      if (p.state === 'idle' && p.floor === cinema.floor && p.x === cinema.x) arrivals.push(Math.floor(traffic.tick / TICKS_PER_MINUTE));
    });
  }
  assert.ok(arrivals.length > 10, String(arrivals.length));
  assert.ok(arrivals.every(minute => (minute >= 18 * 60 + 10 && minute < 19 * 60 + 30) || (minute >= 20 * 60 + 40 && minute < 22 * 60)), arrivals.join());
  const visits = traffic.lastDay.visits[`${cinema.floor}:${cinema.x}`];
  assert.equal(visits, arrivals.length);
});

test('Ein Turm nur mit Kino und ohne Ausflugsziele bleibt stabil', () => {
  const game = newGame();
  game.milestone = 5;
  game.cash = 1e9;
  game.floors = [[], []];
  buildRoom(game, 'cinema', 1, 0);
  const traffic = createTraffic(game, { seed: 1, cars: 1 });
  run(traffic, 2 * TICKS_PER_DAY, true);
  assert.deepEqual(Object.keys(traffic.persons.reduce((kinds, p) => ({ ...kinds, [p.kind]: 1 }), {})), ['cinema']);
});

test('Hausmeister kontrollieren die Hotels viermal am Tag und zählen nicht als Besucher', () => {
  const game = newGame();
  game.cash = 1e9;
  game.milestone = 5;
  game.floors = [[], [], [], []];
  buildRoom(game, 'hotel', 1, 0);
  buildRoom(game, 'hotel', 3, 0);
  buildRoom(game, 'housekeeping', 2, 6);
  const traffic = createTraffic(game, { seed: 3, cars: 1 });
  const staff = traffic.persons.filter(p => p.kind === 'housekeeping');
  assert.equal(staff.length, 2);
  const floors = new Set();
  for (let i = 0; i < TICKS_PER_DAY; i++) {
    tick(traffic);
    for (const p of staff) if (p.state === 'idle' && p.floor !== 2) floors.add(p.floor);
    if (i % 500 === 0) checkInvariants(traffic);
  }
  assert.deepEqual([...floors].sort(), [1, 3]);
  assert.deepEqual(traffic.lastDay.visits, {});
  assert.deepEqual(traffic.visitAvg, {});
  assert.deepEqual(liveStats(traffic).venueFill, {});
});

test('Bewohner von Eigentumswohnungen verhalten sich wie Wohnungsmieter', () => {
  const game = newGame();
  game.milestone = 2;
  game.cash = 1e9;
  game.floors = [[], [], []];
  buildRoom(game, 'condo', 1, 0);
  buildRoom(game, 'flat', 2, 0);
  const traffic = createTraffic(game, { seed: 5, cars: 1 });
  const condo = traffic.persons.filter(p => p.kind === 'condo');
  assert.equal(condo.length, 5);
  assert.ok(condo.every(p => p.state === 'idle' && p.floor === 1));
  run(traffic, 2 * TICKS_PER_DAY, true);
  assert.ok(traffic.day.boardings > 0 || traffic.lastDay.boardings > 0);
});

test('Der Sicherheitsdienst geht dreimal am Tag Streife durch den Turm', () => {
  const game = tower(6);
  game.milestone = 5;
  game.floors[5] = [];
  assert.equal(buildRoom(game, 'security', 5, 0), '');
  const traffic = createTraffic(game, { seed: 4, cars: 1 });
  const guards = traffic.persons.filter(p => p.kind === 'security');
  assert.equal(guards.length, 2);
  const visited = new Set();
  for (let i = 0; i < TICKS_PER_DAY; i++) {
    tick(traffic);
    for (const p of guards) if (p.state === 'idle' && p.floor !== 5) visited.add(p.floor);
    if (i % 600 === 0) checkInvariants(traffic);
  }
  assert.ok(visited.size >= 1);
  assert.deepEqual(traffic.lastDay.visits, {});
});

test('Lokalaufzug und gespeicherter Verkehr bedienen negative Etagen und Spalten', () => {
  const game = { ...newGame(), cash: 100000, milestone: 4 };
  assert.equal(extendWidth(game, 'west'), '');
  assert.equal(digBasement(game), '');
  assert.equal(buildRoom(game, 'cafe', -1, -1), '');
  const traffic = createTraffic(game, { seed: 33 });
  run(traffic, 10 * 60 * TICKS_PER_MINUTE, true);
  assert.ok(traffic.persons.some(person => person.floor === -1));
  assert.ok(traffic.day.boardings > 0);
  assert.equal(moveShaft(game, -1), 'Die Spalte muss auf allen Etagen frei sein.');
  assert.equal(moveShaft(game, 4), '');
  syncPopulation(traffic, game);
  assert.equal(traffic.shaft, 4);
  run(traffic, 20 * TICKS_PER_MINUTE, true);
  game.hour = Math.floor(traffic.tick / TICKS_PER_HOUR);
  const loaded = loadGame(JSON.stringify({ ...game, traffic }));
  const restored = restoreTraffic(loaded, loaded.traffic);
  assert.equal(restored?.shaft, 4);
  assert.deepEqual(restored.cars, traffic.cars);
  assert.ok(restored.persons.some(person => person.roomFloor === -1 && person.roomStart === -1));
});

test('Besuchsmessung unterscheidet einen vollständigen Nulltag und Neubau auf demselben Feld', () => {
  const game = { ...newGame(), cash: 100000, milestone: 4 };
  buildRoom(game, 'cafe', 2, 0);
  const room = game.floors[2].find(item => item.type === 'cafe');
  const traffic = createTraffic(game, { seed: 42 });
  assert.deepEqual(venueMeasurement(traffic, 2, room), { today: null, yesterday: null });
  traffic.tick = TICKS_PER_DAY;
  traffic.lastDay = { ...traffic.day, visits: {} };
  assert.deepEqual(venueMeasurement(traffic, 2, room), { today: 0, yesterday: 0 });
  demolishRoom(game, 2, 0);
  syncPopulation(traffic, game);
  buildRoom(game, 'cafe', 2, 0);
  syncPopulation(traffic, game);
  assert.deepEqual(venueMeasurement(traffic, 2, room), { today: null, yesterday: null });
});

test('Penthaus-Bewohner essen im Haus und gehen ins Kino', () => {
  const game = newGame();
  game.cash = 1e9;
  game.milestone = 5;
  game.floors = Array.from({ length: 12 }, () => []);
  serveUpperFloors(game);
  buildRoom(game, 'penthouse', 11, 0);
  buildRoom(game, 'restaurant', 2, 0);
  buildRoom(game, 'cinema', 3, 0);
  const traffic = createTraffic(game, { seed: 7, cars: 2 });
  const guests = traffic.persons.filter(p => p.kind === 'penthouse');
  assert.equal(guests.length, 3);
  assert.ok(guests.every(p => p.state === 'idle' && p.floor === 11));
  const reached = new Set();
  for (let i = 0; i < 4 * TICKS_PER_DAY; i++) {
    tick(traffic);
    for (const p of guests) if (p.state === 'idle') reached.add(p.floor);
    if (i % 500 === 0) checkInvariants(traffic);
  }
  assert.ok(reached.has(2) || reached.has(3), [...reached].join());
});

test('Nachtclub-Gäste und Personal sind abends vor Mitternacht im Club', () => {
  const game = newGame();
  game.cash = 1e9;
  game.milestone = 5;
  game.floors = Array.from({ length: 4 }, () => []);
  buildRoom(game, 'office', 3, 0);
  buildRoom(game, 'flat', 3, 7);
  buildRoom(game, 'club', 1, 0);
  const traffic = createTraffic(game, { seed: 11, cars: 1 });
  const staff = traffic.persons.filter(p => p.kind === 'club');
  assert.equal(staff.length, 3);
  let inClub = 0;
  let nightGuests = 0;
  for (let i = 0; i < 5 * TICKS_PER_DAY; i++) {
    tick(traffic);
    const minute = Math.floor((traffic.tick % TICKS_PER_DAY) / TICKS_PER_MINUTE);
    if (i % 20 === 0) {
      if (staff.some(p => p.state === 'idle' && p.floor === 1)) inClub++;
      if (minute > 1435 || minute < 5) assert.ok(staff.every(p => p.floor === 0 || p.state === 'away'));
      nightGuests += traffic.persons.filter(p => p.kind !== 'club' && p.floor === 1 && p.state === 'idle').length;
    }
    if (i % 500 === 0) checkInvariants(traffic);
  }
  assert.ok(inClub > 0);
  assert.ok(nightGuests > 0);
});

test('Verkehrsstatistik speichert die größte Warteschlange je Tag mit Etage', () => {
  const game = tower(5);
  const traffic = createTraffic(game, { seed: 7, minute: 23 * 60 });
  runTicks(traffic, TICKS_PER_HOUR);
  assert.deepEqual(traffic.statistics.history, []);
  let peak = null;
  for (let i = 0; i < TICKS_PER_DAY - 1; i++) {
    tick(traffic);
    for (const [level, queue] of Object.entries(traffic.waiting)) {
      const floor = Number(level);
      if (queue.length > (peak?.waiting ?? 0) || (queue.length === peak?.waiting && floor < peak.floor)) {
        peak = { floor, waiting: queue.length };
      }
    }
  }
  assert.ok(peak?.waiting > 0);
  const { boardings, waitSum, giveUps } = traffic.day;
  tick(traffic);
  assert.deepEqual(traffic.statistics.history, [{ day: 1, boardings, waitSum, giveUps, peak }]);

  runTicks(traffic, 7 * TICKS_PER_DAY);
  game.hour = Math.floor(traffic.tick / TICKS_PER_HOUR);
  const restored = restoreTraffic(game, JSON.parse(JSON.stringify(traffic)));
  assert.deepEqual(restored.statistics, traffic.statistics);
  assert.deepEqual(restored.statistics.history.map(entry => entry.day), [2, 3, 4, 5, 6, 7, 8]);
});

test('Zwischenaufzug: Fahrgäste nutzen ihn, Umstiege über den Hauptschacht funktionieren, Zustand bleibt konsistent und speicherbar', () => {
  const game = tower(12, [['office', 0], ['shop', 9]]);
  game.shafts = [{ column: 8, from: 5, to: 10 }];
  const traffic = createTraffic(game, { seed: 4, cars: 1 });
  assert.equal(traffic.cars.filter(car => car.shaft === 1).length, 1);
  assert.deepEqual(traffic.cols, [game.shaft ?? 5, 8]);
  let shuttleRides = 0;
  let transfers = 0;
  for (let step = 0; step < 2 * TICKS_PER_DAY; step++) {
    tick(traffic);
    const shuttle = traffic.cars.find(car => car.shaft === 1);
    if (shuttle.load.length) shuttleRides++;
    assert.ok(shuttle.floor >= 5 && shuttle.floor <= 10, `Kabine außerhalb: ${shuttle.floor}`);
    if (step % 500 === 0) checkInvariants(traffic);
  }
  checkInvariants(traffic);
  assert.ok(shuttleRides > 0, 'Der Zwischenaufzug wurde nie genutzt');
  game.hour = Math.floor(traffic.tick / TICKS_PER_HOUR);
  const saved = JSON.parse(JSON.stringify(traffic));
  const restored = restoreTraffic(game, saved);
  assert.ok(restored);
  run(restored, 200);
  checkInvariants(restored);
  delete game.shafts;
  syncPopulation(restored, game);
  assert.equal(restored.cars.some(car => car.shaft), false);
  run(restored, TICKS_PER_DAY);
  checkInvariants(restored);
});

test('Routenwahl: Zwischenaufzug nur bei Vorteil, bei überfülltem Hauptschacht auch mit Umstieg', () => {
  const t = { ranges: [{ from: 5, to: 10 }], cols: [5, 8], waiting: {} };
  assert.equal(planRoute(t, 6, 9, 5, 5), null);                            // ohne Andrang ist der Umweg zur anderen Spalte unnötig
  assert.equal(planRoute(t, 0, 14, 5, 5), null);                           // Lobby: der Hauptschacht allein ist kürzer
  assert.equal(planRoute(t, 6, 14, 5, 5), null);
  t.waiting['6'] = Array(30).fill(0);                                      // der Hauptschacht ist auf Etage 6 überfüllt
  assert.deepEqual(planRoute(t, 6, 9, 5, 5), [{ shaft: 1, to: 9 }]);
  const mixed = planRoute(t, 6, 14, 5, 5);                                 // erst der Zwischenaufzug, Umstieg irgendwo im gemeinsamen Bereich
  assert.deepEqual(mixed.map(ride => ride.shaft), [1, 0]);
  assert.ok(mixed[0].to >= 7 && mixed[0].to <= 10 && mixed[1].to === 14);
  assert.equal(planRoute({ cols: [5], ranges: [], waiting: {} }, 1, 9, 5, 5), null);
});

test('Routenwahl bei begrenzter Schachthöhe: Umstieg in der Überlappung, auch über zwei Zwischenaufzüge', () => {
  const t = { mainRange: { from: 0, to: 9 }, ranges: [{ from: 8, to: 14 }, { from: 13, to: 19 }], cols: [5, 9, 2], waiting: {} };
  const up = planRoute(t, 0, 12, 5, 5);                                                            // Hauptschacht bis zum Umstieg (8 oder 9), dann weiter
  assert.deepEqual(up.map(ride => ride.shaft), [0, 1]);
  assert.ok(up[0].to >= 8 && up[0].to <= 9 && up[1].to === 12);
  const down = planRoute(t, 12, 0, 5, 5);
  assert.deepEqual(down.map(ride => ride.shaft), [1, 0]);
  assert.ok(down[0].to >= 8 && down[0].to <= 9 && down[1].to === 0);
  const far = planRoute(t, 0, 17, 5, 5);                                                           // drei Fahrten
  assert.deepEqual(far.map(ride => ride.shaft), [0, 1, 2]);
  assert.ok(far[1].to >= 13 && far[1].to <= 14 && far[2].to === 17);
  assert.equal(planRoute(t, 2, 7, 5, 5), null);                                                    // innerhalb der Hauptzone: der Hauptschacht
  const legacy = { mainRange: { from: 0, to: 9 }, ranges: [{ from: 3, to: 5 }], cols: [5, 9], waiting: {} };
  assert.equal(planRoute(legacy, 0, 12, 5, 5), null);                                              // Etage ohne Schacht: Hauptschacht als Rückfall
});

test('Mit begrenzter Schachthöhe fahren Personen über mehrere Schächte bis in den Turm und es bleibt konsistent', () => {
  const game = tower(14);
  assert.ok(game.shafts?.length);
  const traffic = createTraffic(game, { seed: 5, cars: 2 });
  let upperRides = 0;
  for (let step = 0; step < TICKS_PER_DAY; step++) {
    tick(traffic);
    for (const id of traffic.cars.find(car => car.shaft)?.load ?? []) if (traffic.persons.find(p => p.id === id)) upperRides++;
    if (step % 400 === 0) checkInvariants(traffic);
  }
  assert.ok(upperRides > 0, 'Der Zwischenaufzug im oberen Bereich wurde nie genutzt');
  const upper = traffic.persons.filter(p => p.roomFloor >= 11);
  assert.ok(upper.length > 0 && upper.every(p => p.state !== 'riding' || p.ride));
  checkInvariants(traffic);
});

test('Umstiege zwischen Schächten nutzen nur Etagen mit einem durchgängigen Weg', () => {
  const game = {
    ...emptyGame(), floors: Array.from({ length: 14 }, () => []), basements: [[]],
    shafts: [{ column: 9, from: 7, to: 12 }], voids: { 8: [7] },
  };
  const traffic = createTraffic(game);
  assert.deepEqual(planRoute(traffic, 8, 12, 5, 9), [{ shaft: 0, to: 7 }, { shaft: 1, to: 12 }]);

  game.voids[7] = [7];
  syncPopulation(traffic, game);
  assert.equal(planRoute(traffic, 8, 12, 5, 9), null);
});
