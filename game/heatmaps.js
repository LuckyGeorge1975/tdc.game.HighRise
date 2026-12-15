import { ROOM_TYPES, allFloors, roomCenter, walkDistance, NOISE_FACTOR } from './simulation.js';
import { venueMeasurement } from './traffic.js';
import { roomReturns } from './room-statistics.js';

const amount = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const signed = value => `${value > 0 ? '+' : ''}${amount.format(value)}`;
const signedMoney = value => `${signed(value)} €/h`;
export const heatmapRoomKey = (floor, room) => `${floor}:${room.start}`;

export const HEATMAP_LEGENDS = {
  income: [
    ['loss', 'Verlust'], ['zero', '0 €'], ['low', 'bis +15 €/h'], ['high', 'über +15 €/h'],
  ],
  'income-per-cell': [
    ['loss', 'Verlust'], ['zero', '0 €'], ['low', 'bis +5 €/h'], ['high', 'über +5 €/h'],
  ],
  visits: [
    ['missing', 'Keine Messdaten'], ['zero', '0 Besuche'], ['low', 'unter 50 %'], ['mid', 'ab 50 %'], ['high', 'ab 100 %'],
  ],
  paths: [
    ['high', 'bis 3 Felder'], ['mid', '4 bis 7 Felder'], ['low', 'über 7 Felder'], ['loss', 'Weg abgeschnitten'],
  ],
  presence: [
    ['missing', 'Ohne Belegungsmessung'], ['zero', 'Leer'], ['low', 'unter 50 %'], ['mid', 'ab 50 %'], ['high', 'ab 100 %'],
  ],
};
export const HEATMAP_NOTES = {
  income: 'Laufender Beitrag in €/h nach Raumunterhalt. Sternebonus, gemeinsame Turmkosten und Einmalzahlungen fließen in den Kontostand ein.',
  'income-per-cell': 'Laufender Beitrag in €/h je Baufeld nach Raumunterhalt. Gemeinsame Turmkosten und Einmalzahlungen sind nicht enthalten.',
  visits: 'Ankünfte ohne eigenes Personal, im Verhältnis zum Tagesrichtwert. Heute zählt ab Mitternacht.',
  paths: 'Gehweg vom Aufzugsschacht bis zur nächsten Raumkante auf derselben Etage. Aussparungen in der Fassade sind Hindernisse; ein abgeschnittener Raum bräuchte einen weiteren Zugang.',
  presence: 'Personen jetzt vor Ort, im Verhältnis zur Raumkapazität.',
};

const missing = detail => ({ level: 'missing', value: '–', detail });
const intensity = (value, threshold) => !value ? 'zero' : value >= threshold ? 'high' : value >= threshold / 2 ? 'mid' : 'low';
const presenceTypes = new Set(['flat', 'condo', 'office', 'hotel', 'penthouse']);
const coordinates = (floor, x) => `${floor}:${x}`;

export function heatmapValues(mode, period, state, traffic) {
  if (mode === 'income' || mode === 'income-per-cell') {
    const byCell = mode === 'income-per-cell';
    const threshold = byCell ? 5 : 15;
    return new Map(roomReturns(state, traffic).map(({ floor, room, net, perCell, estimated, noisy }) => {
      const shown = Math.round((byCell ? perCell : net) * 10) / 10;
      const level = shown < 0 ? 'loss' : shown === 0 ? 'zero' : shown <= threshold ? 'low' : 'high';
      return [heatmapRoomKey(floor, room), {
        level,
        value: signedMoney(shown),
        badge: signed(shown),
        detail: `${byCell ? `${signedMoney(net)} für den Raum` : `${signedMoney(perCell)} je Baufeld`}${estimated ? ' · Nachfrage geschätzt' : ''}${noisy ? ` · Nachtclub-Lärm −${Math.round((1 - NOISE_FACTOR) * 100)} %` : ''}`,
      }];
    }));
  }

  if (mode === 'paths') {
    return new Map(allFloors(state).filter(([floor]) => floor !== 0).flatMap(([floor, rooms]) => rooms.map(room => {
      const distance = walkDistance(state, floor, room);
      const detail = 'Gehweg zum Aufzug auf dieser Etage';
      return [heatmapRoomKey(floor, room), distance === null ? { level: 'loss', value: 'Kein Weg', detail } :
        { level: distance <= 3 ? 'high' : distance <= 7 ? 'mid' : 'low', value: `${distance} Felder`, badge: String(distance), detail }];
    })));
  }

  const present = new Map();
  if (mode === 'presence') {
    for (const person of traffic.persons) {
      if (person.state !== 'idle') continue;
      const at = coordinates(person.floor, person.x);
      present.set(at, (present.get(at) ?? 0) + 1);
    }
  }

  return new Map(allFloors(state).flatMap(([floor, rooms]) => rooms.map(room => {
    const info = ROOM_TYPES[room.type];
    const key = heatmapRoomKey(floor, room);
    if (mode === 'visits') {
      if (!info.visitors) return [key, missing('Hier werden keine Besuche gezählt.')];
      const visit = venueMeasurement(traffic, floor, room);
      const measured = visit[period];
      const label = value => value === null ? 'keine Messdaten' : amount.format(value);
      const detail = `Heute ${label(visit.today)} · Gestern ${label(visit.yesterday)} · Richtwert ${info.visitors}/Tag`;
      return [key, measured === null ? missing(detail) :
        { level: intensity(measured, info.visitors), value: amount.format(measured), detail }];
    }
    if (!presenceTypes.has(room.type)) return [key, missing('Für diesen Raum gilt die Besuchs- oder Ertragsansicht.')];
    const count = present.get(coordinates(floor, roomCenter(room))) ?? 0;
    return [key, { level: intensity(count, info.people), value: `${count}/${info.people}`, detail: 'Personen vor Ort / Plätze' }];
  })));
}
