const levels = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const min = levels[0];
const max = levels.at(-1);
const clamp = scale => Math.max(min, Math.min(max, scale));

function touchPair([first, second]) {
  return {
    x: (first.clientX + second.clientX) / 2,
    y: (first.clientY + second.clientY) / 2,
    distance: Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY),
  };
}

export function initTowerZoom(viewport, grid, updateTowerNav) {
  const out = document.getElementById('zoom-out');
  const reset = document.getElementById('zoom-reset');
  const zoomIn = document.getElementById('zoom-in');
  let scale = 1;
  let pinch = null;

  function center() {
    const view = viewport.getBoundingClientRect();
    return { x: view.left + viewport.clientWidth / 2, y: view.top + viewport.clientHeight / 2 };
  }

  function anchor(point) {
    const bounds = grid.getBoundingClientRect();
    return { x: (point.x - bounds.left) / scale, y: (point.y - bounds.top) / scale };
  }

  function zoom(next, point, fixedPoint = anchor(point)) {
    scale = clamp(next);
    viewport.style.setProperty('--tower-zoom', scale);
    reset.textContent = `${Math.round(scale * 100)} %`;
    reset.setAttribute('aria-label', `Turmzoom zurücksetzen · aktuell ${reset.textContent}`);
    out.disabled = scale === min;
    zoomIn.disabled = scale === max;
    updateTowerNav();
    const bounds = grid.getBoundingClientRect();
    viewport.scrollLeft += bounds.left + fixedPoint.x * scale - point.x;
    viewport.scrollTop += bounds.top + fixedPoint.y * scale - point.y;
    viewport.dispatchEvent(new Event('towerzoom'));
  }

  out.addEventListener('click', () => zoom(levels.findLast(level => level < scale), center()));
  reset.addEventListener('click', () => zoom(1, center()));
  zoomIn.addEventListener('click', () => zoom(levels.find(level => level > scale), center()));

  viewport.addEventListener('touchstart', event => {
    if (event.touches.length !== 2) return;
    const pair = touchPair(event.touches);
    pinch = { start: scale, distance: Math.max(1, pair.distance), anchor: anchor(pair) };
    event.preventDefault();
  }, { passive: false });
  viewport.addEventListener('touchmove', event => {
    if (!pinch || event.touches.length !== 2) return;
    event.preventDefault();
    const pair = touchPair(event.touches);
    zoom(pinch.start * pair.distance / pinch.distance, pair, pinch.anchor);
  }, { passive: false });
  const endPinch = event => {
    if (!pinch) return;
    if (event.cancelable) event.preventDefault();
    if (!event.touches.length) pinch = null;
  };
  viewport.addEventListener('touchend', endPinch, { passive: false });
  viewport.addEventListener('touchcancel', endPinch);
}
