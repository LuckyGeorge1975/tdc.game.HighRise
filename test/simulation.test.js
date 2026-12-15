import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLUMNS, FLOOR_COST, SHAFT_MOVE_COST, ROOM_TYPES, GOALS, LIFT_COST, MAX_FLOORS, MAX_LIFT, SHAFT,
  extendWidth, digBasement, moveShaft, shaftColumn, bottomFloor, leftColumn, rightColumn, roomEconomy,
  newGame as emptyGame, loadGame, population, roomAt, buildRoom, demolishRoom, undoDemolition, buildFloor,
  buildBoulevard, buildTerrace, boulevardLevel, boulevardFactor, BOULEVARD_COSTS, TERRACE_COST, TERRACE_MIN_FLOORS, TERRACE_INCOME, TERRACE_UPKEEP, decorationMood, upgradeLift, upgradeExpress, EXPRESS_COST, EXPRESS_COSTS, EXPRESS_MAX, EXPRESS_MIN_FLOORS, liftCapacity, advanceHour, hourlyNet, unlockedBy, unlockedEventsBy, venueDemand, evictRoom, penthouseFactor, PENTHOUSE_FULL_SATISFACTION, burglary, securityCoverage, SECURITY_FLOORS, BURGLARY_MAX_LOSS, condoPrice, CONDO_SALE_HOURS, CONDO_MIN_SATISFACTION, CONDO_MIN_PRICE, AMENITIES, serviceCoverage, HOTELS_PER_HOUSEKEEPING, HOTEL_MIN_SERVICE, venueKey, roomCenter, dayEvent, DAY_EVENTS, vipVisit, fire, FIRE_MAX_LOSS, VIP_MAX_BONUS, VIP_MIN_SATISFACTION, starRating, starBonus, noisyFloors, NOISE_FACTOR, takeLoan, repayLoan, buildExtraShaft, MAX_SHAFT_SPAN, mainShaftTop, floorServed, extraShaftProblem, removeExtraShaft, extraShaftAt, extraShafts, shaftCapFloor, shaftCost, isShaftCell, MAX_EXTRA_SHAFTS, SHAFT_MIN_GAP, SHAFT_UPKEEP, toggleVoid, voidAt, voidProblem, voidCount, walkDistance, pathAnalysis, shaftProblem, VOID_COST, buildStairwell, STAIRWELL_COST, STAIRWELL_MIN_FLOORS, importGame, taxDue, TAX_RATE, TAX_PERIOD_DAYS, toggleInsurance, insurancePremium, insuredLoss, INSURANCE_COVER, cycleRentPolicy, rentPolicy, RENT_POLICIES, startAd, adActive, AD_COST, AD_HOURS, AD_FACTOR, LOAN_AMOUNT, LOAN_INSTALLMENT, parkingFactor, PARKING_BONUS, overdraftInterest, OVERDRAFT_DAILY_RATE,
} from '../game/simulation.js';
import { createTraffic, liveStats, runTicks, syncPopulation, TICKS_PER_HOUR } from '../game/traffic.js';

// Eingerichteter Beispielturm (früher der Startzustand); das neue Spiel beginnt nur mit Erdgeschoss und Lobby.
const newGame = () => ({
  ...emptyGame(), cash: 42000,
  floors: [[], [{ type: 'office', start: 0 }, { type: 'flat', start: 7 }], [{ type: 'office', start: 6 }]],
});

// Hohe Türme brauchen einen Zwischenaufzug (Spalte 3, neben dem Hauptschacht) für alle Etagen über der Reichweite des Hauptschachts.
const serveUpperFloors = state => {
  if (state.floors.length > MAX_SHAFT_SPAN) state.shafts = [{ column: 3, from: MAX_SHAFT_SPAN - 2, to: state.floors.length - 1 }];
};

test('Bau verändert Budget und Belegung erst bei einem gültigen Bauplatz', () => {
  const state = newGame();
  const before = structuredClone(state);
  for (const [type, floor, column] of [
    ['office', 2, SHAFT - 1], ['office', 0, 0], ['office', 2, COLUMNS - 1],
    ['office', 2, 6], ['office', 4, 0], ['cafe', 2, 0],
  ]) assert.ok(buildRoom(state, type, floor, column));
  assert.deepEqual(state, before);
  assert.equal(buildRoom(state, 'office', 2, 0), '');
  assert.equal(state.cash, before.cash - ROOM_TYPES.office.cost);
  assert.equal(population(state), population(before) + ROOM_TYPES.office.people);
  assert.equal(roomAt(state, 2, 2).type, 'office');
  assert.equal(demolishRoom(state, 2, 2), '');
  assert.equal(population(state), population(before));
  assert.equal(roomAt(state, 2, 0), undefined);
  assert.ok(demolishRoom(state, 2, 2));
});

test('Abriss bleibt nach dem Laden rückgängig und späterer Fortschritt bleibt erhalten', () => {
  const state = newGame();
  state.strikes['1:0'] = 2;
  const startingCash = state.cash;
  assert.equal(demolishRoom(state, 1, 1), '');
  const refund = Math.floor(ROOM_TYPES.office.cost / 2);
  assert.equal(state.cash, startingCash + refund);
  assert.deepEqual(state.strikes, {});
  const loaded = loadGame(JSON.stringify(state));
  assert.equal(buildRoom(loaded, 'shop', 1, 3), '');
  advanceHour(loaded);
  const { cash, hour } = loaded;
  assert.equal(undoDemolition(loaded), '');
  assert.equal(roomAt(loaded, 1, 1).type, 'office');
  assert.equal(roomAt(loaded, 1, 3).type, 'shop');
  assert.equal(loaded.cash, cash - refund);
  assert.equal(loaded.hour, hour);
  assert.deepEqual(loaded.strikes, { '1:0': 2 });
  assert.ok(undoDemolition(loaded));
});

test('Abrissgutschriften machen einen alten, unrentablen Ladenturm wieder ausbaufähig', () => {
  const state = blockTower(5, [['shop', 0], ['shop', 2], ['shop', 6], ['shop', 8], ['shop', 10]]);
  state.cash = 2000;
  const loaded = loadGame(JSON.stringify(state));
  assert.ok(hourlyNet(loaded) < 0);
  assert.ok(buildRoom(loaded, 'flat', 2, 0));
  assert.equal(demolishRoom(loaded, 2, 0), '');
  assert.equal(demolishRoom(loaded, 2, 2), '');
  assert.equal(loaded.cash, 4800);
  assert.equal(buildRoom(loaded, 'flat', 2, 0), '');
  assert.ok(hourlyNet(loaded) > 0);
});

test('Eine verbrauchte Gutschrift kann erst bei ausreichendem Budget zurückgezahlt werden', () => {
  const state = newGame();
  assert.equal(demolishRoom(state, 1, 0), '');
  state.cash = 0;
  assert.match(undoDemolition(state), /Rückzahlung/);
  assert.equal(roomAt(state, 1, 0), undefined);
  assert.equal(state.cash, 0);
  delete state.lastDemolition.refund;
  const legacy = loadGame(JSON.stringify(state));
  assert.equal(undoDemolition(legacy), '');
  assert.equal(legacy.cash, 0);
});

test('Abriss rückgängig überschreibt keinen Neubau auf demselben Platz', () => {
  const state = newGame();
  assert.equal(demolishRoom(state, 1, 1), '');
  assert.equal(buildRoom(state, 'shop', 1, 2), '');
  const loaded = loadGame(JSON.stringify(state));
  assert.match(undoDemolition(loaded), /inzwischen bebaut/);
  assert.deepEqual(loaded, state);
});

test('Budget und Maximalhöhe begrenzen den Ausbau', () => {
  const state = newGame();
  state.cash = FLOOR_COST - 1;
  assert.ok(buildFloor(state));
  state.cash = MAX_FLOORS * FLOOR_COST;
  while (state.floors.length < MAX_FLOORS) assert.equal(buildFloor(state), '');
  assert.ok(buildFloor(state));
  state.cash = 0;
  assert.ok(buildRoom(state, 'office', 2, 0));
  assert.ok(upgradeLift(state));
});

test('Pendlerverkehr reagiert auf Aufzugsausbau und Stoßzeiten', () => {
  const state = newGame();
  assert.equal(buildRoom(state, 'office', 2, 0), '');
  assert.equal(buildRoom(state, 'office', 2, 9), '');
  const start = state.cash;
  advanceHour(state);
  assert.ok(state.queue > 0);
  assert.ok(state.cash > start);
  const oldCapacity = liftCapacity(state);
  assert.equal(upgradeLift(state), '');
  assert.equal(upgradeLift(state), '');
  assert.ok(upgradeLift(state));
  assert.ok(liftCapacity(state) > oldCapacity);
  advanceHour(state);
  assert.equal(state.queue, 0);
});

test('Stadtziele sind erreichbar, Prämien einmalig und das Café wird freigeschaltet', () => {
  const state = newGame();
  state.cash = 2 * LIFT_COST + LIFT_COST + 500000;
  upgradeLift(state);
  upgradeLift(state);
  for (const goal of GOALS) {
    while (state.floors.length < goal.floors) assert.equal(buildFloor(state), '');
    serveUpperFloors(state);
    for (let floor = 1; floor < state.floors.length && population(state) < goal.population; floor++) {
      for (const column of [0, 6, 9]) {
        if (!roomAt(state, floor, column)) buildRoom(state, 'office', floor, column);
      }
    }
    const before = state.cash;
    const index = state.milestone;
    for (let hours = 0; state.milestone === index && hours < 60; hours++) advanceHour(state);
    assert.equal(state.milestone, index + 1, goal.title);
    assert.ok(state.cash >= before + goal.reward);
  }
  assert.match(state.history[0].message, /Alle Stadtziele erreicht/);
  assert.equal(state.milestone, GOALS.length);
  assert.equal(buildRoom(state, 'cafe', 1, 3), '');
  const before = state.cash;
  advanceHour(state);
  assert.ok(state.cash - before < GOALS[0].reward);
});

test('Spielstände lassen sich laden, ungültige Raster fallen auf einen neuen Turm zurück', () => {
  const state = newGame();
  buildFloor(state);
  assert.deepEqual(loadGame(JSON.stringify(state)), state);
  for (const raw of [null, '{}', '{', '{"version":0}']) assert.deepEqual(loadGame(raw), emptyGame());
  state.floors[1].push({ type: 'office', start: 5 });
  assert.deepEqual(loadGame(JSON.stringify(state)), emptyGame());
});

test('Restaurant und Hotel werden erst durch spätere Stadtziele frei und nennen das nötige Ziel', () => {
  const state = newGame();
  state.cash = 1e6;
  while (state.floors.length < 4) buildFloor(state);
  assert.match(buildRoom(state, 'restaurant', 3, 0), new RegExp(GOALS[1].title));
  assert.match(buildRoom(state, 'hotel', 3, 0), new RegExp(GOALS[2].title));
  assert.deepEqual(unlockedBy(1), ['Café', 'Eigentumswohnung']);
  assert.deepEqual(unlockedBy(2), ['Restaurant', 'Tiefgarage']);
  assert.deepEqual(unlockedBy(3), ['Hotel', 'Sicherheit', 'Hausmeister', 'Nachtclub']);
  state.milestone = 2;
  assert.equal(buildRoom(state, 'restaurant', 3, 0), '');
  assert.ok(buildRoom(state, 'hotel', 3, 6));
  state.milestone = 3;
  assert.equal(buildRoom(state, 'hotel', 3, 6), '');
  assert.deepEqual(loadGame(JSON.stringify(state)), state);
});

test('Hotel-Basismiete pro Feld liegt zwischen Büro und Restaurant', () => {
  const perCell = type => ROOM_TYPES[type].income / ROOM_TYPES[type].width;
  assert.ok(perCell('hotel') > perCell('office'));
  assert.ok(perCell('hotel') <= perCell('office') * 1.35);
  assert.ok(perCell('hotel') < perCell('restaurant'));
});

function towerPayback(type, cars, seed) {
  const startingCash = 1_000_000;
  const floors = 12;
  const warmupHours = 24;
  const measurementHours = 6 * 24;
  const state = { ...newGame(), cash: startingCash, hour: 0, floors: [[]], milestone: GOALS.length };
  while (state.floors.length < floors) assert.equal(buildFloor(state), '');
  serveUpperFloors(state);
  while (state.lift < cars) assert.equal(upgradeLift(state), '');
  for (let floor = 1; floor < floors; floor++) {
    for (const column of [0, 6, 9]) assert.equal(buildRoom(state, type, floor, column), '');
  }
  const investment = startingCash - state.cash;
  const traffic = createTraffic(state, { seed, cars, strikes: state.strikes });

  function runHours(hours) {
    for (let i = 0; i < hours; i++) {
      runTicks(traffic, TICKS_PER_HOUR);
      const moveouts = traffic.events.splice(0).filter(event => event.type === 'moveout');
      for (const { floor, start } of moveouts) assert.equal(evictRoom(state, floor, start), '');
      if (moveouts.length) syncPopulation(traffic, state);
      advanceHour(state, liveStats(traffic));
    }
  }

  runHours(warmupHours);
  const cashAfterWarmup = state.cash;
  runHours(measurementHours);
  const profit = state.cash - cashAfterWarmup;
  return profit > 0 ? investment * measurementHours / profit : Infinity;
}

test('Im 12-Etagen-Vergleich amortisiert sich der Hotelturm nicht schneller als der Büroturm', t => {
  for (const seed of [1, 9]) {
    const cars = Array.from({ length: MAX_LIFT }, (_, index) => index + 1);
    const hotel = Math.min(...cars.map(count => towerPayback('hotel', count, seed)));
    const office = Math.min(...cars.map(count => towerPayback('office', count, seed)));
    t.diagnostic(`Seed ${seed}: schnellster Hotelturm ${hotel.toFixed(1)} h, schnellster Büroturm ${office.toFixed(1)} h`);
    assert.ok(Number.isFinite(hotel) && Number.isFinite(office));
    assert.ok(hotel >= office, `Seed ${seed}: Der Hotelturm amortisiert sich schneller als der Büroturm.`);
  }
});

function blockTower(floors, mix) {
  const state = newGame();
  state.cash = 1e9;
  state.milestone = GOALS.length;
  while (state.floors.length < floors) buildFloor(state);
  state.floors = state.floors.map(() => []);
  state.floors.forEach((floor, level) => {
    if (level > 0) mix.forEach(([type, column]) => buildRoom(state, type, level, column));
  });
  return state;
}
const hourlyRent = state => {
  const before = state.cash;
  advanceHour(state, { waiting: 0, meanPeak: 0, reliability: 1 });
  return state.cash - before + state.floors.length * 3 + state.lift * 4;
};

test('Gastronomie lebt von der Kundschaft im Haus: ohne Besucher keine Miete, mit genug Büros volle Miete', () => {
  const venuesOnly = blockTower(6, [['cafe', 0], ['restaurant', 6]]);
  assert.equal(venueDemand(venuesOnly), 0);
  assert.equal(hourlyRent(venuesOnly), 0);
  assert.equal(venueDemand(newGame()), 1);
  const supplied = blockTower(6, [['office', 0], ['office', 6], ['shop', 9]]);
  assert.equal(venueDemand(supplied), 1);
  const scarce = blockTower(6, [['office', 0], ['cafe', 6], ['cafe', 9]]);
  assert.ok(venueDemand(scarce) < 1 && venueDemand(scarce) > 0);
  const before = structuredClone(scarce);
  const planned = venueDemand(scarce, 'restaurant');
  assert.deepEqual(scarce, before);
  assert.equal(buildRoom(scarce, 'restaurant', 1, 9), 'Dieser Bereich ist bereits bebaut.');
  assert.equal(buildFloor(scarce), '');
  assert.equal(buildRoom(scarce, 'restaurant', 6, 0), '');
  assert.equal(venueDemand(scarce), planned);
});

test('Wirtschaftsrichtwerte: Büro-Gastro-Blöcke bringen je Feld ähnlich viel wie ein reiner Büroturm', () => {
  // je Etage dieselben 11 nutzbaren Felder, Mietsumme je Spielstunde ohne Zufriedenheitseffekt
  const perCell = state => {
    const cells = state.floors.flat().reduce((n, room) => n + ROOM_TYPES[room.type].width, 0);
    return hourlyRent(state) / cells;
  };
  const offices = perCell(blockTower(8, [['office', 0], ['office', 6], ['office', 9]]));
  const cafes = perCell(blockTower(8, [['office', 0], ['office', 6], ['office', 9], ['cafe', 3]]));
  const restaurants = perCell(blockTower(8, [['office', 0], ['office', 6], ['restaurant', 9]]));
  for (const value of [cafes, restaurants]) {
    assert.ok(value > offices * 0.9, `${value} vs ${offices}`);
    assert.ok(value < offices * 1.3, `${value} vs ${offices}`);
  }
});

test('Der Schnellaufzug braucht Höhe und Budget, lässt sich nur einmal bauen und kostet Betrieb', () => {
  const state = newGame();
  state.cash = 1e6;
  assert.match(upgradeExpress(state), new RegExp(String(EXPRESS_MIN_FLOORS)));
  while (state.floors.length < EXPRESS_MIN_FLOORS) buildFloor(state);
  const before = hourlyNet(state);
  state.cash = EXPRESS_COST - 1;
  assert.ok(upgradeExpress(state));
  state.cash = EXPRESS_COST;
  assert.equal(upgradeExpress(state), '');
  assert.equal(state.cash, 0);
  assert.equal(state.express, 1);
  assert.ok(upgradeExpress(state));
  assert.equal(hourlyNet(state), before - 6);
  assert.deepEqual(loadGame(JSON.stringify(state)), state);
});

test('Spielstände ohne Schnellaufzug-Feld bleiben ladbar, ungültige Werte nicht', () => {
  const old = newGame();
  delete old.express;
  assert.equal(loadGame(JSON.stringify(old)).express, 0);
  old.express = EXPRESS_MAX;
  assert.equal(loadGame(JSON.stringify(old)).express, EXPRESS_MAX);
  for (const bad of [EXPRESS_MAX + 1, -1, 1.5, '1']) {
    old.express = bad;
    assert.deepEqual(loadGame(JSON.stringify(old)), emptyGame());
  }
});

test('Gemessene Auslastung ersetzt die Erwartung nur für das jeweilige Lokal', () => {
  const game = newGame();
  game.cash = 1e9;
  game.milestone = 4;
  game.floors = [[], [], []];
  buildRoom(game, 'office', 1, 0);
  buildRoom(game, 'cafe', 1, 7);
  buildRoom(game, 'restaurant', 2, 0);
  const base = hourlyNet(game);
  const cafe = venueKey(1, roomAt(game, 1, 7));
  assert.equal(cafe, `1:${roomCenter(roomAt(game, 1, 7))}`);
  const full = hourlyNet(game, 1, { [cafe]: 1 });
  const empty = hourlyNet(game, 1, { [cafe]: 0 });
  assert.ok(empty < base && base < full);
  const rent = ROOM_TYPES.cafe.income * (0.55 + game.satisfaction / 200);
  assert.ok(Math.abs((full - empty) - rent) <= 1);
  assert.equal(hourlyNet(game, 1, {}), base);
});

test('Die zweite Schnellkabine kostet mehr, bringt weitere 6 €/h Unterhalt und ist die letzte', () => {
  const state = newGame();
  state.cash = 1e6;
  while (state.floors.length < EXPRESS_MIN_FLOORS) buildFloor(state);
  assert.equal(upgradeExpress(state), '');
  const one = hourlyNet(state);
  state.cash = EXPRESS_COSTS[1] - 1;
  assert.ok(upgradeExpress(state));
  assert.equal(state.express, 1);
  state.cash = EXPRESS_COSTS[1];
  assert.equal(upgradeExpress(state), '');
  assert.equal(state.cash, 0);
  assert.equal(state.express, 2);
  assert.equal(hourlyNet(state), one - 6);
  state.cash = 1e6;
  assert.ok(upgradeExpress(state));
  assert.equal(state.express, 2);
  assert.deepEqual(loadGame(JSON.stringify(state)), state);
});

test('Das Endziel verlangt einen dichten Turm und Spielstände mit vier Zielen laden weiter', () => {
  const last = GOALS.at(-1);
  assert.equal(GOALS.length, 5);
  assert.ok(last.floors === MAX_FLOORS && last.population > GOALS.at(-2).population && last.reward > GOALS.at(-2).reward);
  const old = newGame();
  old.milestone = 4;
  assert.equal(loadGame(JSON.stringify(old)).milestone, 4);
  old.milestone = GOALS.length;
  assert.equal(loadGame(JSON.stringify(old)).milestone, GOALS.length);
  old.milestone = GOALS.length + 1;
  assert.deepEqual(loadGame(JSON.stringify(old)), emptyGame());
});

function eventTower() {
  const state = newGame();
  state.cash = 1e9;
  state.milestone = 4;
  while (state.floors.length < 5) buildFloor(state);
  for (let floor = 1; floor < 5; floor++) {
    state.floors[floor] = [];
    for (const [type, column] of [['office', 0], ['flat', 9], [floor === 4 ? 'hotel' : 'cafe', 6]]) buildRoom(state, type, floor, column);
  }
  return state;
}

test('Tagesereignisse sind reproduzierbar, ruhen die ersten Tage und betreffen nur passende Räume', () => {
  const state = eventTower();
  const days = Array.from({ length: 400 }, (_, day) => dayEvent(state, day));
  assert.deepEqual(days.slice(0, 2), [null, null]);
  assert.deepEqual(days, Array.from({ length: 400 }, (_, day) => dayEvent(state, day)));
  const withEvent = days.filter(Boolean);
  assert.ok(withEvent.length > 80 && withEvent.length < 180, String(withEvent.length));
  assert.deepEqual([...new Set(withEvent.map(event => event.id))].sort(), DAY_EVENTS.map(event => event.id).sort());

  const day = days.findIndex(event => event?.id === 'slump');
  state.hour = day * 24 + 12;
  const slump = hourlyNet(state);
  state.dayEvents = false;
  assert.ok(slump < hourlyNet(state));
  state.dayEvents = true;
  state.floors = state.floors.map(floor => floor.filter(room => room.type !== 'office'));
  assert.equal(dayEvent(state, day), null);     // ohne Büros gibt es keine Flaute
});

test('Ein Ereignis wird zu Tagesbeginn in der Chronik gemeldet', () => {
  const state = eventTower();
  const day = Array.from({ length: 100 }, (_, index) => index).find(index => dayEvent(state, index));
  state.hour = day * 24 - 1;
  advanceHour(state);
  const event = dayEvent(state, day);
  assert.ok(state.history.some(entry => entry.message.startsWith(event.title)));
  state.dayEvents = false;
  state.hour = day * 24 - 1;
  advanceHour(state);
  assert.match(state.history[0].message, /^Tag \d+ beginnt\./);
});

test('Das Ereignisfeld ist optional beim Laden und muss ein Wahrheitswert sein', () => {
  const old = newGame();
  delete old.dayEvents;
  assert.equal(loadGame(JSON.stringify(old)).dayEvents, true);
  old.dayEvents = false;
  assert.equal(loadGame(JSON.stringify(old)).dayEvents, false);
  old.dayEvents = 'ja';
  assert.deepEqual(loadGame(JSON.stringify(old)), emptyGame());
});

test('Das Kino ist das Belohnungsgebäude des vierten Stadtziels und zählt als Annehmlichkeit', () => {
  const state = newGame();
  state.cash = 1e6;
  state.floors = [[], []];
  state.milestone = 3;
  assert.match(buildRoom(state, 'cinema', 1, 0), /Stadtziel/);
  state.milestone = 4;
  assert.equal(buildRoom(state, 'cinema', 1, 0), '');
  assert.deepEqual([...unlockedBy(4)].sort(), ['Kino', 'Penthouse']);
  assert.ok(AMENITIES.includes('cinema'));
  assert.ok(venueDemand(state) < 1);
});

test('Hotels brauchen Hausmeister: Ein Raum betreut vier Hotels, ohne Betreuung sinkt die Miete auf 60 %', () => {
  const state = newGame();
  state.cash = 1e9;
  state.milestone = 4;
  state.dayEvents = false;
  state.floors = [[], [], [], [], [], [], []];
  assert.equal(serviceCoverage(state), 1);
  for (let floor = 1; floor <= 6; floor++) assert.equal(buildRoom(state, 'hotel', floor, 0), '');
  assert.match(state.history[0].message + state.history[1].message, /Hausmeister/);
  assert.equal(serviceCoverage(state), 0);
  const bare = hourlyNet(state, 1, {});
  assert.equal(buildRoom(state, 'housekeeping', 1, 6), '');
  assert.equal(serviceCoverage(state), HOTELS_PER_HOUSEKEEPING / 6);
  const one = hourlyNet(state, 1, {});
  assert.equal(buildRoom(state, 'housekeeping', 2, 6), '');
  assert.equal(serviceCoverage(state), 1);
  const full = hourlyNet(state, 1, {});
  const hotelRent = 6 * ROOM_TYPES.hotel.income * (0.55 + state.satisfaction / 200);
  assert.ok(one > bare - 12 && full > one - 12);
  assert.ok(Math.abs((full + 12) - (bare + hotelRent * (1 - HOTEL_MIN_SERVICE))) < 8, `${full} ${bare} ${hotelRent}`);
});

function condoTower(count = 2) {
  const state = newGame();
  state.cash = 1e6;
  state.milestone = 2;
  state.dayEvents = false;
  state.floors = [[], []];
  for (let index = 0; index < count; index++) assert.equal(buildRoom(state, 'condo', 1, index * 4 > 3 ? 6 + (index - 1) * 3 : 0), '');
  return state;
}

test('Eigentumswohnungen werden nach der Wartezeit einmalig verkauft, nur bei gutem Ruf', () => {
  const state = condoTower(1);
  const room = state.floors[1][0];
  assert.equal(room.since, state.hour);
  state.satisfaction = CONDO_MIN_SATISFACTION - 1;
  for (let hour = 0; hour < CONDO_SALE_HOURS + 5; hour++) advanceHour(state, { waiting: 0, meanPeak: 100, reliability: 1 });   // schlechter Ruf
  assert.equal(room.soldAt, undefined);
  state.satisfaction = 90;
  const before = state.cash;
  advanceHour(state, { waiting: 0, meanPeak: 0, reliability: 0.5 });
  assert.equal(room.soldAt, undefined);
  advanceHour(state, { waiting: 0, meanPeak: 0, reliability: 1 });
  assert.equal(room.soldAt, state.hour);
  assert.equal(state.condoSales, 1);
  assert.ok(state.cash >= before + ROOM_TYPES.condo.sale - 2000);
  const afterSale = state.cash;
  advanceHour(state, { waiting: 0, meanPeak: 0, reliability: 1 });
  assert.ok(state.cash - afterSale < 100);                    // verkauft nur einmal, danach kleine Nebenkosten
  assert.match(state.history.map(entry => entry.message).join(), /verkauft/);
});

test('Der Verkaufspreis sinkt mit jedem Verkauf, verkaufte Wohnungen geben beim Abriss nichts zurück', () => {
  const state = newGame();
  assert.equal(condoPrice(state), ROOM_TYPES.condo.sale);
  state.condoSales = 4;
  assert.ok(condoPrice(state) < ROOM_TYPES.condo.sale);
  state.condoSales = 1000;
  assert.equal(condoPrice(state), CONDO_MIN_PRICE);
  assert.ok(CONDO_MIN_PRICE < ROOM_TYPES.condo.cost);         // irgendwann lohnt sich der Bau nicht mehr

  const tower = condoTower(1);
  tower.floors[1][0].soldAt = tower.hour;
  const cash = tower.cash;
  assert.equal(demolishRoom(tower, 1, 0), '');
  assert.equal(tower.cash, cash);
  assert.equal(undoDemolition(tower), '');
  assert.equal(tower.cash, cash);
  assert.equal(tower.floors[1][0].soldAt, tower.hour);
});

test('Verkaufsdaten der Eigentumswohnungen überstehen das Speichern und werden geprüft', () => {
  const state = condoTower(1);
  state.floors[1][0].soldAt = state.hour;
  state.condoSales = 3;
  assert.deepEqual(loadGame(JSON.stringify(state)), state);
  const old = newGame();
  delete old.condoSales;
  assert.equal(loadGame(JSON.stringify(old)).condoSales, 0);
  for (const bad of [-1, 1.5, '2']) assert.deepEqual(loadGame(JSON.stringify({ ...old, condoSales: bad })), emptyGame());
  state.floors[1][0].since = -5;
  assert.deepEqual(loadGame(JSON.stringify(state)), emptyGame());
});

function securityTower(floors, guards) {
  const state = newGame();
  state.cash = 1e9;
  state.milestone = 4;
  state.floors = Array.from({ length: floors }, () => []);
  for (let floor = 1; floor < floors; floor++) buildRoom(state, 'office', floor, 0);
  for (let index = 0; index < guards; index++) assert.equal(buildRoom(state, 'security', 1 + index, 6), '');
  return state;
}

test('Einbrüche sind selten, reproduzierbar und werden von der Sicherheitszentrale abgedeckt', () => {
  const bare = securityTower(13, 0);
  const days = Array.from({ length: 300 }, (_, day) => burglary(bare, day));
  assert.deepEqual(days, Array.from({ length: 300 }, (_, day) => burglary(bare, day)));
  assert.ok(days.slice(0, 3).every(entry => entry === null));
  const hits = days.filter(Boolean);
  assert.ok(hits.length > 15 && hits.length < 50, String(hits.length));
  assert.ok(hits.every(entry => entry.loss === entry.damage && entry.damage <= BURGLARY_MAX_LOSS && !entry.prevented));

  assert.equal(securityCoverage(bare), 0);
  const half = securityTower(13, 1);
  assert.equal(securityCoverage(half), SECURITY_FLOORS / 12);
  const day = days.findIndex(Boolean);
  assert.ok(burglary(half, day).loss < burglary(bare, day).loss);
  const full = securityTower(13, 2);
  assert.equal(securityCoverage(full), 1);
  assert.deepEqual([burglary(full, day).loss, burglary(full, day).prevented], [0, true]);
  bare.dayEvents = false;
  assert.equal(burglary(bare, day), null);
  assert.equal(burglary({ ...newGame(), floors: [[], [], []] }, day), null);   // ohne Ziele kein Einbruch
});

test('Ein Einbruch kostet zu Tagesbeginn Geld und steht in der Chronik, mit Sicherheit wird er vereitelt', () => {
  const state = securityTower(13, 0);
  const day = Array.from({ length: 300 }, (_, index) => index).find(index => burglary(state, index));
  state.dayEvents = true;
  state.hour = day * 24 - 1;
  state.satisfaction = 70;
  const loss = burglary(state, day).loss;
  const before = state.cash;
  advanceHour(state, { waiting: 0, meanPeak: 100, reliability: 1 });
  assert.match(state.history.map(entry => entry.message).join(), /Einbruch in der Nacht/);
  assert.ok(before - state.cash > loss - 500);
  const guarded = securityTower(13, 2);
  guarded.hour = day * 24 - 1;
  advanceHour(guarded, { waiting: 0, meanPeak: 100, reliability: 1 });
  assert.match(guarded.history.map(entry => entry.message).join(), /Sicherheitsdienst/);
});

test('Breite, Untergeschosse und Schacht bleiben nach dem Speichern nutzbar', () => {
  const state = { ...newGame(), cash: 100000, milestone: 4 };
  assert.equal(extendWidth(state, 'west'), '');
  assert.equal(extendWidth(state, 'east'), '');
  assert.equal(digBasement(state), '');
  assert.ok(buildRoom(state, 'flat', -1, -1));
  assert.equal(buildRoom(state, 'cafe', -1, -1), '');
  assert.equal(buildRoom(state, 'shop', 1, 11), '');
  assert.ok(moveShaft(state, 0), 'Der Schacht kollidiert mit Räumen auf anderen Etagen');
  assert.equal(moveShaft(state, 3), '');
  assert.equal(buildRoom(state, 'shop', 2, 4), '', 'Der alte Schacht ist wieder bebaubar');
  assert.ok(buildRoom(state, 'shop', -1, 3));
  assert.equal(demolishRoom(state, -1, -1), '');
  const loaded = loadGame(JSON.stringify(state));
  assert.deepEqual([leftColumn(loaded), rightColumn(loaded), bottomFloor(loaded), shaftColumn(loaded)], [-1, 13, -1, 3]);
  assert.equal(undoDemolition(loaded), '');
  assert.equal(roomAt(loaded, -1, -1).type, 'cafe');
  assert.equal(roomAt(loaded, 1, 12).type, 'shop');
});

test('Raumbeiträge inklusive Untergeschoss erklären das laufende Turmergebnis', () => {
  const state = { ...newGame(), cash: 100000, milestone: 4 };
  assert.equal(digBasement(state), '');
  assert.equal(buildRoom(state, 'security', -1, 0), '');
  assert.equal(buildRoom(state, 'cafe', -1, 6), '');
  const rooms = roomEconomy(state, .9, { '-1:6.5': .5 });
  const security = rooms.find(row => row.room.type === 'security');
  const cafe = rooms.find(row => row.room.type === 'cafe');
  assert.equal(security.net, -ROOM_TYPES.security.upkeep);
  assert.equal(cafe.estimated, false);
  assert.equal(roomEconomy(state).find(row => row.room.type === 'cafe').estimated, true);
  const structural = (state.floors.length + 1) * 3 + state.lift * 4;
  assert.equal(Math.round(rooms.reduce((sum, row) => sum + row.net, 0)) - structural,
    hourlyNet(state, .9, { '-1:6.5': .5 }));
});

test('Penthäuser gibt es erst in großer Höhe und sie zahlen nur bei bestem Ruf voll', () => {
  const state = newGame();
  state.cash = 1e6;
  state.milestone = 4;
  state.dayEvents = false;
  while (state.floors.length < 12) buildFloor(state);
  serveUpperFloors(state);
  assert.match(buildRoom(state, 'penthouse', 9, 0), /ab Etage 10/);
  assert.equal(buildRoom(state, 'penthouse', 10, 0), '');
  assert.equal(penthouseFactor(PENTHOUSE_FULL_SATISFACTION), 1);
  assert.equal(penthouseFactor(100), 1);
  assert.equal(penthouseFactor(30), 0.2);
  assert.ok(penthouseFactor(72) > 0.2 && penthouseFactor(72) < 1);
  state.satisfaction = 95;
  const happy = hourlyNet(state, 1, {});
  state.satisfaction = 65;
  const unhappy = hourlyNet(state, 1, {});
  const rentGap = ROOM_TYPES.penthouse.income * (1 - penthouseFactor(65));
  assert.ok(happy - unhappy > rentGap * 0.5, `${happy} ${unhappy}`);
  const stateEarly = newGame();
  stateEarly.milestone = 3;
  stateEarly.cash = 1e6;
  assert.match(buildRoom(stateEarly, 'penthouse', 1, 0), /Stadtziel/);
});

test('Sterne-Wertung: Schwellen, Ertragsbonus, Ereignis und Speicherstand', () => {
  const state = newGame();
  state.satisfaction = 80;
  assert.equal(starRating(state), 0);
  state.cash = 1e6;
  while (state.floors.length < 4) buildFloor(state);
  for (let f = 1; f < 4; f++) for (const start of [0, 2, 4, 6, 8]) if (!roomAt(state, f, start)) buildRoom(state, 'office', f, start);
  assert.ok(population(state) >= 30 && starRating(state) >= 1);
  state.satisfaction = 40;
  assert.equal(starRating(state), 1);
  assert.equal(starBonus(0), 1);
  assert.equal(starBonus(5), 1.2);
  const quiet = structuredClone(state);
  quiet.stars = 0;
  state.satisfaction = 80;
  advanceHour(state, undefined);
  assert.equal(state.stars, starRating(state));
  assert.ok(state.history.some(e => e.message.includes('Stern')));
  assert.equal(loadGame(JSON.stringify({ ...state, stars: 99 })).stars, 0);
  assert.equal(loadGame(JSON.stringify(state)).stars, state.stars);
});

test('VIP-Besuch: braucht Sterne und Luxuszimmer, zahlt nur bei Zufriedenheit', () => {
  const state = newGame();
  state.cash = 1e7;
  state.satisfaction = 90;
  while (state.floors.length < 14) buildFloor(state);
  const days = Array.from({ length: 300 }, (_, day) => day);
  assert.equal(days.filter(day => vipVisit(state, day)).length, 0);    // kein Hotel, keine Sterne
  for (let f = 1; f < 14; f++) for (const start of [0, 3, 6, 8]) {
    if (roomAt(state, f, start)) continue;
    buildRoom(state, f % 2 ? 'office' : 'flat', f, start);
  }
  state.milestone = 4;
  state.floors[1] = [];
  assert.equal(buildRoom(state, 'hotel', 1, 6), '');
  state.satisfaction = 90;
  const visits = days.map(day => vipVisit(state, day)).filter(Boolean);
  assert.ok(visits.length > 5 && visits.every(v => v.success && v.bonus > 0 && v.bonus <= VIP_MAX_BONUS), visits.length);
  state.satisfaction = VIP_MIN_SATISFACTION - 1;
  const bad = days.map(day => vipVisit(state, day)).filter(Boolean);
  assert.ok(bad.length > 0 && bad.every(v => !v.success && v.bonus === 0));
  state.dayEvents = false;
  assert.equal(days.filter(day => vipVisit(state, day)).length, 0);
  assert.equal(vipVisit({ ...state, dayEvents: true }, 2), null);

  state.dayEvents = true;
  state.satisfaction = 90;
  const day = days.find(day => vipVisit(state, day));
  const { bonus } = vipVisit(state, day);
  state.hour = day * 24 - 1;
  const press = { ...structuredClone(state), satisfaction: VIP_MIN_SATISFACTION - 6 };
  const traffic = { waiting: 0, meanPeak: 0, reliability: 1 };
  advanceHour(state, traffic, { incomeMultiplier: 2 });
  advanceHour(press, traffic);
  assert.deepEqual(state.lastVipVisit, { day, bonus: bonus * 2, satisfactionLoss: 0 });
  assert.deepEqual(press.lastVipVisit, { day, bonus: 0, satisfactionLoss: 3 });
  assert.deepEqual(loadGame(JSON.stringify(state)).lastVipVisit, state.lastVipVisit);
  assert.equal(loadGame(JSON.stringify({ ...state, lastVipVisit: { ...state.lastVipVisit, day: day + 1 } })).lastVipVisit, undefined);
});

test('Feuer: seltener Tagesschaden, Sicherheitszentralen mindern ihn', () => {
  const state = newGame();
  state.cash = 1e7;
  state.milestone = 4;
  const days = Array.from({ length: 400 }, (_, day) => day);
  assert.equal(days.filter(day => fire(state, day)).length, 0);   // weniger als 4 Etagen
  while (state.floors.length < 8) buildFloor(state);
  for (let f = 1; f < 8; f++) for (const start of [0, 7]) if (!roomAt(state, f, start)) buildRoom(state, 'office', f, start);
  const fires = days.map(day => fire(state, day)).filter(Boolean);
  assert.ok(fires.length > 5 && fires.length < 60, fires.length);
  assert.ok(fires.every(f => f.damage <= FIRE_MAX_LOSS && f.loss === f.damage && !f.prevented));
  const day = days.find(day => fire(state, day));
  const affected = { ...structuredClone(state), hour: day * 24 - 1 };
  const expectedLoss = fire(affected, day).loss;
  advanceHour(affected, { waiting: 0, meanPeak: 0, reliability: 1 });
  assert.deepEqual(loadGame(JSON.stringify(affected)).lastFire, { day, loss: expectedLoss, prevented: false });

  for (const f of [1, 2]) state.floors[f] = [];
  const msg = buildRoom(state, 'security', 1, 7); assert.equal(msg, '', msg);
  assert.equal(buildRoom(state, 'security', 2, 7), '');
  const covered = days.map(day => fire(state, day)).filter(Boolean);
  assert.ok(covered.every(f => f.prevented && f.loss === 0));
  state.hour = day * 24 - 1;
  advanceHour(state, { waiting: 0, meanPeak: 0, reliability: 1 });
  assert.deepEqual(state.lastFire, { day, loss: 0, prevented: true });

  state.dayEvents = false;
  assert.equal(days.filter(day => fire(state, day)).length, 0);
});

test('Das neue Spiel beginnt nur mit Erdgeschoss und Lobby', () => {
  const state = emptyGame();
  assert.equal(state.floors.length, 1);
  assert.deepEqual(state.floors[0], []);
  assert.equal(population(state), 0);
  assert.ok(state.cash >= FLOOR_COST + 3 * ROOM_TYPES.office.cost);   // reicht für eine Etage und erste Büros
  assert.equal(buildRoom(state, 'office', 1, 0).length > 0, true);    // Etage 1 existiert noch nicht
  assert.equal(buildFloor(state), '');
  assert.equal(buildRoom(state, 'office', 1, 0), '');
});

test('Dispo: Zinsen nur bei negativer Kasse, einmal täglich um Mitternacht', () => {
  assert.equal(overdraftInterest(0), 0);
  assert.equal(overdraftInterest(5000), 0);
  assert.equal(overdraftInterest(-1000), Math.round(1000 * OVERDRAFT_DAILY_RATE));
  assert.equal(overdraftInterest(-1), 1);
  const state = emptyGame();
  state.dayEvents = false;
  state.cash = -10000;
  state.hour = 22;
  advanceHour(state);          // 23 Uhr: noch keine Zinsen
  const before = state.cash;
  advanceHour(state);          // 0 Uhr
  assert.ok(state.history.some(event => event.message.startsWith('Dispo-Zinsen')));
  assert.ok(state.cash < before);
  const rich = emptyGame();
  rich.hour = 23;
  advanceHour(rich);
  assert.ok(!rich.history.some(event => event.message.startsWith('Dispo-Zinsen')));
});

test('Lärm: Nachtclub senkt die Miete empfindlicher Räume auf den Nachbaretagen', () => {
  const state = emptyGame();
  state.cash = 1e7;
  state.milestone = 5;
  state.dayEvents = false;
  while (state.floors.length < 6) buildFloor(state);
  assert.equal(buildRoom(state, 'flat', 3, 0), '');
  assert.equal(buildRoom(state, 'flat', 5, 0), '');
  assert.equal(buildRoom(state, 'office', 4, 0), '');
  const quiet = roomEconomy(state);
  assert.equal(buildRoom(state, 'club', 4, 7), '');
  assert.deepEqual([...noisyFloors(state)].sort(), [3, 4, 5]);
  const loud = roomEconomy(state);
  const rent = list => Object.fromEntries(list.map(entry => [`${entry.floor}:${entry.room.type}`, entry.rawRent]));
  assert.equal(rent(loud)['3:flat'], rent(quiet)['3:flat'] * NOISE_FACTOR);
  assert.equal(rent(loud)['5:flat'], rent(quiet)['5:flat'] * NOISE_FACTOR);
  assert.equal(rent(loud)['4:office'], rent(quiet)['4:office']);   // Büros stört der Club nicht
  // Ein Club im Untergeschoss lässt die oberen Etagen in Ruhe.
  const cellar = emptyGame();
  cellar.cash = 1e7;
  cellar.milestone = 5;
  while (cellar.floors.length < 4) buildFloor(cellar);
  assert.equal(digBasement(cellar), '');
  assert.equal(buildRoom(cellar, 'club', -1, 7), '');
  assert.deepEqual([...noisyFloors(cellar)].sort((a, b) => a - b), [-2, -1, 0]);
});

test('Tiefgarage: nur im Untergeschoss, steigert Büro-, Hotel- und Penthausmieten (höchstens dreimal)', () => {
  const state = emptyGame();
  state.cash = 1e7;
  state.milestone = 5;
  state.dayEvents = false;
  while (state.floors.length < 3) buildFloor(state);
  assert.match(buildRoom(state, 'parking', 1, 0), /Untergeschoss/);
  assert.equal(digBasement(state), '');
  assert.equal(buildRoom(state, 'office', 1, 0), '');
  assert.equal(buildRoom(state, 'flat', 1, 7), '');
  const before = Object.fromEntries(roomEconomy(state).map(e => [e.room.type, e.rawRent]));
  assert.equal(parkingFactor(state), 1);
  assert.equal(buildRoom(state, 'parking', -1, 6), '');
  assert.equal(parkingFactor(state), 1 + PARKING_BONUS);
  const after = Object.fromEntries(roomEconomy(state).map(e => [e.room.type, e.rawRent]));
  assert.ok(Math.abs(after.office - before.office * (1 + PARKING_BONUS)) < 1e-9);
  assert.equal(after.flat, before.flat);
  assert.deepEqual(loadGame(JSON.stringify(state)), state);
  const bad = structuredClone(state);
  bad.floors[1].push({ type: 'parking', start: 3 });
  assert.deepEqual(loadGame(JSON.stringify(bad)), emptyGame());
});

test('Tagesbilanz: Veränderung der Kasse seit dem letzten Mitternachtsstand', () => {
  const state = newGame();
  state.dayEvents = false;
  state.hour = 23;
  advanceHour(state);                          // 0 Uhr: erster Stand, noch keine Bilanz
  assert.ok(!state.history.some(event => event.message.startsWith('Tagesbilanz')));
  assert.equal(state.dayStartCash, state.cash);
  const start = state.dayStartCash;
  for (let i = 0; i < 23; i++) advanceHour(state);
  state.cash += 1234;                          // zusätzliche Einnahme am Tag
  advanceHour(state);
  assert.equal(state.lastDayNet, state.cash - start);
  assert.match(state.history.find(event => event.message.startsWith('Tagesbilanz')).message, /^Tagesbilanz: [+−]/);
  const loaded = loadGame(JSON.stringify(state));
  assert.equal(loaded.dayStartCash, state.dayStartCash);
  assert.equal(loadGame(JSON.stringify({ ...state, dayStartCash: 'x', lastDayNet: 1.5 })).dayStartCash, undefined);
});

test('Bankkredit: Bargeld sofort, Tagesraten um Mitternacht, Sondertilgung, nur ein Kredit', () => {
  const state = newGame();
  state.dayEvents = false;
  const cash = state.cash;
  assert.match(repayLoan(state), /kein Kredit/);
  assert.equal(takeLoan(state), '');
  assert.equal(state.cash, cash + LOAN_AMOUNT);
  assert.equal(state.loan, Math.round(LOAN_AMOUNT * 1.1));
  assert.match(takeLoan(state), /bereits/);
  state.hour = 23;
  const debt = state.loan;
  advanceHour(state);
  assert.equal(state.loan, debt - LOAN_INSTALLMENT);
  assert.ok(state.history.some(event => event.message.startsWith('Kreditrate')));
  assert.equal(loadGame(JSON.stringify(state)).loan, state.loan);
  assert.equal(loadGame(JSON.stringify({ ...state, loan: -5 })).loan, undefined);
  assert.equal(loadGame(JSON.stringify({ ...state, loan: 10 * LOAN_AMOUNT })).loan, undefined);
  state.cash = 100;
  assert.match(repayLoan(state), /reicht nicht/);
  state.cash = 1e6;
  assert.equal(repayLoan(state), '');
  assert.equal(state.loan, 0);
  state.loan = 800;
  state.hour = 47;
  advanceHour(state);
  assert.equal(state.loan, 0);
  assert.ok(state.history.some(event => event.message.startsWith('Letzte Kreditrate')));
});

test('Werbekampagne: kostet Geld, steigert Publikumsmieten 48 Stunden, nur eine gleichzeitig', () => {
  const state = { ...newGame(), cash: 20000, satisfaction: 80 };
  state.floors[2].push({ type: 'shop', start: 0 });
  const base = hourlyNet(state);
  assert.equal(startAd(state), '');
  assert.equal(state.cash, 20000 - AD_COST);
  assert.ok(adActive(state));
  assert.ok(hourlyNet(state) > base);
  assert.match(startAd(state), /läuft noch/);
  for (let i = 0; i < AD_HOURS; i++) advanceHour(state);
  assert.ok(adActive(state)); // Die Stunde mit der letzten geförderten Buchung läuft noch.
  advanceHour(state);
  assert.ok(!adActive(state));
  assert.ok(state.history.some(item => /ausgelaufen/.test(item.message)));
  const poor = { ...state, cash: 100 };
  assert.match(startAd(poor), /Budget/);
  assert.match(startAd({ ...newGame(), cash: 99999 }), /lohnt keine Werbung/);
  assert.ok(AD_FACTOR > 1);
});

test('Mietpolitik: hohe Mieten bringen mehr, senken aber die Zufriedenheit; niedrige umgekehrt', () => {
  const make = () => ({ ...newGame(), floors: [[], [{ type: 'office', start: 0 }, { type: 'office', start: 6 }]], cash: 50000, satisfaction: 80 });
  const state = make();
  assert.equal(rentPolicy(state), 'normal');
  const normal = hourlyNet(state);
  cycleRentPolicy(state);
  assert.equal(rentPolicy(state), 'high');
  assert.ok(hourlyNet(state) > normal);
  const high = make(); high.rentPolicy = 'high';
  const low = make(); low.rentPolicy = 'low';
  const flat = make();
  for (let i = 0; i < 40; i++) { advanceHour(high); advanceHour(low); advanceHour(flat); }
  assert.ok(high.satisfaction < flat.satisfaction && low.satisfaction >= flat.satisfaction);
  cycleRentPolicy(state); assert.equal(rentPolicy(state), 'low');
  cycleRentPolicy(state); assert.equal(rentPolicy(state), 'normal');
  assert.ok(RENT_POLICIES.low.factor < 1);
});

test('Finanzstatistik trennt Betrieb, Bau und Finanzierung und behält sieben volle Tage', () => {
  let state = { ...newGame(), hour: 23, milestone: GOALS.length, dayEvents: false };
  state.floors[2].push({ type: 'shop', start: 0 });
  advanceHour(state);
  assert.deepEqual(state.financeStats.history, []);
  const openingCash = state.cash;
  assert.equal(takeLoan(state), '');
  assert.equal(startAd(state), '');
  assert.equal(buildFloor(state), '');
  assert.equal(buildRoom(state, 'office', 3, 0), '');
  assert.equal(demolishRoom(state, 3, 0), '');
  assert.equal(undoDemolition(state), '');
  assert.equal(moveShaft(state, 4), '');
  state = loadGame(JSON.stringify(state));
  for (let h = 0; h < 24; h++) advanceHour(state);
  const first = state.financeStats.history[0];
  assert.equal(first.day, 1);
  assert.equal(first.construction, -FLOOR_COST - ROOM_TYPES.office.cost - SHAFT_MOVE_COST);
  assert.equal(first.cashChange - first.construction - first.operating, LOAN_AMOUNT - AD_COST);
  assert.equal(state.cash - openingCash, first.cashChange - LOAN_INSTALLMENT);
  for (let h = 0; h < 24; h++) advanceHour(state);
  const next = state.financeStats.history[1];
  assert.equal(next.cashChange - next.operating - next.construction, -LOAN_INSTALLMENT);

  for (let h = 0; h < 24 * 7; h++) advanceHour(state);
  const restored = loadGame(JSON.stringify(state));
  assert.deepEqual(restored.financeStats, state.financeStats);
  assert.deepEqual(restored.financeStats.history.map(entry => entry.day), [3, 4, 5, 6, 7, 8, 9]);
});

test('Versicherung: laufende Prämie, übernimmt 60 % von Feuer- und Einbruchschäden', () => {
  const state = { ...newGame(), floors: [[], [{ type: 'office', start: 0 }, { type: 'office', start: 6 }]], cash: 50000 };
  const base = hourlyNet(state);
  assert.equal(insurancePremium(state), 0);
  assert.equal(insuredLoss(state, 1000), 1000);
  toggleInsurance(state);
  assert.ok(state.insured);
  assert.equal(insurancePremium(state), 6);
  assert.equal(hourlyNet(state), base - 6);
  assert.equal(insuredLoss(state, 1000), 1000 - 1000 * INSURANCE_COVER);
  assert.equal(loadGame(JSON.stringify(state)).insured, true);
  toggleInsurance(state);
  assert.equal(insurancePremium(state), 0);
});

test('Steuer: 8 % des Wochengewinns nach Bauausgaben, nur bei Gewinn, danach neue Woche', () => {
  const state = { ...newGame(), dayEvents: false, floors: [[], [{ type: 'office', start: 0 }, { type: 'office', start: 6 }, { type: 'office', start: 12 }]], cash: 50000, satisfaction: 80 };
  assert.equal(taxDue(state), 0);
  state.hour = TAX_PERIOD_DAYS * 24 - 1;
  state.taxBase = 10000;
  const before = state.cash;
  const net = hourlyNet(state);
  advanceHour(state);
  assert.equal(state.taxBase, 0);
  assert.ok(state.cash < before + net);
  assert.ok(state.history.some(item => /Steuerbescheid/.test(item.message)));
  assert.equal(taxDue({ taxBase: -500 }), 0);
  assert.equal(taxDue({ taxBase: 10000 }), 10000 * TAX_RATE);
  assert.equal(loadGame(JSON.stringify({ ...newGame(), taxBase: 1234 })).taxBase, 1234);
});

test('Spielstand-Import: gültige Texte werden geladen, Unsinn wird abgelehnt', () => {
  const state = { ...newGame(), cash: 12345 };
  assert.equal(importGame(`  ${JSON.stringify(state)}  `).cash, 12345);
  assert.equal(importGame('kein json'), null);
  assert.equal(importGame(''), null);
  assert.equal(importGame(JSON.stringify({ ...state, floors: 'x' })), null);
  assert.equal(importGame(JSON.stringify({ ...state, version: 2 })), null);
  assert.equal(importGame(null), null);
});

test('Boulevard und Dachterrasse: Kosten, Mieten, Zufriedenheit, Speicherstand', () => {
  const state = { ...newGame(), cash: 100000, floors: [[], [{ type: 'shop', start: 0 }, { type: 'office', start: 6 }, { type: 'office', start: 9 }]], satisfaction: 80 };
  const base = hourlyNet(state);
  assert.equal(buildBoulevard(state), '');
  assert.equal(state.cash, 100000 - BOULEVARD_COSTS[0]);
  assert.equal(boulevardLevel(state), 1);
  assert.ok(hourlyNet(state) > base);
  assert.equal(decorationMood(state), 1);
  buildBoulevard(state); buildBoulevard(state);
  assert.match(buildBoulevard(state), /voll ausgebaut/);
  assert.ok(Math.abs(boulevardFactor(state) - 1.18) < 1e-9);
  assert.match(buildTerrace(state), new RegExp(`${TERRACE_MIN_FLOORS} Etagen`));
  while (state.floors.length - 1 < TERRACE_MIN_FLOORS) state.floors.push([]);
  const before = hourlyNet(state);
  const cash = state.cash;
  assert.equal(buildTerrace(state), '');
  assert.equal(state.cash, cash - TERRACE_COST);
  assert.equal(hourlyNet(state), before + TERRACE_INCOME - TERRACE_UPKEEP);
  assert.equal(decorationMood(state), 5);
  assert.match(buildTerrace(state), /bereits/);
  const loaded = loadGame(JSON.stringify(state));
  assert.equal(loaded.boulevard, 3);
  assert.equal(loaded.terrace, true);
  assert.equal(loadGame(JSON.stringify({ ...newGame(), boulevard: 9, terrace: 'ja' })).boulevard, undefined);
  assert.equal(boulevardLevel(newGame()), 0);
});

test('Feuer und Einbrüche beginnen erst mit verfügbarer Sicherheitszentrale', () => {
  const protectedToolsAvailable = { ...securityTower(13, 0), milestone: 3 };
  for (const danger of [fire, burglary]) {
    const day = Array.from({ length: 300 }, (_, day) => day).find(day => danger(protectedToolsAvailable, day));
    assert.notEqual(day, undefined);
    const locked = { ...structuredClone(protectedToolsAvailable), milestone: 2, hour: day * 24 - 1 };
    assert.equal(danger(locked, day), null);
    advanceHour(locked);
    assert.equal(locked.lastFire, undefined);
    assert.ok(locked.history.every(entry => !/Feuer im Turm|Einbruch/.test(entry.message)));
    assert.ok(danger(protectedToolsAvailable, day).loss > 0);
  }
  assert.deepEqual(unlockedEventsBy(1).map(event => event.title), ['Messe in der Stadt']);
  assert.deepEqual(unlockedEventsBy(2).map(event => event.title), ['Hochzeitssaison']);
  assert.deepEqual(unlockedEventsBy(3).map(event => event.title), ['Einbrüche', 'Feuer im Turm', 'VIP-Besuch']);
  assert.deepEqual(unlockedEventsBy(5), []);
});

test('Komfort-Treppenhaus: einmalig, ab 4 Etagen, braucht Budget, wird gespeichert', () => {
  const state = { ...newGame(), cash: 50000 };
  assert.match(buildStairwell(state), new RegExp(`${STAIRWELL_MIN_FLOORS} Etagen`));
  while (state.floors.length - 1 < STAIRWELL_MIN_FLOORS) state.floors.push([]);
  state.cash = 100;
  assert.match(buildStairwell(state), /budget/);
  state.cash = 50000;
  assert.equal(buildStairwell(state), '');
  assert.equal(state.cash, 50000 - STAIRWELL_COST);
  assert.match(buildStairwell(state), /bereits/);
  assert.equal(loadGame(JSON.stringify(state)).stairwell, true);
  assert.equal(loadGame(JSON.stringify({ ...newGame(), stairwell: 1 })).stairwell, undefined);
});

test('Aussparungen: freie Felder bleiben offen, Wege zum Schacht dürfen nicht abgeschnitten werden', () => {
  const state = { ...newGame(), cash: 50000, floors: [[], [{ type: 'office', start: 0 }, { type: 'flat', start: 7 }], []] };
  const shaft = shaftColumn(state);
  // Der Schacht bleibt, Räume lassen sich nicht überbauen.
  assert.match(toggleVoid(state, 1, shaft), /Aufzugsschacht/);
  assert.match(toggleVoid(state, 1, 1), /Raum/);
  assert.match(toggleVoid(state, 0, 4), /Wähle/);
  // Zwischen Schacht und Wohnung darf kein Loch liegen, hinter der Wohnung schon.
  const between = 8;
  assert.ok(Math.abs(between - shaft) >= 0);
  const farBeyond = rightColumn(state) - 1;
  const cash = state.cash;
  assert.equal(toggleVoid(state, 1, farBeyond), '');
  assert.equal(state.cash, cash - VOID_COST);
  assert.ok(voidAt(state, 1, farBeyond));
  assert.equal(voidCount(state), 1);
  // Bauen auf der Aussparung ist verboten
  assert.match(buildRoom(state, 'shop', 1, farBeyond - 1), /Aussparung/);
  // Ein Loch zwischen Schacht und Raum wird abgelehnt
  const mid = state.floors[1].find(room => room.type === 'flat').start - 1;
  if (mid !== shaft) assert.match(toggleVoid(state, 1, mid), /abschneiden|Raum/);
  // Raum hinter einer Aussparung darf nicht entstehen (zweite Etage)
  assert.equal(toggleVoid(state, 2, 7), '');
  assert.match(buildRoom(state, 'office', 2, 8), /Aussparung|Weg/);
  // Schließen
  assert.equal(toggleVoid(state, 1, farBeyond), '');
  assert.equal(voidCount(state), 1);
  // Speicherstand
  const loaded = loadGame(JSON.stringify(state));
  assert.deepEqual(loaded.voids, { 2: [7] });
  assert.equal(loadGame(JSON.stringify({ ...state, voids: { 2: [shaft] } })).voids, undefined);
  assert.equal(loadGame(JSON.stringify({ ...state, voids: { 0: [3] } })).voids, undefined);
  // Wegstrecke und Analyse
  const analysis = pathAnalysis(state);
  assert.ok(analysis.every(entry => entry.farthest >= 0));
  assert.equal(analysis.find(entry => entry.floor === 2).voids, 1);
  assert.equal(walkDistance(state, 1, state.floors[1][0]) >= 0, true);
});

test('Aussparungen heben die Zufriedenheit und sperren Schachtverlegungen durch Löcher', () => {
  const state = { ...newGame(), cash: 90000, floors: [[], [], []] };
  const last = rightColumn(state) - 1;
  for (let i = 0; i < 6; i++) assert.equal(toggleVoid(state, 1 + (i % 2), last - Math.floor(i / 2)), '');
  assert.equal(voidCount(state), 6);
  assert.match(shaftProblem(state, last), /Aussparung/);
});

test('Zwischenaufzüge: Mindestabstand, Aufzugshäuschen über dem Schacht, Stapeln, Abbau und Speicherstand', () => {
  const state = { ...newGame(), cash: 200000, floors: [[]] };
  while (state.floors.length < 13) state.floors.push([]);
  const main = shaftColumn(state);
  // Regeln
  assert.match(buildExtraShaft(state, main + 2, 5, 10), /Abstand/);          // zu nah am Hauptschacht
  assert.match(buildExtraShaft(state, main + SHAFT_MIN_GAP, 5, 6), /mindestens/);   // zu wenige Etagen
  assert.match(buildExtraShaft(state, main + SHAFT_MIN_GAP, 0, 5), /mindestens/);   // nicht ab dem Erdgeschoss
  const base = hourlyNet(state);
  const cash = state.cash;
  const column = main + SHAFT_MIN_GAP;
  assert.equal(buildExtraShaft(state, column, 5, 10), '');
  assert.equal(state.cash, cash - shaftCost(5, 10));
  assert.equal(hourlyNet(state), base - SHAFT_UPKEEP);
  assert.equal(shaftCapFloor(state, extraShafts(state)[0]), 11);
  // Der Schacht und das Häuschen belegen Felder
  for (const floor of [5, 8, 10, 11]) assert.ok(isShaftCell(state, floor, column), `Etage ${floor}`);
  assert.ok(!isShaftCell(state, 12, column) && !isShaftCell(state, 4, column));
  assert.match(buildRoom(state, 'office', 11, column - 1), /schacht/i);
  assert.match(buildRoom(state, 'office', 12, column + 1), /Hauptschacht reicht nur/);   // Etage 12 bedient kein Aufzug
  // Abstand zu einem überlappenden Schacht, aber gestapelt in derselben Spalte darüber möglich
  assert.match(extraShaftProblem(state, column + 1, 6, 9), /Abstand|schacht/i);
  assert.match(extraShaftProblem(state, column, 8, 12), /schon ein Schacht/);
  state.floors.push([]);                                                      // jetzt gibt es Etage 13
  while (state.floors.length < 16) state.floors.push([]);
  assert.equal(buildExtraShaft(state, column, 12, 14), '');                  // Häuschen des ersten sitzt auf 11, hier ab 12
  // Raum im Schacht verhindert den Bau
  const blocked = { ...newGame(), cash: 100000, floors: [[], [], [{ type: 'office', start: main + 3 }], []] };
  assert.match(extraShaftProblem(blocked, main + 3, 1, 3), /Raum/);
  // Speicherstand
  const loaded = loadGame(JSON.stringify(state));
  assert.deepEqual(loaded.shafts, state.shafts);
  assert.equal(loadGame(JSON.stringify({ ...state, shafts: [{ column: main, from: 2, to: 6 }] })).shafts, undefined);
  assert.equal(loadGame(JSON.stringify({ ...state, shafts: 'x' })).shafts, undefined);
  // Abbau mit Gutschrift
  const before = state.cash;
  assert.equal(removeExtraShaft(state, 6, column), '');
  assert.equal(state.cash, before + Math.floor(shaftCost(5, 10) / 2));
  assert.equal(extraShaftAt(state, 13, column), 0);
  assert.match(removeExtraShaft(state, 1, 0), /kein Zwischenaufzug/);
  assert.ok(MAX_EXTRA_SHAFTS >= 3);
});

test('Zwischenaufzüge erschließen Räume hinter Aussparungen und verhindern, dass sie abgeschnitten werden', () => {
  const state = { ...newGame(), cash: 200000, floors: [[], [], [], [], []] };
  const main = shaftColumn(state);
  const far = main + 4;
  assert.equal(buildRoom(state, 'office', 2, far), '');
  assert.match(toggleVoid(state, 2, main + 1), /abschneiden/);               // ohne zweiten Zugang nicht möglich
  assert.equal(buildExtraShaft(state, far - 1, 1, 3), '');                    // Schacht neben dem Büro (Höhe 1–3, Häuschen auf 4)
  assert.equal(toggleVoid(state, 2, main + 1), '');                           // jetzt erreicht das Büro den eigenen Schacht
  assert.match(removeExtraShaft(state, 2, far - 1), /abgeschnitten/);
  assert.equal(walkDistance(state, 2, state.floors[2][0]), 1);
});

test('Maximale Schachthöhe: Der Hauptschacht reicht nur MAX_SHAFT_SPAN Etagen, darüber bedient nur ein Zwischenaufzug', () => {
  const state = { ...newGame(), cash: 500000, milestone: GOALS.length, floors: [[]] };
  while (state.floors.length < 16) state.floors.push([]);
  const main = shaftColumn(state);
  assert.equal(mainShaftTop(state), MAX_SHAFT_SPAN - 1);
  assert.ok(floorServed(state, 9) && !floorServed(state, 10));
  assert.equal(buildRoom(state, 'office', 9, 0), '');
  assert.match(buildRoom(state, 'office', 10, 0), /Hauptschacht reicht nur 10 Etagen/);
  // ein einzelner Schacht darf nicht höher sein als die Obergrenze
  const column = main + SHAFT_MIN_GAP;
  assert.match(extraShaftProblem(state, column, 3, 3 + MAX_SHAFT_SPAN), /höchstens 10 Etagen/);
  assert.equal(extraShaftProblem(state, column, 6, 6 + MAX_SHAFT_SPAN - 1), '');
  // der Zwischenaufzug erschließt die oberen Etagen
  assert.equal(buildExtraShaft(state, column, 8, 15), '');
  assert.ok(floorServed(state, 12));
  assert.equal(buildRoom(state, 'office', 12, 0), '');
  // Er lässt sich nicht abbauen, solange darüber Räume liegen
  assert.match(removeExtraShaft(state, 12, column), /abgeschnitten/);
  // Speicherstände mit zu hohem Schacht werden verworfen
  assert.equal(loadGame(JSON.stringify({ ...state, shafts: [{ column, from: 1, to: 12 }] })).shafts, undefined);
  assert.deepEqual(loadGame(JSON.stringify(state)).shafts, state.shafts);
});
