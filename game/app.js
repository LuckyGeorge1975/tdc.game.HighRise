import { drawIcons } from './icons.js';
import {
  COLUMNS, SHAFT, MAX_FLOORS, MAX_LIFT, FLOOR_COST, LIFT_COST, ROOM_TYPES, GOALS,
  newGame, loadGame, population, roomAt, roomProblem, buildRoom, buildFloor,
  upgradeLift, advanceHour, WEEKDAYS, weekdayOf, venueDemand, unlockedBy, demolishRoom, undoDemolition, evictRoom, appendEvent,
} from './simulation.js';
import {
  TICKS_PER_HOUR, MAX_CATCH_UP_TICKS, elapsedTrafficTicks, createTraffic, restoreTraffic,
  syncPopulation, setCars, liveStats, inService, queueOnFloor,
  tick as trafficTick, summary as trafficSummary,
} from './traffic.js';

const byId = id => document.getElementById(id);
const numbers = new Intl.NumberFormat('de-DE');
const minutes = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const money = amount => numbers.format(amount) + ' €';
const hourLabel = hour => String(hour % 24).padStart(2, '0') + ':00';
const floorLabel = floor => floor === 0 ? 'Erdgeschoss' : `Etage ${floor}`;
const saveKey = 'highrise.save.v1';
const grid = byId('tower-grid');
const viewport = byId('viewport');
const floorTraffic = byId('floor-traffic');
const trafficFloor = byId('traffic-floor');
const roomButtons = new Map();
const speedButtons = document.querySelectorAll('[data-speed]');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const MAX_FRAME_MS = 250;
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
    createTraffic(state, { seed: state.hour + 1, minute: state.hour * 60, cars: state.lift, strikes: state.strikes });
  delete state.traffic;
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
    <span class="room-stats">${numbers.format(info.people)} Pers. · ${money(info.income)}/h</span>`;
  button.addEventListener('click', () => selectTool(type));
  byId('build-list').append(button);
  roomButtons.set(type, button);
}
drawIcons();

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
}

function selectTool(type) {
  selected = type;
  clearPreview();
  updateTools();
  if (type === 'demolish') announce('Wähle einen bestehenden Raum für den Abriss.');
  else announce(type ? 'Wähle ein freies Feld als Startpunkt.' : 'Bauwerkzeug abgewählt.');
}

function updateTools() {
  for (const [type, button] of roomButtons) {
    const info = ROOM_TYPES[type];
    const locked = state.milestone + 1 < info.available;
    button.disabled = locked;
    button.setAttribute('aria-pressed', String(selected === type));
    button.querySelector('small').textContent = locked ? `Ziel ${info.available - 1} nötig` : `${info.tag} · ${info.width} Felder`;
    button.querySelector('b').textContent = locked ? 'Gesperrt' : money(info.cost);
  }
  byId('floor-build').disabled = state.floors.length >= MAX_FLOORS;
  byId('floor-price').textContent = state.floors.length >= MAX_FLOORS ? 'Maximum' : money(FLOOR_COST);
  byId('lift-build').disabled = state.lift >= MAX_LIFT;
  byId('lift-price').textContent = state.lift >= MAX_LIFT ? 'Maximum' : money(state.lift * LIFT_COST);
  const cabLabel = state.lift === 1 ? '1 Kabine' : `${state.lift} Kabinen`;
  byId('lift-label').textContent = state.lift < MAX_LIFT ? `${cabLabel} · +${traffic.config.carCapacity} Plätze` : cabLabel;
  byId('demolish').setAttribute('aria-pressed', String(selected === 'demolish'));
  const tool = ROOM_TYPES[selected];
  byId('current-tool').textContent = tool ? `${tool.name} · ${tool.width} Felder` : selected === 'demolish' ? 'Abriss' : 'Kein Bauwerkzeug';
  byId('clear-tool').hidden = !selected;
  byId('undo-demolition').hidden = !state.lastDemolition;
}

function updateHud() {
  const people = population(state);
  byId('day').textContent = `Tag ${Math.floor(state.hour / 24) + 1}`;
  byId('weekday').textContent = WEEKDAYS[weekdayOf(Math.floor(state.hour / 24))];
  byId('clock').textContent = hourLabel(state.hour);
  byId('cash').textContent = money(state.cash);
  byId('population').textContent = `${numbers.format(people)} Pers.`;
  byId('satisfaction').textContent = `${state.satisfaction} %`;
  byId('floor-count').textContent = state.floors.length;
  byId('capacity').textContent = `${state.lift} × ${traffic.config.carCapacity} Plätze`;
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
    row.className = 'floor';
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
  ensureCars();
  landings = rows.toReversed().map(row => grid.clientHeight - row.offsetTop - row.clientHeight);
  renderTraffic(carry);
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
    roof.textContent = '+ Stockwerk';
    roof.addEventListener('click', addFloor);
    byId('rooftop').append(roof);
  }
}

function finishAction(result, success) {
  announce(result || success, Boolean(result));
  if (result) return false;
  syncPopulation(traffic, state);
  setCars(traffic, state.lift);
  ensureCars();
  renderTraffic(carry);
  updateTrafficInfo();
  updateTools();
  updateHud();
  save();
  return true;
}

function addFloor() {
  if (!finishAction(buildFloor(state), 'Neues Stockwerk errichtet.')) return;
  focusCell = { floor: state.floors.length - 1, column: 0 };
  drawTower();
  getCell(focusCell.floor, 0).focus({ preventScroll: true });
  viewport.scrollTop = 0;
}

function getCell(floor, column) {
  return grid.querySelector(`[data-floor="${floor}"][data-column="${column}"]`);
}

function setFocus(floor, column) {
  const cell = getCell(floor, column);
  if (!cell) return;
  const previous = getCell(focusCell.floor, focusCell.column);
  if (previous) previous.tabIndex = -1;
  focusCell = { floor, column };
  cell.tabIndex = 0;
  cell.focus();
}

function clearPreview() {
  for (const cell of preview) cell.classList.remove('preview', 'blocked', 'demolish-preview');
  preview = [];
}

function showPreview(cell) {
  clearPreview();
  if (!cell || !selected) return;
  const floor = Number(cell.dataset.floor);
  const column = Number(cell.dataset.column);
  const room = selected === 'demolish' ? roomAt(state, floor, column) : null;
  if (selected === 'demolish' && !room) return;
  const style = room ? 'demolish-preview' : roomProblem(state, selected, floor, column) ? 'blocked' : 'preview';
  const start = room?.start ?? column;
  const width = ROOM_TYPES[room?.type ?? selected].width;
  for (let offset = 0; offset < width; offset++) {
    const segment = getCell(floor, start + offset);
    if (!segment) break;
    segment.classList.add(style);
    preview.push(segment);
  }
}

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
  if (!selected) {
    announce('Wähle zuerst einen Raum im Baumenü.');
    return;
  }
  const { floor, column } = focusCell;
  const demolished = selected === 'demolish';
  const result = demolished ? demolishRoom(state, floor, column) : buildRoom(state, selected, floor, column);
  const success = demolished ? `Raum in Etage ${floor} abgerissen.` : `${ROOM_TYPES[selected].name} in Etage ${floor} eröffnet.`;
  if (demolished && !result) selected = null;
  if (finishAction(result, success)) {
    drawTower();
    getCell(floor, column).focus({ preventScroll: true });
  }
});
byId('floor-build').addEventListener('click', addFloor);
byId('lift-build').addEventListener('click', () => finishAction(upgradeLift(state), 'Aufzug ausgebaut.'));
byId('demolish').addEventListener('click', () => selectTool(selected === 'demolish' ? null : 'demolish'));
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
      const message = `Wartung: Kabine ${car} fällt bis ${hourLabel(Math.floor(until / TICKS_PER_HOUR))} aus.`;
      appendEvent(state, message);
      announce(message, true);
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
  return p.x + (((p.id * 37) % 9) - 4) * 0.1;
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

function renderTraffic(alpha) {
  if (reducedMotion.matches) alpha = 0;
  traffic.cars.forEach((car, index) => {
    const carFloor = car.floor + (car.phase === 'moving' ? car.dir * alpha : 0);
    liftCars[index].style.setProperty('--car-y', `${surface(carFloor)}px`);
    liftCars[index].textContent = car.load.length || '';
    liftCars[index].classList.toggle('service', inService(traffic, car));
  });
  const alive = new Set();
  for (const p of traffic.persons) {
    alive.add(p.id);
    let dot = dots.get(p.id);
    const visible = p.state !== 'away' && p.state !== 'riding';
    if (!dot && !visible) continue;
    if (!dot) {
      dot = document.createElement('i');
      dots.set(p.id, dot);
      peopleLayer.append(dot);
    }
    dot.hidden = !visible;
    if (!visible) continue;
    const index = p.state === 'waiting' ? traffic.waiting[p.floor].indexOf(p.id) : 0;
    dot.style.left = `${((personPosition(p, alpha, index) + 0.5) / COLUMNS * 100).toFixed(2)}%`;
    dot.style.bottom = `${surface(p.floor)}px`;
    dot.dataset.state = p.state;
    dot.dataset.kind = p.kind;
    dot.style.setProperty('--stress', Math.round(p.stress));
  }
  for (const [id, dot] of dots) if (!alive.has(id)) { dot.remove(); dots.delete(id); }
}

let trafficInfoFrame = 0;
function updateTrafficInfo() {
  const info = trafficSummary(traffic, { currentDay: true });
  const waiting = info.states.waiting ?? 0;
  byId('queue').textContent = `${waiting} Pers.`;
  byId('queue').classList.toggle('warning', waiting > 0);
  byId('riders').textContent = `${info.riders} / ${traffic.cars.length * traffic.config.carCapacity}`;
  byId('give-ups').textContent = `${info.giveUps} Pers.`;
  const atRisk = Object.keys(traffic.strikes).length;
  const hasVenues = state.floors.some(floor => floor.some(room => ROOM_TYPES[room.type].visitors));
  byId('venue-demand').textContent = hasVenues ? `${Math.round(venueDemand(state) * 100)} %` : '–';
  byId('at-risk').textContent = atRisk ? `${atRisk} Räume` : 'keine';
  byId('at-risk').classList.toggle('warning', atRisk > 0);
  byId('wait-avg').textContent = info.boardings ? `${minutes.format(info.avgWaitMinutes)} min` : '–';
  byId('in-tower').textContent = `${(info.states.idle ?? 0) + (info.states.walking ?? 0) + waiting + (info.states.riding ?? 0)} Pers.`;
  updateFloorTraffic();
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

function advanceElapsed(elapsed, speed, maxTicks) {
  carry += elapsedTrafficTicks(elapsed, speed, maxTicks);
  const ticks = Math.floor(carry);
  carry -= ticks;
  for (let i = 0; i < ticks; i++) advanceClock();
}

function suspendClock() {
  if (hiddenSince !== null) return;
  const now = performance.now();
  if (lastFrame !== null && state.speed) {
    advanceElapsed(Math.min(now - lastFrame, MAX_FRAME_MS), state.speed);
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
  advanceElapsed(Date.now() - time, speed, MAX_CATCH_UP_TICKS);
  renderTraffic(carry);
  updateTrafficInfo();
  saveTrafficProgress();
}

function frame(now) {
  if (hiddenSince === null && !document.hidden) {
    const elapsed = Math.min(now - (lastFrame ?? now), MAX_FRAME_MS);
    lastFrame = now;
    if (state.speed) {
      advanceElapsed(elapsed, state.speed);
      renderTraffic(carry);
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
    save();
  });
}

const help = byId('help');
byId('help-open').addEventListener('click', () => help.showModal());
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || help.open || !selected) return;
  if (document.activeElement === byId('clear-tool')) viewport.focus({ preventScroll: true });
  selectTool(null);
});
byId('reset').addEventListener('click', () => {
  if (!window.confirm('Deinen lokalen Spielstand löschen und einen neuen Turm starten?')) return;
  state = newGame();
  startTraffic();
  for (const dot of dots.values()) dot.remove();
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
