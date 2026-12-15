import { initMobileWorkspace } from './mobile-workspace.js';
import { initTowerZoom } from './tower-zoom.js';
import { initPlacementOverlay } from './placement-overlay.js';
import { initGoalDialog } from './goal-dialog.js';
import { initStatistics } from './statistics-ui.js';
import { compareRooms } from './room-statistics.js';
import { initElevatorMap } from './elevator-map-ui.js';
import { trafficDayStats } from './statistics.js';
import { drawIcons } from './icons.js';
import { activateGraphics } from './graphics.js';
import { HEATMAP_LEGENDS, HEATMAP_NOTES, heatmapRoomKey, heatmapValues } from './heatmaps.js';
import { SimulationClock } from './simulation-clock.js';
import { SETTINGS_KEY, loadSettings, incomeMultiplier } from './settings.js';
import { initSettingsUI, saveSettings } from './settings-ui.js';
import { TrafficPresentation } from './traffic-presentation.js';
import {
  COLUMNS, floorName, allFloors, leftColumn, rightColumn, bottomFloor, shaftColumn,
  MAX_WINGS, WING_COST, MAX_BASEMENTS, BASEMENT_COST, SHAFT_MOVE_COST, extendWidth, digBasement, shaftProblem, moveShaft,
  MAX_FLOORS, MAX_LIFT, FLOOR_COST, LIFT_COST, ROOM_TYPES, GOALS,
  newGame, loadGame, population, roomAt, roomProblem, buildRoom, buildFloor,
  upgradeLift, upgradeExpress, EXPRESS_COSTS, EXPRESS_MAX, EXPRESS_MIN_FLOORS, EXPRESS_EVERY, isExpressStop, advanceHour, hourlyNet, WEEKDAYS, weekdayOf, venueDemand,
  roomUnlocked, unlockedBy, unlockedEventsBy, demolishRoom, undoDemolition, evictRoom, appendEvent, dayEvent, venueKey,
  HOTELS_PER_HOUSEKEEPING, serviceCoverage, hotelServiceFactor,
  PARKING_BONUS, PARKING_MAX,
  PENTHOUSE_FULL_SATISFACTION, penthouseFactor, NOISE_FACTOR, NOISE_RADIUS, NOISE_SENSITIVE, noisyFloors,
  condoPrice, CONDO_SALE_HOURS, CONDO_MIN_SATISFACTION, CONDO_MIN_RELIABILITY, SECURITY_FLOORS, securityCoverage,
  starRating, STAR_BONUS, takeLoan, repayLoan, importGame, LOAN_AMOUNT, LOAN_INSTALLMENT, voidAt, voidCount, voidProblem, toggleVoid, VOID_COST, extraShafts, extraShaftAt, extraShaftProblem, buildExtraShaft, removeExtraShaft, shaftCapFloor, shaftCost, MAX_EXTRA_SHAFTS, MAX_SHAFT_SPAN, mainShaftTop, SHAFT_MIN_SPAN, startAd, buildStairwell, STAIRWELL_COST, STAIRWELL_MIN_FLOORS, boulevardLevel, BOULEVARD_COSTS, buildBoulevard, buildTerrace, TERRACE_COST, TERRACE_MIN_FLOORS, terraceNet, toggleInsurance, insurancePremium, RENT_POLICIES, rentPolicy, cycleRentPolicy, AD_COST, AD_HOURS, STAR_LEVELS, adjustedHourlyNet,
  overdraftInterest, OVERDRAFT_DAILY_RATE, vipPotentialBonus, VIP_MIN_STARS, VIP_MIN_SATISFACTION, VIP_PRESS_PENALTY,
} from './simulation.js';
import {
  TICKS_PER_HOUR, TICKS_PER_MINUTE, TICKS_PER_DAY, createTraffic, restoreTraffic, cinemaShowMinutes, CLUB_ARRIVALS,
  syncPopulation, setCars, applyStairs, liveStats, inService, queueOnFloor, venueMeasurement,
  tick as trafficTick, summary as trafficSummary,
} from './traffic.js';

const byId = id => document.getElementById(id);
const numbers = new Intl.NumberFormat('de-DE');
const minutes = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const money = amount => numbers.format(amount) + ' €';
const rentPerHour = amount => `${money(Math.round(amount * 10) / 10)}/h`;
const noiseReduction = Math.round((1 - NOISE_FACTOR) * 100);
const clubNoiseNote = `Lärm · −${noiseReduction} % Wohn- und Hotelmiete auf dieser und den ${NOISE_RADIUS === 1 ? 'direkt benachbarten Etagen' : `je ${NOISE_RADIUS} nächsten Etagen`}`;
const penthouseRentNote = `Volle Miete ab ${PENTHOUSE_FULL_SATISFACTION} % Zufriedenheit`;
const hourLabel = hour => String(hour % 24).padStart(2, '0') + ':00';
const tickTimeLabel = tick => {
  const minute = Math.floor(tick / TICKS_PER_MINUTE);
  return hourLabel(Math.floor(minute / 60)).slice(0, 3) + String(minute % 60).padStart(2, '0');
};
const serviceLabel = (index, until) => `Kabine ${index} bis ${tickTimeLabel(until)} in Wartung`;
const floorLabel = floorName;
const saveKey = 'highrise.save.v1';
const graphics = activateGraphics();
const grid = byId('tower-grid');
const viewport = byId('viewport');
const towerNav = byId('tower-nav');
const towerFloor = byId('tower-floor');
const buildSheet = byId('build-sheet');
const roomSheet = byId('room-sheet');
const floorTraffic = byId('floor-traffic');
const trafficFloor = byId('traffic-floor');
const roomButtons = new Map();
const heatmapMode = byId('heatmap-mode');
const heatmapPeriod = byId('heatmap-period');
let roomVisuals = new Map();
let displayedHeatmap = new Map();
const speedButtons = document.querySelectorAll('[data-speed]');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const MAX_VISUAL_FRAME_MS = 50;
const WALK_MS_PER_CELL = 120;
const WALK_FRAME_MS = 140;
let state = newGame();
try {
  state = loadGame(localStorage.getItem(saveKey));
} catch {
  // The game can run with storage disabled.
}
let settings = loadSettings(null);
try {
  settings = loadSettings(localStorage.getItem(SETTINGS_KEY));
} catch {
  // Ohne Speicher gelten die Standardwerte.
}
let selected = 'office';
let focusCell = { floor: 2, column: 0 };
let preview = [];
let traffic;
let savedTrafficTick;
let liftCars = [];
let shaftDraft = null;
let placement = null;
let landings = new Map();
let clock;
const presentation = new TrafficPresentation();
let catchUpRemaining = 0;
let lastFrame = null;
let hiddenSince = null;
const peopleLayer = document.createElement('div');
peopleLayer.className = 'people';
peopleLayer.setAttribute('aria-hidden', 'true');
const dots = new Map();
let nextCondo = null;

function startTraffic() {
  traffic = restoreTraffic(state, state.traffic) ??
    createTraffic(state, { seed: state.hour + 1, minute: state.hour * 60, cars: state.lift, express: state.express, strikes: state.strikes });
  delete state.traffic;
  clock = new SimulationClock();
  resetPresentation();
  catchUpRemaining = 0;
  lastFrame = null;
  hiddenSince = null;
}

for (const [type, info] of Object.entries(ROOM_TYPES)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tool room-tool';
  button.dataset.roomCategory = ['flat', 'condo', 'penthouse'].includes(type) ? 'housing' :
    ['security', 'housekeeping', 'parking'].includes(type) ? 'service' : 'business';
  const hourly = info.upkeep ? `−${rentPerHour(info.upkeep)}` : rentPerHour(info.income);
  const capacity = `${numbers.format(info.people)} Pers.`;
  button.innerHTML = `
    <span class="tool-icon ${type}" data-icon="${info.icon}"></span>
    <span class="tool-copy"><strong>${info.name}</strong><small><span class="room-tag">${info.tag} · </span><span class="room-size"></span></small></span>
    <b></b>
    <span class="room-stats">${capacity} · ${type === 'condo' ? `${rentPerHour(info.soldIncome)} nach Verkauf` : hourly}</span>
    ${type === 'housekeeping' ? `<span class="room-forecast">Betreut bis zu ${HOTELS_PER_HOUSEKEEPING} Hotels</span>` : ''}
    ${type === 'parking' ? `<span class="room-forecast">Nur im Untergeschoss · +${Math.round(PARKING_BONUS * 100)} % Miete für Büros, Hotels und Penthäuser je Garage (bis ${PARKING_MAX})</span>` : ''}
    ${info.visitors || type === 'condo' || type === 'security' || type === 'penthouse' ? '<span class="room-forecast"></span>' : ''}`;
  button.addEventListener('click', () => {
    selectTool(type);
    workspace.closeBuild();
  });
  byId('build-list').append(button);
  roomButtons.set(type, button);
}
drawIcons(graphics.icons);

const workspace = initMobileWorkspace();
const elevatorMap = initElevatorMap(grid, floor => {
  jumpToFloor(floor);
  const stops = [...byId(`tower-level-${floor}`).querySelectorAll('.elevator-map-stop[data-transfer="true"]')]
    .map(stop => stop.getBoundingClientRect());
  if (stops.length) {
    const view = viewport.getBoundingClientRect();
    const left = Math.min(...stops.map(stop => stop.left));
    const right = Math.max(...stops.map(stop => stop.right));
    viewport.scrollLeft += (left + right) / 2 - (view.left + view.width / 2);
  }
  viewport.scrollIntoView({ block: 'nearest' });
});
const goalDialog = initGoalDialog(() => {
  delete state.pendingGoal;
  lastFrame = performance.now();
  save();
});
let operatingNet = 0;
const statistics = initStatistics({
  getData() {
    const day = Math.floor(state.hour / 24);
    return {
      day, operating: operatingNet, yesterdayChange: state.lastDayNet,
      finance: state.financeStats?.history ?? [],
      traffic: traffic.statistics.history,
      today: trafficDayStats(day, traffic.day, traffic.statistics.peak),
      floorName: floorLabel, ticksPerMinute: TICKS_PER_MINUTE,
    };
  },
  getRooms(mode, period) {
    const left = leftColumn(state);
    return compareRooms(mode, period, state, traffic).map(entry => ({
      ...entry,
      name: ROOM_TYPES[entry.room.type].name,
      location: `${floorLabel(entry.floor)} · Feld ${entry.room.start - left + 1}`,
    }));
  },
  jumpToRoom({ floor, room, name, location }, mode, period) {
    const visual = roomVisuals.get(heatmapRoomKey(floor, room));
    if (!visual) return;
    workspace.closeInfo();
    heatmapMode.value = mode;
    if (mode === 'visits') heatmapPeriod.value = period;
    refreshHeatmapControls();
    jumpToFloor(floor);
    const bounds = visual.getBoundingClientRect();
    const view = viewport.getBoundingClientRect();
    viewport.scrollLeft += bounds.left - view.left + (bounds.width - view.width) / 2;
    viewport.scrollIntoView({ block: 'nearest' });
    visual.classList.add('statistic-target');
    setFocus(floor, room.start, { focus: false });
    getCell(floor, room.start)?.focus({ preventScroll: true });
    announce(`${name} · ${location}`);
  },
  jumpToBottleneck(floor) {
    workspace.closeInfo();
    jumpToFloor(floor);
    byId(`tower-level-${floor}`).classList.add('statistic-target');
    viewport.scrollIntoView({ block: 'nearest' });
    viewport.focus({ preventScroll: true });
    announce(`Engpass · ${floorLabel(floor)}`);
  },
});
byId('build-open').addEventListener('click', () => {
  if (heatmapMode.value !== 'normal') {
    heatmapMode.value = 'normal';
    refreshHeatmapControls();
  }
  workspace.openBuild(state.floors.length === 1 && !bottomFloor(state) ? 'build-expansion' : 'build-rooms');
});

function save() {
  let label = 'Lokal gespeichert';
  try {
    localStorage.setItem(saveKey, JSON.stringify({ ...state, traffic }));
    savedTrafficTick = traffic.tick;
  } catch {
    label = 'Spielstand nur für diese Sitzung';
  }
  byId('save-state').textContent = label;
}

function saveTrafficProgress() {
  if (traffic.tick !== savedTrafficTick) save();
}

function announce(message, error = false) {
  const status = byId('message');
  delete status.dataset.placement;
  status.textContent = message;
  status.classList.toggle('error', error);
  if (buildSheet.open) {
    const feedback = byId('build-feedback');
    feedback.textContent = error ? message : '';
    feedback.hidden = !error;
  }
}

function selectTool(type) {
  if (type && heatmapMode.value !== 'normal') {
    heatmapMode.value = 'normal';
    refreshHeatmapControls();
  }
  selected = type;
  shaftDraft = null;
  clearPlacement();
  const starts = updateTools();
  if (type === 'shaft') announce(starts ? 'Wähle eine markierte Spalte für den Schacht.' :
    'Für den Schacht ist eine freie Spalte auf allen Etagen und ausreichendes Budget nötig.', !starts);
  else if (type === 'elevator') announce(extraShafts(state).length >= MAX_EXTRA_SHAFTS ? `Mehr als ${MAX_EXTRA_SHAFTS} Zwischenaufzüge sind nicht möglich.` :
    `Wähle das untere Ende. Beide Aufzüge brauchen eine gemeinsame Etage zum Umsteigen. Ein Schacht bedient ${SHAFT_MIN_SPAN}–${MAX_SHAFT_SPAN} Etagen.`);
  else if (type === 'void') announce('Wähle ein Feld für eine Aussparung in der Fassade (oder eine bestehende zum Schließen). Der Weg zum Aufzug muss frei bleiben.');
  else if (type === 'demolish') announce('Wähle einen Raum für den Abriss. Verkaufte Eigentumswohnungen bringen 0 € Gutschrift.');
  else if (!type) announce('Bauwerkzeug abgewählt.');
  else if (state.cash < ROOM_TYPES[type].cost) announce('Das Baubudget reicht nicht aus.', true);
  else if (!starts) announce('Kein freier Platz für diesen Raum. Baue eine Etage oder wähle einen schmaleren Raum.', true);
  else announce('Wähle ein markiertes Startfeld.');
}

function shaftPlacementProblem(floor, column) {
  if (shaftDraft) {
    if (shaftDraft.column !== column) return 'Wähle das obere Ende in derselben Spalte.';
    if (floor <= shaftDraft.floor) return 'Wähle das obere Ende über der Startetage.';
    return extraShaftProblem(state, column, shaftDraft.floor, floor);
  }
  const firstEnd = floor + SHAFT_MIN_SPAN - 1;
  const lastEnd = Math.min(floor + MAX_SHAFT_SPAN - 1, state.floors.length - 1);
  for (let end = firstEnd; end <= lastEnd; end++) {
    if (!extraShaftProblem(state, column, floor, end)) return '';
  }
  return extraShaftProblem(state, column, floor, firstEnd);
}

function markBuildStarts() {
  const normal = heatmapMode.value === 'normal';
  const shafts = new Set();
  if (normal && selected === 'shaft') {
    for (let column = leftColumn(state); column < rightColumn(state); column++) {
      if (!shaftProblem(state, column)) shafts.add(column);
    }
  }
  let count = 0;
  for (const cell of grid.querySelectorAll('.cell')) {
    const column = Number(cell.dataset.column);
    const floor = Number(cell.dataset.floor);
    const fits = normal && (selected === 'elevator' ? !shaftPlacementProblem(floor, column) :
      selected === 'void' ? !voidProblem(state, floor, column) : selected === 'shaft' ? shafts.has(column) :
      Boolean(ROOM_TYPES[selected]) && !roomProblem(state, selected, floor, column));
    cell.classList.toggle('build-start', fits);
    cell.classList.toggle('shaft-start', normal && selected === 'elevator' && shaftDraft?.column === column && shaftDraft.floor === floor);
    if (fits) count++;
  }
  return count;
}

function updateTools() {
  for (const [type, button] of roomButtons) {
    const info = ROOM_TYPES[type];
    const locked = !roomUnlocked(state, type);
    button.hidden = locked;
    if (locked) continue;
    const heightMissing = info.minFloor && state.floors.length <= info.minFloor;
    const floorRequirement = info.minFloor ? ` · ab Etage ${info.minFloor}` : '';
    button.disabled = Boolean(heightMissing);
    button.setAttribute('aria-pressed', String(selected === type));
    button.querySelector('.room-size').textContent = `${info.width} Felder${floorRequirement}`;
    button.querySelector('b').textContent = money(info.cost);
    button.classList.toggle('over-budget', !heightMissing && state.cash < info.cost);
    if (info.visitors) {
      const demand = venueDemand(state, type);
      const forecast = demand ? `Prognose ${rentPerHour(info.income * demand)}` : 'Ohne Kundschaft · 0 €/h';
      button.querySelector('.room-forecast').textContent = type === 'club' ? `${forecast} · ${clubNoiseNote}` : forecast;
    } else if (type === 'condo') {
      button.querySelector('.room-forecast').textContent = `Aktueller Verkaufspreis ${money(condoPrice(state, incomeMultiplier(settings)))} · ab ${CONDO_SALE_HOURS} Spielstunden`;
    } else if (type === 'security') {
      button.querySelector('.room-forecast').textContent = `Schützt bis zu ${SECURITY_FLOORS} Etagen · aktuell ${Math.round(securityCoverage(state) * 100)} % abgedeckt`;
    } else if (type === 'penthouse') {
      button.querySelector('.room-forecast').textContent =
        `${penthouseRentNote} · derzeit ${rentPerHour(info.income * penthouseFactor(state.satisfaction))}`;
    }
  }
  workspace.updateRoomFilters();
  for (const [id, cost, full] of [
    ['extend-west', WING_COST, (state.west ?? 0) >= MAX_WINGS],
    ['extend-east', WING_COST, (state.east ?? 0) >= MAX_WINGS],
    ['dig-basement', BASEMENT_COST, -bottomFloor(state) >= MAX_BASEMENTS],
    ['move-shaft', SHAFT_MOVE_COST, false],
  ]) {
    const button = byId(id);
    button.disabled = full;
    button.classList.toggle('over-budget', state.cash < cost);
    button.querySelector('small').textContent = full ? 'Maximum' : money(cost);
  }
  const basements = Math.abs(bottomFloor(state));
  byId('layout-summary').textContent = `${rightColumn(state) - leftColumn(state)} Felder breit · ${basements} Untergeschoss${basements === 1 ? '' : 'e'}`;
  byId('shaft-range').textContent = `Hauptschacht derzeit bis ${floorLabel(mainShaftTop(state))} · max. ${MAX_SHAFT_SPAN} Halte`;
  byId('move-shaft').setAttribute('aria-pressed', String(selected === 'shaft'));
  byId('toggle-void').setAttribute('aria-pressed', String(selected === 'void'));
  byId('build-extra-shaft').setAttribute('aria-pressed', String(selected === 'elevator'));
  byId('build-extra-shaft').querySelector('small').textContent = `${extraShafts(state).length}/${MAX_EXTRA_SHAFTS} · ab ${money(shaftCost(1, SHAFT_MIN_SPAN))}`;
  byId('toggle-void').querySelector('small').textContent = `${voidCount(state)} · ${money(VOID_COST)}`;
  byId('floor-build').disabled = state.floors.length >= MAX_FLOORS;
  byId('floor-price').textContent = state.floors.length >= MAX_FLOORS ? 'Maximum' : money(FLOOR_COST);
  byId('lift-build').disabled = state.lift >= MAX_LIFT;
  byId('lift-price').textContent = state.lift >= MAX_LIFT ? 'Maximum' : money(state.lift * LIFT_COST);
  const debt = state.loan ?? 0;
  byId('loan-build').disabled = debt > 0 && state.cash < debt;
  byId('loan-build').classList.toggle('over-budget', debt > 0 && state.cash < debt);
  byId('loan-label').textContent = debt ? `Schuld ${money(debt)} · ${money(LOAN_INSTALLMENT)}/Tag` : `${money(LOAN_AMOUNT)} sofort`;
  byId('loan-price').textContent = debt ? 'Tilgen' : 'Aufnehmen';
  const policy = RENT_POLICIES[rentPolicy(state)];
  byId('rent-price').textContent = policy.label;
  byId('rent-label').textContent = policy.factor === 1 ? 'Marktüblich' : policy.factor < 1 ? '−15 % Miete, zufriedener' : '+20 % Miete, unzufriedener';
  byId('insurance-build').setAttribute('aria-pressed', String(Boolean(state.insured)));
  byId('insurance-price').textContent = state.insured ? 'Aktiv' : 'Aus';
  byId('insurance-label').textContent = state.insured ? `${money(insurancePremium(state))}/Std., deckt 60 % Schäden` : 'Deckt 60 % bei Feuer und Einbruch';
  const bLevel = boulevardLevel(state);
  const bFull = bLevel >= BOULEVARD_COSTS.length;
  byId('boulevard-build').disabled = bFull;
  byId('boulevard-build').classList.toggle('over-budget', !bFull && state.cash < BOULEVARD_COSTS[bLevel]);
  byId('boulevard-label').textContent = bFull ? 'Voll ausgebaut' : `Stufe ${bLevel + 1}: +6 % Gastro und Handel`;
  byId('boulevard-price').textContent = bFull ? 'Voll' : money(BOULEVARD_COSTS[bLevel]);
  const tooLow = state.floors.length - 1 < TERRACE_MIN_FLOORS;
  byId('terrace-build').disabled = Boolean(state.terrace) || tooLow;
  byId('terrace-build').classList.toggle('over-budget', !state.terrace && !tooLow && state.cash < TERRACE_COST);
  byId('terrace-label').textContent = state.terrace ? `+${money(terraceNet(state))}/Std., besserer Ruf` : tooLow ? `Ab ${TERRACE_MIN_FLOORS} Etagen` : 'Eintritt und besserer Ruf';
  byId('terrace-price').textContent = state.terrace ? 'Offen' : money(TERRACE_COST);
  const stairsLow = state.floors.length - 1 < STAIRWELL_MIN_FLOORS;
  byId('stairwell-build').disabled = Boolean(state.stairwell) || stairsLow;
  byId('stairwell-build').classList.toggle('over-budget', !state.stairwell && !stairsLow && state.cash < STAIRWELL_COST);
  byId('stairwell-label').textContent = state.stairwell ? 'Entlastet den Aufzug' : stairsLow ? `Ab ${STAIRWELL_MIN_FLOORS} Etagen` : 'Weicht früher auf die Treppe aus';
  byId('stairwell-price').textContent = state.stairwell ? 'Gebaut' : money(STAIRWELL_COST);
  const adLeft = (state.adUntil ?? 0) - state.hour;
  byId('ad-build').disabled = adLeft > 0 || state.cash < AD_COST;
  byId('ad-build').classList.toggle('over-budget', adLeft <= 0 && state.cash < AD_COST);
  byId('ad-label').textContent = adLeft > 0 ? `Läuft noch ${adLeft} Std.` : `+20 % Publikumsräume, ${AD_HOURS} Std.`;
  byId('ad-price').textContent = adLeft > 0 ? 'Aktiv' : money(AD_COST);
  const expressTall = state.floors.length >= EXPRESS_MIN_FLOORS;
  const expressFull = state.express >= EXPRESS_MAX;
  byId('express-build').disabled = expressFull;
  byId('express-price').textContent = expressFull ? 'Voll' : money(EXPRESS_COSTS[state.express]);
  byId('express-label').textContent = state.express ? `${state.express} von ${EXPRESS_MAX} · hält alle ${EXPRESS_EVERY} Etagen` :
    expressTall ? `Hält alle ${EXPRESS_EVERY} Etagen` : `Ab ${EXPRESS_MIN_FLOORS} Stockwerken`;
  const cabLabel = state.lift === 1 ? '1 Kabine' : `${state.lift} Kabinen`;
  byId('lift-label').textContent = state.lift < MAX_LIFT ? `${cabLabel} · +${traffic.config.carCapacity} Plätze` : cabLabel;
  byId('demolish').setAttribute('aria-pressed', String(selected === 'demolish'));
  const tool = ROOM_TYPES[selected];
  byId('current-tool').textContent = tool ? `${tool.name} · ${tool.width} Felder` : selected === 'demolish' ? 'Abriss' : selected === 'shaft' ? 'Schacht versetzen' : selected === 'void' ? 'Aussparung' : selected === 'elevator' ? 'Zwischenaufzug' : 'Kein Bauwerkzeug';
  byId('clear-tool').hidden = !selected;
  byId('undo-demolition').hidden = !state.lastDemolition;
  const refund = state.lastDemolition?.refund ?? 0;
  byId('undo-demolition').title = refund ? `${money(refund)} Gutschrift zurückzahlen` : 'Abgerissenen Raum wiederherstellen';
  return markBuildStarts();
}

function updateHud() {
  const people = population(state);
  byId('day').textContent = `Tag ${Math.floor(state.hour / 24) + 1}`;
  byId('weekday').textContent = WEEKDAYS[weekdayOf(Math.floor(state.hour / 24))];
  byId('clock').textContent = hourLabel(state.hour);
  byId('cash').textContent = money(state.cash);
  byId('cash').classList.toggle('overdrawn', state.cash < 0);
  byId('overdraft-info').hidden = state.cash >= 0;
  if (state.cash < 0) {
    byId('overdraft-rate').textContent =
      `${numbers.format(OVERDRAFT_DAILY_RATE * 100)} % pro Spieltag · ${money(overdraftInterest(state.cash))} beim aktuellen Minus`;
  }
  const fire = state.lastFire;
  const fireToday = fire?.day === Math.floor(state.hour / 24);
  byId('fire-event').hidden = !fireToday;
  if (fireToday) {
    byId('fire-result').textContent = fire.prevented
      ? 'Die Brandwache hat das Feuer gelöscht.'
      : `${money(fire.loss)} Schaden · −2 Prozentpunkte Zufriedenheit`;
  }
  const live = liveStats(traffic);
  const multiplier = incomeMultiplier(settings);
  const rawNet = hourlyNet(state, live.reliability, live.venueFill);
  const stars = starRating(state);
  const net = adjustedHourlyNet(rawNet, stars, multiplier);
  operatingNet = net;
  byId('hourly-net').textContent = `${net > 0 ? '+' : ''}${money(net)}/h netto`;
  byId('hourly-net').classList.toggle('warning', net < 0);
  const debug = byId('debug-indicator');
  debug.hidden = multiplier === 1;
  debug.textContent = multiplier === 1 ? '' : `Debug ×${numbers.format(multiplier)}`;
  byId('population').textContent = `${numbers.format(people)} Pers.`;
  byId('satisfaction').textContent = `${state.satisfaction} %`;
  const totalStars = STAR_LEVELS.length;
  const bonus = Math.round(STAR_BONUS * stars * 100);
  byId('stars').textContent = `★ ${stars}/${totalStars}`;
  byId('stars').setAttribute('aria-label', `${stars} von ${totalStars} Sternen. Wertung ansehen`);
  byId('star-bonus').textContent = `${stars} von ${totalStars} Sternen · +${bonus} % auf positive Stundenergebnisse.`;
  const nextStar = STAR_LEVELS[stars];
  const satisfaction = nextStar?.satisfaction ? ` · ${nextStar.satisfaction} % Zufriedenheit` : '';
  byId('star-next').textContent = nextStar
    ? `Nächster Stern ab ${nextStar.floors} Stockwerken · ${nextStar.population} Personen${satisfaction}.`
    : 'Höchste Wertung erreicht.';
  updateVipDisplay(stars, multiplier);
  byId('floor-count').textContent = state.floors.length;
  byId('drawing-caption').textContent = `SCHNITT A–A · ${rightColumn(state) - leftColumn(state)} BAUFELDER`;
  for (const button of speedButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === state.speed));

  const goal = GOALS[state.milestone];
  byId('goal-title').textContent = goal?.title ?? 'Der Gipfel ist erreicht';
  byId('goal-steps').innerHTML = goal ? [
    ['Stockwerke', state.floors.length, goal.floors, ''],
    ['Belegung', people, goal.population, ''],
    ['Zufriedenheit', state.satisfaction, goal.satisfaction, ' %'],
  ].map(([label, current, target, suffix]) =>
    `<div class="goal-step"><div><span>${label}</span><b>${current}${suffix} / ${target}${suffix}</b></div><progress aria-label="${label}" max="${target}" value="${Math.min(current, target)}"></progress></div>`).join('') :
    '<p>Alle Stadtziele erfüllt. Du kannst deinen Turm weiter ausbauen.</p>';
  byId('goal-reward').textContent = goal ? `+ ${money(Math.round(goal.reward * multiplier))} Bauprämie` : '';
  byId('goal-reward').hidden = !goal;
  const missingFloors = goal ? Math.max(0, goal.floors - state.floors.length) : 0;
  const missingPeople = goal ? Math.max(0, goal.population - people) : 0;
  const missing = [];
  if (missingFloors) missing.push(`${missingFloors} ${missingFloors === 1 ? 'Stockwerk' : 'Stockwerke'}`);
  if (missingPeople) missing.push(`Platz für ${missingPeople} weitere Personen`);
  if (goal && state.satisfaction < goal.satisfaction) missing.push(`${goal.satisfaction} % Zufriedenheit`);
  byId('goal-next').textContent = missing.length ? `Noch nötig: ${missing.join(' · ')}` : goal ?
    (state.speed ? 'Die Prämie kommt zur nächsten Spielstunde.' : 'Setze das Spiel fort, um die Prämie zu erhalten.') : '';

  const event = dayEvent(state);
  byId('day-event').hidden = !event;
  if (event) {
    byId('day-event-title').textContent = event.title;
    byId('day-event-effect').textContent = event.text;
  }

  if (heatmapMode.value === 'income' || heatmapMode.value === 'income-per-cell') refreshHeatmap();

  byId('history').replaceChildren(...state.history.map(event => {
    const entry = document.createElement('li');
    const time = document.createElement('time');
    time.textContent = hourLabel(event.hour);
    entry.append(time, document.createTextNode(event.message));
    return entry;
  }));
  updateBuildingServices();
  workspace.updateEvents();
  statistics.refresh();
}

function updateVipDisplay(stars, multiplier) {
  const day = Math.floor(state.hour / 24);
  const visit = state.lastVipVisit;
  const today = visit?.day === day;
  const banner = byId('vip-event');
  banner.hidden = !today;
  banner.classList.toggle('bad-press', today && visit.satisfactionLoss > 0);
  const result = !today ? '' : visit.satisfactionLoss
    ? `Schlechte Presse · −${visit.satisfactionLoss} Prozentpunkte Zufriedenheit`
    : `+${money(visit.bonus)} einmalige Prämie`;
  const resultElement = byId('vip-event-result');
  if (resultElement.textContent !== result) resultElement.textContent = result;

  byId('vip-requirements').textContent =
    `Ab ${VIP_MIN_STARS} Sternen kann ein Hotel oder Penthouse gelegentlich einen VIP anziehen. Ab ${VIP_MIN_SATISFACTION} % Zufriedenheit zahlt er eine einmalige Prämie.`;
  let eligibility;
  if (state.dayEvents === false) eligibility = 'VIP-Besuche sind deaktiviert.';
  else {
    const potential = vipPotentialBonus(state);
    const missing = [];
    if (stars < VIP_MIN_STARS) missing.push(`${VIP_MIN_STARS} Sterne`);
    if (!potential) missing.push('ein Hotel oder Penthouse');
    eligibility = missing.length ? `Noch nötig: ${missing.join(' und ')}.` :
      state.satisfaction < VIP_MIN_SATISFACTION
        ? `Ein Besuch ist möglich. Bei der aktuellen Zufriedenheit kostet schlechte Presse ${VIP_PRESS_PENALTY} Prozentpunkte.`
        : `Bei einem Besuch sind derzeit ${money(Math.round(potential * multiplier))} Prämie möglich.`;
  }
  byId('vip-eligibility').textContent = eligibility;
}

function updateBuildingServices() {
  const condoUnlocked = roomUnlocked(state, 'condo');
  const securityUnlocked = roomUnlocked(state, 'security');
  byId('building-services').hidden = !condoUnlocked && !securityUnlocked;
  byId('condo-summary').hidden = !condoUnlocked;
  byId('security-summary').hidden = !securityUnlocked;

  nextCondo = null;
  if (condoUnlocked) {
    let open = 0;
    let sold = 0;
    state.floors.forEach((rooms, floor) => {
      for (const room of rooms) {
        if (room.type !== 'condo') continue;
        if (room.soldAt !== undefined) sold++;
        else {
          open++;
          const since = room.since ?? state.hour;
          if (!nextCondo || since < nextCondo.since) nextCondo = { floor, column: room.start, since };
        }
      }
    });
    byId('condo-count').textContent = `${open} offen · ${sold} verkauft`;
    byId('condo-inspect').hidden = !nextCondo;
  }

  if (securityUnlocked) {
    const coverage = securityCoverage(state);
    const active = state.dayEvents !== false;
    const servicedFloors = state.floors.length - 1 - bottomFloor(state);
    const missing = Math.round(servicedFloors * (1 - coverage));
    const stations = Math.ceil(missing / SECURITY_FLOORS);
    byId('security-coverage').textContent = active ? `${Math.round(coverage * 100)} %` : 'Aus';
    byId('security-note').textContent = !active ? 'Einbrüche und Brände sind deaktiviert.' :
      stations === 0 ? 'Der Turm ist vollständig geschützt.' :
      stations === 1 ? 'Für vollen Schutz fehlt eine Sicherheitszentrale.' :
      `Für vollen Schutz fehlen ${stations} Sicherheitszentralen.`;
    byId('security-plan').hidden = !active || stations === 0;
  }
}

byId('security-plan').addEventListener('click', () => {
  workspace.closeInfo();
  selectTool('security');
  viewport.scrollIntoView({ block: 'nearest' });
  viewport.focus({ preventScroll: true });
});
byId('condo-inspect').addEventListener('click', () => {
  if (!nextCondo) return;
  workspace.closeInfo();
  jumpToFloor(nextCondo.floor);
  setFocus(nextCondo.floor, nextCondo.column);
  updateRoomDetails();
  roomSheet.showModal();
});

function drawTower() {
  roomVisuals = new Map();
  const rows = [];
  const left = leftColumn(state);
  const right = rightColumn(state);
  const shaftIndex = shaftColumn(state) - left;
  const columns = right - left;
  const tower = grid.parentElement;
  tower.style.setProperty('--columns', columns);
  tower.style.setProperty('--shaft-column', shaftIndex + 1);
  grid.style.setProperty('--shaft-left', `${(shaftIndex + .09) / columns * 100}%`);
  grid.style.setProperty('--shaft-width', `${.83 / columns * 100}%`);
  viewport.style.setProperty('--extra-columns', columns - COLUMNS);
  viewport.style.setProperty('--basement-count', Math.abs(bottomFloor(state)));
  for (const [floor, rooms] of allFloors(state).reverse()) {
    const row = document.createElement('div');
    row.className = floor > 0 && state.express && isExpressStop(floor) ? 'floor sky' : 'floor';
    row.id = `tower-level-${floor}`;
    row.dataset.floorLevel = floor;
    row.classList.toggle('ground-floor', floor === 0);
    row.classList.toggle('basement', floor < 0);
    row.classList.toggle('terrace', Boolean(state.terrace) && floor === state.floors.length - 1);
    const number = document.createElement('span');
    number.className = 'floor-number';
    number.textContent = floor === 0 ? 'EG' : floor < 0 ? `U${-floor}` : String(floor).padStart(2, '0');
    row.append(number);
    if (floor === 0) {
      const lobby = document.createElement('div');
      lobby.className = `lobby boulevard-${boulevardLevel(state)}`;
      lobby.innerHTML = `<span>EMPFANG${boulevardLevel(state) ? ' · BOULEVARD' : ''}</span>`;
      row.append(lobby);
    } else {
      if (row.classList.contains('sky')) {
        const backdrop = document.createElement('div');
        backdrop.className = 'sky-lobby';
        backdrop.setAttribute('aria-hidden', 'true');
        row.append(backdrop);
      }
      for (const buildingRoom of rooms) {
        const { type, start } = buildingRoom;
        const room = document.createElement('div');
        room.className = `room ${type}`;
        const info = ROOM_TYPES[type];
        const label = type === 'condo' ? 'Eigentum' : type === 'security' ? 'Wache' : info.name;
        room.style.gridColumn = `${start - left + 1} / span ${info.width}`;
        room.style.setProperty('--art-room', graphics.roomArt(type));
        room.innerHTML = `<span class="room-name" aria-hidden="true">${label}</span><b class="heatmap-value" aria-hidden="true" hidden></b>`;
        roomVisuals.set(heatmapRoomKey(floor, buildingRoom), room);
        row.append(room);
      }
    }
    const shaft = document.createElement('div');
    const aboveMain = floor > mainShaftTop(state);
    shaft.className = aboveMain ? 'shaft blind' : 'shaft';
    shaft.setAttribute('aria-hidden', 'true');
    row.append(shaft);
    if (floor > 0) {
      for (const extra of extraShafts(state)) {
        const cap = shaftCapFloor(state, extra);
        if (floor < extra.from || (floor > extra.to && floor !== cap)) continue;
        const piece = document.createElement('div');
        piece.className = floor === cap ? 'shaft-cap' : 'shaft extra';
        piece.style.gridColumn = extra.column - left + 1;
        piece.setAttribute('aria-hidden', 'true');
        if (floor === cap) piece.innerHTML = '<span>Aufzug</span>';
        row.append(piece);
      }
    }
    if (floor !== 0) {
      for (let column = left; column < right; column++) {
        const cell = document.createElement('button');
        const room = roomAt(state, floor, column);
        const description = room ? ROOM_TYPES[room.type].name : floor > 0 && extraShaftAt(state, floor, column) >= 0 ? 'Zwischenaufzug' : voidAt(state, floor, column) ? 'Aussparung' :
          column === shaftColumn(state) ? (aboveMain ? 'Hauptschacht außerhalb der regulären Reichweite' : 'Aufzug') : 'freies Feld';
        cell.type = 'button';
        cell.className = voidAt(state, floor, column) ? 'cell void' : 'cell';
        cell.style.gridColumn = column - left + 1;
        cell.dataset.floor = floor;
        cell.dataset.column = column;
        cell.setAttribute('aria-label', `${floorLabel(floor)}, Feld ${column - left + 1}, ${description}`);
        cell.tabIndex = focusCell.floor === floor && focusCell.column === column ? 0 : -1;
        row.append(cell);
      }
    }
    rows.push(row);
  }
  clearPlacement();
  liftCars = [];
  grid.replaceChildren(...rows, peopleLayer);
  elevatorMap.render(state, heatmapMode.value === 'elevators');
  markBuildStarts();
  refreshHeatmap();
  ensureCars();
  landings = new Map(rows.map(row => [Number(row.dataset.floorLevel), grid.clientHeight - row.offsetTop - row.clientHeight]));
  renderTraffic();
  if (trafficFloor.options.length !== rows.length) {
    const previousFloor = Number(trafficFloor.value);
    trafficFloor.replaceChildren(...allFloors(state).map(([floor]) => new Option(floorLabel(floor), floor)));
    trafficFloor.value = Math.max(bottomFloor(state), Math.min(previousFloor, state.floors.length - 1));
    updateFloorTraffic();
  }
  byId('rooftop').innerHTML = '<span class="roof-fixture" aria-hidden="true"></span>';
  if (state.floors.length < MAX_FLOORS) {
    const roof = document.createElement('button');
    roof.type = 'button';
    roof.className = 'roof-build';
    roof.textContent = `+ Stockwerk · ${money(FLOOR_COST)}`;
    roof.addEventListener('click', addFloor);
    byId('rooftop').append(roof);
  }
  const previous = towerFloor.value;
  const options = [new Option('Etage wählen', '')];
  for (const [floor] of allFloors(state)) {
    if (floor === 0) continue;
    const label = state.express && isExpressStop(floor) ? `${floorLabel(floor)} · Sky-Lobby` : floorLabel(floor);
    options.push(new Option(label, floor));
  }
  towerFloor.replaceChildren(...options);
  towerFloor.value = Number(previous) < state.floors.length ? previous : '';
  updateTowerNav();
}

function updateTowerNav() {
  // Kleine Überstände im Startturm brauchen noch keine eigene Navigation.
  const rowHeight = (byId('tower-level-1') ?? byId('tower-level-0')).getBoundingClientRect().height;
  const hide = !bottomFloor(state) && viewport.scrollHeight - viewport.clientHeight < rowHeight;
  if (hide && towerNav.contains(document.activeElement)) viewport.focus({ preventScroll: true });
  towerNav.hidden = hide;
}

function jumpToFloor(floor) {
  grid.querySelector('.statistic-target')?.classList.remove('statistic-target');
  if (floor === 0 && !bottomFloor(state)) viewport.scrollTop = viewport.scrollHeight;
  else {
    const row = byId(`tower-level-${floor}`).getBoundingClientRect();
    const view = viewport.getBoundingClientRect();
    viewport.scrollTop += row.top - view.top + (row.height - view.height) / 2;
  }
  setFocus(floor || 1, leftColumn(state), { focus: false });
}

function jumpToRoof() {
  grid.querySelector('.statistic-target')?.classList.remove('statistic-target');
  viewport.scrollTop = 0;
  setFocus(state.floors.length - 1, leftColumn(state), { focus: false });
}

byId('tower-roof').addEventListener('click', () => {
  jumpToRoof();
  viewport.scrollIntoView({ block: 'nearest' });
});
byId('tower-lobby').addEventListener('click', () => {
  jumpToFloor(0);
  viewport.scrollIntoView({ block: 'nearest' });
});
towerFloor.addEventListener('change', () => {
  if (!towerFloor.value) return;
  jumpToFloor(Number(towerFloor.value));
  viewport.scrollIntoView({ block: 'nearest' });
});
towerFloor.addEventListener('blur', () => { towerFloor.value = ''; });
new ResizeObserver(updateTowerNav).observe(viewport);
initTowerZoom(viewport, grid, updateTowerNav);

function finishAction(result, success) {
  announce(result || success, Boolean(result));
  if (result) return false;
  syncPopulation(traffic, state);
  setCars(traffic, state.lift, state.express);
  applyStairs(traffic, state);
  resetPresentation();
  ensureCars();
  renderTraffic();
  updateTrafficInfo();
  updateTools();
  updateHud();
  save();
  return true;
}

function addFloor() {
  if (!finishAction(buildFloor(state), 'Neues Stockwerk errichtet.')) {
    byId('message').scrollIntoView({ block: 'nearest' });
    return;
  }
  workspace.closeBuild();
  focusCell = { floor: state.floors.length - 1, column: 0 };
  drawTower();
  getCell(focusCell.floor, 0).focus({ preventScroll: true });
  viewport.scrollTop = 0;
  viewport.scrollIntoView({ block: 'nearest' });
}

function getCell(floor, column) {
  return grid.querySelector(`[data-floor="${floor}"][data-column="${column}"]`);
}

function setFocus(floor, column, { focus = true } = {}) {
  const cell = getCell(floor, column);
  if (!cell) return;
  const previous = getCell(focusCell.floor, focusCell.column);
  if (previous) previous.tabIndex = -1;
  focusCell = { floor, column };
  cell.tabIndex = 0;
  if (focus) cell.focus();
}

function clearPreview() {
  for (const cell of preview) cell.classList.remove('preview', 'blocked', 'demolish-preview', 'inspect-preview');
  preview = [];
}

function showPreview(cell) {
  clearPreview();
  if (!cell) return;
  const floor = Number(cell.dataset.floor);
  const column = Number(cell.dataset.column);
  const room = roomAt(state, floor, column);
  if (heatmapMode.value === 'normal' && selected === 'shaft') {
    const style = shaftProblem(state, column) ? 'blocked' : 'preview';
    for (const segment of grid.querySelectorAll(`.cell[data-column="${column}"]`)) {
      segment.classList.add(style);
      preview.push(segment);
    }
    return;
  }
  if (heatmapMode.value === 'normal' && selected === 'elevator') {
    const blocked = Boolean(shaftPlacementProblem(floor, column));
    const from = !blocked && shaftDraft ? shaftDraft.floor : floor;
    for (let level = from; level <= floor; level++) {
      const segment = getCell(level, column);
      if (!segment) continue;
      segment.classList.add(blocked ? 'blocked' : 'preview');
      preview.push(segment);
    }
    return;
  }
  if (heatmapMode.value === 'normal' && selected === 'void') {
    const segment = getCell(floor, column);
    segment.classList.add(voidProblem(state, floor, column) ? 'blocked' : 'preview');
    preview.push(segment);
    return;
  }
  if (!room && selected === 'demolish' && heatmapMode.value === 'normal') {
    const shaft = extraShafts(state)[extraShaftAt(state, floor, column)];
    if (!shaft) return;
    for (let level = shaft.from; level <= (shaftCapFloor(state, shaft) || shaft.to); level++) {
      const segment = getCell(level, column);
      segment.classList.add('demolish-preview');
      preview.push(segment);
    }
    return;
  }
  if (!room && (!selected || selected === 'demolish' || heatmapMode.value !== 'normal')) return;
  let style;
  if (room) style = selected === 'demolish' && heatmapMode.value === 'normal' ? 'demolish-preview' : 'inspect-preview';
  else style = roomProblem(state, selected, floor, column) ? 'blocked' : 'preview';
  const start = room?.start ?? column;
  const width = ROOM_TYPES[room?.type ?? selected].width;
  for (let offset = 0; offset < width; offset++) {
    const segment = getCell(floor, start + offset);
    if (!segment) break;
    segment.classList.add(style);
    preview.push(segment);
  }
}

function refreshHeatmap() {
  const mode = heatmapMode.value;
  displayedHeatmap = mode === 'normal' || mode === 'elevators' ? new Map() : heatmapValues(mode, heatmapPeriod.value, state, traffic);
  for (const [key, element] of roomVisuals) {
    const data = displayedHeatmap.get(key);
    const badge = element.lastElementChild;
    if (data) element.dataset.heat = data.level;
    else delete element.dataset.heat;
    badge.hidden = !data;
    const label = data?.badge ?? data?.value ?? '';
    if (badge.textContent !== label) badge.textContent = label;
  }
}

function refreshHeatmapControls() {
  const mode = heatmapMode.value;
  grid.querySelector('.statistic-target')?.classList.remove('statistic-target');
  const legend = byId('heatmap-legend');
  const note = byId('heatmap-note');
  legend.hidden = note.hidden = byId('heatmap-bar').hidden = mode === 'normal';
  byId('heatmap-key').hidden = mode === 'elevators';
  elevatorMap.render(state, mode === 'elevators');
  viewport.closest('.blueprint').toggleAttribute('data-heatmap', mode !== 'normal');
  byId('tower-actions').hidden = mode !== 'normal';
  heatmapPeriod.hidden = byId('heatmap-period-label').hidden = mode !== 'visits';
  legend.replaceChildren(...(HEATMAP_LEGENDS[mode] ?? []).map(([level, title]) => {
    const item = document.createElement('li');
    item.dataset.heat = level;
    item.textContent = title;
    return item;
  }));
  note.textContent = HEATMAP_NOTES[mode] ?? '';
  clearPlacement();
  markBuildStarts();
  refreshHeatmap();
}

heatmapMode.addEventListener('change', refreshHeatmapControls);
heatmapPeriod.addEventListener('change', refreshHeatmap);

function updateRoomDetails() {
  const { floor, column } = focusCell;
  const room = roomAt(state, floor, column);
  const warning = byId('room-warning');
  byId('room-details').hidden = !room;
  if (!room) {
    byId('room-title').textContent = `Freies Feld · ${floorLabel(floor)}`;
    warning.hidden = true;
    return;
  }
  const info = ROOM_TYPES[room.type];
  const condo = room.type === 'condo';
  const sold = condo && room.soldAt !== undefined;
  const rent = sold ? info.soldIncome : info.income;
  const strikes = state.strikes[`${floor}:${room.start}`] ?? 0;
  byId('room-title').textContent = `${info.name} · ${floorLabel(floor)}`;
  byId('room-people').textContent = `${info.people} Pers.`;
  const heat = displayedHeatmap.get(heatmapRoomKey(floor, room));
  const heatmapRow = byId('room-heatmap-row');
  heatmapRow.hidden = !heat;
  if (heat) {
    byId('room-heatmap-label').querySelector('span').textContent = heatmapMode.selectedOptions[0].textContent;
    byId('room-heatmap-label').querySelector('small').textContent = heat.detail;
    byId('room-heatmap-value').textContent = heat.value === '–' ? '–' :
      heatmapMode.value === 'visits' ? `${heat.value} Besuche` : heat.value;
  }
  byId('room-rent-label').textContent = info.upkeep ? 'Unterhalt' : condo ? 'Laufende Einnahmen' : 'Basismiete';
  byId('room-rent').textContent = rentPerHour(info.upkeep ?? rent);
  byId('room-sale-row').hidden = !condo;
  if (condo) {
    const remaining = Math.max(0, CONDO_SALE_HOURS - (state.hour - (room.since ?? state.hour)));
    const reliability = liveStats(traffic).reliability;
    const requirements = [];
    if (remaining) requirements.push(`noch ${remaining} h bis zum frühesten Verkauf`);
    if (state.satisfaction < CONDO_MIN_SATISFACTION) requirements.push(`mind. ${CONDO_MIN_SATISFACTION} % Zufriedenheit`);
    if (reliability < CONDO_MIN_RELIABILITY) requirements.push(`mind. ${CONDO_MIN_RELIABILITY * 100} % zuverlässige Fahrten`);
    byId('room-sale').textContent = sold ? 'Verkauft' : money(condoPrice(state, incomeMultiplier(settings)));
    byId('room-sale-hint').textContent = sold ? 'Keine Gutschrift beim Abriss.' :
      requirements.length ? requirements.join(' · ') : 'Verkaufsbereit. Abrechnung zur nächsten Spielstunde.';
  }
  const factor = dayEvent(state)?.factor[room.type] ?? 1;
  const hotel = room.type === 'hotel';
  const penthouse = room.type === 'penthouse';
  const luxuryFactor = penthouse ? penthouseFactor(state.satisfaction) : 1;
  const coverage = hotel ? serviceCoverage(state) : 1;
  const hotelFactor = hotelServiceFactor(coverage);
  const noisy = NOISE_SENSITIVE.includes(room.type) && noisyFloors(state).has(floor);
  byId('room-forecast-row').hidden = !penthouse && !info.visitors && !noisy && factor === 1 && hotelFactor === 1;
  const measured = info.visitors ? liveStats(traffic).venueFill[venueKey(floor, room)] : undefined;
  const fill = info.visitors ? measured ?? venueDemand(state) : 1;
  byId('room-forecast').textContent = rentPerHour(rent * factor * fill * hotelFactor * luxuryFactor * (noisy ? NOISE_FACTOR : 1));
  const sources = [];
  if (info.visitors) sources.push(measured === undefined ? 'Nachfrageprognose' : 'Gemessene Besuche');
  if (factor !== 1) sources.push('Tagesereignis');
  if (hotelFactor !== 1) sources.push('Hotelbetreuung');
  if (penthouse) sources.push(penthouseRentNote);
  if (noisy) sources.push(`Nachtclub-Lärm · −${noiseReduction} %`);
  byId('room-rent-source').textContent = sources.join(' · ');
  const security = room.type === 'security';
  byId('room-service-row').hidden = !hotel && !security && room.type !== 'housekeeping';
  byId('room-service-label').textContent = security ? 'Einbruch- und Brandschutz' : 'Hotelbetreuung';
  byId('room-service').textContent = security ? `${Math.round(securityCoverage(state) * 100)} % abgedeckt` :
    hotel ? `${Math.round(100 * coverage)} % abgedeckt` : `Bis zu ${HOTELS_PER_HOUSEKEEPING} Hotels`;
  byId('room-visits-row').hidden = !info.visitors || heatmapMode.value === 'visits';
  if (!byId('room-visits-row').hidden) {
    const visits = venueMeasurement(traffic, floor, room);
    const count = value => value === null ? '–' : numbers.format(value);
    byId('room-visits').textContent = `Heute ${count(visits.today)} · Gestern ${count(visits.yesterday)}`;
  }
  byId('room-club-row').hidden = room.type !== 'club';
  if (room.type === 'club') {
    byId('room-club-noise').textContent = clubNoiseNote;
    byId('room-club-hours').textContent = CLUB_ARRIVALS.map(minute => tickTimeLabel(minute * TICKS_PER_MINUTE)).join('–');
  }
  byId('room-cinema-row').hidden = room.type !== 'cinema';
  if (room.type === 'cinema') {
    const day = Math.floor(traffic.tick / TICKS_PER_DAY);
    const minute = (traffic.tick % TICKS_PER_DAY) / TICKS_PER_MINUTE;
    const next = cinemaShowMinutes(day).find(show => show >= minute);
    const starts = next ?? cinemaShowMinutes(day + 1)[0];
    byId('room-cinema').textContent = `${next === undefined ? 'Morgen' : 'Heute'} · ${tickTimeLabel(starts * TICKS_PER_MINUTE)}`;
  }
  warning.textContent = `Aufzugsverkehr: ${strikes} von ${traffic.config.maxStrikes} Verwarnungen bis zum Auszug.`;
  warning.hidden = !strikes;
}

roomSheet.addEventListener('close', () => getCell(focusCell.floor, focusCell.column)?.focus({ preventScroll: true }));

const placementOverlay = initPlacementOverlay(viewport, {
  move: cell => stagePlacement(cell, { dragging: true }),
  cancel: cancelPlacement,
  confirm: confirmPlacement,
});

function clearPlacement() {
  placement = null;
  placementOverlay.clear();
  if (byId('message').hasAttribute('data-placement')) announce('');
  clearPreview();
}

function cancelPlacement() {
  const { floor, column } = placement;
  const restoreFocus = document.activeElement === byId('placement-confirm');
  if (selected === 'elevator') {
    selectTool(selected);
  } else {
    clearPlacement();
    announce('');
  }
  if (restoreFocus) getCell(floor, column)?.focus({ preventScroll: true });
}

function confirmPlacement() {
  const { floor, column } = placement;
  setFocus(floor, column, { focus: false });
  clearPlacement();
  applyGridAction(floor, column);
  getCell(floor, column)?.focus({ preventScroll: true });
}

function stagePlacement(cell, { dragging = false, focus = false } = {}) {
  const floor = Number(cell.dataset.floor);
  const column = Number(cell.dataset.column);
  const problem = selected === 'shaft' ? shaftProblem(state, column) :
    selected === 'void' ? voidProblem(state, floor, column) :
    selected === 'elevator' ? shaftPlacementProblem(floor, column) :
    selected === 'demolish' ? (!roomAt(state, floor, column) && extraShaftAt(state, floor, column) < 0 && 'Wähle einen bestehenden Raum für den Abriss.') :
    roomProblem(state, selected, floor, column);
  showPreview(cell);
  if (problem && !dragging) {
    announce(problem, true);
    return;
  }
  placement = { floor, column };
  const info = ROOM_TYPES[selected];
  const last = info ? Math.min(column + info.width - 1, rightColumn(state) - 1) : column;
  const room = info ? { name: info.name, art: graphics.roomArt(selected) } : null;
  const field = `Feld ${column - leftColumn(state) + 1}`;
  const location = selected === 'shaft' ? `Spalte ${column - leftColumn(state) + 1}` :
    selected === 'elevator' ? `${floorLabel(shaftDraft.floor)} bis ${floorLabel(floor)} · ${field}` :
    `${floorLabel(floor)} · ${field}`;
  announce(problem || location, Boolean(problem));
  if (!problem) byId('message').setAttribute('data-placement', '');
  placementOverlay.show(cell, getCell(floor, last), room, Boolean(problem), focus);
}

workspace.compact.addEventListener('change', () => {
  if (placement) cancelPlacement();
});

for (const eventType of ['pointerover', 'focusin']) {
  grid.addEventListener(eventType, event => {
    if (!workspace.compact.matches) showPreview(event.target.closest('.cell'));
  });
}
for (const eventType of ['pointerleave', 'focusout']) {
  grid.addEventListener(eventType, () => {
    if (!placement) clearPreview();
  });
}
grid.addEventListener('keydown', event => {
  const cell = event.target.closest('.cell');
  const directions = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  const direction = directions[event.key];
  if (!cell || !direction) return;
  event.preventDefault();
  const floor = Number(cell.dataset.floor) + direction[0];
  setFocus(floor || direction[0], Number(cell.dataset.column) + direction[1]);
});
grid.addEventListener('click', event => {
  const cell = event.target.closest('.cell');
  if (!cell) return;
  setFocus(Number(cell.dataset.floor), Number(cell.dataset.column), { focus: !workspace.compact.matches });
  const { floor, column } = focusCell;
  if (workspace.compact.matches) {
    clearPlacement();
    const room = roomAt(state, floor, column);
    const placesOnGrid = selected && heatmapMode.value === 'normal' &&
      (selected === 'shaft' || selected === 'void' || selected === 'demolish' ||
        (selected === 'elevator' ? shaftDraft : !room));
    if (placesOnGrid) {
      stagePlacement(cell, { focus: event.detail === 0 });
      return;
    }
  }
  applyGridAction(floor, column);
});

function applyGridAction(floor, column) {
  if (heatmapMode.value !== 'normal') {
    if (roomAt(state, floor, column)) {
      updateRoomDetails();
      roomSheet.showModal();
    }
    return;
  }
  if (selected === 'shaft') {
    const result = moveShaft(state, column);
    if (!result) selected = null;
    if (finishAction(result, 'Aufzugsschacht versetzt.')) {
      drawTower();
      getCell(floor, column).focus({ preventScroll: true });
    }
    return;
  }
  if (selected === 'elevator') {
    const problem = shaftPlacementProblem(floor, column);
    if (problem) {
      announce(problem, true);
      return;
    }
    if (!shaftDraft) {
      shaftDraft = { floor, column };
      markBuildStarts();
      clearPreview();
      announce(`Unteres Ende: ${floorLabel(floor)}. Wähle ein markiertes oberes Ende in derselben Spalte.`);
      return;
    }
    const from = shaftDraft.floor;
    const to = floor;
    const result = buildExtraShaft(state, column, from, to);
    shaftDraft = null;
    if (!result) selected = null;
    if (finishAction(result, `Zwischenaufzug von ${floorLabel(from)} bis ${floorLabel(to)} gebaut.`)) {
      drawTower();
      getCell(floor, column).focus({ preventScroll: true });
    }
    return;
  }
  if (selected === 'demolish' && !roomAt(state, floor, column) && extraShaftAt(state, floor, column) >= 0) {
    if (finishAction(removeExtraShaft(state, floor, column), 'Zwischenaufzug abgebaut.')) {
      selected = null;
      drawTower();
    }
    return;
  }
  if (selected === 'void') {
    const result = toggleVoid(state, floor, column);
    if (finishAction(result, voidAt(state, floor, column) ? 'Aussparung geschaffen.' : 'Aussparung geschlossen.')) {
      drawTower();
      getCell(floor, column).focus({ preventScroll: true });
    }
    return;
  }
  if (selected !== 'demolish' && roomAt(state, floor, column)) {
    updateRoomDetails();
    roomSheet.showModal();
    return;
  }
  if (!selected) {
    announce('Wähle zuerst einen Raum im Baumenü.');
    return;
  }
  const demolished = selected === 'demolish';
  const result = demolished ? demolishRoom(state, floor, column) : buildRoom(state, selected, floor, column);
  let success = '';
  if (!result) {
    const refund = state.lastDemolition?.refund;
    success = demolished ? (refund ? `${floorLabel(floor)}: Abrissgutschrift +${money(refund)}.` :
      `${floorLabel(floor)}: Eigentumswohnung ohne Gutschrift abgerissen.`) :
      `${ROOM_TYPES[selected].name} ${floor < 0 ? 'im' : 'in'} ${floorLabel(floor)} eröffnet.`;
  }
  if (demolished && !result) selected = null;
  if (finishAction(result, success)) {
    drawTower();
    getCell(floor, column).focus({ preventScroll: true });
  }
}
function changeLayout(result, success, floor) {
  const feedback = byId('layout-feedback');
  feedback.textContent = result;
  feedback.hidden = !result;
  if (!finishAction(result, success)) return false;
  drawTower();
  if (floor !== undefined) {
    workspace.closeBuild();
    jumpToFloor(floor);
  }
  return true;
}

byId('extend-west').addEventListener('click', () => {
  if (changeLayout(extendWidth(state, 'west'), 'Links ein Baufeld ergänzt.')) viewport.scrollLeft = 0;
});
byId('extend-east').addEventListener('click', () => {
  if (changeLayout(extendWidth(state, 'east'), 'Rechts ein Baufeld ergänzt.')) viewport.scrollLeft = viewport.scrollWidth;
});
byId('dig-basement').addEventListener('click', () => changeLayout(digBasement(state), 'Untergeschoss gebaut.', bottomFloor(state)));
byId('move-shaft').addEventListener('click', () => {
  selectTool(selected === 'shaft' ? null : 'shaft');
  workspace.closeBuild();
  viewport.scrollIntoView({ block: 'nearest' });
  viewport.focus({ preventScroll: true });
});
byId('build-extra-shaft').addEventListener('click', () => {
  selectTool(selected === 'elevator' ? null : 'elevator');
  workspace.closeBuild();
  viewport.scrollIntoView({ block: 'nearest' });
  viewport.focus({ preventScroll: true });
});
byId('toggle-void').addEventListener('click', () => {
  selectTool(selected === 'void' ? null : 'void');
  workspace.closeBuild();
  viewport.scrollIntoView({ block: 'nearest' });
  viewport.focus({ preventScroll: true });
});
byId('floor-build').addEventListener('click', addFloor);
byId('express-build').addEventListener('click', () => {
  if (finishAction(upgradeExpress(state), state.express > 1 ? 'Zweite Schnellkabine gebaut.' : 'Schnellaufzug gebaut.')) {
    workspace.closeBuild();
    drawTower();
  } else byId('message').scrollIntoView({ block: 'nearest' });
});
byId('loan-build').addEventListener('click', () => {
  const repaying = (state.loan ?? 0) > 0;
  if (!finishAction(repaying ? repayLoan(state) : takeLoan(state), repaying ? 'Kredit getilgt.' : 'Kredit aufgenommen.')) byId('message').scrollIntoView({ block: 'nearest' });
});
byId('ad-build').addEventListener('click', () => {
  if (!finishAction(startAd(state), 'Werbekampagne gestartet.')) byId('message').scrollIntoView({ block: 'nearest' });
});
byId('rent-policy').addEventListener('click', () => {
  cycleRentPolicy(state);
  finishAction('', 'Mietpolitik geändert.');
});
byId('insurance-build').addEventListener('click', () => {
  toggleInsurance(state);
  finishAction('', state.insured ? 'Versicherung abgeschlossen.' : 'Versicherung gekündigt.');
});
byId('boulevard-build').addEventListener('click', () => {
  if (!finishAction(buildBoulevard(state), 'Boulevard ausgebaut.')) byId('message').scrollIntoView({ block: 'nearest' });
  else drawTower();
});
byId('terrace-build').addEventListener('click', () => {
  if (!finishAction(buildTerrace(state), 'Dachterrasse eröffnet.')) byId('message').scrollIntoView({ block: 'nearest' });
  else drawTower();
});
byId('stairwell-build').addEventListener('click', () => {
  if (!finishAction(buildStairwell(state), 'Treppenhaus gebaut.')) byId('message').scrollIntoView({ block: 'nearest' });
});
byId('lift-build').addEventListener('click', () => {
  if (finishAction(upgradeLift(state), 'Aufzug ausgebaut.')) workspace.closeBuild();
  else byId('message').scrollIntoView({ block: 'nearest' });
});
byId('demolish').addEventListener('click', () => {
  selectTool(selected === 'demolish' ? null : 'demolish');
  workspace.closeBuild();
  if (selected === 'demolish') {
    viewport.scrollIntoView({ block: 'nearest' });
    viewport.focus({ preventScroll: true });
  }
});
byId('clear-tool').addEventListener('click', () => {
  viewport.focus({ preventScroll: true });
  selectTool(null);
});
byId('undo-demolition').addEventListener('click', () => {
  if (!state.lastDemolition) return;
  const { floor, room } = state.lastDemolition;
  const result = undoDemolition(state);
  if (finishAction(result, `${ROOM_TYPES[room.type].name} · ${floorLabel(floor)} wiederhergestellt.`)) {
    focusCell = { floor, column: room.start };
    drawTower();
    getCell(floor, room.start).focus();
  }
});

// Eine Uhr für alles: Der Verkehr läuft in Ticks, jede volle Spielstunde zählt die Wirtschaft weiter.
function handleTrafficEvents() {
  let rebuilt = false;
  for (const { type, floor, start, kind, car, until } of traffic.events.splice(0)) {
    if (type === 'service') {
      appendEvent(state, serviceLabel(car, until));
      continue;
    }
    if (type === 'service-end') {
      appendEvent(state, `Kabine ${car} ist wieder in Betrieb.`);
      announce(`Kabine ${car} ist wieder in Betrieb.`);
      continue;
    }
    const name = ROOM_TYPES[kind].name;
    if (type === 'warning') {
      appendEvent(state, `${name} · ${floorLabel(floor)}: Mieter drohen mit dem Auszug.`);
      announce(`${name} · ${floorLabel(floor)}: Mieter drohen mit dem Auszug. Baue mehr Aufzüge.`, true);
    } else if (!evictRoom(state, floor, start)) {
      announce(`${name} · ${floorLabel(floor)} geräumt: Die Mieter sind wegen des Aufzugs ausgezogen.`, true);
      rebuilt = true;
    }
  }
  if (!rebuilt) return;
  const focusedCell = grid.contains(document.activeElement);
  syncPopulation(traffic, state);
  resetPresentation();
  drawTower();
  if (focusedCell) getCell(focusCell.floor, focusCell.column)?.focus({ preventScroll: true });
  updateTools();
}

function showPendingGoal() {
  const milestone = state.pendingGoal;
  if (!milestone) return;
  const goal = GOALS[milestone - 1];
  goalDialog.show({
    name: goal.title,
    reward: `+${money(Math.round(goal.reward * incomeMultiplier(settings)))} Bauprämie`,
    rooms: unlockedBy(milestone),
    events: unlockedEventsBy(milestone),
    eventsEnabled: state.dayEvents !== false,
  });
}

function advanceClock() {
  trafficTick(traffic);
  handleTrafficEvents();
  if (traffic.tick % TICKS_PER_HOUR !== 0) return;
  const previousGoal = state.milestone;
  advanceHour(state, liveStats(traffic), { incomeMultiplier: incomeMultiplier(settings) });
  const reachedGoal = state.milestone > previousGoal;
  if (reachedGoal) state.pendingGoal = state.milestone;
  updateHud();
  updateTools();
  save();
  if (reachedGoal) showPendingGoal();
}

// Kabinen bewegen sich zwischen den sichtbaren Etagenböden.
function surface(floor) {
  const low = Math.floor(floor);
  const bottom = landings.get(low);
  return bottom + ((landings.get(low + 1) ?? bottom) - bottom) * (floor - low);
}

function drawResident(person, view, elapsed, snap) {
  const { element } = view;
  const waiting = person.state === 'waiting';
  const target = person.x;
  const motion = view.motion?.floor === person.floor ? view.motion : {
    floor: person.floor,
    x: person.state === 'walking' ? person.entryX : target,
    direction: 1,
    gait: (person.id % 4) * WALK_FRAME_MS,
  };
  const delta = target - motion.x;
  const walking = !snap && (Math.abs(delta) > .08 || person.state === 'walking');
  if (walking) {
    const pace = state.speed === 3 ? 1.6 : 1;
    motion.x += Math.sign(delta) * Math.min(Math.abs(delta), elapsed * pace / WALK_MS_PER_CELL);
    if (Math.abs(delta) > .08) motion.direction = Math.sign(delta);
    motion.gait = (motion.gait + elapsed) % (4 * WALK_FRAME_MS);
  } else motion.x = target;

  element.style.left = `${((motion.x - leftColumn(state) + .5) / (rightColumn(state) - leftColumn(state)) * 100).toFixed(2)}%`;
  element.style.bottom = `${surface(person.floor)}px`;
  element.style.setProperty('--direction', motion.direction);
  element.style.setProperty('--frame', walking ? 1 + Math.floor(motion.gait / WALK_FRAME_MS) : waiting ? 5 : 0);
  element.dataset.state = person.state;
  element.style.setProperty('--stress', Math.round(person.stress));
  view.motion = motion;
}

function ensureCars() {
  while (liftCars.length < traffic.cars.length) {
    const car = document.createElement('span');
    car.className = 'lift-car';
    car.setAttribute('aria-hidden', 'true');
    grid.insertBefore(car, peopleLayer);
    liftCars.push(car);
  }
  const left = leftColumn(state);
  const columns = rightColumn(state) - left;
  const groups = new Map();
  for (const car of traffic.cars) groups.set(car.shaft ?? 0, (groups.get(car.shaft ?? 0) ?? 0) + 1);
  const seen = new Map();
  liftCars.forEach((element, index) => {
    const model = traffic.cars[index];
    const shaft = model.shaft ?? 0;
    const column = shaft ? extraShafts(state)[shaft - 1].column : shaftColumn(state);
    const order = seen.get(shaft) ?? 0;
    seen.set(shaft, order + 1);
    element.style.setProperty('--shaft-left', `${(column - left + .09) / columns * 100}%`);
    element.style.setProperty('--i', order);
    element.style.setProperty('--n', groups.get(shaft));
    element.classList.toggle('shuttle', shaft > 0);
  });
}

function resetPresentation() {
  presentation.reset(traffic, clock.time);
  for (const view of dots.values()) view.motion = null;
}

function renderTraffic(elapsed = 0) {
  const view = presentation.render(clock.time, elapsed, state.speed, reducedMotion.matches);
  view.cars.forEach((car, index) => {
    liftCars[index].style.setProperty('--car-y', `${surface(view.floors[index])}px`);
    liftCars[index].textContent = car.load.length || '';
    liftCars[index].classList.toggle('service', car.service);
    liftCars[index].classList.toggle('express', Boolean(car.express));
  });
  const visible = new Set();
  for (const person of view.persons) {
    visible.add(person.id);
    let dot = dots.get(person.id);
    if (!dot) {
      const element = document.createElement('span');
      element.className = 'person-sprite';
      element.dataset.person = person.id;
      element.style.setProperty('--avatar', ((Math.imul(person.id, 0x9E3779B1) >>> 0) % graphics.profiles.length));
      dot = { element, motion: null };
      dots.set(person.id, dot);
      peopleLayer.append(element);
    }
    drawResident(person, dot, elapsed, view.snap || reducedMotion.matches);
  }
  for (const [id, dot] of dots) if (!visible.has(id)) { dot.element.remove(); dots.delete(id); }
}

let trafficInfoFrame = 0;
function updateTrafficInfo() {
  const info = trafficSummary(traffic, { currentDay: true });
  const waiting = info.states.waiting ?? 0;
  byId('queue').textContent = `${waiting} Pers.`;
  byId('queue').classList.toggle('warning', waiting > 0);
  byId('riders').textContent = `${info.riders} / ${traffic.cars.length * traffic.config.carCapacity}`;
  const service = [];
  traffic.cars.forEach((car, index) => {
    if (inService(traffic, car)) service.push(serviceLabel(index + 1, car.service.until));
  });
  const locals = traffic.cars.filter(car => !car.express).length;
  const available = locals - service.length;
  byId('capacity').textContent = (service.length
    ? `${available} von ${locals} in Betrieb`
    : `${available} × ${traffic.config.carCapacity} Plätze`) + (locals < traffic.cars.length ? ` + ${traffic.cars.length - locals > 1 ? `${traffic.cars.length - locals} × ` : ''}Express` : '');
  const serviceStatus = byId('lift-service');
  const serviceMessage = service.join(' · ');
  if (serviceStatus.textContent !== serviceMessage) serviceStatus.textContent = serviceMessage;
  serviceStatus.hidden = !service.length;
  byId('give-ups').textContent = `${info.giveUps} Pers.`;
  byId('stairs').textContent = numbers.format(info.stairs);
  const atRisk = Object.keys(traffic.strikes).length;
  const hasVenues = allFloors(state).some(([, floor]) => floor.some(room => ROOM_TYPES[room.type].visitors));
  byId('venue-demand').textContent = hasVenues ? `${Math.round(venueDemand(state) * 100)} %` : '–';
  byId('at-risk').textContent = atRisk ? `${atRisk} Räume` : 'keine';
  byId('at-risk').classList.toggle('warning', atRisk > 0);
  byId('wait-avg').textContent = info.boardings ? `${minutes.format(info.avgWaitMinutes)} min` : '–';
  byId('in-tower').textContent = `${(info.states.idle ?? 0) + (info.states.walking ?? 0) + waiting + (info.states.riding ?? 0)} Pers.`;
  updateFloorTraffic();
  statistics.refresh();
  if (heatmapMode.value === 'presence' || heatmapMode.value === 'visits') refreshHeatmap();
  if (roomSheet.open) updateRoomDetails();
}

function updateFloorTraffic() {
  if (!floorTraffic.open) return;
  const { waiting, longestWaitMinutes, destinations } = queueOnFloor(traffic, Number(trafficFloor.value));
  byId('floor-waiting').textContent = `${waiting} Pers.`;
  byId('floor-wait-max').textContent = waiting ? `${minutes.format(longestWaitMinutes)} min` : '–';
  byId('floor-destinations').textContent = waiting ?
    'Ziele: ' + destinations.map(([floor, count]) => `${floorLabel(floor)} (${count})`).join(', ') : '';
}

floorTraffic.addEventListener('toggle', updateFloorTraffic);
trafficFloor.addEventListener('change', updateFloorTraffic);

function accrueFrame(now) {
  const elapsed = Math.max(0, now - (lastFrame ?? now));
  lastFrame = Math.max(now, lastFrame ?? now);
  if (state.speed && !goalDialog.isOpen()) clock.add(elapsed, state.speed);
  return elapsed;
}

function suspendClock() {
  if (hiddenSince !== null) return;
  accrueFrame(performance.now());
  hiddenSince = { time: Date.now(), speed: goalDialog.isOpen() ? 0 : state.speed };
  lastFrame = null;
  saveTrafficProgress();
}

function resumeClock() {
  if (document.hidden || hiddenSince === null) return;
  const { time, speed } = hiddenSince;
  hiddenSince = null;
  lastFrame = performance.now();
  if (!speed || !state.speed) return;
  clock.add(Date.now() - time, speed, { hidden: true });
  catchUpRemaining = clock.pending;
  if (!catchUpRemaining) resetPresentation();
}

function frame(now) {
  if (hiddenSince === null && !document.hidden) {
    const elapsed = accrueFrame(now);
    if (state.speed && !goalDialog.isOpen()) {
      let lastTickAt = null;
      clock.drain(at => {
        advanceClock();
        if (catchUpRemaining) {
          if (!--catchUpRemaining) {
            resetPresentation();
            saveTrafficProgress();
          }
        } else {
          presentation.record(traffic, at);
          lastTickAt = at;
        }
        return !goalDialog.isOpen();
      });
      if (lastTickAt !== null) presentation.record(traffic, lastTickAt, true);
      if (!catchUpRemaining) renderTraffic(Math.min(elapsed, MAX_VISUAL_FRAME_MS));
      if (++trafficInfoFrame % 6 === 0) updateTrafficInfo();
    }
  }
  requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspendClock();
  else resumeClock();
});
window.addEventListener('pagehide', suspendClock);
window.addEventListener('pageshow', resumeClock);

for (const button of speedButtons) {
  button.addEventListener('click', () => {
    if (hiddenSince === null) accrueFrame(performance.now());
    state.speed = Number(button.dataset.speed);
    updateHud();
    updateTrafficInfo();
    save();
  });
}

const help = byId('help');
const settingsDialog = byId('settings');
const starsDialog = byId('stars-details');
byId('stars').addEventListener('click', () => starsDialog.showModal());
initSettingsUI({
  dialog: settingsDialog,
  openButtons: [byId('settings-open'), byId('settings-open-mobile'), byId('settings-open-help'), byId('debug-indicator')],
  settings,
  onChange: () => {
    saveSettings(settings);
    updateHud();
    updateTools();
  },
});
byId('help-open').addEventListener('click', () => help.showModal());
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || goalDialog.isOpen() || help.open || starsDialog.open || settingsDialog.open || statistics.isOpen() ||
      workspace.isOpen() || roomSheet.open || !selected) return;
  if (placement) {
    cancelPlacement();
    return;
  }
  if (document.activeElement === byId('clear-tool')) viewport.focus({ preventScroll: true });
  selectTool(null);
});
function restartWith(next) {
  state = next;
  startTraffic();
  for (const view of dots.values()) view.element.remove();
  dots.clear();
  focusCell = { floor: 2, column: 0 };
  help.close();
  drawTower();
  updateHud();
  updateTrafficInfo();
  selectInitialTool();
  save();
  showPendingGoal();
}
byId('save-export').addEventListener('click', async () => {
  const text = JSON.stringify({ ...state, traffic });
  try {
    await navigator.clipboard.writeText(text);
    announce('Spielstand in die Zwischenablage kopiert.');
  } catch {
    window.prompt('Spielstand zum Kopieren markieren:', text);
  }
  help.close();
});
byId('save-import').addEventListener('click', () => {
  const text = window.prompt('Eingefügten Spielstand laden (ersetzt den aktuellen Turm):');
  if (text === null) return;
  const imported = importGame(text);
  if (!imported) {
    announce('Das ist kein gültiger Spielstand.', true);
    help.close();
    return;
  }
  restartWith(imported);
  announce('Spielstand geladen.');
});
byId('reset').addEventListener('click', () => {
  if (!window.confirm('Deinen lokalen Spielstand löschen und einen neuen Turm starten?')) return;
  restartWith(newGame());
});

function selectInitialTool() {
  const empty = state.floors.length === 1 && !bottomFloor(state);
  selectTool(empty ? null : 'office');
  if (empty) announce('Baue zuerst ein Stockwerk.');
}

focusCell.floor = Math.max(1, Math.min(focusCell.floor, state.floors.length - 1));
startTraffic();
drawTower();
updateHud();
selectInitialTool();
save();
updateTrafficInfo();
if (document.hidden) suspendClock();
requestAnimationFrame(frame);
if (bottomFloor(state)) jumpToFloor(0);
else viewport.scrollTop = viewport.scrollHeight;
showPendingGoal();
