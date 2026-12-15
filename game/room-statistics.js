import { ROOM_TYPES, allFloors, roomEconomy } from './simulation.js';
import { liveStats, venueMeasurement } from './traffic.js';

export function roomReturns(state, traffic) {
  const { reliability, venueFill } = liveStats(traffic);
  return roomEconomy(state, reliability, venueFill).map(entry => ({
    ...entry, perCell: entry.net / ROOM_TYPES[entry.room.type].width,
  }));
}

export function compareRooms(mode, period, state, traffic) {
  const entries = mode === 'visits'
    ? allFloors(state).flatMap(([floor, rooms]) => rooms.flatMap(room => {
      const target = ROOM_TYPES[room.type].visitors;
      if (!target) return [];
      const measured = venueMeasurement(traffic, floor, room)[period];
      return [{ floor, room, target, measured, ratio: measured === null ? null : measured / target }];
    }))
    : roomReturns(state, traffic);
  const score = mode === 'visits' ? entry => entry.ratio ?? -Infinity : entry => entry.perCell;
  return entries.sort((a, b) => score(b) - score(a) || a.floor - b.floor || a.room.start - b.room.start);
}
