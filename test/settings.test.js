import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame as emptyGame, buildFloor, buildRoom, advanceHour, hourlyNet, GOALS, ROOM_TYPES } from '../game/simulation.js';
import {
  SETTINGS_SECTIONS, defaultSettings, loadSettings, setSetting, getSetting, normalizeSetting, incomeMultiplier, isDefaultSettings,
} from '../game/settings.js';

// Eingerichteter Beispielturm (früher der Startzustand); das neue Spiel beginnt nur mit Erdgeschoss und Lobby.
const newGame = () => ({
  ...emptyGame(), cash: 42000,
  floors: [[], [{ type: 'office', start: 0 }, { type: 'flat', start: 7 }], [{ type: 'office', start: 6 }]],
});

const field = SETTINGS_SECTIONS.find(section => section.id === 'debug').fields.find(candidate => candidate.key === 'incomeMultiplier');

test('Der Einnahmen-Faktor liegt zwischen 0,5 und 10 in Schritten von 0,5 und startet bei 1', () => {
  assert.deepEqual([field.min, field.max, field.step, field.default], [0.5, 10, 0.5, 1]);
  assert.equal(incomeMultiplier(defaultSettings()), 1);
  assert.ok(isDefaultSettings(defaultSettings()));
});

test('Einstellungen werden begrenzt, gerastet und bei Fehlern auf Standard gesetzt', () => {
  assert.equal(normalizeSetting(field, 0), 0.5);
  assert.equal(normalizeSetting(field, 99), 10);
  assert.equal(normalizeSetting(field, 2.74), 2.5);
  assert.equal(normalizeSetting(field, 2.76), 3);
  for (const bad of ['3', null, NaN, Infinity, undefined, {}]) assert.equal(normalizeSetting(field, bad), 1);
  const settings = defaultSettings();
  assert.equal(setSetting(settings, 'debug.incomeMultiplier', 4.2), 4);
  assert.equal(getSetting(settings, 'debug.incomeMultiplier'), 4);
  assert.throws(() => setSetting(settings, 'debug.gibtEsNicht', 1));
});

test('Gespeicherte Einstellungen werden geprüft geladen', () => {
  assert.deepEqual(loadSettings(null), defaultSettings());
  assert.deepEqual(loadSettings('kein json'), defaultSettings());
  assert.deepEqual(loadSettings('[]'), defaultSettings());
  assert.equal(incomeMultiplier(loadSettings(JSON.stringify({ debug: { incomeMultiplier: 5 } }))), 5);
  assert.equal(incomeMultiplier(loadSettings(JSON.stringify({ debug: { incomeMultiplier: 500 } }))), 10);
  assert.equal(incomeMultiplier(loadSettings(JSON.stringify({ debug: { incomeMultiplier: 'viel' } }))), 1);
  assert.equal(incomeMultiplier(loadSettings(JSON.stringify({ unbekannt: { x: 1 } }))), 1);
});

function earning() {
  const state = newGame();
  state.dayEvents = false;
  state.cash = 100000;
  state.satisfaction = 80;
  while (state.floors.length < 3) buildFloor(state);
  return state;
}

test('Der Faktor vervielfacht Mieteinnahmen, aber keine Verluste', () => {
  const normal = earning();
  const boosted = earning();
  const live = { waiting: 0, meanPeak: 0, reliability: 1 };
  const net = hourlyNet(normal, 1);
  assert.ok(net > 0);
  const [cashBefore] = [normal.cash];
  advanceHour(normal, live);
  advanceHour(boosted, live, { incomeMultiplier: 4 });
  const gain = normal.cash - cashBefore;
  assert.ok(Math.abs(gain - net) <= net * 0.1);                // die Zufriedenheit ändert sich in dieser Stunde noch etwas
  assert.ok(Math.abs((boosted.cash - cashBefore) - 4 * gain) <= 4, `${boosted.cash - cashBefore} ${gain}`);

  const loss = newGame();
  loss.floors = [[], []];
  loss.cash = 1000;
  const costs = hourlyNet(loss, 1);
  assert.ok(costs < 0);
  advanceHour(loss, { waiting: 0, meanPeak: 0, reliability: 1 }, { incomeMultiplier: 10 });
  assert.equal(loss.cash, 1000 + costs);
});

test('Der Faktor gilt auch für Stadtziel-Prämien und Wohnungsverkäufe', () => {
  const goal = newGame();
  goal.dayEvents = false;
  goal.cash = 1e6;
  goal.satisfaction = 90;
  while (goal.floors.length < GOALS[0].floors) buildFloor(goal);
  for (let floor = 1; floor < goal.floors.length; floor++) for (const column of [0, 6, 9]) buildRoom(goal, 'office', floor, column);
  const before = goal.cash;
  advanceHour(goal, { waiting: 0, meanPeak: 0, reliability: 1 }, { incomeMultiplier: 3 });
  assert.equal(goal.milestone, 1);
  assert.ok(goal.cash - before >= GOALS[0].reward * 3);

  const condo = newGame();
  condo.dayEvents = false;
  condo.cash = 1e6;
  condo.milestone = 2;
  condo.satisfaction = 90;
  condo.floors = [[], []];
  buildRoom(condo, 'condo', 1, 0);
  condo.hour += 40;
  const cash = condo.cash;
  advanceHour(condo, { waiting: 0, meanPeak: 0, reliability: 1 }, { incomeMultiplier: 2 });
  assert.ok(condo.cash - cash >= ROOM_TYPES.condo.sale * 2 - 200);
});
