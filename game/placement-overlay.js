export function initPlacementOverlay(viewport, { move, cancel, confirm }) {
  const overlay = document.getElementById('placement-overlay');
  const ghost = document.getElementById('placement-ghost');
  const accept = document.getElementById('placement-confirm');
  let candidate = null;
  let drag = null;

  function draw() {
    if (!candidate) return;
    const { cell, end, room, blocked } = candidate;
    const first = cell.getBoundingClientRect();
    const last = end.getBoundingClientRect();
    const view = viewport.getBoundingClientRect();
    overlay.hidden = last.right <= view.left || first.left >= view.right || first.bottom <= view.top || first.top >= view.bottom;
    if (overlay.hidden) return;
    const origin = overlay.getBoundingClientRect();
    ghost.hidden = !room;
    if (room) {
      ghost.style.left = `${first.left - origin.left}px`;
      ghost.style.top = `${first.top - origin.top}px`;
      ghost.style.width = `${last.right - first.left}px`;
      ghost.style.height = `${first.height}px`;
    }

    accept.hidden = blocked;
    if (blocked) return;
    const size = accept.offsetWidth;
    const gap = 5;
    const besideRight = last.right + gap + size <= view.right;
    const besideLeft = first.left - gap - size >= view.left;
    const beside = besideRight || besideLeft;
    const x = besideRight ? last.right + gap : besideLeft ? first.left - gap - size : last.right - size;
    const y = beside ? first.top + (first.height - size) / 2 :
      first.top - size - gap >= view.top ? first.top - size - gap : first.bottom + gap;
    accept.style.left = `${Math.max(view.left, Math.min(view.right - size, x)) - origin.left}px`;
    accept.style.top = `${Math.max(view.top, Math.min(view.bottom - size, y)) - origin.top}px`;
  }

  accept.addEventListener('click', confirm);
  ghost.addEventListener('touchstart', event => {
    if (event.touches.length === 1) event.preventDefault();
  }, { passive: false });
  ghost.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    const cell = candidate.cell.getBoundingClientRect();
    drag = {
      id: event.pointerId,
      x: cell.left + cell.width / 2 - event.clientX,
      y: cell.top + cell.height / 2 - event.clientY,
    };
    ghost.setPointerCapture(event.pointerId);
  });
  ghost.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    overlay.setAttribute('data-hit-test', '');
    const cell = document.elementFromPoint(event.clientX + drag.x, event.clientY + drag.y)?.closest('.cell');
    overlay.removeAttribute('data-hit-test');
    if (cell && cell !== candidate.cell) move(cell);
  });
  ghost.addEventListener('lostpointercapture', () => { drag = null; });
  viewport.addEventListener('touchstart', event => {
    if (event.touches.length > 1 && drag && ghost.hasPointerCapture(drag.id)) ghost.releasePointerCapture(drag.id);
  }, { passive: true });

  document.addEventListener('click', event => {
    if (candidate && !event.target.closest('.cell, #placement-overlay, .tower-zoom')) cancel();
  });
  new ResizeObserver(draw).observe(viewport);
  viewport.addEventListener('scroll', draw, { passive: true });
  viewport.addEventListener('towerzoom', draw);
  return {
    show(cell, end, room, blocked, focus) {
      candidate = { cell, end, room, blocked };
      if (room) {
        ghost.textContent = room.name;
        ghost.style.setProperty('--placement-art', room.art);
        ghost.toggleAttribute('data-blocked', blocked);
      }
      draw();
      if (focus && !accept.hidden) accept.focus({ preventScroll: true });
    },
    clear() {
      candidate = null;
      drag = null;
      overlay.hidden = true;
    },
  };
}
