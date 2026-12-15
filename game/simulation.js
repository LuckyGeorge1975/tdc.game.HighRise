import { closeFinanceDay, recordConstruction, recordOperating, restoreFinanceStats } from './statistics.js';

export const COLUMNS = 12;
export const SHAFT = 5;
export const MAX_WINGS = 4;
export const WING_COST = 3000;
export const MAX_BASEMENTS = 3;
export const BASEMENT_COST = 7000;
export const SHAFT_MOVE_COST = 4000;
export const BASEMENT_TYPES = ['shop', 'cafe', 'restaurant', 'cinema', 'club', 'parking', 'security', 'housekeeping'];
export const shaftColumn = state => state.shaft ?? SHAFT;
// Zusätzliche Schächte (Zwischenaufzüge): Jeder bedient die Etagen from…to in einer eigenen Spalte mit einer eigenen Kabine. Direkt über dem
// Schacht (Etage to + 1) belegt das Aufzugshäuschen ein Feld, sofern dort noch eine Etage liegt (sonst sitzt es auf dem Dach). Zwischen
// zwei Schächten, die sich in der Höhe überschneiden, müssen mindestens SHAFT_MIN_GAP Spalten liegen. `state.shafts`: [{ column, from, to }].
export const MAX_EXTRA_SHAFTS = 3;
export const SHAFT_MIN_GAP = 3;
export const SHAFT_MIN_SPAN = 3;       // mindestens 3 bediente Etagen (to − from ≥ 2)
export const SHAFT_BASE_COST = 8000;
export const SHAFT_FLOOR_COST = 1000;
export const SHAFT_UPKEEP = 4;
// Kein Schacht ist beliebig hoch: Jede Kabine bedient höchstens MAX_SHAFT_SPAN Etagen. Der Hauptschacht reicht vom tiefsten Geschoss
// MAX_SHAFT_SPAN Etagen nach oben; darüber braucht jede Etage einen Zwischenaufzug (Umstieg in einer Etage, die beide bedienen).
export const MAX_SHAFT_SPAN = 10;
export const extraShafts = state => state.shafts ?? [];
export const shaftCost = (from, to) => SHAFT_BASE_COST + SHAFT_FLOOR_COST * (to - from + 1);
export const shaftCapFloor = (state, shaft) => shaft.to + 1 < state.floors.length ? shaft.to + 1 : null;
const shaftTop = (state, shaft) => shaftCapFloor(state, shaft) ?? shaft.to;
export function isShaftCell(state, floor, column) {
  if (column === shaftColumn(state)) return true;
  return extraShafts(state).some(shaft => shaft.column === column && floor >= shaft.from && floor <= shaftTop(state, shaft));
}
export const mainShaftTop = state => Math.min(state.floors.length - 1, bottomFloor(state) + MAX_SHAFT_SPAN - 1);
const mainReaches = (state, floor) => floor >= bottomFloor(state) && floor <= bottomFloor(state) + MAX_SHAFT_SPAN - 1;
const extraServes = (state, floor) => extraShafts(state).some(shaft => floor >= shaft.from && floor <= shaft.to);
export const floorServed = (state, floor) => mainReaches(state, floor) || extraServes(state, floor);
// Ältere Türme über der Reichweite ohne Zwischenaufzug behalten ihren Hauptschacht (Übergangsregel für Geometrie und Verkehr).
export const shaftColumnsAt = (state, floor, main = shaftColumn(state)) =>
  [...(mainReaches(state, floor) || !extraServes(state, floor) ? [main] : []),
    ...extraShafts(state).filter(shaft => floor >= shaft.from && floor <= shaft.to).map(shaft => shaft.column)];
export const leftColumn = state => -(state.west ?? 0);
export const rightColumn = state => COLUMNS + (state.east ?? 0);
export const bottomFloor = state => -(state.basements?.length ?? 0);
export const floorName = floor => floor < 0 ? `Untergeschoss ${-floor}` : floor === 0 ? 'Erdgeschoss' : `Etage ${floor}`;
export const floorRooms = (state, floor) => floor < 0 ? state.basements?.[-floor - 1] : state.floors[floor];
export function allFloors(state) {
  const floors = [];
  for (let floor = bottomFloor(state); floor < state.floors.length; floor++) floors.push([floor, floorRooms(state, floor)]);
  return floors;
}
const allRooms = state => allFloors(state).flatMap(([, rooms]) => rooms);
export const MAX_FLOORS = 16;
export const FLOOR_COST = 6000;
export const LIFT_COST = 9000;
export const MAX_LIFT = 3;
export const EXPRESS_COSTS = [15000, 24000];   // erste und zweite Schnellkabine
export const EXPRESS_MAX = EXPRESS_COSTS.length;
export const EXPRESS_COST = EXPRESS_COSTS[0];
export const EXPRESS_MIN_FLOORS = 8;
// Der Schnellaufzug hält nur im Erdgeschoss und in jeder vierten Etage (Sky-Lobbys).
export const EXPRESS_EVERY = 4;
export const isExpressStop = floor => floor >= 0 && floor % EXPRESS_EVERY === 0;
export const ROOM_TYPES = {
  office: { name: 'Büro', width: 3, cost: 4500, income: 36, people: 8, icon: 'office', tag: 'Arbeit', available: 1 },
  flat: { name: 'Wohnung', width: 3, cost: 3800, income: 28, people: 5, icon: 'flat', tag: 'Wohnen', available: 1 },
  shop: { name: 'Laden', width: 2, cost: 2800, income: 26, people: 3, icon: 'shop', tag: 'Handel', available: 1, visitors: 12 },
  cafe: { name: 'Café', width: 2, cost: 5200, income: 45, people: 4, icon: 'cafe', tag: 'Freizeit', available: 2, visitors: 16 },
  restaurant: { name: 'Restaurant', width: 3, cost: 9000, income: 69, people: 5, icon: 'restaurant', tag: 'Gastro', available: 3, visitors: 24 },
  hotel: { name: 'Hotel', width: 3, cost: 10800, income: 45, people: 6, icon: 'hotel', tag: 'Gäste', available: 4 },
  condo: { name: 'Eigentumswohnung', width: 3, cost: 6000, income: 0, soldIncome: 12, sale: 20000, people: 5, icon: 'condo', tag: 'Verkauf', available: 2 },
  security: { name: 'Sicherheit', width: 2, cost: 5000, income: 0, upkeep: 8, people: 2, icon: 'security', tag: 'Service', available: 4 },
  housekeeping: { name: 'Hausmeister', width: 2, cost: 4000, income: 0, upkeep: 6, people: 2, icon: 'housekeeping', tag: 'Service', available: 4 },
  penthouse: { name: 'Penthouse', width: 3, cost: 28000, income: 150, people: 3, icon: 'penthouse', tag: 'Luxus', available: 5, minFloor: 10 },
  parking: { name: 'Tiefgarage', width: 4, cost: 8000, income: 30, people: 1, icon: 'parking', tag: 'Service', available: 3, basementOnly: true },
  club: { name: 'Nachtclub', width: 3, cost: 11000, income: 75, people: 3, icon: 'club', tag: 'Nachtleben', available: 4, visitors: 40 },
  cinema: { name: 'Kino', width: 4, cost: 14000, income: 90, people: 4, icon: 'cinema', tag: 'Kultur', available: 5, visitors: 60 },
};
// Besuche pro Tag und Person aus diesen Räumen bei Läden, Cafés und Restaurants (Mittag, Abend).
export const VISIT_RATE = { office: 0.8, flat: 0.35, condo: 0.35, hotel: 0.5, penthouse: 1.2 };
// Penthäuser zahlen nur bei bestem Ruf voll: ab dieser Zufriedenheit die volle Miete, darunter weniger (mindestens 20 %).
export const PENTHOUSE_FULL_SATISFACTION = 85;
export const penthouseFactor = satisfaction => Math.min(1, Math.max(0.2, (satisfaction - 60) / (PENTHOUSE_FULL_SATISFACTION - 60)));
// Eigentumswohnungen werden nach einer Wartezeit verkauft (einmalig), der Preis sinkt mit jedem Verkauf (Marktsättigung).
export const CONDO_SALE_HOURS = 30;
export const CONDO_MIN_SATISFACTION = 72;
export const CONDO_MIN_RELIABILITY = 0.9;
export const CONDO_PRICE_DROP = 1500;
export const CONDO_MIN_PRICE = 4000;
export const condoPrice = (state, multiplier = 1) =>
  Math.round(Math.max(CONDO_MIN_PRICE, ROOM_TYPES.condo.sale - CONDO_PRICE_DROP * state.condoSales) * multiplier);

// Läden, Cafés und Restaurants leben von Kundschaft aus dem Haus: Ihre Miete wird mit dem Anteil
// ihrer Besucherplätze gewichtet, den die übrigen Räume tatsächlich füllen können (0 bis 1).
export function venueDemand(state, plannedType) {
  let supply = 0;
  let capacity = 0;
  const rooms = allRooms(state);
  if (plannedType) rooms.push({ type: plannedType });
  for (const room of rooms) {
    const info = ROOM_TYPES[room.type];
    if (info.visitors) capacity += info.visitors;
    else supply += info.people * (VISIT_RATE[room.type] ?? 0);
  }
  return capacity ? Math.min(1, supply / capacity) : 1;
}

// Mittelpunkt (Spalte) eines Raums; Lokale werden im Verkehr danach benannt (`Etage:Mitte`).
export const roomCenter = room => room.start + (ROOM_TYPES[room.type].width - 1) / 2;
export const venueKey = (floor, room) => `${floor}:${roomCenter(room)}`;

// Räume, die den Turm angenehmer machen (heben die Zufriedenheit).
// Ein Hausmeisterraum betreut vier Hotels. Ohne Betreuung sinkt die Hotelmiete bis auf 60 %.
export const HOTELS_PER_HOUSEKEEPING = 4;
export const HOTEL_MIN_SERVICE = 0.6;
export function serviceCoverage(state) {
  const rooms = allRooms(state);
  const hotels = rooms.filter(room => room.type === 'hotel').length;
  const keepers = rooms.filter(room => room.type === 'housekeeping').length;
  return hotels ? Math.min(1, keepers * HOTELS_PER_HOUSEKEEPING / hotels) : 1;
}
export const hotelServiceFactor = coverage => HOTEL_MIN_SERVICE + (1 - HOTEL_MIN_SERVICE) * coverage;

export const AMENITIES = ['cafe', 'restaurant', 'cinema'];
// Tag 1 ist ein Montag. Büros arbeiten nur werktags, Wohnungen sind am Wochenende lebhafter.
export const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const weekdayOf = day => ((day % 7) + 7) % 7;
export const isWeekend = day => weekdayOf(day) >= 5;

export const GOALS = [
  { title: 'Ein belebtes Haus', floors: 5, population: 35, satisfaction: 65, reward: 8000 },
  { title: 'Ein neues Stadtviertel', floors: 9, population: 85, satisfaction: 72, reward: 16000 },
  { title: 'Über den Dächern', floors: 14, population: 145, satisfaction: 78, reward: 30000 },
  { title: 'Wahrzeichen der Stadt', floors: 16, population: 260, satisfaction: 80, reward: 60000 },
  { title: 'Der Gipfel', floors: 16, population: 340, satisfaction: 88, reward: 100000 },
];

// Räume, die mit dem Abschluss des angegebenen Ziels (Anzahl erreichter Ziele) frei werden.
export const roomUnlocked = (state, type) => state.milestone + 1 >= ROOM_TYPES[type].available;

export function unlockedBy(milestone) {
  return Object.values(ROOM_TYPES).filter(room => room.available === milestone + 1).map(room => room.name);
}

export function newGame() {
  return {
    version: 1, cash: 40000, hour: 8, satisfaction: 76, lift: 1, express: 0, queue: 0,
    milestone: 0, speed: 1, strikes: {}, dayEvents: true, condoSales: 0, stars: 0,
    floors: [[]],     // nur das Erdgeschoss mit Lobby neben dem Aufzug; alles Weitere baut der Spieler
    history: [{ hour: 8, message: 'Das Grundstück ist erschlossen: Lobby und Aufzug stehen, der Rest liegt bei dir.' }],
  };
}

export function population(state) {
  return allRooms(state).reduce((total, room) => total + ROOM_TYPES[room.type].people, 0);
}

// Sterne-Wertung: Prestige des Turms. Jeder Stern bringt +4 % auf positive Stundenerträge.
export const STAR_LEVELS = [
  { floors: 3, population: 30, satisfaction: 0 },
  { floors: 6, population: 90, satisfaction: 60 },
  { floors: 9, population: 170, satisfaction: 70 },
  { floors: 13, population: 270, satisfaction: 78 },
  { floors: 16, population: 340, satisfaction: 85 },
];
export const STAR_BONUS = 0.04;
export function starRating(state) {
  const people = population(state);
  return STAR_LEVELS.filter(level => state.floors.length >= level.floors && people >= level.population &&
    state.satisfaction >= level.satisfaction).length;
}
export const starBonus = stars => 1 + STAR_BONUS * stars;
export const adjustedHourlyNet = (net, stars, multiplier = 1) =>
  net > 0 ? Math.round(net * multiplier * starBonus(stars)) : net;

export function appendEvent(state, message) {
  state.history.unshift({ hour: state.hour, message });
  state.history.length = Math.min(state.history.length, 6);
}

export function roomAt(state, floor, column) {
  return floorRooms(state, floor)?.find(room => column >= room.start && column < room.start + ROOM_TYPES[room.type].width);
}

export function roomProblem(state, type, floor, column) {
  if (!Object.hasOwn(ROOM_TYPES, type) || !Number.isInteger(column) || !Number.isInteger(floor)) return 'Wähle einen gültigen Bauplatz.';
  const room = ROOM_TYPES[type];
  if (!roomUnlocked(state, type)) return `Schließe zuerst das Stadtziel „${GOALS[room.available - 2].title}“ ab.`;
  if (room.minFloor && floor < room.minFloor) return `${room.name}s gibt es erst ab Etage ${room.minFloor}.`;
  if (room.basementOnly && floor >= 0) return `${room.name}n gehören ins Untergeschoss.`;
  if (floor < 0 && !BASEMENT_TYPES.includes(type)) return 'Im Untergeschoss sind Handel, Gastronomie, Kino und Service möglich.';
  const problem = placementProblem(state, room.width, floor, column);
  if (problem) return problem;
  if (state.cash < room.cost) return 'Das Baubudget reicht nicht aus.';
  return '';
}

function placementProblem(state, width, floor, column) {
  if (floor === 0) return 'Das Erdgeschoss bleibt der Empfang.';
  if (!floorRooms(state, floor)) return 'Baue zuerst ein Stockwerk.';
  if (!floorServed(state, floor)) return `Der Hauptschacht reicht nur ${MAX_SHAFT_SPAN} Etagen hoch. Baue einen Zwischenaufzug, der diese Etage bedient.`;
  if (column < leftColumn(state) || column + width > rightColumn(state)) return 'Hier ist der Raum zu breit.';
  for (let cell = column; cell < column + width; cell++) {
    if (isShaftCell(state, floor, cell)) return 'Der Aufzugsschacht muss frei bleiben.';
    if (voidAt(state, floor, cell)) return 'Hier ist eine Aussparung in der Fassade.';
    if (roomAt(state, floor, cell)) return 'Dieser Bereich ist bereits bebaut.';
  }
  if (!pathClear(state, floor, column, column + width - 1)) return 'Eine Aussparung versperrt den Weg zum Aufzug.';
  return '';
}

// Aussparungen: Einzelne Rasterfelder einer Etage bleiben frei (Löcher in der Fassade). Dort lässt sich nichts bauen, und man kann
// sie nicht durchqueren. Jeder Raum braucht einen durchgehenden Weg zum Aufzugsschacht; ohne weiteren Schacht oder Treppen
// bleiben Aussparungen deshalb auf Felder beschränkt, die keinen Raum vom Schacht abschneiden. `state.voids`: { Etage: [Spalten] }.
export const VOID_COST = 300;
export const VOID_MOOD_STEP = 6;     // je 6 Aussparungen +1 Zufriedenheit (Licht und Luft), höchstens +3
export const VOID_MOOD_MAX = 3;
export const voidAt = (state, floor, column) => Boolean(state.voids?.[floor]?.includes(column));
export const voidCount = state => Object.values(state.voids ?? {}).reduce((sum, columns) => sum + columns.length, 0);
// Wegstrecke (Felder) vom Schacht bis zur nächsten Kante der Spalten first…last, ohne Aussparung im Weg (sonst null).
function spanDistance(state, floor, first, last, shaft) {
  if (shaft >= first && shaft <= last) return 0;
  const edge = shaft < first ? first : last;
  const lo = Math.min(shaft, edge);
  const hi = Math.max(shaft, edge);
  if ((state.voids?.[floor] ?? []).some(column => column >= lo && column <= hi)) return null;
  return hi - lo;
}
export const shaftTransferOpen = (state, floor, from, to) => spanDistance(state, floor, to, to, from) !== null;
// Der nächste erreichbare Schacht (Hauptschacht oder Zwischenaufzug, der diese Etage bedient).
function nearestDistance(state, floor, first, last, main) {
  let best = null;
  for (const shaft of shaftColumnsAt(state, floor, main)) {
    const distance = spanDistance(state, floor, first, last, shaft);
    if (distance !== null && (best === null || distance < best)) best = distance;
  }
  return best;
}
const pathClear = (state, floor, from, to, main = shaftColumn(state)) => nearestDistance(state, floor, from, to, main) !== null;
export const walkDistance = (state, floor, room, main = shaftColumn(state)) =>
  nearestDistance(state, floor, room.start, room.start + ROOM_TYPES[room.type].width - 1, main);
const roomsReachable = (state, floor, main = shaftColumn(state)) =>
  (floorRooms(state, floor) ?? []).every(room => walkDistance(state, floor, room, main) !== null);
export function voidProblem(state, floor, column) {
  if (!Number.isInteger(floor) || !Number.isInteger(column) || !floorRooms(state, floor) || floor === 0) return 'Wähle ein Feld in einer Etage.';
  if (column < leftColumn(state) || column >= rightColumn(state)) return 'Wähle ein Feld im Turm.';
  if (isShaftCell(state, floor, column)) return 'Hier liegt ein Aufzugsschacht.';
  if (roomAt(state, floor, column)) return 'Hier steht ein Raum. Reiße ihn zuerst ab.';
  if (state.cash < VOID_COST) return 'Das Baubudget reicht nicht aus.';
  if (!voidAt(state, floor, column)) {
    const trial = { ...state, voids: { ...state.voids, [floor]: [...(state.voids?.[floor] ?? []), column] } };
    if (!roomsReachable(trial, floor)) return 'Das würde einen Raum vom Aufzug abschneiden.';
  }
  return '';
}
export function toggleVoid(state, floor, column) {
  const problem = voidProblem(state, floor, column);
  if (problem) return problem;
  recordConstruction(state, -VOID_COST);
  state.voids ??= {};
  const columns = state.voids[floor] ??= [];
  if (voidAt(state, floor, column)) {
    columns.splice(columns.indexOf(column), 1);
    if (!columns.length) delete state.voids[floor];
    if (!Object.keys(state.voids).length) delete state.voids;
    appendEvent(state, `Aussparung in ${floorName(floor)} wieder geschlossen.`);
  } else {
    columns.push(column);
    columns.sort((a, b) => a - b);
    appendEvent(state, `Aussparung in ${floorName(floor)} geschaffen.`);
  }
  return '';
}
// Verkehrswege: je Etage die Zahl der Räume, die weiteste Strecke zum Schacht (Felder) und die Zahl der Aussparungen.
export function pathAnalysis(state) {
  return allFloors(state).filter(([floor]) => floor !== 0).map(([floor, rooms]) => {
    const distances = rooms.map(room => walkDistance(state, floor, room)).filter(distance => distance !== null);
    return { floor, rooms: rooms.length, farthest: distances.length ? Math.max(...distances) : 0, voids: state.voids?.[floor]?.length ?? 0 };
  });
}

export function buildRoom(state, type, floor, column) {
  const problem = roomProblem(state, type, floor, column);
  if (problem) return problem;
  recordConstruction(state, -ROOM_TYPES[type].cost);
  floorRooms(state, floor).push(type === 'condo' ? { type, start: column, since: state.hour } : { type, start: column });
  appendEvent(state, `${ROOM_TYPES[type].name} · ${floorName(floor)} eröffnet.`);
  if (type === 'hotel' && serviceCoverage(state) < 1) {
    appendEvent(state, `Hotels brauchen Hausmeister: Ein Hausmeisterraum betreut ${HOTELS_PER_HOUSEKEEPING} Hotels, sonst sinkt die Hotelmiete bis auf ${HOTEL_MIN_SERVICE * 100} %.`);
  }
  return '';
}

export function demolishRoom(state, floor, column) {
  const room = roomAt(state, floor, column);
  if (!room) return 'Wähle einen bestehenden Raum für den Abriss.';
  const rooms = floorRooms(state, floor);
  rooms.splice(rooms.indexOf(room), 1);
  const key = `${floor}:${room.start}`;
  const refund = room.soldAt === undefined ? Math.floor(ROOM_TYPES[room.type].cost / 2) : 0;   // Verkaufte Wohnungen gehören den Käufern
  recordConstruction(state, refund);
  state.lastDemolition = { floor, room, strikes: state.strikes[key] ?? 0, refund };
  delete state.strikes[key];
  appendEvent(state, `${ROOM_TYPES[room.type].name} · ${floorName(floor)} abgerissen.`);
  return '';
}

export function undoDemolition(state) {
  const demolition = state.lastDemolition;
  if (!demolition) return 'Es gibt keinen Abriss zum Rückgängigmachen.';
  const { floor, room, refund = 0 } = demolition;
  const info = ROOM_TYPES[room.type];
  if (placementProblem(state, info.width, floor, room.start)) return 'Der frühere Platz ist inzwischen bebaut.';
  if (refund > 0 && state.cash < refund) return 'Das Budget reicht für die Rückzahlung der Abrissgutschrift nicht aus.';
  recordConstruction(state, -refund);
  floorRooms(state, floor).push(room);
  if (demolition.strikes) state.strikes[`${floor}:${room.start}`] = demolition.strikes;
  delete state.lastDemolition;
  appendEvent(state, `${info.name} · ${floorName(floor)} wiederhergestellt.`);
  return '';
}

export function evictRoom(state, floor, column) {
  const room = roomAt(state, floor, column);
  if (!room) return 'Hier wohnt niemand.';
  const rooms = floorRooms(state, floor);
  rooms.splice(rooms.indexOf(room), 1);
  appendEvent(state, `${ROOM_TYPES[room.type].name} · ${floorName(floor)}: Mieter ziehen aus.`);
  return '';
}

export function buildFloor(state) {
  if (state.floors.length >= MAX_FLOORS) return 'Der Turm hat seine maximale Höhe erreicht.';
  if (state.cash < FLOOR_COST) return 'Das Baubudget reicht nicht aus.';
  recordConstruction(state, -FLOOR_COST);
  state.floors.push([]);
  appendEvent(state, `Etage ${state.floors.length - 1} gebaut.`);
  return '';
}

export function extendWidth(state, side) {
  if (side !== 'west' && side !== 'east') return 'Wähle die linke oder rechte Turmseite.';
  if ((state[side] ?? 0) >= MAX_WINGS) return 'Diese Turmseite ist bereits vollständig ausgebaut.';
  if (state.cash < WING_COST) return 'Das Baubudget reicht nicht aus.';
  recordConstruction(state, -WING_COST);
  state[side] = (state[side] ?? 0) + 1;
  appendEvent(state, `Der Turm wurde ${side === 'west' ? 'links' : 'rechts'} erweitert.`);
  return '';
}

export function digBasement(state) {
  if (-bottomFloor(state) >= MAX_BASEMENTS) return 'Die maximale Kellertiefe ist erreicht.';
  if (state.cash < BASEMENT_COST) return 'Das Baubudget reicht nicht aus.';
  recordConstruction(state, -BASEMENT_COST);
  (state.basements ??= []).push([]);
  appendEvent(state, `${floorName(bottomFloor(state))} gebaut.`);
  return '';
}

export function shaftProblem(state, column) {
  if (!Number.isInteger(column) || column < leftColumn(state) || column >= rightColumn(state)) return 'Wähle eine Spalte im Turm.';
  if (column === shaftColumn(state)) return 'Hier steht der Schacht bereits.';
  if (allFloors(state).some(([floor]) => roomAt(state, floor, column))) return 'Die Spalte muss auf allen Etagen frei sein.';
  if (allFloors(state).some(([floor]) => voidAt(state, floor, column))) return 'In dieser Spalte liegt eine Aussparung.';
  if (extraShafts(state).some(shaft => Math.abs(shaft.column - column) < SHAFT_MIN_GAP)) return `Zwischen zwei Schächten müssen mindestens ${SHAFT_MIN_GAP} Spalten Abstand liegen.`;
  if (allFloors(state).some(([floor]) => !roomsReachable(state, floor, column))) return 'Dann wären Räume durch Aussparungen vom Schacht abgeschnitten.';
  if (state.cash < SHAFT_MOVE_COST) return 'Das Baubudget reicht nicht aus.';
  return '';
}

export function extraShaftProblem(state, column, from, to) {
  if (extraShafts(state).length >= MAX_EXTRA_SHAFTS) return `Mehr als ${MAX_EXTRA_SHAFTS} Zwischenaufzüge sind nicht möglich.`;
  if (![column, from, to].every(Number.isInteger) || column < leftColumn(state) || column >= rightColumn(state)) return 'Wähle eine Spalte im Turm.';
  if (from < 1 || to > state.floors.length - 1 || to - from + 1 < SHAFT_MIN_SPAN) return `Ein Zwischenaufzug bedient mindestens ${SHAFT_MIN_SPAN} Etagen über dem Erdgeschoss.`;
  if (Math.abs(column - shaftColumn(state)) < SHAFT_MIN_GAP) return `Zum Hauptschacht müssen mindestens ${SHAFT_MIN_GAP} Spalten Abstand liegen.`;
  if (to - from + 1 > MAX_SHAFT_SPAN) return `Ein Schacht bedient höchstens ${MAX_SHAFT_SPAN} Etagen.`;
  const candidate = { column, from, to };
  const span = [from, shaftTop(state, candidate)];
  for (const other of extraShafts(state)) {
    const overlaps = span[0] <= shaftTop(state, other) && other.from <= span[1];
    if (other.column === column && overlaps) return 'In dieser Spalte steht schon ein Schacht.';
    if (overlaps && Math.abs(other.column - column) < SHAFT_MIN_GAP) return `Zwischen zwei Schächten müssen mindestens ${SHAFT_MIN_GAP} Spalten Abstand liegen.`;
  }
  for (let floor = span[0]; floor <= span[1]; floor++) {
    if (roomAt(state, floor, column)) return `In ${floorName(floor)} steht ein Raum im Schacht${floor > to ? ' (Aufzugshäuschen)' : ''}. Reiße ihn zuerst ab.`;
    if (voidAt(state, floor, column)) return `In ${floorName(floor)} liegt eine Aussparung im Schacht.`;
  }
  if (state.cash < shaftCost(from, to)) return 'Das Baubudget reicht nicht aus.';
  return '';
}
export function buildExtraShaft(state, column, from, to) {
  const problem = extraShaftProblem(state, column, from, to);
  if (problem) return problem;
  recordConstruction(state, -shaftCost(from, to));
  (state.shafts ??= []).push({ column, from, to });
  appendEvent(state, `Zwischenaufzug gebaut: Etage ${from} bis ${to}${shaftCapFloor(state, { to }) ? ` (Aufzugshäuschen in Etage ${to + 1})` : ' (Häuschen auf dem Dach)'}.`);
  return '';
}
export const extraShaftAt = (state, floor, column) =>
  extraShafts(state).findIndex(shaft => shaft.column === column && floor >= shaft.from && floor <= shaftTop(state, shaft));
export function removeExtraShaft(state, floor, column) {
  const index = extraShaftAt(state, floor, column);
  if (index < 0) return 'Hier steht kein Zwischenaufzug.';
  const [shaft] = state.shafts.splice(index, 1);
  const stranded = allFloors(state).some(([level, rooms]) => !roomsReachable(state, level) || (rooms.length && !floorServed(state, level)));
  if (stranded) {
    state.shafts.splice(index, 0, shaft);
    return 'Ohne diesen Schacht wären Räume vom Aufzug abgeschnitten.';
  }
  if (!state.shafts.length) delete state.shafts;
  recordConstruction(state, Math.floor(shaftCost(shaft.from, shaft.to) / 2));
  appendEvent(state, `Zwischenaufzug (Etage ${shaft.from} bis ${shaft.to}) abgebaut.`);
  return '';
}

export function moveShaft(state, column) {
  const problem = shaftProblem(state, column);
  if (problem) return problem;
  recordConstruction(state, -SHAFT_MOVE_COST);
  state.shaft = column;
  appendEvent(state, 'Der Aufzugsschacht wurde versetzt.');
  return '';
}

export function upgradeLift(state) {
  if (state.lift >= MAX_LIFT) return 'Der Aufzug ist vollständig ausgebaut.';
  const cost = state.lift * LIFT_COST;
  if (state.cash < cost) return 'Das Baubudget reicht nicht aus.';
  recordConstruction(state, -cost);
  state.lift++;
  appendEvent(state, `Aufzug auf Stufe ${state.lift} ausgebaut.`);
  return '';
}

export function upgradeExpress(state) {
  if (state.express >= EXPRESS_MAX) return 'Mehr Schnellkabinen passen nicht in den Schacht.';
  if (state.floors.length < EXPRESS_MIN_FLOORS) return `Der Schnellaufzug lohnt sich erst ab ${EXPRESS_MIN_FLOORS} Stockwerken.`;
  const cost = EXPRESS_COSTS[state.express];
  if (state.cash < cost) return 'Das Baubudget reicht nicht aus.';
  recordConstruction(state, -cost);
  state.express++;
  appendEvent(state, state.express === 1 ? 'Schnellaufzug gebaut: Er hält nur im Erdgeschoss und in jeder vierten Etage.' :
    'Zweite Schnellkabine gebaut: Sie fährt im selben Takt und entlastet die Sky-Lobbys.');
  return '';
}

export function liftCapacity(state) {
  return [0, 22, 65, 165][state.lift];
}

// Tagesereignisse: Etwa jeder dritte Tag bringt eine Besonderheit, die die Miete einzelner Raumarten verändert.
// Zustandslos aus der Tagesnummer berechnet (kein Zufallsgenerator im Spielstand), daher reproduzierbar.
export const DAY_EVENTS = [
  { id: 'fair', title: 'Messe in der Stadt', text: 'Hotels, Restaurants und Cafés sind gefragt (+40 % Miete).', factor: { hotel: 1.4, restaurant: 1.4, cafe: 1.4 } },
  { id: 'street-party', title: 'Straßenfest', text: 'Läden und Cafés machen mehr Umsatz (+40 % Miete).', factor: { shop: 1.4, cafe: 1.4 } },
  { id: 'slump', title: 'Konjunkturflaute', text: 'Büros zahlen weniger (−20 % Miete).', factor: { office: 0.8 } },
  { id: 'rain', title: 'Regentag', text: 'Kino +40 %, Cafés und Restaurants +25 %, Läden −15 % Miete.', factor: { cinema: 1.4, cafe: 1.25, restaurant: 1.25, shop: 0.85 } },
  { id: 'startup-hype', title: 'Start-up-Boom', text: 'Büros sind begehrt (+30 % Miete).', factor: { office: 1.3 } },
  { id: 'wedding-season', title: 'Hochzeitssaison', text: 'Hotels, Restaurants und Penthäuser feiern mit (+30 % Miete).', factor: { hotel: 1.3, restaurant: 1.3, penthouse: 1.3 } },
  { id: 'housing-boom', title: 'Wohnungsmangel', text: 'Wohnungen sind gefragt (+25 % Miete).', factor: { flat: 1.25 } },
];
const FIRE_EVENT = { title: 'Feuer im Turm', text: 'Sicherheitszentralen dienen als Brandwache und mindern den Schaden.', requiresRoom: 'security' };
const BURGLARY_EVENT = { title: 'Einbrüche', text: 'Sicherheitszentralen schützen Büros, Läden und weitere Gewerberäume.', requiresRoom: 'security' };
const VIP_EVENT = { title: 'VIP-Besuch', text: 'Ab zwei Sternen können VIPs in Hotels oder Penthäusern übernachten. Zufriedene VIPs bringen einen Bonus.', requiresRoom: 'hotel' };

export function unlockedEventsBy(milestone) {
  const events = DAY_EVENTS.filter(event =>
    Math.min(...Object.keys(event.factor).map(type => ROOM_TYPES[type].available)) === milestone + 1);
  return events.concat([BURGLARY_EVENT, FIRE_EVENT, VIP_EVENT].filter(event => ROOM_TYPES[event.requiresRoom].available === milestone + 1));
}

const eventEnabled = (state, event) => state.dayEvents !== false && roomUnlocked(state, event.requiresRoom);
const dayHash = day => {
  let z = Math.imul(day + 1, 0x9e3779b1) >>> 0;
  z = Math.imul(z ^ (z >>> 15), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  return (z ^ (z >>> 16)) >>> 0;
};
// Das Ereignis eines Tages (0 = erster Tag) oder null. Ist keine betroffene Raumart im Turm, zählt der Tag als ruhig.
export function dayEvent(state, day = Math.floor(state.hour / 24)) {
  if (state.dayEvents === false || day < 2) return null;     // die ersten beiden Tage bleiben ruhig
  const hash = dayHash(day);
  if (hash % 100 >= 33) return null;
  const event = DAY_EVENTS[Math.floor(hash / 100) % DAY_EVENTS.length];
  const types = new Set(allRooms(state).map(room => room.type));
  return Object.keys(event.factor).some(type => types.has(type) && roomUnlocked(state, type)) ? event : null;
}

// Brände: An etwa jedem 16. Tag (ab Tag 6, ab 4 Etagen) brennt es irgendwo im Turm. Der Schaden wächst mit der Zahl der Räume;
// die Sicherheitszentralen (Brandwache) mindern ihn im Verhältnis ihrer Abdeckung, volle Abdeckung löscht das Feuer sofort.
export const FIRE_LOSS_PER_ROOM = 350;
export const FIRE_MAX_LOSS = 12000;
export function fire(state, day = Math.floor(state.hour / 24)) {
  if (!eventEnabled(state, FIRE_EVENT) || day < 6 || state.floors.length < 4 || dayHash(day * 13 + 5) % 100 >= 6) return null;
  const rooms = allRooms(state).length;
  if (!rooms) return null;
  const damage = Math.min(FIRE_MAX_LOSS, rooms * FIRE_LOSS_PER_ROOM);
  const coverage = securityCoverage(state);
  return { damage, loss: Math.round(damage * (1 - coverage)), prevented: coverage >= 1 };
}

// Bankkredit: Ein Darlehen gibt sofort Bargeld; zurückzuzahlen sind Betrag + 10 % Gebühr in Tagesraten um Mitternacht.
export const LOAN_AMOUNT = 25000;
export const LOAN_FEE = 0.1;
export const LOAN_INSTALLMENT = 1500;
export function takeLoan(state) {
  if ((state.loan ?? 0) > 0) return 'Es läuft bereits ein Kredit. Tilge ihn zuerst.';
  state.cash += LOAN_AMOUNT;
  state.loan = Math.round(LOAN_AMOUNT * (1 + LOAN_FEE));
  appendEvent(state, `Kredit aufgenommen: +${LOAN_AMOUNT.toLocaleString('de-DE')} €, Rückzahlung ${state.loan.toLocaleString('de-DE')} € in Raten à ${LOAN_INSTALLMENT.toLocaleString('de-DE')} € pro Tag.`);
  return '';
}
export function repayLoan(state) {
  const debt = state.loan ?? 0;
  if (debt <= 0) return 'Es läuft kein Kredit.';
  if (state.cash < debt) return 'Das Budget reicht nicht für die Sondertilgung.';
  state.cash -= debt;
  state.loan = 0;
  appendEvent(state, `Kredit vollständig getilgt (${debt.toLocaleString('de-DE')} €).`);
  return '';
}

// Werbekampagne: Für 4000 € steigert sie 48 Stunden lang die Mieten publikumsabhängiger Räume um 20 %. Es läuft nur eine Kampagne.
export const AD_COST = 4000;
export const AD_HOURS = 48;
export const AD_FACTOR = 1.2;
export const AD_TYPES = ['shop', 'cafe', 'restaurant', 'cinema', 'hotel', 'club'];
export const adActive = state => (state.adUntil ?? 0) > state.hour;
export function startAd(state) {
  if (adActive(state)) return 'Die Werbekampagne läuft noch.';
  if (!allRooms(state).some(room => AD_TYPES.includes(room.type))) return 'Ohne Läden, Gastronomie, Kino, Hotel oder Club lohnt keine Werbung.';
  if (state.cash < AD_COST) return 'Das Budget reicht nicht für die Werbekampagne.';
  state.cash -= AD_COST;
  state.adUntil = state.hour + AD_HOURS + 1;
  appendEvent(state, `Werbekampagne gestartet: −${AD_COST.toLocaleString('de-DE')} €, ${AD_HOURS} Stunden lang +20 % Miete bei Publikumsräumen.`);
  return '';
}

// Mietpolitik: Niedrige Mieten machen zufrieden, hohe bringen mehr Geld, drücken aber die Zufriedenheit (und damit Ruf und Penthaus-Mieten).
export const RENT_POLICIES = {
  low: { label: 'Niedrig', factor: 0.85, mood: 8 },
  normal: { label: 'Normal', factor: 1, mood: 0 },
  high: { label: 'Hoch', factor: 1.2, mood: -15 },
};
export const rentPolicy = state => RENT_POLICIES[state.rentPolicy] ? state.rentPolicy : 'normal';
export function cycleRentPolicy(state) {
  const keys = Object.keys(RENT_POLICIES);
  state.rentPolicy = keys[(keys.indexOf(rentPolicy(state)) + 1) % keys.length];
  appendEvent(state, `Mietpolitik: ${RENT_POLICIES[state.rentPolicy].label.toLowerCase()}e Mieten (${RENT_POLICIES[state.rentPolicy].factor === 1 ? '±0' : (RENT_POLICIES[state.rentPolicy].factor > 1 ? '+' : '−') + Math.round(Math.abs(RENT_POLICIES[state.rentPolicy].factor - 1) * 100) + ' %'} Miete).`);
  return '';
}

// Gebäudeversicherung: Eine laufende Prämie (5 € + 0,70 € je Raum und Stunde) übernimmt 60 % der Schäden aus Feuer und Einbruch.
export const INSURANCE_COVER = 0.6;
export const insurancePremium = state => state.insured ? Math.round(5 + allRooms(state).length * 0.7) : 0;
export const insuredLoss = (state, loss) => state.insured ? Math.round(loss * (1 - INSURANCE_COVER)) : loss;
export function toggleInsurance(state) {
  state.insured = !state.insured;
  appendEvent(state, state.insured ? 'Gebäudeversicherung abgeschlossen: 60 % der Feuer- und Einbruchschäden sind gedeckt.' : 'Gebäudeversicherung gekündigt.');
  return '';
}

// Steuer: Alle 7 Tage (am Wochenwechsel) werden 8 % des Betriebsgewinns der Woche fällig. Bauausgaben mindern den Gewinn,
// ein Verlust wird nicht in die nächste Woche übertragen. `state.taxBase` sammelt Betriebsergebnis minus Bauausgaben.
export const TAX_RATE = 0.08;
export const TAX_PERIOD_DAYS = 7;
export const taxDue = state => Math.round(Math.max(0, state.taxBase ?? 0) * TAX_RATE);

// Dekoration und offene Bereiche: Der Boulevard (drei Ausbaustufen vor dem Empfang) belebt Läden, Cafés und Restaurants
// (+6 % Miete je Stufe) und hebt die Zufriedenheit. Die Dachterrasse (ab 6 Etagen, einmalig) bringt Eintritt und Ruf.
export const BOULEVARD_COSTS = [6000, 10000, 16000];
export const BOULEVARD_TYPES = ['shop', 'cafe', 'restaurant'];
export const BOULEVARD_RENT_BONUS = 0.06;
export const TERRACE_COST = 14000;
export const TERRACE_MIN_FLOORS = 6;
export const TERRACE_INCOME = 50;
export const TERRACE_UPKEEP = 10;
export const boulevardLevel = state => Math.max(0, Math.min(BOULEVARD_COSTS.length, state.boulevard ?? 0));
export const boulevardFactor = state => 1 + BOULEVARD_RENT_BONUS * boulevardLevel(state);
export const terraceNet = state => state.terrace ? TERRACE_INCOME - TERRACE_UPKEEP : 0;
// Zielzufriedenheit: +1 je Boulevardstufe, +2 für die Dachterrasse.
export const decorationMood = state => boulevardLevel(state) + (state.terrace ? 2 : 0) + Math.min(VOID_MOOD_MAX, Math.floor(voidCount(state) / VOID_MOOD_STEP));
export function buildBoulevard(state) {
  const level = boulevardLevel(state);
  if (level >= BOULEVARD_COSTS.length) return 'Der Boulevard ist voll ausgebaut.';
  const cost = BOULEVARD_COSTS[level];
  if (state.cash < cost) return 'Das Baubudget reicht nicht aus.';
  recordConstruction(state, -cost);
  state.boulevard = level + 1;
  appendEvent(state, `Boulevard vor dem Empfang ausgebaut (Stufe ${level + 1} von ${BOULEVARD_COSTS.length}): Läden, Cafés und Restaurants profitieren.`);
  return '';
}
export function buildTerrace(state) {
  if (state.terrace) return 'Die Dachterrasse steht bereits.';
  if (state.floors.length - 1 < TERRACE_MIN_FLOORS) return `Die Dachterrasse braucht mindestens ${TERRACE_MIN_FLOORS} Etagen.`;
  if (state.cash < TERRACE_COST) return 'Das Baubudget reicht nicht aus.';
  recordConstruction(state, -TERRACE_COST);
  state.terrace = true;
  appendEvent(state, 'Dachterrasse eröffnet: Eintritt und besserer Ruf.');
  return '';
}

// Komfort-Treppenhaus: Einmaliger Ausbau (ab 4 Etagen). Genervte Wartende nehmen die Treppe früher (ab Stress 18 statt 30), auch bis zu
// 5 statt 3 Etagen weit und mit kürzerer Gehzeit je Etage (siehe `STAIRWELL_CONFIG` in traffic.js). Entlastet den Aufzug und verhindert Absprünge.
export const STAIRWELL_COST = 12000;
export const STAIRWELL_MIN_FLOORS = 4;
export function buildStairwell(state) {
  if (state.stairwell) return 'Das Komfort-Treppenhaus steht bereits.';
  if (state.floors.length - 1 < STAIRWELL_MIN_FLOORS) return `Das Treppenhaus braucht mindestens ${STAIRWELL_MIN_FLOORS} Etagen.`;
  if (state.cash < STAIRWELL_COST) return 'Das Baubudget reicht nicht aus.';
  recordConstruction(state, -STAIRWELL_COST);
  state.stairwell = true;
  appendEvent(state, 'Komfort-Treppenhaus gebaut: Wartende weichen früher und weiter auf die Treppe aus.');
  return '';
}

// Dispo: Rutscht die Kasse ins Minus (z. B. durch Unterhalt), berechnet die Bank täglich Zinsen auf die Schulden.
export const OVERDRAFT_DAILY_RATE = 0.03;
export const overdraftInterest = cash => cash < 0 ? Math.max(1, Math.round(-cash * OVERDRAFT_DAILY_RATE)) : 0;

// VIP-Besuch: An etwa jedem zwölften Tag (ab Tag 5) kündigt sich ein Prominenter an, sobald der Turm mindestens 2 Sterne hat und
// ein Hotel oder Penthouse besitzt. Bei Zufriedenheit >= VIP_MIN_SATISFACTION zahlt er (und sein Gefolge) einen Bonus je
// Luxuszimmer, sonst gibt es schlechte Presse (Zufriedenheit -3).
export const VIP_MIN_STARS = 2;
export const VIP_MIN_SATISFACTION = 75;
export const VIP_PRESS_PENALTY = 3;
export const VIP_BONUS_PER_ROOM = { hotel: 500, penthouse: 1200 };
export const VIP_MAX_BONUS = 12000;
export function vipPotentialBonus(state) {
  return Math.min(VIP_MAX_BONUS, allRooms(state).reduce((sum, room) => sum + (VIP_BONUS_PER_ROOM[room.type] ?? 0), 0));
}
export function vipVisit(state, day = Math.floor(state.hour / 24)) {
  if (!eventEnabled(state, VIP_EVENT) || day < 5 || dayHash(day * 17 + 3) % 100 >= 8 || starRating(state) < VIP_MIN_STARS) return null;
  const bonus = vipPotentialBonus(state);
  if (!bonus) return null;
  return state.satisfaction >= VIP_MIN_SATISFACTION ? { success: true, bonus } : { success: false, bonus: 0 };
}

// Einbrüche: An etwa jedem zehnten Tag (ab Tag 4) versucht jemand, in Läden, Lokale, Hotels und Büros einzubrechen. Eine
// Sicherheitszentrale deckt `SECURITY_FLOORS` Etagen ab; ohne ausreichende Abdeckung geht Geld verloren.
export const SECURITY_FLOORS = 6;
export const BURGLARY_LOSS_PER_ROOM = 400;
export const BURGLARY_MAX_LOSS = 8000;
const BURGLARY_TARGETS = ['office', 'shop', 'cafe', 'restaurant', 'hotel', 'cinema', 'club'];
export function securityCoverage(state) {
  const keepers = allRooms(state).filter(room => room.type === 'security').length;
  return Math.min(1, keepers * SECURITY_FLOORS / Math.max(1, state.floors.length - 1 - bottomFloor(state)));
}
// Schaden eines Einbruchs an diesem Tag (0 = kein Einbruch) und ob er verhindert wurde.
export function burglary(state, day = Math.floor(state.hour / 24)) {
  if (!eventEnabled(state, BURGLARY_EVENT) || day < 3 || dayHash(day * 31 + 7) % 100 >= 10) return null;
  const targets = allRooms(state).filter(room => BURGLARY_TARGETS.includes(room.type)).length;
  if (!targets) return null;
  const damage = Math.min(BURGLARY_MAX_LOSS, targets * BURGLARY_LOSS_PER_ROOM);
  const coverage = securityCoverage(state);
  return { damage, loss: Math.round(damage * (1 - coverage)), prevented: coverage >= 1 };
}

// venueFill (optional): gemessene Auslastung je Lokal (0 bis 1, Schlüssel `venueKey`) aus dem Verkehr.
// Lokale ohne Messwert (noch keine Besuchsdaten) rechnen mit der Erwartung `venueDemand`.
// Lärm: Ein Nachtclub stört Wohnungen, Eigentumswohnungen, Hotels und Penthäuser auf derselben sowie der Etage direkt darüber und
// darunter (-15 % Miete). Ein Club im tiefsten Untergeschoss trifft so nur das Erdgeschoss und das erste Untergeschoss.
export const NOISE_RADIUS = 1;
export const NOISE_FACTOR = 0.85;
export const NOISE_SENSITIVE = ['flat', 'condo', 'hotel', 'penthouse'];
export function noisyFloors(state) {
  const floors = new Set();
  for (const [floor, rooms] of allFloors(state)) if (rooms.some(room => room.type === 'club')) {
    for (let near = floor - NOISE_RADIUS; near <= floor + NOISE_RADIUS; near++) floors.add(near);
  }
  return floors;
}
// Tiefgaragen (nur im Untergeschoss): Jede steigert die Mieten von Büros, Hotels und Penthäusern um 4 % (höchstens drei zählen).
export const PARKING_BONUS = 0.04;
export const PARKING_MAX = 3;
export const PARKING_BENEFICIARIES = ['office', 'hotel', 'penthouse'];
export const parkingFactor = state => 1 + PARKING_BONUS * Math.min(PARKING_MAX, allRooms(state).filter(room => room.type === 'parking').length);
export function roomEconomy(state, reliability = 1, venueFill) {
  const demand = venueDemand(state);
  const event = dayEvent(state);
  const hotelService = hotelServiceFactor(serviceCoverage(state));
  const reputation = 0.55 + state.satisfaction / 200;
  const noisy = noisyFloors(state);
  const parking = parkingFactor(state);
  const ad = adActive(state);
  const policy = RENT_POLICIES[rentPolicy(state)].factor;
  const boulevard = boulevardFactor(state);
  return allFloors(state).flatMap(([floor, rooms]) => rooms.map(room => {
    const info = ROOM_TYPES[room.type];
    const measured = info.visitors ? venueFill?.[venueKey(floor, room)] : undefined;
    const rawRent = (room.soldAt === undefined ? info.income : info.soldIncome ?? info.income) *
      (event?.factor[room.type] ?? 1) * (room.type === 'penthouse' ? penthouseFactor(state.satisfaction) : 1) *
      (room.type === 'hotel' ? hotelService : 1) * (PARKING_BENEFICIARIES.includes(room.type) ? parking : 1) *
      (noisy.has(floor) && NOISE_SENSITIVE.includes(room.type) ? NOISE_FACTOR : 1) *
      (ad && AD_TYPES.includes(room.type) ? AD_FACTOR : 1) * policy * (BOULEVARD_TYPES.includes(room.type) ? boulevard : 1) *
      (info.visitors ? measured ?? demand : 1);
    const upkeep = info.upkeep ?? 0;
    return { floor, room, rawRent, upkeep, noisy: noisy.has(floor) && NOISE_SENSITIVE.includes(room.type), net: rawRent * reliability * reputation - upkeep,
      estimated: Boolean(info.visitors) && measured === undefined };
  }));
}

export function hourlyNet(state, reliability = 1, venueFill) {
  let rent = 0;
  let upkeep = 0;
  for (const room of roomEconomy(state, reliability, venueFill)) {
    rent += room.rawRent;
    upkeep += room.upkeep;
  }
  return Math.round(rent * reliability * (0.55 + state.satisfaction / 200)) -
    ((state.floors.length - bottomFloor(state)) * 3 + state.lift * 4 + state.express * 6 + extraShafts(state).length * SHAFT_UPKEEP + upkeep + insurancePremium(state)) + terraceNet(state);
}

// Verkauft Eigentumswohnungen, die lange genug fertig sind, solange der Turm einen guten Ruf hat.
function sellCondos(state, reliability, multiplier = 1) {
  if (state.satisfaction < CONDO_MIN_SATISFACTION || reliability < CONDO_MIN_RELIABILITY) return;
  for (const [level, floor] of allFloors(state)) {
    for (const room of floor) {
      if (room.type !== 'condo' || room.soldAt !== undefined || state.hour - (room.since ?? state.hour) < CONDO_SALE_HOURS) continue;
      const price = condoPrice(state, multiplier);
      room.soldAt = state.hour;
      state.condoSales++;
      state.cash += price;
      appendEvent(state, `Eigentumswohnung in Etage ${level} verkauft: +${price.toLocaleString('de-DE')} €`);
    }
  }
}

// live (optional): { waiting, meanPeak, reliability } aus der Verkehrssimulation (traffic.js).
// Ohne live gilt das alte Stundenmodell mit abstrakter Aufzugskapazität.
// options.incomeMultiplier (Debug-Einstellung, Standard 1): vervielfacht Einnahmen, Prämien und Verkäufe, nicht die Ausgaben.
export function advanceHour(state, live, options = {}) {
  const multiplier = options.incomeMultiplier ?? 1;
  state.hour++;
  const clock = state.hour % 24;
  const people = population(state);
  const cafes = allRooms(state).filter(room => AMENITIES.includes(room.type)).length;
  let target;
  if (live) {
    state.queue = live.waiting;
    target = Math.round(Math.max(22, Math.min(98, 92 + cafes * 3 - live.meanPeak * 0.9)));
  } else {
    const traffic = [8, 9, 17, 18].includes(clock) ? 0.94 : clock < 6 || clock > 22 ? 0.12 : 0.43;
    state.queue = Math.min(people * 2, Math.max(0, state.queue + Math.round(people * traffic) - liftCapacity(state)));
    target = Math.max(22, Math.min(98, 88 + cafes * 3 - state.queue * 2));
  }
  target = Math.max(5, Math.min(98, target + RENT_POLICIES[rentPolicy(state)].mood + decorationMood(state)));
  state.satisfaction += Math.sign(target - state.satisfaction) * Math.min(3, Math.abs(target - state.satisfaction));

  const net = hourlyNet(state, live?.reliability, live?.venueFill);
  if (state.adUntil === state.hour) appendEvent(state, 'Die Werbekampagne ist ausgelaufen.');
  const stars = starRating(state);
  recordOperating(state, adjustedHourlyNet(net, stars, multiplier));
  if (stars > (state.stars ?? 0)) appendEvent(state, `${'★'.repeat(stars)} Dein Turm hat jetzt ${stars} ${stars === 1 ? 'Stern' : 'Sterne'}: +${Math.round(STAR_BONUS * stars * 100)} % Ertrag.`);
  state.stars = Math.max(state.stars ?? 0, stars);
  sellCondos(state, live?.reliability ?? 1, multiplier);
  if (clock === 0) {
    const day = Math.floor(state.hour / 24);
    if (state.dayStartCash !== undefined) {
      const delta = state.cash - state.dayStartCash;
      state.lastDayNet = delta;
      appendEvent(state, `Tagesbilanz: ${delta >= 0 ? '+' : '−'}${Math.abs(delta).toLocaleString('de-DE')} € gegenüber gestern.`);
    }
    // Stundenbuchung und Verkauf schließen den Vortag ab. Kreditrate, Zinsen und Ereignisse gehören zum neuen Tag.
    closeFinanceDay(state, day, state.dayStartCash === undefined ? undefined : state.lastDayNet);
    state.dayStartCash = state.cash;
    appendEvent(state, `Tag ${day + 1} beginnt.`);
    const event = dayEvent(state);
    if (event) appendEvent(state, `${event.title}: ${event.text}`);
    if ((state.loan ?? 0) > 0) {
      const rate = Math.min(state.loan, LOAN_INSTALLMENT);
      state.cash -= rate;
      state.loan -= rate;
      appendEvent(state, state.loan ? `Kreditrate: −${rate.toLocaleString('de-DE')} €, Restschuld ${state.loan.toLocaleString('de-DE')} €.` : `Letzte Kreditrate: −${rate.toLocaleString('de-DE')} €. Der Kredit ist abbezahlt.`);
    }
    const interest = overdraftInterest(state.cash);
    if (interest) {
      state.cash -= interest;
      appendEvent(state, `Dispo-Zinsen: −${interest.toLocaleString('de-DE')} €. Die Kasse ist im Minus, die Bank berechnet ${OVERDRAFT_DAILY_RATE * 100} % pro Tag.`);
    }
    const vip = vipVisit(state);
    if (vip?.success) {
      const bonus = Math.round(vip.bonus * multiplier);
      state.cash += bonus;
      state.lastVipVisit = { day, bonus, satisfactionLoss: 0 };
      appendEvent(state, `VIP-Besuch: Ein Prominenter übernachtet im Turm und lässt ${bonus.toLocaleString('de-DE')} € da.`);
    } else if (vip) {
      const satisfactionLoss = Math.min(state.satisfaction, VIP_PRESS_PENALTY);
      state.satisfaction -= satisfactionLoss;
      state.lastVipVisit = { day, bonus: 0, satisfactionLoss };
      appendEvent(state, `VIP-Besuch: Der Promi war unzufrieden, schlechte Presse (ab ${VIP_MIN_SATISFACTION} % Zufriedenheit zahlt er).`);
    }
    if (day > 0 && day % TAX_PERIOD_DAYS === 0) {
      const tax = taxDue(state);
      state.taxBase = 0;
      if (tax > 0) {
        state.cash -= tax;
        appendEvent(state, `Steuerbescheid: −${tax.toLocaleString('de-DE')} € (${Math.round(TAX_RATE * 100)} % des Wochengewinns nach Bauausgaben).`);
      }
    }
    const blaze = fire(state);
    if (blaze) blaze.loss = insuredLoss(state, blaze.loss);
    if (blaze) state.lastFire = { day, loss: blaze.loss, prevented: blaze.prevented };
    if (blaze?.prevented) appendEvent(state, 'Feuer im Turm: Die Brandwache hat es sofort gelöscht.');
    else if (blaze) {
      state.cash -= blaze.loss;
      state.satisfaction = Math.max(0, state.satisfaction - 2);
      appendEvent(state, `Feuer im Turm: −${blaze.loss.toLocaleString('de-DE')} €. Sicherheitszentralen mindern den Schaden.`);
    }
    const theft = burglary(state);
    if (theft?.prevented) appendEvent(state, 'Einbruchsversuch: Der Sicherheitsdienst hat die Täter gestellt.');
    else if (theft) {
      theft.loss = insuredLoss(state, theft.loss);
      state.cash -= theft.loss;
      appendEvent(state, `Einbruch in der Nacht: −${theft.loss.toLocaleString('de-DE')} €. Eine Sicherheitszentrale deckt ${SECURITY_FLOORS} Etagen ab.`);
    }
  }

  const goal = GOALS[state.milestone];
  if (goal && state.floors.length >= goal.floors && people >= goal.population && state.satisfaction >= goal.satisfaction) {
    state.cash += Math.round(goal.reward * multiplier);
    state.milestone++;
    const unlocked = unlockedBy(state.milestone);
    appendEvent(state, `Stadtziel erreicht · ${goal.title}${unlocked.length ? ` · ${unlocked.join(', ')} freigeschaltet` : ''}`);
    if (state.milestone === GOALS.length) appendEvent(state, 'Alle Stadtziele erreicht: Dein Turm überragt die Stadt.');
  }
}

// Spielstand-Übertragung: Gibt den geladenen Stand zurück oder null, wenn der Text kein gültiger Spielstand ist.
export function importGame(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return loadGame(raw.trim(), () => null);
}

function validShafts(saved) {
  const shafts = saved.shafts;
  if (!Array.isArray(shafts) || !shafts.length || shafts.length > MAX_EXTRA_SHAFTS) return false;
  const kept = [];
  for (const shaft of shafts) {
    if (!shaft || typeof shaft !== 'object') return false;
    const { column, from, to } = shaft;
    const trial = { ...saved, shafts: kept, cash: Infinity, voids: undefined };
    if (extraShaftProblem(trial, column, from, to)) return false;
    kept.push({ column, from, to });
  }
  saved.shafts = kept;
  return true;
}

function validVoids(saved) {
  const voids = saved.voids;
  if (!voids || typeof voids !== 'object' || Array.isArray(voids)) return false;
  return Object.entries(voids).every(([key, columns]) => {
    const floor = Number(key);
    if (!/^-?\d+$/.test(key) || floor === 0 || !floorRooms(saved, floor) || !Array.isArray(columns) || !columns.length) return false;
    return columns.every((column, index) => Number.isInteger(column) && column >= leftColumn(saved) && column < rightColumn(saved) &&
      !isShaftCell(saved, floor, column) && !roomAt(saved, floor, column) && (index === 0 || column > columns[index - 1])) &&
      roomsReachable(saved, floor);
  });
}

export function loadGame(raw, fallback = newGame) {
  try {
    const saved = JSON.parse(raw);
    if (!saved || saved.version !== 1 || !Array.isArray(saved.floors) ||
        saved.floors.length < 1 || saved.floors.length > MAX_FLOORS ||
        !Array.isArray(saved.floors[0]) || saved.floors[0].length ||
        !Number.isSafeInteger(saved.cash) || !Number.isSafeInteger(saved.hour) || saved.hour < 0 ||
        !Number.isInteger(saved.lift) || saved.lift < 1 || saved.lift > MAX_LIFT ||
        (saved.dayEvents !== undefined && typeof saved.dayEvents !== 'boolean') ||
        (saved.condoSales !== undefined && !(Number.isSafeInteger(saved.condoSales) && saved.condoSales >= 0)) ||
        (saved.express !== undefined && !(Number.isInteger(saved.express) && saved.express >= 0 && saved.express <= EXPRESS_MAX)) ||
        !Number.isInteger(saved.milestone) || saved.milestone < 0 || saved.milestone > GOALS.length ||
        !Number.isInteger(saved.satisfaction) || saved.satisfaction < 0 || saved.satisfaction > 100 ||
        !Number.isInteger(saved.queue) || saved.queue < 0 || ![0, 1, 3].includes(saved.speed)) return fallback();

    for (const side of ['west', 'east']) {
      if (saved[side] !== undefined && (!Number.isInteger(saved[side]) || saved[side] < 0 || saved[side] > MAX_WINGS)) return fallback();
    }
    if (!Number.isInteger(shaftColumn(saved)) || shaftColumn(saved) < leftColumn(saved) || shaftColumn(saved) >= rightColumn(saved)) return fallback();
    if (saved.basements !== undefined && (!Array.isArray(saved.basements) || saved.basements.length > MAX_BASEMENTS)) return fallback();
    for (const [level, floor] of allFloors(saved)) {
      if (!Array.isArray(floor)) return fallback();
      const occupied = new Set([shaftColumn(saved)]);
      for (const room of floor) {
        if (!room || !Object.hasOwn(ROOM_TYPES, room.type) || !Number.isInteger(room.start) || room.start < leftColumn(saved) ||
            [room.since, room.soldAt].some(hour => hour !== undefined && !(Number.isSafeInteger(hour) && hour >= 0)) ||
            room.start + ROOM_TYPES[room.type].width > rightColumn(saved) ||
            (level < 0 && !BASEMENT_TYPES.includes(room.type)) || (level >= 0 && ROOM_TYPES[room.type].basementOnly)) return fallback();
        for (let cell = room.start; cell < room.start + ROOM_TYPES[room.type].width; cell++) {
          if (occupied.has(cell)) return fallback();
          occupied.add(cell);
        }
      }
    }
    saved.express ??= 0;
    saved.dayEvents ??= true;
    if (saved.pendingGoal !== saved.milestone || saved.milestone === 0) delete saved.pendingGoal;
    saved.condoSales ??= 0;
    if (!(Number.isSafeInteger(saved.loan) && saved.loan >= 0 && saved.loan <= LOAN_AMOUNT * (1 + LOAN_FEE))) delete saved.loan;
    if (!Number.isSafeInteger(saved.taxBase)) delete saved.taxBase;
    if (!(Number.isInteger(saved.boulevard) && saved.boulevard >= 1 && saved.boulevard <= BOULEVARD_COSTS.length)) delete saved.boulevard;
    if (saved.shafts !== undefined && !validShafts(saved)) delete saved.shafts;
    if (saved.voids !== undefined && !validVoids(saved)) delete saved.voids;
    if (saved.stairwell !== true) delete saved.stairwell;
    if (saved.terrace !== true) delete saved.terrace;
    if (typeof saved.insured !== 'boolean') delete saved.insured;
    if (!RENT_POLICIES[saved.rentPolicy]) delete saved.rentPolicy;
    if (!(Number.isSafeInteger(saved.adUntil) && saved.adUntil >= 0)) delete saved.adUntil;
    for (const key of ['dayStartCash', 'lastDayNet']) if (!Number.isSafeInteger(saved[key])) delete saved[key];
    if (saved.financeStats !== undefined) {
      saved.financeStats = restoreFinanceStats(saved.financeStats, Math.floor(saved.hour / 24), saved.dayStartCash);
    }
    saved.stars = Number.isInteger(saved.stars) && saved.stars >= 0 && saved.stars <= STAR_LEVELS.length ? saved.stars : 0;
    const blaze = saved.lastFire;
    if (!blaze || !Number.isSafeInteger(blaze.day) || blaze.day < 0 || blaze.day > Math.floor(saved.hour / 24) ||
        !Number.isSafeInteger(blaze.loss) || blaze.loss < 0 || blaze.loss > FIRE_MAX_LOSS ||
        typeof blaze.prevented !== 'boolean' || (blaze.prevented && blaze.loss !== 0)) delete saved.lastFire;
    const visit = saved.lastVipVisit;
    if (!visit || !Number.isSafeInteger(visit.day) || visit.day < 0 || visit.day > Math.floor(saved.hour / 24) ||
        !Number.isSafeInteger(visit.bonus) || visit.bonus < 0 ||
        !Number.isInteger(visit.satisfactionLoss) || visit.satisfactionLoss < 0 || visit.satisfactionLoss > VIP_PRESS_PENALTY ||
        (visit.bonus > 0 && visit.satisfactionLoss > 0)) delete saved.lastVipVisit;
    const strikes = saved.strikes;
    saved.strikes = strikes && typeof strikes === 'object' && !Array.isArray(strikes) &&
      Object.entries(strikes).every(([key, count]) => /^-?\d+:-?\d+$/.test(key) && Number.isInteger(count) && count >= 1 && count <= 9) ?
      strikes : {};
    saved.history = Array.isArray(saved.history) ? saved.history.filter(event =>
      Number.isSafeInteger(event?.hour) && event.hour >= 0 && typeof event.message === 'string').slice(0, 6) : [];
    const demolition = saved.lastDemolition;
    if (demolition) {
      const { floor, room } = demolition;
      const width = room && Object.hasOwn(ROOM_TYPES, room.type) ? ROOM_TYPES[room.type].width : 0;
      if (!Number.isInteger(floor) || floor === 0 || floor < bottomFloor(saved) || floor >= saved.floors.length || !width ||
          !Number.isInteger(room.start) || room.start < leftColumn(saved) || room.start + width > rightColumn(saved) ||
          (room.start <= shaftColumn(saved) && room.start + width > shaftColumn(saved))) {
        delete saved.lastDemolition;
      } else if (!Number.isInteger(demolition.strikes) || demolition.strikes < 0 || demolition.strikes > 9) {
        demolition.strikes = 0;
      }
      if (!Number.isSafeInteger(demolition.refund) || demolition.refund < 0) delete demolition.refund;
    } else {
      delete saved.lastDemolition;
    }
    return saved;
  } catch {
    return fallback();
  }
}
