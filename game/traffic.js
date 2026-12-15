// Personen- und Aufzugssimulation (Phase 2).
//
// Liest nur das Raster (state.floors) und liefert der Wirtschaft in simulation.js über
// liveStats() Wartende, Spitzenstress und Zuverlässigkeit. Alles hier ist reine Logik ohne DOM und vollständig
// JSON-serialisierbar. Der Zufall kommt aus einem Seeded-PRNG, dessen Zustand im
// Traffic-State liegt, damit gleiche Seeds gleiche Tage ergeben.
//
// Zeit: 1 Tick = 10 Spielsekunden, 1 Tag = 8640 Ticks.
import { SHAFT, extraShafts, ROOM_TYPES, allFloors, leftColumn, rightColumn, bottomFloor, mainShaftTop, shaftColumn, shaftTransferOpen, roomCenter, EXPRESS_EVERY, isExpressStop, isWeekend, population, roomAt } from './simulation.js';
import { captureQueuePeak, closeTrafficDay, newTrafficStats, restoreTrafficStats } from './statistics.js';

export const TICKS_PER_MINUTE = 6;
export const TICKS_PER_HOUR = 60 * TICKS_PER_MINUTE;
export const TICKS_PER_DAY = 24 * TICKS_PER_HOUR;
export const MAX_CATCH_UP_TICKS = 3 * TICKS_PER_HOUR;
const REAL_MS_PER_GAME_HOUR = 4200;
export const ENTRANCE_X = 0;
export const DEFAULTS = {
  carCapacity: 8,   // Personen pro Kabine
  doorTicks: 2,     // Türzyklus je Halt
  moveTicks: 1,     // Fahrzeit je Etage
  cellsPerTick: 3,  // Gehgeschwindigkeit in Rasterfeldern
  cars: 1,          // Anzahl normaler Kabinen im Schacht
  express: 0,       // Anzahl Schnellkabinen (0–2) (hält nur in Etagen 0, 4, 8, …)
  stairsMax: 3,     // so viele Etagen laufen genervte Wartende lieber über die Treppe
  stairsStress: 30, // ab diesem Stress nehmen Wartende (Ziel höchstens stairsMax Etagen entfernt) die Treppe
  stairTicks: 3,    // Gehzeit je Etage auf der Treppe
  giveUpStress: 70, // Wartende in der Lobby geben ab diesem Stress auf und gehen
  badDayStress: 75, // Raum mit diesem mittleren Spitzenstress hat einen schlechten Tag
  serviceChance: 0.35, // Wahrscheinlichkeit je Tag, dass eine Kabine zur Wartung ausfällt (ab 2 Kabinen)
  maxStrikes: 3,    // so viele schlechte Tage in Folge, dann ziehen die Mieter aus
};
const minutes = m => m * TICKS_PER_MINUTE;
// Ziele für Mittagspause und Abendausflug: Restaurants werden am liebsten besucht.
const VENUE_WEIGHTS = { restaurant: 3, cafe: 2, shop: 1, cinema: 0, club: 0, hotel: 0 };   // das Kino hat feste Vorstellungen, kein Zufallsziel

// Vorstellungen (Minuten seit Mitternacht, Dauer 2 h). Gäste kommen in den 15 Minuten davor und lösen so Besucherwellen aus.
const SHOWS = { weekday: [18 * 60 + 30, 21 * 60], weekend: [13 * 60, 16 * 60, 18 * 60 + 30, 21 * 60] };
export const cinemaShowMinutes = day => isWeekend(day) ? SHOWS.weekend : SHOWS.weekday;
// Nachtclub: Gäste kommen zwischen 20:30 und 22:00 und bleiben 1,5–2 Stunden (vor Mitternacht wieder zu Hause bzw. draußen).
export const CLUB_ARRIVALS = [20 * 60 + 30, 22 * 60];
const CLUB_CHANCE = { office: 0.1, flat: 0.2, condo: 0.2, hotel: 0.25, penthouse: 0.3 };
const CINEMA_CHANCE = { office: 0.18, flat: 0.25, condo: 0.25, hotel: 0.3, penthouse: 0.4 };

export function elapsedTrafficTicks(elapsedMs, speed, maxTicks = Infinity) {
  return Math.min(maxTicks, Math.max(0, elapsedMs) * speed * TICKS_PER_HOUR / REAL_MS_PER_GAME_HOUR);
}

function random(t) {
  t.rng = (t.rng + 0x6D2B79F5) >>> 0; // mulberry32
  let z = t.rng;
  z = Math.imul(z ^ (z >>> 15), z | 1);
  z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
  return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
}
const between = (t, from, to) => from + Math.floor(random(t) * (to - from + 1));
const walkTicks = (t, distance) => Math.ceil(Math.abs(distance) / t.config.cellsPerTick);
// Warteschlangen: Der Hauptschacht (0) nutzt die Etagennummer als Schlüssel, Zwischenaufzüge „k@Etage“.
const wkey = (shaft, floor) => shaft ? `${shaft}@${floor}` : String(floor);
const parseKey = key => key.includes('@') ? key.split('@').map(Number) : [0, Number(key)];
const queueAt = (t, shaft, floor) => t.waiting[wkey(shaft, floor)] ?? [];
const WALK_COST = 0.4;        // Routenwahl: Kosten je Spalte zu Fuß
const CROWD_COST = 1.2;       // Routenwahl: Zuschlag je Wartendem an der Tür
const RIDE_COST = 8;          // Routenwahl: Wartezeit je Fahrt (in Etagen-Äquivalenten)
const dayTick = t => t.tick % TICKS_PER_DAY;
const freshDay = () => ({ boardings: 0, waitSum: 0, waitMax: 0, queueMax: 0, stressMax: 0, tried: 0, giveUps: 0, stairs: 0, visits: {} });

// Das Komfort-Treppenhaus (game.stairwell) lockt früher auf die Treppe und lässt sie weiter nutzen: höhere Reichweite, niedrigere Stressschwelle, schnellere Wege.
export const STAIRWELL_CONFIG = { stairsMax: 5, stairsStress: 18, stairTicks: 2 };
export const stairConfig = game => game.stairwell ? STAIRWELL_CONFIG : {};
export function applyStairs(t, game) {
  Object.assign(t.config, { stairsMax: DEFAULTS.stairsMax, stairsStress: DEFAULTS.stairsStress, stairTicks: DEFAULTS.stairTicks }, stairConfig(game));
}

export function createTraffic(game, options = {}) {
  const { seed = 1, minute = 0, strikes = {}, ...config } = options;
  const t = {
    version: 1, tick: minutes(minute), rng: seed >>> 0, nextId: 1,
    config: { ...DEFAULTS, ...config, ...stairConfig(game) },
    persons: [], venues: [], waiting: {},
    cars: [], strikes, events: [], visitAvg: {},
    day: freshDay(), lastDay: null,
    statistics: newTrafficStats(minutes(minute), TICKS_PER_DAY),
  };
  setCars(t, t.config.cars, t.config.express);
  syncPopulation(t, game, true);
  return t;
}

// Kabinen kommen nur hinzu (Ausbau des Aufzugs), sie fahren im selben Schacht.
export function setCars(t, count, express = 0) {
  const locals = () => t.cars.filter(car => !car.express && !car.shaft).length;
  while (locals() < count) t.cars.push({ floor: 0, dir: 0, load: [], phase: 'idle', timer: 0, step: 1 });
  while (t.cars.filter(car => car.express).length < express) {
    t.cars.push({ floor: 0, dir: 0, load: [], phase: 'idle', timer: 0, step: 1, express: true });
  }
  t.config.cars = locals();
  t.config.express = t.cars.filter(car => car.express).length;
}

// Jeder Zwischenaufzug hat genau eine Kabine (car.shaft = 1, 2, …). Fällt ein Schacht weg, steigen seine Fahrgäste aus und laufen weiter.
function syncShaftCars(t, game) {
  const shafts = extraShafts(game);
  t.cols = [shaftColumn(game), ...shafts.map(shaft => shaft.column)];
  t.ranges = shafts.map(shaft => ({ from: shaft.from, to: shaft.to }));
  t.mainRange = { from: bottomFloor(game), to: mainShaftTop(game) };
  t.voids = game.voids ?? {};
  for (const car of [...t.cars]) {
    if (!car.shaft || car.shaft <= shafts.length) continue;
    for (const id of car.load) {
      const p = byId(t, id);
      if (!p) continue;
      p.floor = car.floor;
      p.x = t.shaft;
      p.state = 'walking';
      p.stage = 'final';
      p.ride = p.rest = null;
      p.via = null;
      p.timer = walkTicks(t, t.shaft - p.leg.x);
    }
    t.cars.splice(t.cars.indexOf(car), 1);
  }
  for (const key of Object.keys(t.waiting)) {
    const [shaft] = parseKey(key);
    if (shaft <= shafts.length) continue;
    for (const id of t.waiting[key]) {
      const p = byId(t, id);
      if (p) Object.assign(p, { state: 'walking', stage: 'final', ride: null, rest: null, via: null, x: t.shaft, timer: walkTicks(t, t.shaft - p.leg.x) });
    }
    delete t.waiting[key];
  }
  shafts.forEach((shaft, index) => {
    if (!t.cars.some(car => car.shaft === index + 1)) {
      t.cars.push({ floor: shaft.from, dir: 0, load: [], phase: 'idle', timer: 0, step: 1, shaft: index + 1 });
    }
  });
}


const isIntegerBetween = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const isNonnegative = value => Number.isFinite(value) && value >= 0;
const isVisits = visits => visits === undefined ||
  (visits && typeof visits === 'object' && !Array.isArray(visits) && Object.values(visits).every(isNonnegative));
const isDay = day => day && Object.keys(freshDay()).every(key => key === 'visits' ? isVisits(day[key]) :
    key === 'stairs' ? day[key] === undefined || isNonnegative(day[key]) : isNonnegative(day[key]));

// Ältere Spielstände starten den Verkehr zur gespeicherten Spielstunde neu.
export function restoreTraffic(game, saved) {
  if (!saved || saved.version !== 1 || !Number.isSafeInteger(saved.tick) ||
      Math.floor(saved.tick / TICKS_PER_HOUR) !== game.hour ||
      !isIntegerBetween(saved.rng, 0, 0xffffffff) || !isIntegerBetween(saved.nextId, 1, Number.MAX_SAFE_INTEGER) ||
      !Array.isArray(saved.persons) || saved.persons.length !== population(game) ||
      !Array.isArray(saved.cars) || saved.cars.length !== game.lift + (game.express ?? 0) + extraShafts(game).length ||
      saved.cars.filter(car => car?.express).length !== (game.express ?? 0) ||
      saved.cars.filter(car => car?.shaft).length !== extraShafts(game).length ||
      !saved.waiting || typeof saved.waiting !== 'object' || Array.isArray(saved.waiting) ||
      !isVisits(saved.visitAvg) || !isVisits(saved.visitStarted) || !isDay(saved.day) || (saved.lastDay !== null && !isDay(saved.lastDay))) return null;

  const top = game.floors.length - 1;
  const validFloor = floor => isIntegerBetween(floor, bottomFloor(game), top);
  const left = leftColumn(game);
  const right = rightColumn(game);
  const validX = x => Number.isFinite(x) && x >= left && x < right;
  const validLeg = leg => leg && isIntegerBetween(leg.at, 0, TICKS_PER_DAY - 1) &&
    validFloor(leg.floor) && validX(leg.x) &&
    (leg.out === undefined || (leg.out === true && leg.floor === 0 && leg.x === ENTRANCE_X));
  const ids = new Set();
  const slots = new Set();

  for (const person of saved.persons) {
    if (!person || !isIntegerBetween(person.id, 1, saved.nextId - 1) || ids.has(person.id) ||
        !validFloor(person.roomFloor) || !isIntegerBetween(person.roomStart, left, right - 1)) return null;
    const room = roomAt(game, person.roomFloor, person.roomStart);
    if (!room || room.start !== person.roomStart || room.type !== person.kind ||
        !isIntegerBetween(person.slot, 0, ROOM_TYPES[room.type].people - 1) || person.homeX !== roomCenter(room)) return null;
    const slot = `${person.roomFloor}:${person.roomStart}:${person.slot}`;
    if (slots.has(slot) || !validFloor(person.floor) || !validX(person.x) ||
        !['idle', 'away', 'walking', 'waiting', 'riding'].includes(person.state) ||
        !['', 'toShaft', 'final'].includes(person.stage) ||
        !Number.isSafeInteger(person.timer) || !isIntegerBetween(person.waitFrom, 0, saved.tick) ||
        ![person.stress, person.peak, person.lastPeak].every(value => isNonnegative(value) && value <= 100) ||
        !Array.isArray(person.plan) || !person.plan.every(validLeg) ||
        !isIntegerBetween(person.planIdx, 0, person.plan.length)) return null;
    const inTransit = ['walking', 'waiting', 'riding'].includes(person.state);
    if (inTransit ? !validLeg(person.leg) : person.leg !== null) return null;
    if (person.via !== undefined && person.via !== null && (!inTransit || !validFloor(person.via))) return null;
    if (person.rest && !Array.isArray(person.rest)) person.rest = [person.rest];   // ältere Spielstände: genau ein weiterer Schacht
    for (const hop of [person.ride, ...(person.rest ?? [])]) {
      if (hop !== undefined && hop !== null && (!inTransit || !isIntegerBetween(hop.shaft, 0, extraShafts(game).length) || !validFloor(hop.to))) return null;
    }
    if (person.state === 'walking' && !['toShaft', 'final'].includes(person.stage)) return null;
    ids.add(person.id);
    slots.add(slot);
  }

  for (const [key, queue] of Object.entries(saved.waiting)) {
    const [shaft, floor] = parseKey(key);
    if (!validFloor(floor) || wkey(shaft, floor) !== key || shaft > extraShafts(game).length || !Array.isArray(queue)) return null;
  }
  for (const car of saved.cars) {
    if (!car || !validFloor(car.floor) || ![-1, 0, 1].includes(car.dir) ||
        !['idle', 'doors', 'moving'].includes(car.phase) ||
        (car.step !== undefined && !isIntegerBetween(car.step, 1, EXPRESS_EVERY)) ||
        (car.shaft !== undefined && !isIntegerBetween(car.shaft, 1, extraShafts(game).length)) ||
        (car.express !== undefined && car.express !== true) ||
        (car.phase === 'moving' && (!car.dir || !validFloor(car.floor + car.dir * (car.step ?? 1)))) ||
        !isIntegerBetween(car.timer, 0, Math.max(DEFAULTS.moveTicks, DEFAULTS.doorTicks)) ||
        !Array.isArray(car.load) ||
        (car.service !== undefined && !(isIntegerBetween(car.service?.from, 0, Number.MAX_SAFE_INTEGER) &&
          isIntegerBetween(car.service.until, car.service.from + 1, Number.MAX_SAFE_INTEGER)))) return null;
  }

  const restored = {
    ...saved, config: { ...DEFAULTS, cars: game.lift, express: game.express ?? 0, ...stairConfig(game) }, strikes: game.strikes,
    events: [], venues: [], shaft: shaftColumn(game),
    statistics: restoreTrafficStats(saved.statistics, saved.tick, TICKS_PER_DAY, validFloor),
  };
  try {
    checkInvariants(restored);
  } catch {
    return null;
  }
  syncPopulation(restored, game);
  return restored;
}

// Gleicht die Personen mit dem Raster ab: neue Räume bekommen Personen,
// abgerissene Räume verlieren sie. Aufrufen nach jedem Bau oder Abriss.
// place: Personen stehen dort, wo ihr Tagesplan sie zur aktuellen Uhrzeit hinführt (Start mitten am Tag).
// Ohne place kommen neue Personen von draußen.
export function syncPopulation(t, game, place = false) {
  const previousShaft = t.shaft ?? SHAFT;
  t.shaft = shaftColumn(game);
  t.left = leftColumn(game);
  syncShaftCars(t, game);
  if (t.shaft !== previousShaft) {
    for (const p of t.persons) {
      if (p.state === 'waiting' || p.state === 'riding') p.x = t.shaft;
      if (p.state !== 'walking') continue;
      if (p.stage === 'toShaft') p.timer = walkTicks(t, p.x - t.shaft);
      else if (p.x === previousShaft) {
        p.x = t.shaft;
        const stairs = Math.abs(p.leg.floor - p.floor) * t.config.stairTicks;
        p.timer = stairs + walkTicks(t, p.x - p.leg.x);
      }
    }
  }
  const rooms = new Map();
  t.venues = [];
  for (const [level, floor] of allFloors(game)) {
    for (const room of floor) {
      rooms.set(`${level}:${room.start}`, { ...room, floor: level });
      if (room.type in VENUE_WEIGHTS) t.venues.push({ floor: level, x: roomCenter(room), kind: room.type });
    }
  }
  for (const key of Object.keys(t.strikes)) if (!rooms.has(key)) delete t.strikes[key];
  const known = new Set(t.venues.filter(v => ROOM_TYPES[v.kind].visitors).map(v => venueKey(v.floor, v.x)));
  t.visitStarted ??= {};
  for (const counts of [t.visitStarted, t.visitAvg, t.day.visits, t.lastDay?.visits]) {
    for (const key of Object.keys(counts ?? {})) if (!known.has(key)) delete counts[key];
  }
  for (const key of known) t.visitStarted[key] ??= t.tick;
  const keep = [];
  const counts = new Map();
  for (const p of t.persons) {
    const key = `${p.roomFloor}:${p.roomStart}`;
    const room = rooms.get(key);
    if (room && room.type === p.kind && p.slot < ROOM_TYPES[room.type].people) {
      keep.push(p);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    } else {
      removeFromTransport(t, p);
    }
  }
  t.persons = keep;
  for (const [key, room] of rooms) {
    const have = new Set(t.persons.filter(p => `${p.roomFloor}:${p.roomStart}` === key).map(p => p.slot));
    for (let slot = 0; slot < ROOM_TYPES[room.type].people; slot++) {
      if (!have.has(slot)) t.persons.push(createPerson(t, room, slot, place));
    }
  }
  t.persons.sort((a, b) => a.id - b.id);
}

function createPerson(t, room, slot, place) {
  const homeX = roomCenter(room);
  const newHotelGuest = room.type === 'hotel' && !place;
  const resident = room.type === 'flat' || room.type === 'condo' || room.type === 'penthouse' || (room.type === 'hotel' && place);
  const p = {
    id: t.nextId++, kind: room.type, slot, roomFloor: room.floor, roomStart: room.start, homeX,
    state: resident ? 'idle' : 'away', floor: resident ? room.floor : 0, x: resident ? homeX : ENTRANCE_X,
    plan: [], planIdx: 0, leg: null, via: null, ride: null, rest: null, stage: '', timer: 0, stress: 0, peak: 0, lastPeak: 0, waitFrom: 0,
  };
  p.plan = buildPlan(t, p);
  const now = dayTick(t);
  const last = place ? p.plan.filter(leg => leg.at <= now).at(-1) : null;
  if (last?.out) Object.assign(p, { state: 'away', floor: 0, x: ENTRANCE_X });
  else if (last) Object.assign(p, { state: 'idle', floor: last.floor, x: last.x });
  p.planIdx = p.plan.findIndex(leg => leg.at > now);
  if (p.planIdx < 0) p.planIdx = p.plan.length;
  if (newHotelGuest) {
    // Bei spätem Bau holt der Gast die Anreise über die Lobby nach.
    const arrival = p.plan.find(leg => leg.floor === room.floor && leg.x === homeX);
    if (arrival && arrival.at <= now) startTrip(t, p, arrival);
  }
  return p;
}

// Tagesplan: Liste von Zielen mit Uhrzeit (in Ticks seit Mitternacht), leicht verschoben je Person.
function buildPlan(t, p) {
  const home = { floor: p.roomFloor, x: p.homeX };
  const out = { floor: 0, x: ENTRANCE_X, out: true };
  const venue = () => {
    const pool = t.venues.flatMap(v => Array(VENUE_WEIGHTS[v.kind]).fill(v));
    if (!pool.length) return null;
    const { floor, x } = pool[Math.floor(random(t) * pool.length)];
    return { floor, x };
  };
  const legs = [];
  const add = (from, to, dest) => legs.push({ at: minutes(between(t, from, to)), ...dest });
  const trip = (atFrom, atTo, durFrom, durTo) => {
    const dest = venue();
    if (!dest) return;
    const start = between(t, atFrom, atTo);
    legs.push({ at: minutes(start), ...dest }, { at: minutes(start + between(t, durFrom, durTo)), ...home });
  };
  const weekend = isWeekend(Math.floor(t.tick / TICKS_PER_DAY));
  const cinemas = t.venues.filter(v => v.kind === 'cinema');
  if (cinemas.length && random(t) < (CINEMA_CHANCE[p.kind] ?? 0)) {
    const shows = cinemaShowMinutes(Math.floor(t.tick / TICKS_PER_DAY));
    // Büros gehen erst nach Feierabend (letzte Vorstellung) und danach nach Hause statt zurück ins Büro.
    const show = p.kind === 'office' ? shows.at(-1) : shows[Math.floor(random(t) * shows.length)];
    const { floor, x } = cinemas[Math.floor(random(t) * cinemas.length)];
    const start = show - between(t, 0, 15);
    legs.push({ at: minutes(start), floor, x }, { at: minutes(start + 15 + 120), ...(p.kind === 'office' ? out : home) });
  }
  const clubs = t.venues.filter(v => v.kind === 'club');
  if (clubs.length && random(t) < (CLUB_CHANCE[p.kind] ?? 0)) {
    const { floor, x } = clubs[Math.floor(random(t) * clubs.length)];
    const start = between(t, ...CLUB_ARRIVALS);
    legs.push({ at: minutes(start), floor, x }, { at: minutes(Math.min(1439, start + between(t, 90, 120))), ...(p.kind === 'office' ? out : home) });
  }
  if (p.kind === 'office') {
    if (weekend) {
      if (random(t) < 0.1) {                          // gelegentlich Überstunden am Wochenende
        add(540, 660, home);
        add(840, 960, out);
      }
    } else {
      add(450, 540, home);                            // 7:30–9:00
      if (random(t) < 0.8) trip(720, 780, 30, 60);    // Mittagspause
      add(1020, 1110, out);                           // 17:00–18:30
    }
  } else if (p.kind === 'flat' || p.kind === 'condo') {
    if (weekend && random(t) < 0.7) {                 // Wochenende: später los, tagsüber unterwegs
      add(540, 780, out);
      add(900, 1190, home);
    } else if (weekend) {
      trip(660, 780, 40, 90);                         // Brunch im Haus
    } else {
      add(420, 540, out);                             // 7:00–9:00
      add(1020, 1190, home);                          // 17:00–19:50
    }
    if (random(t) < (weekend ? 0.5 : 0.35)) trip(1230, 1290, 30, 90);   // Abendausflug
  } else if (p.kind === 'penthouse') {
    if (!weekend) {
      add(540, 660, out);                             // Termine in der Stadt 9:00–11:00
      add(960, 1140, home);                           // zurück 16:00–19:00
    }
    if (random(t) < 0.6) trip(weekend ? 720 : 1170, weekend ? 810 : 1260, 60, 120);   // Essen im Haus
  } else if (p.kind === 'hotel') {
    add(420, 630, out);                               // Abreise 7:00–10:30
    add(840, 1080, home);                             // Anreise 14:00–18:00
    if (random(t) < 0.5) trip(1170, 1260, 45, 90);    // Abendessen
  } else if (p.kind === 'housekeeping') {
    add(450, 510, home);                              // Dienstbeginn 7:30–8:30
    const hotels = t.venues.filter(v => v.kind === 'hotel');
    if (hotels.length) {
      for (const round of [570, 690, 810, 930]) {      // vier Kontrollgänge durch die Hotels
        const { floor, x } = hotels[Math.floor(random(t) * hotels.length)];
        const start = round + between(t, 0, 20);
        legs.push({ at: minutes(start), floor, x }, { at: minutes(start + between(t, 30, 45)), ...home });
      }
    }
    add(1020, 1050, out);                             // Feierabend 17:00–17:30
  } else if (p.kind === 'security') {
    add(390, 450, home);                              // Dienstbeginn 6:30–7:30
    const others = t.persons.filter(q => q.kind !== 'security');
    for (const round of [540, 720, 900]) {             // drei Streifengänge durch den Turm
      if (!others.length) break;
      const { roomFloor: floor, homeX: x } = others[Math.floor(random(t) * others.length)];
      const start = round + between(t, 0, 20);
      legs.push({ at: minutes(start), floor, x }, { at: minutes(start + between(t, 15, 30)), ...home });
    }
    add(1080, 1140, out);                             // Feierabend 18:00–19:00
  } else if (p.kind === 'cinema') {
    add(660, 720, home);                              // Personal ab 11:00
    add(1350, 1410, out);                             // nach der letzten Vorstellung
  } else if (p.kind === 'club') {
    add(1170, 1230, home);                            // Personal ab 19:30
    add(1400, 1430, out);                             // Feierabend 23:20–23:50
  } else if (p.kind === 'restaurant') {
    add(630, 690, home);                              // Personal ab 10:30
    add(1320, 1380, out);                             // Feierabend 22:00–23:00
  } else {
    add(510, 570, home);                              // Personal Laden/Café
    add(1080, 1140, out);
  }
  return legs.sort((a, b) => a.at - b.at);
}

function removeFromTransport(t, p) {
  for (const key of Object.keys(t.waiting)) t.waiting[key] = t.waiting[key].filter(id => id !== p.id);
  for (const car of t.cars) car.load = car.load.filter(id => id !== p.id);
}

// Fahrten von oder zur Lobby nutzen mit Schnellaufzug die nächste Sky-Lobby (Etage 0, 4, 8, …) als Umstieg.
function routeVia(t, from, to) {
  if (!t.cars.some(car => car.express)) return null;
  const outer = from === 0 ? to : to === 0 ? from : 0;
  if (outer < EXPRESS_EVERY || isExpressStop(outer)) return null;
  return Math.floor(outer / EXPRESS_EVERY) * EXPRESS_EVERY;
}

// Routenwahl über beliebig viele Schächte (Dijkstra über „Schacht k, Etage f“): Der Hauptschacht reicht nur MAX_SHAFT_SPAN Etagen hoch,
// darüber geht es mit Umstiegen (auch von Zwischenaufzug zu Zwischenaufzug). Liefert die Fahrten ([{ shaft, to }, …]) oder null, wenn der
// Hauptschacht allein am günstigsten ist, es keine Route gibt (ältere Türme) oder keine Zwischenaufzüge existieren.
export function planRoute(t, a, b, x0, x1) {
  if (!t.ranges?.length) return null;
  const spans = [t.mainRange ?? { from: -Infinity, to: Infinity }, ...t.ranges];
  const walk = (from, to) => Math.abs(from - to) * WALK_COST;
  // Wartende vor der Tür verlängern die Fahrt: Wer auf der Etage schon viele warten sieht, weicht eher auf einen anderen Schacht aus.
  const crowd = (shaft, floor) => queueAt(t, shaft, floor).length * CROWD_COST;
  const lowest = Math.max(spans[0].from, -64);
  const highest = Math.min(Math.max(...spans.map(span => span.to)), 256);
  const dist = new Map();
  const prev = new Map();
  const done = new Set();
  const expand = (column, floor, cost, from) => {
    spans.forEach((span, shaft) => {
      if (floor < span.from || floor > span.to || (from && from.shaft === shaft)) return;
      if (!shaftTransferOpen(t, floor, column, t.cols[shaft])) return;
      const base = cost + walk(column, t.cols[shaft]) + RIDE_COST + crowd(shaft, floor) + 1e-3;   // jeder Umstieg kostet etwas mehr: gleiche Wege bevorzugen weniger Fahrten
      for (let to = Math.max(span.from, lowest); to <= Math.min(span.to, highest); to++) {
        if (to === floor) continue;
        const total = base + Math.abs(floor - to);
        const key = `${shaft}:${to}`;
        if (total < (dist.get(key) ?? Infinity) - 1e-9) {
          dist.set(key, total);
          prev.set(key, { from, floor });
        }
      }
    });
  };
  expand(x0, a, 0, null);
  for (;;) {
    let key = null;
    for (const [k, d] of dist) if (!done.has(k) && (key === null || d < dist.get(key))) key = k;
    if (key === null) break;
    done.add(key);
    const [shaft, floor] = key.split(':').map(Number);
    expand(t.cols[shaft], floor, dist.get(key), { shaft, key });
  }
  let best = null;
  for (const [key, d] of dist) {
    const [shaft, floor] = key.split(':').map(Number);
    if (floor !== b || !shaftTransferOpen(t, floor, t.cols[shaft], x1)) continue;
    const total = d + walk(t.cols[shaft], x1);
    if (!best || total < best.total - 1e-9) best = { key, total };
  }
  if (!best) return null;
  const rides = [];
  for (let key = best.key; key;) {
    const [shaft, to] = key.split(':').map(Number);
    rides.unshift({ shaft, to });
    key = prev.get(key).from?.key ?? null;
  }
  return rides.length === 1 && rides[0].shaft === 0 ? null : rides;
}

function startTrip(t, p, leg) {
  p.leg = leg;
  p.ride = p.rest = null;
  p.state = 'walking';
  if (p.floor === 0 && leg.floor !== 0) t.day.tried++;
  if (p.floor === leg.floor) {
    p.via = null;
    p.stage = 'final';
    p.timer = walkTicks(t, p.x - leg.x);
    return;
  }
  const route = planRoute(t, p.floor, leg.floor, p.x, leg.x);
  p.via = route ? null : routeVia(t, p.floor, leg.floor);
  if (route) {
    p.ride = route[0];
    p.rest = route.length > 1 ? route.slice(1) : null;
  }
  p.stage = 'toShaft';
  p.timer = walkTicks(t, p.x - t.cols[p.ride?.shaft ?? 0]);
}

function arriveWalking(t, p) {
  if (p.stage === 'toShaft') {
    const shaft = p.ride?.shaft ?? 0;
    p.x = t.cols[shaft];
    p.state = 'waiting';
    p.waitFrom = t.tick;
    (t.waiting[wkey(shaft, p.floor)] ??= []).push(p.id);
  } else {
    p.x = p.leg.x;
    p.floor = p.leg.floor;
    p.state = p.leg.out ? 'away' : 'idle';
    p.leg = null;
    p.via = null;
    p.ride = p.rest = null;
    countVisit(t, p);
  }
}

const venueKey = (floor, x) => `${floor}:${x}`;

// Ein Besuch zählt, wenn jemand ein Lokal ansteuert, das nicht sein eigener Arbeitsplatz oder sein Zimmer ist.
function countVisit(t, p) {
  if (p.state !== 'idle' || (p.floor === p.roomFloor && p.x === p.homeX)) return;
  if (!t.venues.some(v => v.floor === p.floor && v.x === p.x && ROOM_TYPES[v.kind].visitors)) return;
  t.day.visits ??= {};
  const key = venueKey(p.floor, p.x);
  t.day.visits[key] = (t.day.visits[key] ?? 0) + 1;
}

// Besuche eines Lokals: heute und am Vortag.
export function venueVisits(t, floor, room) {
  const key = venueKey(floor, roomCenter(room));
  return { today: t.day.visits?.[key] ?? 0, yesterday: t.lastDay?.visits?.[key] ?? 0 };
}

// Neue und geladene Lokale ohne bekannten Messbeginn erhalten erst nach einem vollen
// Spieltag einen vergleichbaren Vortagswert. Null Ankünfte im Messzeitraum sind ein Messwert.
export function venueMeasurement(t, floor, room) {
  const start = t.visitStarted?.[venueKey(floor, roomCenter(room))] ?? t.tick;
  const previousMidnight = (Math.floor(t.tick / TICKS_PER_DAY) - 1) * TICKS_PER_DAY;
  const { today, yesterday } = venueVisits(t, floor, room);
  return {
    today: start < t.tick ? today : null,
    yesterday: t.lastDay && start <= previousMidnight ? yesterday : null,
  };
}

function stepPerson(t, p) {
  if (p.state === 'idle' || p.state === 'away') {
    while (p.planIdx < p.plan.length && p.plan[p.planIdx].at <= dayTick(t) && !p.leg) {
      const leg = p.plan[p.planIdx++];
      const already = leg.out ? p.state === 'away' :
        p.state === 'idle' && p.floor === leg.floor && p.x === leg.x;
      if (!already) startTrip(t, p, leg);
    }
  }
  if (p.state === 'walking' && --p.timer <= 0) arriveWalking(t, p);
  const crowded = p.state === 'riding' && t.cars.some(car => car.load.includes(p.id) && car.load.length / t.config.carCapacity > 0.9);
  const delta = { waiting: 0.5 + Math.min(1, (t.tick - p.waitFrom) / minutes(5)) * 0.5,
    riding: 0.1 + (crowded ? 0.2 : 0), walking: 0, idle: -0.3, away: -1 }[p.state];
  p.stress = Math.min(100, Math.max(0, p.stress + delta));
  if (p.stress > p.peak) p.peak = p.stress;
  if (p.stress > t.day.stressMax) t.day.stressMax = p.stress;
  if (p.state === 'waiting' && !p.via && p.stress >= t.config.stairsStress &&
      Math.abs(p.leg.floor - p.floor) <= t.config.stairsMax) takeStairs(t, p);
  else if (p.state === 'waiting' && p.floor === 0 && p.stress >= t.config.giveUpStress) giveUp(t, p);
}

// Wer nur wenige Etagen weit will und schon genervt wartet, läuft über die Treppe (statt aufzugeben oder weiter zu warten).
function takeStairs(t, p) {
  removeFromTransport(t, p);
  p.state = 'walking';
  p.stage = 'final';
  p.ride = p.rest = null;
  p.timer = Math.abs(p.leg.floor - p.floor) * t.config.stairTicks + walkTicks(t, p.x - p.leg.x);
  t.day.stairs = (t.day.stairs ?? 0) + 1;
}

// Wer in der Lobby zu lange wartet, geht wieder: ein Ausfall für Miete und Zuverlässigkeit.
function giveUp(t, p) {
  removeFromTransport(t, p);
  Object.assign(p, { state: 'away', x: ENTRANCE_X, leg: null, via: null, stage: '' });
  t.day.giveUps++;
}

const indexes = new WeakMap();
function byId(t, id) {
  let index = indexes.get(t.persons);
  if (!index || index.size !== t.persons.length) {
    index = new Map(t.persons.map(p => [p.id, p]));
    indexes.set(t.persons, index);
  }
  return index.get(id);
}
const target = p => p.ride ? p.ride.to : p.via ?? p.leg.floor;
const wants = p => Math.sign(target(p) - p.floor);
// Der Schnellaufzug nimmt nur Fahrgäste mit, die von einer Halteetage zu einer Halteetage wollen.
const canBoard = (car, p) => !car.express || (isExpressStop(p.floor) && isExpressStop(target(p)));

// Welche Kabine kümmert sich um den Ruf einer Etage: die nächste, die noch Platz hat.
// Kabine in Wartung: nimmt keine neuen Fahrgäste an, liefert aus und parkt dann.
export const inService = (t, car) => Boolean(car.service) && t.tick >= car.service.from && t.tick < car.service.until;

function assignCalls(t) {
  const owners = new Map();
  for (const [key, queue] of Object.entries(t.waiting)) {
    if (!queue.length) continue;
    const [shaft, floor] = parseKey(key);
    let best = -1;
    let bestCost = Infinity;
    t.cars.forEach((car, index) => {
      if ((car.shaft ?? 0) !== shaft) return;
      if (car.load.length >= t.config.carCapacity || inService(t, car)) return;
      if (!queue.some(id => canBoard(car, byId(t, id)))) return;
      const cost = Math.abs(car.floor - floor) + (car.load.length ? 3 : 0);
      if (cost < bestCost) { best = index; bestCost = cost; }
    });
    if (best >= 0) owners.set(key, best);
  }
  return owners;
}

function demandFloors(t, car, index, owners) {
  const floors = new Set();
  for (const id of car.load) floors.add(target(byId(t, id)));
  for (const [key, owner] of owners) if (owner === index && t.waiting[key].length) floors.add(parseKey(key)[1]);
  return floors;
}
function demandAhead(t, car, index, owners, dir) {
  if (!dir) return false;
  for (const floor of demandFloors(t, car, index, owners)) if (Math.sign(floor - car.floor) === dir) return true;
  return false;
}
const ridersAhead = (t, car, dir) => car.load.some(id => Math.sign(target(byId(t, id)) - car.floor) === dir);

function shouldStop(t, car, index, owners) {
  if (car.load.some(id => target(byId(t, id)) === car.floor)) return true;
  const queue = queueAt(t, car.shaft ?? 0, car.floor).filter(id => canBoard(car, byId(t, id)));
  if (!queue.length || car.load.length >= t.config.carCapacity || inService(t, car)) return false;
  const free = !demandAhead(t, car, index, owners, car.dir);
  return queue.some(id => car.dir === 0 || free || wants(byId(t, id)) === car.dir);
}

function openDoors(t, car) {
  const shaft = car.shaft ?? 0;
  const column = t.cols?.[shaft] ?? t.shaft;
  for (const id of car.load.filter(id => target(byId(t, id)) === car.floor)) {
    const p = byId(t, id);
    p.floor = car.floor;
    p.x = column;
    if (p.rest?.length) {                             // Umstieg auf den nächsten Schacht: zu Fuß zur anderen Spalte
      p.ride = p.rest.shift();
      if (!p.rest.length) p.rest = null;
      p.state = 'walking';
      p.stage = 'toShaft';
      p.timer = walkTicks(t, column - t.cols[p.ride.shaft]);
      continue;
    }
    p.ride = null;
    if (p.via === car.floor) {                        // Umstieg in der Sky-Lobby
      p.via = null;
      p.state = 'waiting';
      p.waitFrom = t.tick;
      (t.waiting[car.floor] ??= []).push(p.id);
      continue;
    }
    p.state = 'walking';
    p.stage = 'final';
    p.timer = walkTicks(t, column - p.leg.x);
  }
  car.load = car.load.filter(id => byId(t, id).state === 'riding');

  const queue = inService(t, car) ? [] : queueAt(t, shaft, car.floor).filter(id => canBoard(car, byId(t, id)));
  if (car.load.length) {
    if (!ridersAhead(t, car, car.dir)) car.dir = -car.dir;
  } else if (queue.length) {
    const preferred = queue.find(id => wants(byId(t, id)) === car.dir);
    car.dir = wants(byId(t, preferred ?? queue[0]));
  }
  for (const id of [...queue]) {
    if (car.load.length >= t.config.carCapacity) break;
    const p = byId(t, id);
    if (car.dir !== 0 && wants(p) !== car.dir) continue;
    const line = t.waiting[wkey(shaft, car.floor)];
    line.splice(line.indexOf(id), 1);
    car.load.push(id);
    p.state = 'riding';
    if (!car.express) p.via = null;                   // eine normale Kabine fährt bis zum Ziel durch
    const wait = t.tick - p.waitFrom;
    t.day.boardings++;
    t.day.waitSum += wait;
    t.day.waitMax = Math.max(t.day.waitMax, wait);
  }
  car.phase = 'doors';
  car.timer = t.config.doorTicks;
}

function stepCar(t, car, index, owners) {
  if (car.phase === 'doors' || car.phase === 'moving') {
    if (--car.timer > 0) return;
    if (car.phase === 'moving') car.floor += car.dir * (car.step ?? 1);
    car.phase = 'idle';
  }
  if (inService(t, car) && !car.load.length) {
    car.dir = 0;
    return;
  }
  if (shouldStop(t, car, index, owners)) return openDoors(t, car);
  let dir = car.dir;
  if (!demandAhead(t, car, index, owners, dir)) {
    if (demandAhead(t, car, index, owners, -dir)) dir = -dir;
    else if (demandAhead(t, car, index, owners, 1)) dir = 1;
    else if (demandAhead(t, car, index, owners, -1)) dir = -1;
    else dir = 0;
  }
  car.dir = dir;
  if (dir) {
    car.phase = 'moving';
    car.timer = t.config.moveTicks;
    car.step = 1;
    if (car.express) {                                // der Schnellaufzug überfliegt bis zu vier Etagen je Tick
      const nearest = Math.min(...[...demandFloors(t, car, index, owners)]
        .filter(floor => Math.sign(floor - car.floor) === dir).map(floor => Math.abs(floor - car.floor)));
      car.step = Math.max(1, Math.min(EXPRESS_EVERY, nearest));
    }
  }
}

const roomKey = p => `${p.roomFloor}:${p.roomStart}`;

// Tagesabschluss: Räume mit hohem Spitzenstress sammeln Verwarnungen, ruhige Tage heilen sie.
function endOfDay(t) {
  const weekend = isWeekend(Math.floor(t.tick / TICKS_PER_DAY) - 1);
  const rooms = new Map();
  for (const p of t.persons) {
    const room = rooms.get(roomKey(p)) ?? { floor: p.roomFloor, start: p.roomStart, kind: p.kind, sum: 0, count: 0 };
    room.sum += p.peak;
    room.count++;
    rooms.set(roomKey(p), room);
  }
  for (const [key, room] of weekend ? [] : rooms) {   // Wochenenden zählen weder als schlechter noch als guter Tag
    const mean = room.sum / room.count;
    if (mean >= t.config.badDayStress) t.strikes[key] = (t.strikes[key] ?? 0) + 1;
    else if (mean < t.config.badDayStress * 0.7 && t.strikes[key]) t.strikes[key]--;
    if (!t.strikes[key]) delete t.strikes[key];
    const strikes = t.strikes[key] ?? 0;
    if (strikes >= t.config.maxStrikes) {
      delete t.strikes[key];
      t.events.push({ type: 'moveout', floor: room.floor, start: room.start, kind: room.kind });
    } else if (strikes === t.config.maxStrikes - 1 && mean >= t.config.badDayStress) {
      t.events.push({ type: 'warning', floor: room.floor, start: room.start, kind: room.kind });
    }
  }
  // Besuche gleiten über etwa eine Woche (Werktage und Wochenende mitteln sich).
  t.visitAvg ??= {};
  for (const v of t.venues.filter(venue => ROOM_TYPES[venue.kind].visitors)) {
    const key = venueKey(v.floor, v.x);
    const visits = t.day.visits?.[key] ?? 0;
    t.visitAvg[key] = t.visitAvg[key] === undefined ? visits : t.visitAvg[key] * (1 - 1 / 7) + visits / 7;
  }
  for (const p of t.persons) {
    p.lastPeak = p.peak;
    p.peak = 0;
  }
}

// Ab zwei Kabinen fällt gelegentlich eine für 3–5 Stunden zur Wartung aus (vormittags bis nachmittags).
// Mit nur einer Kabine passiert das nie, sonst stünde der Turm still.
function scheduleService(t) {
  const locals = t.cars.flatMap((car, index) => car.express || car.shaft ? [] : [index]);
  if (locals.length < 2 || random(t) >= t.config.serviceChance) return;
  const index = locals[Math.floor(random(t) * locals.length)];
  if (t.cars[index].service) return;
  const from = t.tick + minutes(between(t, 9 * 60, 15 * 60));
  t.cars[index].service = { from, until: from + minutes(between(t, 180, 300)) };
}

function trackService(t) {
  t.cars.forEach((car, index) => {
    if (!car.service) return;
    if (t.tick === car.service.from) t.events.push({ type: 'service', car: index + 1, until: car.service.until });
    if (t.tick >= car.service.until) {
      t.events.push({ type: 'service-end', car: index + 1 });
      delete car.service;
    }
  });
}

export function tick(t) {
  t.tick++;
  if (dayTick(t) === 0) {
    endOfDay(t);
    closeTrafficDay(t.statistics, t.tick / TICKS_PER_DAY - 1, t.day);
    t.lastDay = t.day;
    t.day = freshDay();
    scheduleService(t);
    for (const p of t.persons) {
      p.plan = buildPlan(t, p);
      p.planIdx = 0;
    }
  }
  trackService(t);
  for (const p of t.persons) stepPerson(t, p);
  const owners = assignCalls(t);
  t.cars.forEach((car, index) => stepCar(t, car, index, owners));
  let waiting = 0;
  const perFloor = new Map();
  for (const key in t.waiting) {
    const count = t.waiting[key].length;
    waiting += count;
    const floor = parseKey(key)[1];
    perFloor.set(floor, (perFloor.get(floor) ?? 0) + count);
  }
  for (const [floor, count] of perFloor) captureQueuePeak(t.statistics, floor, count);
  t.day.queueMax = Math.max(t.day.queueMax, waiting);
}

export function runTicks(t, count) {
  for (let i = 0; i < count; i++) tick(t);
}

export function summary(t, { currentDay = false } = {}) {
  const states = {};
  for (const p of t.persons) states[p.state] = (states[p.state] ?? 0) + 1;
  const day = currentDay || t.day.boardings ? t.day : t.lastDay ?? t.day;
  return {
    persons: t.persons.length, states,
    avgStress: t.persons.length ? t.persons.reduce((n, p) => n + p.stress, 0) / t.persons.length : 0,
    boardings: day.boardings,
    avgWaitMinutes: day.boardings ? day.waitSum / day.boardings / TICKS_PER_MINUTE : 0,
    maxWaitMinutes: day.waitMax / TICKS_PER_MINUTE,
    maxQueue: day.queueMax,
    peakStress: day.stressMax,
    giveUps: day.giveUps,
    stairs: day.stairs ?? 0,
    riders: t.cars.reduce((n, car) => n + car.load.length, 0),
  };
}

export function queueOnFloor(t, floor) {
  const queue = Object.keys(t.waiting).filter(key => parseKey(key)[1] === floor).flatMap(key => t.waiting[key]);
  const destinations = new Map();
  let longestWait = 0;
  for (const id of queue) {
    const person = byId(t, id);
    longestWait = Math.max(longestWait, t.tick - person.waitFrom);
    const destination = person.leg.floor;
    destinations.set(destination, (destinations.get(destination) ?? 0) + 1);
  }
  return {
    waiting: queue.length,
    longestWaitMinutes: longestWait / TICKS_PER_MINUTE,
    destinations: [...destinations].sort(([first], [second]) => first - second),
  };
}

// Kennzahlen für die Wirtschaft: aktuelle Schlange, mittlerer Spitzenstress (heute, gestern abgeschwächt)
// und Zuverlässigkeit (Anteil der Lobby-Ankömmlinge, die nicht aufgegeben haben).
export function liveStats(t) {
  const waiting = Object.values(t.waiting).reduce((n, q) => n + q.length, 0);
  const meanPeak = t.persons.length ?
    t.persons.reduce((n, p) => n + Math.max(p.peak, p.lastPeak * 0.6), 0) / t.persons.length : 0;
  const tried = t.day.tried + (t.lastDay?.tried ?? 0);
  const giveUps = t.day.giveUps + (t.lastDay?.giveUps ?? 0);
  // Auslastung je Lokal: gemittelte Tagesbesuche im Verhältnis zu den Besucherplätzen. Erst nach dem ersten Tag bekannt.
  const venueFill = {};
  for (const v of t.venues.filter(venue => ROOM_TYPES[venue.kind].visitors)) {
    const key = venueKey(v.floor, v.x);
    if (t.visitAvg?.[key] !== undefined) venueFill[key] = Math.min(1, t.visitAvg[key] / ROOM_TYPES[v.kind].visitors);
  }
  return { waiting, meanPeak, reliability: tried ? 1 - giveUps / tried : 1, venueFill };
}

// Prüft die Grundregel: Jede Person ist an genau einem Ort (Wartezone, Kabine oder keins von beiden).
export function checkInvariants(t) {
  const queued = new Map();
  for (const [key, queue] of Object.entries(t.waiting)) {
    const floor = parseKey(key)[1];
    for (const id of queue) queued.set(id, (queued.get(id) ?? 0) + 1);
    if (queue.some(id => byId(t, id)?.floor !== floor)) throw new Error(`Falsche Etage in Warteschlange ${floor}`);
  }
  const riding = new Map();
  for (const car of t.cars) {
    if (car.load.length > t.config.carCapacity) throw new Error('Kabine überladen');
    for (const id of car.load) riding.set(id, (riding.get(id) ?? 0) + 1);
  }
  for (const p of t.persons) {
    const inQueue = queued.get(p.id) ?? 0;
    const inCar = riding.get(p.id) ?? 0;
    if (inQueue !== (p.state === 'waiting' ? 1 : 0) || inCar !== (p.state === 'riding' ? 1 : 0)) {
      throw new Error(`Person ${p.id} (${p.state}) ist inkonsistent verortet`);
    }
  }
  for (const id of [...queued.keys(), ...riding.keys()]) if (!byId(t, id)) throw new Error(`Unbekannte Person ${id}`);
}
