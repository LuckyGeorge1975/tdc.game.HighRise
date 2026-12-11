import { drawIcons } from './icons.js';
import {
  COLUMNS, SHAFT, MAX_FLOORS, MAX_LIFT, FLOOR_COST, LIFT_COST, ROOM_TYPES, GOALS,
  newGame, loadGame, population, roomAt, roomProblem, buildRoom, buildFloor,
  upgradeLift, liftCapacity, advanceHour, demolishRoom, undoDemolition,
} from './simulation.js';

const byId = id => document.getElementById(id);
const numbers = new Intl.NumberFormat('de-DE');
const money = amount => numbers.format(amount) + ' €';
const hourLabel = hour => String(hour % 24).padStart(2, '0') + ':00';
const saveKey = 'highrise.save.v1';
const grid = byId('tower-grid');
const viewport = byId('viewport');
const roomButtons = new Map();
const speedButtons = document.querySelectorAll('[data-speed]');
let state = newGame();
try {
  state = loadGame(localStorage.getItem(saveKey));
} catch {
  // The game can run with storage disabled.
}
let selected = 'office';
let focusCell = { floor: 2, column: 0 };
let preview = [];
let timer;

for (const [type, info] of Object.entries(ROOM_TYPES)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tool';
  button.innerHTML = `<span class="tool-icon ${type}" data-icon="${info.icon}"></span><span class="tool-copy"><strong>${info.name}</strong><small></small></span><b></b>`;
  button.addEventListener('click', () => selectTool(type));
  byId('build-list').append(button);
  roomButtons.set(type, button);
}
drawIcons();

function save() {
  let label = 'Lokal gespeichert';
  try {
    localStorage.setItem(saveKey, JSON.stringify(state));
  } catch {
    label = 'Spielstand nur für diese Sitzung';
  }
  byId('save-state').textContent = label;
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
    button.querySelector('small').textContent = locked ? 'Nach erstem Ziel' : `${info.tag} · ${info.width} Felder`;
    button.querySelector('b').textContent = locked ? 'Gesperrt' : money(info.cost);
  }
  byId('floor-build').disabled = state.floors.length >= MAX_FLOORS;
  byId('floor-price').textContent = state.floors.length >= MAX_FLOORS ? 'Maximum' : money(FLOOR_COST);
  byId('lift-build').disabled = state.lift >= MAX_LIFT;
  byId('lift-price').textContent = state.lift >= MAX_LIFT ? 'Maximum' : money(state.lift * LIFT_COST);
  byId('lift-label').textContent = `Ausbau ${state.lift} / ${MAX_LIFT}`;
  byId('demolish').setAttribute('aria-pressed', String(selected === 'demolish'));
  const tool = ROOM_TYPES[selected];
  byId('current-tool').textContent = tool ? `${tool.name} · ${tool.width} Felder` : selected === 'demolish' ? 'Abriss' : 'Kein Bauwerkzeug';
  byId('clear-tool').hidden = !selected;
  byId('undo-demolition').hidden = !state.lastDemolition;
}

function updateHud() {
  const people = population(state);
  byId('day').textContent = `Tag ${Math.floor(state.hour / 24) + 1}`;
  byId('clock').textContent = hourLabel(state.hour);
  byId('cash').textContent = money(state.cash);
  byId('population').textContent = `${numbers.format(people)} Pers.`;
  byId('satisfaction').textContent = `${state.satisfaction} %`;
  byId('floor-count').textContent = state.floors.length;
  byId('queue').textContent = `${state.queue} Pers.`;
  byId('queue').classList.toggle('warning', state.queue > 0);
  byId('capacity').textContent = `${liftCapacity(state)} Pers.`;
  byId('drawing-caption').textContent = `SCHNITT A–A · ${COLUMNS} BAUFELDER`;
  const top = state.floors.length - 1;
  const stops = Math.max(0, state.hour - 8);
  const phase = stops % (2 * top || 1);
  const liftFloor = state.hour % 24 < 6 ? 0 : Math.min(phase, 2 * top - phase);
  grid.style.setProperty('--lift-floor', liftFloor);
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
  const liftCar = document.createElement('span');
  liftCar.className = 'lift-car';
  liftCar.setAttribute('aria-hidden', 'true');
  grid.replaceChildren(...rows, liftCar);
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

function startTimer() {
  clearInterval(timer);
  if (!state.speed) return;
  timer = setInterval(() => {
    const previousGoal = state.milestone;
    advanceHour(state);
    if (state.milestone !== previousGoal) announce(`Stadtziel erreicht · ${GOALS[previousGoal].title}`);
    updateHud();
    updateTools();
    save();
  }, 4200 / state.speed);
}
for (const button of speedButtons) {
  button.addEventListener('click', () => {
    state.speed = Number(button.dataset.speed);
    startTimer();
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
  focusCell = { floor: 2, column: 0 };
  help.close();
  drawTower();
  updateHud();
  selectTool('office');
  save();
  startTimer();
});

focusCell.floor = Math.max(1, Math.min(focusCell.floor, state.floors.length - 1));
drawTower();
updateHud();
selectTool('office');
save();
startTimer();
viewport.scrollTop = viewport.scrollHeight;
