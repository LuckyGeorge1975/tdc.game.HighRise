import { allFloors, bottomFloor, extraShafts, floorName, isExpressStop, mainShaftTop, shaftColumn, shaftTransferOpen } from './simulation.js';

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const shortFloor = floor => floor === 0 ? 'EG' : String(floor);
const stopsLabel = stops => stops.length === 1 ? floorName(stops[0]) : `${floorName(stops[0])} bis ${floorName(stops.at(-1))}`;

export function elevatorNetwork(state) {
  const localStops = range(bottomFloor(state), mainShaftTop(state));
  const services = [
    { id: 'H', name: 'Hauptschacht', column: shaftColumn(state), stops: localStops, label: stopsLabel(localStops) },
    ...extraShafts(state).map(({ column, from, to }, index) => {
      const stops = range(from, to);
      return { id: `Z${index + 1}`, name: `Zwischenaufzug ${index + 1}`, column, stops, label: stopsLabel(stops) };
    }),
  ];
  if (state.express) {
    const stops = localStops.filter(isExpressStop);
    if (stops.length) services.push({
      id: 'S', name: 'Schnellaufzug', column: shaftColumn(state), stops, label: stops.map(shortFloor).join(', '),
    });
  }

  const floors = new Map(allFloors(state).map(([floor]) => {
    const stops = services.filter(service => service.stops.includes(floor));
    const groups = [];
    for (const stop of [...stops].sort((a, b) => a.column - b.column)) {
      const group = groups.at(-1);
      const sameColumn = group?.at(-1).column === stop.column;
      if (sameColumn || (group && shaftTransferOpen(state, floor, group.at(-1).column, stop.column))) group.push(stop);
      else groups.push([stop]);
    }
    return [floor, { groups, stops }];
  }));
  return { services, floors };
}
