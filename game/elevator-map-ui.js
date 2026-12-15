import { elevatorNetwork } from './elevator-map.js';
import { floorName, leftColumn } from './simulation.js';

const byId = id => document.getElementById(id);
const marker = (name, value) => {
  const node = document.createElement('span');
  node.className = name;
  node.textContent = value;
  node.setAttribute('aria-hidden', 'true');
  return node;
};

export function initElevatorMap(grid, jumpToFloor) {
  const controls = byId('elevator-map-controls');
  const legend = byId('elevator-map-legend');
  const transferSelect = byId('elevator-map-transfer');
  const empty = byId('elevator-map-empty');

  transferSelect.addEventListener('change', () => {
    if (transferSelect.value === '') return;
    jumpToFloor(Number(transferSelect.value));
    transferSelect.value = '';
  });

  function render(state, active) {
    controls.hidden = !active;
    byId('elevator-map-key').hidden = !active;
    const rows = [...grid.querySelectorAll('.floor')];
    for (const row of rows) {
      row.querySelectorAll('.elevator-map-stop, .elevator-map-link').forEach(node => node.remove());
      row.removeAttribute('role');
      row.removeAttribute('aria-label');
    }
    if (!active) return;

    const { services, floors } = elevatorNetwork(state);
    const left = leftColumn(state);
    legend.replaceChildren(...services.map(service => {
      const item = document.createElement('li');
      const code = marker('elevator-map-code', service.id);
      code.removeAttribute('aria-hidden');
      code.dataset.service = service.id;
      item.append(code, document.createTextNode(`${service.name} · ${service.label}`));
      return item;
    }));

    const options = [new Option('Umstieg wählen', '')];
    for (const row of rows) {
      const floor = Number(row.dataset.floorLevel);
      const { groups, stops } = floors.get(floor);
      const transfers = groups.filter(group => group.length > 1);
      const transferLabels = transfers.map(group => group.map(service => service.id).join(' ↔ '));
      for (const group of groups) {
        const first = group[0].column;
        const last = group.at(-1).column;
        if (last > first) {
          const link = marker('elevator-map-link', '');
          link.style.gridColumn = `${first - left + 1} / ${last - left + 2}`;
          link.style.marginInline = `${50 / (last - first + 1)}%`;
          row.append(link);
        }
        const byColumn = Map.groupBy(group, service => service.column);
        for (const [column, servicesHere] of byColumn) {
          const stop = marker('elevator-map-stop', servicesHere.map(service => service.id).join('·'));
          stop.dataset.service = servicesHere[0].id;
          stop.dataset.transfer = String(group.length > 1);
          stop.style.gridColumn = column - left + 1;
          row.append(stop);
        }
      }
      const floorLabel = floorName(floor);
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', [
        floorLabel,
        stops.length ? stops.map(service => service.name).join(', ') : 'Kein regulärer Halt',
        transferLabels.length ? `Umstieg ${transferLabels.join(', ')}` : '',
      ].filter(Boolean).join(' · '));
      if (transferLabels.length) options.push(new Option(`${floorLabel} · ${transferLabels.join(', ')}`, floor));
    }
    transferSelect.replaceChildren(...options);
    transferSelect.hidden = options.length === 1;
    empty.hidden = options.length > 1;
  }
  return { render };
}
