import { heatmapRoomKey } from './heatmaps.js';

const byId = id => document.getElementById(id);
const perCell = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const percent = new Intl.NumberFormat('de-DE', { style: 'percent', maximumFractionDigits: 0 });
const count = new Intl.NumberFormat('de-DE');
const PAGE_SIZE = 5;

export function initRoomStatistics({ getRooms, jumpToRoom }) {
  const metric = byId('room-statistic-metric');
  const period = byId('room-statistic-period');
  const list = byId('room-statistic-list');
  const empty = byId('room-statistic-empty');
  const paging = byId('room-statistic-paging');
  const previous = byId('room-statistic-prev');
  const next = byId('room-statistic-next');
  const label = byId('room-statistic-page');
  const scope = byId('room-statistic-scope');
  let page = 0;
  let visibleRows = [];
  let previousRows = '';

  function render() {
    const visits = metric.value === 'visits';
    period.hidden = byId('room-statistic-period-label').hidden = !visits;
    scope.textContent = visits ? (period.value === 'today' ? 'Heute bisher im Verhältnis zum Tagesrichtwert.' : 'Gestern im Verhältnis zum Tagesrichtwert.') :
      'Laufender Beitrag nach Raumunterhalt.';
    const entries = getRooms(metric.value, period.value);
    const pages = Math.ceil(entries.length / PAGE_SIZE);
    page = Math.min(page, Math.max(0, pages - 1));
    visibleRows = entries.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    empty.hidden = Boolean(entries.length);
    empty.textContent = visits ? 'Es gibt noch keine Räume mit Besuchszählung.' : 'Es gibt noch keine Räume zum Vergleichen.';
    list.hidden = !entries.length;
    previous.disabled = page === 0;
    next.disabled = page >= pages - 1;
    paging.hidden = pages <= 1;
    label.textContent = pages ? `${page + 1} / ${pages}` : '';

    const rows = visibleRows.map(row => {
      let value;
      let detail;
      if (visits) {
        value = row.measured === null ? '–' : `${count.format(row.measured)} / ${count.format(row.target)}`;
        detail = row.ratio === null ? `Keine Messung · Richtwert ${count.format(row.target)}` : percent.format(row.ratio);
      } else {
        value = `${perCell.format(Math.round(row.perCell * 10) / 10)} €/h`;
        detail = row.estimated ? 'Nachfrage geschätzt' : '';
      }
      return { key: heatmapRoomKey(row.floor, row.room), name: row.name, location: row.location, value, detail };
    });
    const signature = JSON.stringify(rows);
    if (signature === previousRows) return;
    previousRows = signature;
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.room : undefined;
    list.replaceChildren(...rows.map(({ key, name, location, value, detail }) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'build-status-button room-statistic-row';
      button.dataset.room = key;
      const title = document.createElement('span');
      const nameText = document.createElement('strong');
      nameText.textContent = name;
      const locationText = document.createElement('small');
      locationText.textContent = location;
      title.append(nameText, locationText);
      const measured = document.createElement('span');
      measured.className = 'room-statistic-value';
      const valueText = document.createElement('strong');
      valueText.textContent = value;
      measured.append(valueText);
      if (detail) {
        const description = document.createElement('small');
        description.textContent = detail;
        measured.append(description);
      }
      const arrow = document.createElement('span');
      arrow.textContent = '→';
      arrow.setAttribute('aria-hidden', 'true');
      button.append(title, measured, arrow);
      item.append(button);
      return item;
    }));
    if (focused !== undefined) {
      const target = [...list.querySelectorAll('button')].find(button => button.dataset.room === focused) ?? list.querySelector('button') ?? metric;
      target.focus({ preventScroll: true });
    }
  }

  for (const filter of [metric, period]) filter.addEventListener('change', () => {
    page = 0;
    render();
  });
  previous.addEventListener('click', () => {
    page--;
    render();
    if (previous.disabled) next.focus({ preventScroll: true });
  });
  next.addEventListener('click', () => {
    page++;
    render();
    if (next.disabled) previous.focus({ preventScroll: true });
  });
  list.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const row = visibleRows.find(({ floor, room }) => heatmapRoomKey(floor, room) === button.dataset.room);
    if (row) jumpToRoom(row, metric.value, period.value);
  });
  return { render };
}
