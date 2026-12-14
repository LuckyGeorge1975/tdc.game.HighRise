import { elapsedTrafficTicks, MAX_CATCH_UP_TICKS } from './traffic.js';

export const MAX_TICKS_PER_FRAME = 24;
export const TICK_BUDGET_MS = 4;
const EPSILON = 1e-9;

export class SimulationClock {
  time = 0;
  pending = 0;
  #partial = 0;
  #segments = [];

  add(elapsed, speed, { hidden = false } = {}) {
    const start = this.time;
    if (!hidden) this.time += elapsed;
    const earned = elapsedTrafficTicks(elapsed, speed, hidden ? MAX_CATCH_UP_TICKS : Infinity);
    if (!earned) return;
    const total = this.#partial + earned;
    const ticks = Math.floor(total + EPSILON);
    const interval = 1 / elapsedTrafficTicks(1, speed);
    if (ticks) {
      this.#segments.push({
        ticks,
        interval: hidden ? 0 : interval,
        at: hidden ? start : start + (1 - this.#partial) * interval,
      });
    }
    this.#partial = Math.max(0, total - ticks);
    this.pending += ticks;
  }

  drain(step, now = () => performance.now()) {
    const deadline = now() + TICK_BUDGET_MS;
    let executed = 0;
    while (this.pending && executed < MAX_TICKS_PER_FRAME && (!executed || now() < deadline)) {
      const segment = this.#segments[0];
      const at = segment.at;
      segment.at += segment.interval;
      if (!--segment.ticks) this.#segments.shift();
      this.pending--;
      executed++;
      if (step(at) === false) break;
    }
    return executed;
  }
}
