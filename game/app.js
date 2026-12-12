import { drawIcons } from './icons.js';
import { residentProfiles } from './resident-profiles.js';
import {
  COLUMNS, SHAFT, MAX_FLOORS, MAX_LIFT, FLOOR_COST, LIFT_COST, ROOM_TYPES, GOALS,
  newGame, loadGame, population, roomAt, roomProblem, buildRoom, buildFloor,
  upgradeLift, upgradeExpress, EXPRESS_COSTS, EXPRESS_MAX, EXPRESS_MIN_FLOORS, EXPRESS_EVERY, isExpressStop, advanceHour, hourlyNet, WEEKDAYS, weekdayOf, venueDemand,
  unlockedBy, demolishRoom, undoDemolition, evictRoom, appendEvent,
} from './simulation.js';
import {
  TICKS_PER_HOUR, TICKS_PER_MINUTE, MAX_CATCH_UP_TICKS, elapsedTrafficTicks, createTraffic, restoreTraffic,
  syncPopulation, setCars, liveStats, inService, queueOnFloor, venueVisits,
  tick as trafficTick, summary as trafficSummary,
} from './traffic.js';

const byId = id => document.getElementById(id);
const numbers = new Intl.NumberFormat('de-DE');
const minutes = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const money = amount => numbers.format(amount) + ' €';
const rentPerHour = amount => `${money(Math.round(amount * 10) / 10)}/h`;
const hourLabel = hour => String(hour % 24).padStart(2, '0') + ':00';
const serviceLabel = (index, until) => {
  const minute = Math.floor(until / TICKS_PER_MINUTE);
  const time = hourLabel(Math.floor(minute / 60)).slice(0, 3) + String(minute % 60).padStart(2, '0');
  return `Kabine ${index} bis ${time} in Wartung`;
};
const floorLabel = floor => floor === 0 ? 'Erdgeschoss' : `Etage ${floor}`;
const saveKey = 'highrise.save.v1';
const grid = byId('tower-grid');
const viewport = byId('viewport');
const towerNav = byId('tower-nav');
const towerFloor = byId('tower-floor');
const buildSheet = byId('build-sheet');
const roomSheet = byId('room-sheet');
const construction = byId('construction');
const compactView = matchMedia('(max-width: 720px)');
const floorTraffic = byId('floor-traffic');
const trafficFloor = byId('traffic-floor');
const roomButtons = new Map();
const speedButtons = document.querySelectorAll('[data-speed]');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const MAX_VISUAL_FRAME_MS = 50;
const MAX_TICKS_PER_FRAME = 24;
const CAR_MS_PER_FLOOR = 210;
const WALK_MS_PER_CELL = 120;
const WALK_FRAME_MS = 140;
let state = newGame();
try {
  state = loadGame(localStorage.getItem(saveKey));
} catch {
  // The game can run with storage disabled.
}
let selected = 'office';
let focusCell = { floor: 2, column: 0 };
let preview = [];
let traffic;
let savedTrafficTick;
let liftCars = [];
let displayedCarFloors = [];
let landings = [];
let carry = 0;
let lastFrame = null;
let hiddenSince = null;
const peopleLayer = document.createElement('div');
peopleLayer.className = 'people';
peopleLayer.setAttribute('aria-hidden', 'true');
const dots = new Map();

function startTraffic() {
  traffic = restoreTraffic(state, state.traffic) ??
    createTraffic(state, { seed: state.hour + 1, minute: state.hour * 60, cars: state.lift, express: state.express, strikes: state.strikes });
  delete state.traffic;
  displayedCarFloors = [];
  carry = 0;
  lastFrame = null;
  hiddenSince = null;
}

for (const [type, info] of Object.entries(ROOM_TYPES)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tool room-tool';
  button.innerHTML = `
    <span class="tool-icon ${type}" data-icon="${info.icon}"></span>
    <span class="tool-copy"><strong>${info.name}</strong><small></small></span>
    <b></b>
    <span class="room-stats">${numbers.format(info.people)} Pers. · ${money(info.income)}/h</span>
    ${info.visitors ? '<span class="room-forecast"></span>' : ''}`;
  button.addEventListener('click', () => {
    selectTool(type);
    closeBuildSheet();
  });
  byId('build-list').append(button);
  roomButtons.set(type, button);
}
drawIcons();

function positionBuildMenu() {
  if (compactView.matches) buildSheet.append(construction);
  else {
    if (buildSheet.open) buildSheet.close();
    byId('layout').prepend(construction);
  }
}

function closeBuildSheet() {
  if (!buildSheet.open) return;
  buildSheet.close();
  viewport.focus({ preventScroll: true });
}

positionBuildMenu();
compactView.addEventListener('change', positionBuildMenu);
byId('build-open').addEventListener('click', () => {
  byId('build-feedback').hidden = true;
  buildSheet.showModal();
  (roomButtons.get(selected) ?? roomButtons.get('office')).focus();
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
  status.textContent = message;
  status.classList.toggle('error', error);
  if (buildSheet.open && error) {
    const feedback = byId('build-feedback');
    feedback.textContent = message;
    feedback.hidden = false;
  }
}

function selectTool(type) {
  selected = type;
  clearPreview();
  const starts = updateTools();
  if (type === 'demolish') announce('Wähle einen Raum für den Abriss. Du erhältst die halben Baukosten zurück.');
  else if (!type) announce('Bauwerkzeug abgewählt.');
  else if (state.cash < ROOM_TYPES[type].cost) announce('Das Baubudget reicht nicht aus.', true);
  else if (!starts) announce('Kein freier Platz für diesen Raum. Baue eine Etage oder wähle einen schmaleren Raum.', true);
  else announce('Wähle ein markiertes Startfeld.');
}

function markBuildStarts() {
  let count = 0;
  for (const cell of grid.querySelectorAll('.cell')) {
    const fits = Boolean(ROOM_TYPES[selected]) &&
      !roomProblem(state, selected, Number(cell.dataset.floor), Number(cell.dataset.column));
    cell.classList.toggle('build-start', fits);
    if (fits) count++;
  }
  return count;
}

function updateTools() {
  for (const [type, button] of roomButtons) {
    const info = ROOM_TYPES[type];
    const locked = state.milestone + 1 < info.available;
    button.disabled = locked;
    button.setAttribute('aria-pressed', String(selected === type));
    button.querySelector('small').textContent = locked ? `Ziel ${info.available - 1} nötig` : `${info.tag} · ${info.width} Felder`;
    button.querySelector('b').textContent = locked ? 'Gesperrt' : money(info.cost);
    button.classList.toggle('over-budget', !locked && state.cash < info.cost);
    if (info.visitors) {
      const demand = venueDemand(state, type);
      button.querySelector('.room-forecast').textContent = demand
        ? `Prognose ${rentPerHour(info.income * demand)}`
        : 'Ohne Kundschaft · 0 €/h';
    }
  }
  byId('floor-build').disabled = state.floors.length >= MAX_FLOORS;
  byId('floor-price').textContent = state.floors.length >= MAX_FLOORS ? 'Maximum' : money(FLOOR_COST);
  byId('lift-build').disabled = state.lift >= MAX_LIFT;
  byId('lift-price').textContent = state.lift >= MAX_LIFT ? 'Maximum' : money(state.lift * LIFT_COST);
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
  byId('current-tool').textContent = tool ? `${tool.name} · ${tool.width} Felder` : selected === 'demolish' ? 'Abriss' : 'Kein Bauwerkzeug';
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
  const live = liveStats(traffic);
  const net = hourlyNet(state, live.reliability, live.venueFill);
  byId('hourly-net').textContent = `${net > 0 ? '+' : ''}${money(net)}/h netto`;
  byId('hourly-net').classList.toggle('warning', net < 0);
  byId('population').textContent = `${numbers.format(people)} Pers.`;
  byId('satisfaction').textContent = `${state.satisfaction} %`;
  byId('floor-count').textContent = state.floors.length;
  byId('drawing-caption').textContent = `SCHNITT A–A · ${COLUMNS} BAUFELDER`;
  for (const button of speedButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === state.speed));

  const goal = GOALS[state.milestone];
  byId('goal-title').textContent = goal?.title ?? 'Alle Stadtziele erreicht';
  byId('goal-steps').innerHTML = goal ? [
    ['Stockwerke', state.floors.length, goal.floors, ''],
    ['Belegung', people, goal.population, ''],
    ['Zufriedenheit', state.satisfaction, goal.satisfaction, ' %'],
  ].map(([label, current, target, suffix]) =>
    `<div class="goal-step"><div><span>${label}</span><b>${current}${suffix} / ${target}${suffix}</b></div><progress aria-label="${label}" max="${target}" value="${Math.min(current, target)}"></progress></div>`).join('') :
    '<p>Du kannst den Turm weiter ausbauen.</p>';
  byId('goal-reward').textContent = goal ? `+ ${money(goal.reward)} Bauprämie` : '';
  byId('goal-reward').hidden = !goal;
  const missingFloors = goal ? Math.max(0, goal.floors - state.floors.length) : 0;
  const missingPeople = goal ? Math.max(0, goal.population - people) : 0;
  const missing = [];
  if (missingFloors) missing.push(`${missingFloors} ${missingFloors === 1 ? 'Stockwerk' : 'Stockwerke'}`);
  if (missingPeople) missing.push(`Platz für ${missingPeople} weitere Personen`);
  if (goal && state.satisfaction < goal.satisfaction) missing.push(`${goal.satisfaction} % Zufriedenheit`);
  byId('goal-next').textContent = missing.length ? `Noch nötig: ${missing.join(' · ')}` : goal ?
    (state.speed ? 'Die Prämie kommt zur nächsten Spielstunde.' : 'Setze das Spiel fort, um die Prämie zu erhalten.') : '';

  byId('history').replaceChildren(...state.history.map(event => {
    const entry = document.createElement('li');
    const time = document.createElement('time');
    time.textContent = hourLabel(event.hour);
    entry.append(time, document.createTextNode(event.message));
    return entry;
  }));
}

function drawTower() {
  const rows = [];
  for (let floor = state.floors.length - 1; floor >= 0; floor--) {
    const row = document.createElement('div');
    row.className = floor > 0 && state.express && isExpressStop(floor) ? 'floor sky' : 'floor';
    row.id = `tower-level-${floor}`;
    const number = document.createElement('span');
    number.className = 'floor-number';
    number.textContent = floor === 0 ? 'EG' : String(floor).padStart(2, '0');
    row.append(number);
    if (floor === 0) {
      const lobby = document.createElement('div');
      lobby.className = 'lobby';
      lobby.innerHTML = '<span>EMPFANG</span><i></i><i></i><i></i>';
      row.append(lobby);
    } else {
      for (const { type, start } of state.floors[floor]) {
        const room = document.createElement('div');
        room.className = `room ${type}`;
        room.style.gridColumn = `${start + 1} / span ${ROOM_TYPES[type].width}`;
        room.innerHTML = `<div class="interior"><i></i><i></i><i></i></div><span>${ROOM_TYPES[type].name}</span>`;
        row.append(room);
      }
    }
    const shaft = document.createElement('div');
    shaft.className = 'shaft';
    shaft.style.gridColumn = SHAFT + 1;
    shaft.setAttribute('aria-hidden', 'true');
    row.append(shaft);
    if (floor > 0) {
      for (let column = 0; column < COLUMNS; column++) {
        const cell = document.createElement('button');
        const room = roomAt(state, floor, column);
        const description = room ? ROOM_TYPES[room.type].name : column === SHAFT ? 'Aufzug' : 'freies Feld';
        cell.type = 'button';
        cell.className = 'cell';
        cell.style.gridColumn = column + 1;
        cell.dataset.floor = floor;
        cell.dataset.column = column;
        cell.setAttribute('aria-label', `Etage ${floor}, Feld ${column + 1}, ${description}`);
        cell.tabIndex = focusCell.floor === floor && focusCell.column === column ? 0 : -1;
        row.append(cell);
      }
    }
    rows.push(row);
  }
  clearPreview();
  liftCars = [];
  grid.replaceChildren(...rows, peopleLayer);
  markBuildStarts();
  ensureCars();
  landings = rows.toReversed().map(row => grid.clientHeight - row.offsetTop - row.clientHeight);
  renderTraffic(carry % 1);
  if (trafficFloor.options.length !== rows.length) {
    const previousFloor = Number(trafficFloor.value);
    trafficFloor.replaceChildren(...Array.from({ length: rows.length }, (_, floor) => new Option(floorLabel(floor), floor)));
    trafficFloor.value = Math.min(previousFloor, rows.length - 1);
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
  for (let floor = 1; floor < state.floors.length; floor++) {
    const label = state.express && isExpressStop(floor) ? `${floorLabel(floor)} · Sky-Lobby` : floorLabel(floor);
    options.push(new Option(label, floor));
  }
  towerFloor.replaceChildren(...options);
  towerFloor.value = Number(previous) < state.floors.length ? previous : '';
  updateTowerNav();
}

function updateTowerNav() {
  // Kleine Überstände im Startturm brauchen noch keine eigene Navigation.
  const rowHeight = byId('tower-level-1').offsetHeight;
  const hide = viewport.scrollHeight - viewport.clientHeight < rowHeight;
  if (hide && towerNav.contains(document.activeElement)) viewport.focus({ preventScroll: true });
  towerNav.hidden = hide;
}

function jumpToFloor(floor) {
  if (floor === 0) viewport.scrollTop = viewport.scrollHeight;
  else {
    const row = byId(`tower-level-${floor}`).getBoundingClientRect();
    const view = viewport.getBoundingClientRect();
    viewport.scrollTop += row.top - view.top + (row.height - view.height) / 2;
  }
  setFocus(Math.max(1, floor), 0, { focus: false });
}

function jumpToRoof() {
  viewport.scrollTop = 0;
  setFocus(state.floors.length - 1, 0, { focus: false });
}

byId('tower-roof').addEventListener('click', jumpToRoof);
byId('tower-lobby').addEventListener('click', () => jumpToFloor(0));
towerFloor.addEventListener('change', () => {
  if (towerFloor.value) jumpToFloor(Number(towerFloor.value));
});
towerFloor.addEventListener('blur', () => { towerFloor.value = ''; });
new ResizeObserver(updateTowerNav).observe(viewport);

function finishAction(result, success) {
  announce(result || success, Boolean(result));
  if (result) return false;
  syncPopulation(traffic, state);
  setCars(traffic, state.lift, state.express);
  ensureCars();
  renderTraffic(carry % 1);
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
  if (!room && (!selected || selected === 'demolish')) return;
  let style;
  if (room) style = selected === 'demolish' ? 'demolish-preview' : 'inspect-preview';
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
  const strikes = state.strikes[`${floor}:${room.start}`] ?? 0;
  byId('room-title').textContent = `${info.name} · ${floorLabel(floor)}`;
  byId('room-people').textContent = `${info.people} Pers.`;
  byId('room-rent').textContent = rentPerHour(info.income);
  byId('room-forecast-row').hidden = !info.visitors;
  byId('room-forecast').textContent = info.visitors ? rentPerHour(info.income * venueDemand(state)) : '';
  byId('room-visits-row').hidden = !info.visitors;
  if (info.visitors) {
    const visits = venueVisits(traffic, floor, room);
    byId('room-visits').textContent = `${visits.today} heute · ${visits.yesterday} gestern`;
  }
  warning.textContent = `Aufzugsverkehr: ${strikes} von ${traffic.config.maxStrikes} Verwarnungen bis zum Auszug.`;
  warning.hidden = !strikes;
}

roomSheet.addEventListener('close', () => getCell(focusCell.floor, focusCell.column)?.focus({ preventScroll: true }));

grid.addEventListener('pointerover', event => showPreview(event.target.closest('.cell')));
grid.addEventListener('pointerleave', clearPreview);
grid.addEventListener('focusin', event => showPreview(event.target.closest('.cell')));
grid.addEventListener('focusout', clearPreview);
grid.addEventListener('keydown', event => {
  const cell = event.target.closest('.cell');
  const directions = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  const direction = directions[event.key];
  if (!cell || !direction) return;
  event.preventDefault();
  setFocus(Number(cell.dataset.floor) + direction[0], Number(cell.dataset.column) + direction[1]);
});
grid.addEventListener('click', event => {
  const cell = event.target.closest('.cell');
  if (!cell) return;
  setFocus(Number(cell.dataset.floor), Number(cell.dataset.column));
  const { floor, column } = focusCell;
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
    success = demolished ? `Etage ${floor}: Abrissgutschrift +${money(state.lastDemolition.refund)}.` :
      `${ROOM_TYPES[selected].name} in Etage ${floor} eröffnet.`;
  }
  if (demolished && !result) selected = null;
  if (finishAction(result, success)) {
    drawTower();
    getCell(floor, column).focus({ preventScroll: true });
  }
});
byId('floor-build').addEventListener('click', addFloor);
byId('express-build').addEventListener('click', () => {
  if (finishAction(upgradeExpress(state), state.express > 1 ? 'Zweite Schnellkabine gebaut.' : 'Schnellaufzug gebaut.')) {
    drawTower();
  } else byId('message').scrollIntoView({ block: 'nearest' });
});
byId('lift-build').addEventListener('click', () => {
  if (!finishAction(upgradeLift(state), 'Aufzug ausgebaut.')) byId('message').scrollIntoView({ block: 'nearest' });
});
byId('demolish').addEventListener('click', () => {
  selectTool(selected === 'demolish' ? null : 'demolish');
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
  if (finishAction(result, `${ROOM_TYPES[room.type].name} in Etage ${floor} wiederhergestellt.`)) {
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
      appendEvent(state, `${name} in Etage ${floor}: Mieter drohen mit dem Auszug.`);
      announce(`${name} in Etage ${floor}: Mieter drohen mit dem Auszug. Baue mehr Aufzüge.`, true);
    } else if (!evictRoom(state, floor, start)) {
      announce(`${name} in Etage ${floor} geräumt: Die Mieter sind wegen des Aufzugs ausgezogen.`, true);
      rebuilt = true;
    }
  }
  if (!rebuilt) return;
  const focusedCell = grid.contains(document.activeElement);
  syncPopulation(traffic, state);
  drawTower();
  if (focusedCell) getCell(focusCell.floor, focusCell.column)?.focus({ preventScroll: true });
  updateTools();
}

function advanceClock() {
  trafficTick(traffic);
  handleTrafficEvents();
  if (traffic.tick % TICKS_PER_HOUR !== 0) return;
  const previousGoal = state.milestone;
  advanceHour(state, liveStats(traffic));
  if (state.milestone !== previousGoal) {
    const unlocked = unlockedBy(state.milestone);
    announce(`Stadtziel erreicht · ${GOALS[previousGoal].title}${unlocked.length ? ` · ${unlocked.join(', ')} freigeschaltet` : ''}`);
  }
  updateHud();
  updateTools();
  save();
}

// Kabinen bewegen sich zwischen den sichtbaren Etagenböden.
function surface(floor) {
  const low = Math.floor(floor);
  const bottom = landings[low];
  return bottom + ((landings[low + 1] ?? bottom) - bottom) * (floor - low);
}

function personPosition(p, alpha, queueIndex) {
  if (p.state === 'waiting') return Math.max(0, SHAFT - 0.7 - 0.25 * queueIndex);
  if (p.state === 'walking') {
    const target = p.stage === 'toShaft' ? SHAFT : p.leg.x;
    const remaining = Math.min(Math.abs(p.x - target), Math.max(0, p.timer - alpha) * traffic.config.cellsPerTick);
    return target - Math.sign(target - p.x) * remaining;
  }
  if (p.floor === p.roomFloor && p.x === p.homeX) {
    const { width, people } = ROOM_TYPES[p.kind];
    return p.roomStart - .5 + width * (p.slot + .5) / people;
  }
  return p.x + (((p.id * 37) % 9) - 4) * 0.1;
}

function drawResident(person, view, alpha, elapsed, snap) {
  const { element } = view;
  const waiting = person.state === 'waiting';
  const queueIndex = waiting ? traffic.waiting[person.floor].indexOf(person.id) : 0;
  const target = personPosition(person, alpha, queueIndex);
  const motion = view.motion?.floor === person.floor ? view.motion : {
    floor: person.floor,
    x: person.state === 'walking' ? person.x : target,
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

  element.style.left = `${((motion.x + .5) / COLUMNS * 100).toFixed(2)}%`;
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
  liftCars.forEach((car, index) => {
    car.style.setProperty('--i', index);
    car.style.setProperty('--n', liftCars.length);
  });
}

function renderTraffic(alpha, elapsed = 0, snapResidents = false) {
  if (reducedMotion.matches) alpha = 0;
  const maxCarTravel = elapsed * state.speed / CAR_MS_PER_FLOOR;      // Etagen je Frame für normale Kabinen
  traffic.cars.forEach((car, index) => {
    const target = car.floor + (car.phase === 'moving' ? car.dir * (car.step ?? 1) * alpha : 0);
    const previous = displayedCarFloors[index] ?? target;
    const delta = target - previous;
    // Das Bewegungstempo der Anzeige beeinflusst die Verkehrssimulation nicht.
    const travel = maxCarTravel * (car.express ? EXPRESS_EVERY : 1);
    const displayed = reducedMotion.matches || Math.abs(delta) <= travel ? target :
      previous + Math.sign(delta) * travel;
    displayedCarFloors[index] = displayed;
    liftCars[index].style.setProperty('--car-y', `${surface(displayed)}px`);
    liftCars[index].textContent = car.load.length || '';
    liftCars[index].classList.toggle('service', inService(traffic, car));
    liftCars[index].classList.toggle('express', Boolean(car.express));
  });
  const alive = new Set();
  for (const p of traffic.persons) {
    alive.add(p.id);
    let view = dots.get(p.id);
    const visible = p.state !== 'away' && p.state !== 'riding';
    if (!view && !visible) continue;
    if (!view) {
      const element = document.createElement('span');
      element.className = 'person-sprite';
      element.style.setProperty('--avatar', ((Math.imul(p.id, 0x9E3779B1) >>> 0) % residentProfiles.length));
      view = { element, motion: null };
      dots.set(p.id, view);
      peopleLayer.append(element);
    }
    view.element.hidden = !visible;
    if (visible) drawResident(p, view, alpha, elapsed, snapResidents || reducedMotion.matches);
    else view.motion = null;
  }
  for (const [id, view] of dots) if (!alive.has(id)) { view.element.remove(); dots.delete(id); }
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
  const atRisk = Object.keys(traffic.strikes).length;
  const hasVenues = state.floors.some(floor => floor.some(room => ROOM_TYPES[room.type].visitors));
  byId('venue-demand').textContent = hasVenues ? `${Math.round(venueDemand(state) * 100)} %` : '–';
  byId('at-risk').textContent = atRisk ? `${atRisk} Räume` : 'keine';
  byId('at-risk').classList.toggle('warning', atRisk > 0);
  byId('wait-avg').textContent = info.boardings ? `${minutes.format(info.avgWaitMinutes)} min` : '–';
  byId('in-tower').textContent = `${(info.states.idle ?? 0) + (info.states.walking ?? 0) + waiting + (info.states.riding ?? 0)} Pers.`;
  updateFloorTraffic();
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

function advanceElapsed(elapsed, speed, maxTicks, budget = Infinity) {
  carry += elapsedTrafficTicks(elapsed, speed, maxTicks);
  const ticks = Math.min(Math.floor(carry), budget);
  carry -= ticks;
  for (let i = 0; i < ticks; i++) advanceClock();
}

function suspendClock() {
  if (hiddenSince !== null) return;
  const now = performance.now();
  if (lastFrame !== null && state.speed) {
    advanceElapsed(now - lastFrame, state.speed, Infinity, MAX_TICKS_PER_FRAME);
  }
  hiddenSince = { time: Date.now(), speed: state.speed };
  lastFrame = null;
  saveTrafficProgress();
}

function resumeClock() {
  if (document.hidden || hiddenSince === null) return;
  const { time, speed } = hiddenSince;
  const now = performance.now();
  hiddenSince = null;
  lastFrame = now;
  if (!speed || !state.speed) return;
  advanceElapsed(Date.now() - time, speed, MAX_CATCH_UP_TICKS, MAX_CATCH_UP_TICKS);
  displayedCarFloors = [];
  for (const view of dots.values()) view.motion = null;
  renderTraffic(carry % 1, 0, true);
  updateTrafficInfo();
  saveTrafficProgress();
}

function frame(now) {
  if (hiddenSince === null && !document.hidden) {
    const elapsed = now - (lastFrame ?? now);
    lastFrame = now;
    if (state.speed) {
      // Ganze Ticks bleiben nach einem langsamen Frame zur geordneten Abarbeitung liegen.
      advanceElapsed(elapsed, state.speed, Infinity, MAX_TICKS_PER_FRAME);
      renderTraffic(carry % 1, Math.min(elapsed, MAX_VISUAL_FRAME_MS));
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
    state.speed = Number(button.dataset.speed);
    updateHud();
    updateTrafficInfo();
    save();
  });
}

const help = byId('help');
byId('help-open').addEventListener('click', () => help.showModal());
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || help.open || buildSheet.open || roomSheet.open || !selected) return;
  if (document.activeElement === byId('clear-tool')) viewport.focus({ preventScroll: true });
  selectTool(null);
});
byId('reset').addEventListener('click', () => {
  if (!window.confirm('Deinen lokalen Spielstand löschen und einen neuen Turm starten?')) return;
  state = newGame();
  startTraffic();
  for (const view of dots.values()) view.element.remove();
  dots.clear();
  focusCell = { floor: 2, column: 0 };
  help.close();
  drawTower();
  updateHud();
  updateTrafficInfo();
  selectTool('office');
  save();
});

focusCell.floor = Math.max(1, Math.min(focusCell.floor, state.floors.length - 1));
startTraffic();
drawTower();
updateHud();
selectTool('office');
save();
updateTrafficInfo();
if (document.hidden) suspendClock();
requestAnimationFrame(frame);
viewport.scrollTop = viewport.scrollHeight;
