import { STATISTICS_DAYS } from './statistics.js';
import { initRoomStatistics } from './room-statistics-ui.js';

const byId = id => document.getElementById(id);
const money = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, signDisplay: 'exceptZero' });
const minutes = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const dayLabel = day => `Tag ${day + 1}`;
const waitLabel = value => value === null ? '–' : `${minutes.format(value)} min`;

function updateChart(chart, days, valueOf, format, selected, currentDay) {
  const values = new Map(days.map(entry => [entry.day, valueOf(entry)]));
  const signature = JSON.stringify([currentDay, [...values]]);
  if (chart.dataset.signature !== signature) {
    const focusedDay = chart.contains(document.activeElement) ? document.activeElement.dataset.day : undefined;
    chart.dataset.signature = signature;
    const measured = [...values.values()].filter(Number.isFinite);
    const min = Math.min(0, ...measured);
    const max = Math.max(0, ...measured);
    const span = max - min || 1;
    const zero = max === min ? 100 : max / span * 100;
    chart.style.setProperty('--zero', `${zero}%`);

    const first = Math.max(0, currentDay - STATISTICS_DAYS);
    chart.replaceChildren(...Array.from({ length: currentDay - first }, (_, index) => {
      const day = first + index;
      const available = values.has(day);
      const value = values.get(day);
      const column = document.createElement(available ? 'button' : 'span');
      column.className = 'statistics-column';
      const plot = document.createElement('span');
      plot.className = 'statistics-plot';
      plot.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.textContent = day + 1;
      column.append(plot, label);
      if (available) {
        column.type = 'button';
        column.dataset.day = day;
        column.setAttribute('aria-label', `${dayLabel(day)}, ${format(value)}`);
        if (value !== null) {
          const bar = document.createElement('span');
          bar.className = 'statistics-bar';
          bar.classList.toggle('loss', value < 0);
          bar.style.setProperty('--bar-top', `${zero - Math.max(0, value) / span * 100}%`);
          bar.style.setProperty('--bar-height', `${Math.abs(value) / span * 100}%`);
          plot.append(bar);
        }
      } else {
        column.setAttribute('aria-label', `${dayLabel(day)}, keine Daten`);
      }
      return column;
    }));
    if (focusedDay !== undefined) chart.querySelector(`[data-day="${focusedDay}"]`)?.focus({ preventScroll: true });
  }
  for (const button of chart.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.day) === selected));
  }
  chart.hidden = !days.length;
}

export function initStatistics({ getData, getRooms, jumpToBottleneck, jumpToRoom }) {
  const dialog = byId('statistics-dialog');
  const financeSwitch = byId('statistics-finance');
  const trafficSwitch = byId('statistics-traffic');
  const roomsSwitch = byId('statistics-rooms');
  const financeChart = byId('finance-chart');
  const trafficChart = byId('traffic-chart');
  const todayButton = byId('traffic-today');
  const bottleneck = byId('statistics-bottleneck');
  const rooms = initRoomStatistics({
    getRooms,
    jumpToRoom(row, mode, period) {
      if (dialog.open) dialog.close();
      jumpToRoom(row, mode, period);
    },
  });
  let financeDay = null;
  let trafficDay = null;
  let active = 'finance';
  let peak = null;

  function render() {
    if (active === 'rooms') {
      rooms.render();
      return;
    }
    const { day, finance, yesterdayChange, operating, traffic, today, floorName, ticksPerMinute } = getData();
    if (active === 'finance') {
      const selected = finance.find(entry => entry.day === financeDay) ?? finance.at(-1);
      const yesterday = finance.find(entry => entry.day === day - 1);
      byId('statistics-operating').textContent = `${money.format(operating)}/h`;
      byId('statistics-yesterday').textContent = yesterday || yesterdayChange !== undefined
        ? money.format(yesterday?.cashChange ?? yesterdayChange) : '–';
      byId('finance-empty').hidden = Boolean(finance.length);
      updateChart(financeChart, finance, entry => entry.cashChange, value => money.format(value), selected?.day, day);
      byId('finance-detail').hidden = !selected;
      if (selected) {
        byId('finance-day').textContent = `${dayLabel(selected.day)} · ${money.format(selected.cashChange)}`;
        byId('finance-operating').textContent = money.format(selected.operating);
        byId('finance-construction').textContent = money.format(selected.construction);
        byId('finance-one-off').textContent = money.format(selected.cashChange - selected.operating - selected.construction);
      }
    } else {
      const wait = entry => entry.boardings ? entry.waitSum / entry.boardings / ticksPerMinute : null;
      const selected = traffic.find(entry => entry.day === trafficDay) ?? today;
      const isToday = selected === today;
      todayButton.setAttribute('aria-pressed', String(isToday));
      todayButton.hidden = !traffic.length;
      byId('traffic-empty').hidden = Boolean(traffic.length);
      updateChart(trafficChart, traffic, wait, value => waitLabel(value), selected.day, day);
      byId('traffic-day').textContent = isToday ? `Heute · ${dayLabel(day)}` : dayLabel(selected.day);
      byId('statistics-wait').textContent = waitLabel(wait(selected));
      byId('statistics-give-ups').textContent = selected.giveUps;
      peak = selected.peak;
      bottleneck.hidden = !peak;
      if (peak) {
        byId('statistics-bottleneck-floor').textContent = `Engpass ansehen · ${floorName(peak.floor)}`;
        byId('statistics-bottleneck-count').textContent = `Bis zu ${peak.waiting} Wartende gleichzeitig`;
      }
      byId('statistics-no-bottleneck').hidden = Boolean(peak);
    }
  }

  function switchTo(section) {
    active = section;
    for (const button of [financeSwitch, trafficSwitch, roomsSwitch]) {
      const selected = button.id === `statistics-${active}`;
      button.setAttribute('aria-pressed', String(selected));
      byId(button.getAttribute('aria-controls')).hidden = !selected;
    }
    render();
  }

  financeSwitch.addEventListener('click', () => switchTo('finance'));
  trafficSwitch.addEventListener('click', () => switchTo('traffic'));
  roomsSwitch.addEventListener('click', () => switchTo('rooms'));
  financeChart.addEventListener('click', event => {
    const point = event.target.closest('button');
    if (!point) return;
    financeDay = Number(point.dataset.day);
    render();
  });
  trafficChart.addEventListener('click', event => {
    const point = event.target.closest('button');
    if (!point) return;
    trafficDay = Number(point.dataset.day);
    render();
  });
  todayButton.addEventListener('click', () => {
    trafficDay = null;
    render();
  });
  bottleneck.addEventListener('click', () => {
    if (!peak) return;
    if (dialog.open) dialog.close();
    jumpToBottleneck(peak.floor);
  });
  byId('statistics-open').addEventListener('click', () => {
    render();
    dialog.showModal();
  });
  byId('info-statistics').addEventListener('focus', render);
  byId('info-statistics').addEventListener('click', render);
  matchMedia('(max-width: 720px)').addEventListener('change', ({ matches }) => {
    if (matches && dialog.open) dialog.close();
  });
  return {
    isOpen: () => dialog.open,
    refresh() {
      if (dialog.open || (byId('info-sheet').open && !byId('info-statistics-panel').hidden)) render();
    },
  };
}
