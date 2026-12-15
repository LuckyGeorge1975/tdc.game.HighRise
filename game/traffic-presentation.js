import { ROOM_TYPES, SHAFT, EXPRESS_EVERY } from './simulation.js';
import { inService } from './traffic.js';

export const PRESENTATION_DELAY_MS = 180;
const MAX_LAG_MS = 1500;
const DOOR_HOLD_MS = 65;
const CAR_MS_PER_FLOOR = 210;

function personX(person, traffic, queueIndex) {
  const shaft = traffic.cols?.[person.ride?.shaft ?? 0] ?? traffic.shaft ?? SHAFT;
  const leftColumn = traffic.left ?? 0;
  if (person.state === 'waiting') {
    const distance = 0.7 + 0.25 * queueIndex;
    return shaft === leftColumn ? shaft + Math.min(1.7, distance) : Math.max(leftColumn, shaft - distance);
  }
  if (person.state === 'walking') {
    const target = person.stage === 'toShaft' ? shaft : person.leg.x;
    const left = Math.min(Math.abs(person.x - target), person.timer * traffic.config.cellsPerTick);
    return target - Math.sign(target - person.x) * left;
  }
  if (person.floor === person.roomFloor && person.x === person.homeX) {
    const { width, people } = ROOM_TYPES[person.kind];
    return person.roomStart - .5 + width * (person.slot + .5) / people;
  }
  return person.x + (((person.id * 37) % 9) - 4) * .1;
}

function readFrame(traffic, at, transfers = []) {
  const waiting = new Map(Object.values(traffic.waiting).flatMap(queue => queue.map((id, index) => [id, index])));
  const persons = [];
  for (const person of traffic.persons) {
    if (person.state === 'away' || person.state === 'riding') continue;
    persons.push({
      id: person.id, state: person.state, floor: person.floor, stress: person.stress,
      x: personX(person, traffic, waiting.get(person.id)),
      entryX: person.x,
    });
  }
  return {
    at, tick: traffic.tick, transfers, persons,
    cars: traffic.cars.map(car => ({
      floor: car.floor, express: car.express, service: inService(traffic, car), load: [...car.load],
    })),
  };
}

export class TrafficPresentation {
  #queue = [];
  #current = null;
  #latest = null;
  #positions = [];
  #holdUntil = 0;
  #snap = true;

  reset(traffic, at) {
    this.#queue = [];
    this.#current = readFrame(traffic, at);
    this.#latest = this.#current;
    this.#positions = this.#current.cars.map(car => car.floor);
    this.#holdUntil = 0;
    this.#snap = true;
  }

  record(traffic, at, force = false) {
    if (this.#latest.tick === traffic.tick) return;
    const transfers = [];
    traffic.cars.forEach((car, index) => {
      const previous = this.#latest.cars[index].load;
      if (car.load.length !== previous.length || car.load.some((id, slot) => id !== previous[slot])) {
        transfers.push(index);
      }
    });
    if (!force && !transfers.length) return;
    const snapshot = readFrame(traffic, Math.max(at, this.#latest.at), transfers);
    this.#queue.push(snapshot);
    this.#latest = snapshot;
  }

  render(now, elapsed, speed, immediate = false) {
    const due = immediate ? now : now - PRESENTATION_DELAY_MS;
    const oldest = this.#queue[0];
    if (immediate || (oldest && now - oldest.at > MAX_LAG_MS)) {
      // Bei einem Rückstau springen Figuren und Kabinen gemeinsam zum letzten fälligen Bild.
      while (this.#queue[0]?.at <= due) this.#current = this.#queue.shift();
      this.#positions = this.#current.cars.map(car => car.floor);
      this.#holdUntil = 0;
      this.#snap = true;
    }

    let approach = null;
    if (!immediate && now >= this.#holdUntil) {
      while (this.#queue[0]?.at <= due) {
        const next = this.#queue[0];
        if (next.transfers.some(index => this.#positions[index] !== next.cars[index].floor)) {
          approach = next;
          break;
        }
        this.#current = this.#queue.shift();
        if (next.transfers.length) {
          this.#holdUntil = now + DOOR_HOLD_MS;
          break;
        }
      }
    }
    const target = approach ?? this.#current;
    this.#positions.forEach((floor, index) => {
      const car = target.cars[index];
      const max = elapsed * speed * (car.express ? EXPRESS_EVERY : 1) / CAR_MS_PER_FLOOR;
      const delta = car.floor - floor;
      this.#positions[index] = Math.abs(delta) <= max ? car.floor : floor + Math.sign(delta) * max;
    });
    const output = {
      persons: this.#current.persons,
      cars: this.#current.cars,
      floors: this.#positions,
      snap: this.#snap,
    };
    this.#snap = false;
    return output;
  }
}
