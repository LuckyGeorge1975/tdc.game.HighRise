import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { residentProfiles } from '../game/graphics/linie-farbe/resident-profiles.js';

// Usage: node scripts/pack-resident-sprites.js standing.png step-a.png step-b.png
// The three sheets contain the same 30 figures in a 6 × 5 grid.
const [standPath, stridePath, otherStridePath] = process.argv.slice(2);
if (!standPath || !stridePath || !otherStridePath) throw new Error('Drei Figurenbögen angeben: Standpose und beide Gehposen.');
const columns = 6;
const rows = 5;
const width = 96;
const height = 112;
const frames = 6;
const atlasWidth = width * frames;
const atlasHeight = height * residentProfiles.length;
const atlas = Buffer.alloc(atlasWidth * atlasHeight * 4);

const magick = (args, input) => execFileSync('magick', args, { input, maxBuffer: 32 * 1024 * 1024 });

function openSheet(path) {
  const [w, h] = magick(['identify', '-format', '%w %h', path]).toString().split(' ').map(Number);
  const rgb = magick([path, '-alpha', 'off', '-colorspace', 'sRGB', '-depth', '8', 'rgb:-']);
  const inkByLine = Array(h).fill(0);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      if (Math.min(rgb[i], rgb[i + 1], rgb[i + 2]) < 226) inkByLine[y]++;
    }
  }
  const limits = [0];
  const search = Math.round(h * .038);
  for (let n = 1; n < rows; n++) {
    const target = Math.round(n * h / rows);
    let best = target;
    for (let y = target - search; y <= target + search; y++) {
      if (inkByLine[y] < inkByLine[best] || (inkByLine[y] === inkByLine[best] &&
        Math.abs(y - target) < Math.abs(best - target))) best = y;
    }
    limits.push(best);
  }
  return { w, rgb, limits: [...limits, h] };
}

function removeIsolatedPixels(rgba, w, h) {
  const seen = new Uint8Array(w * h);
  for (let first = 0; first < seen.length; first++) {
    if (seen[first] || !rgba[first * 4 + 3]) continue;
    const component = [first];
    seen[first] = 1;
    for (let i = 0; i < component.length; i++) {
      const pixel = component[i];
      const x = pixel % w;
      const neighbors = [
        x > 0 ? pixel - 1 : -1,
        x < w - 1 ? pixel + 1 : -1,
        pixel - w,
        pixel + w,
      ];
      for (const neighbor of neighbors) {
        if (neighbor < 0 || neighbor >= seen.length || seen[neighbor] || !rgba[neighbor * 4 + 3]) continue;
        seen[neighbor] = 1;
        component.push(neighbor);
      }
    }
    if (component.length < 36) {
      for (const pixel of component) rgba[pixel * 4 + 3] = 0;
    }
  }
}

function extract({ w, rgb, limits }, index) {
  const column = index % columns;
  const row = Math.floor(index / columns);
  const left = Math.round(w * column / columns);
  const top = limits[row];
  const cw = Math.round(w * (column + 1) / columns) - left;
  const ch = limits[row + 1] - top;
  const rgba = Buffer.alloc(cw * ch * 4);
  const exterior = new Uint8Array(cw * ch);
  const queue = [];
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const n = y * cw + x;
      const source = ((top + y) * w + left + x) * 3;
      rgb.copy(rgba, n * 4, source, source + 3);
      rgba[n * 4 + 3] = 255;
      if (!x || x === cw - 1 || !y || y === ch - 1) queue.push(n);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const n = queue[i];
    if (exterior[n]) continue;
    const rgbOffset = n * 4;
    if (Math.min(rgba[rgbOffset], rgba[rgbOffset + 1], rgba[rgbOffset + 2]) < 238) continue;
    exterior[n] = 1;
    rgba[rgbOffset + 3] = 0;
    const x = n % cw;
    if (x > 0) queue.push(n - 1);
    if (x < cw - 1) queue.push(n + 1);
    if (n >= cw) queue.push(n - cw);
    if (n < cw * (ch - 1)) queue.push(n + cw);
  }
  removeIsolatedPixels(rgba, cw, ch);
  const image = magick(['-size', `${cw}x${ch}`, '-depth', '8', 'rgba:-', '-trim', '+repage', 'pam:-'], rgba);
  const header = image.subarray(0, image.indexOf('ENDHDR\n')).toString('ascii');
  return {
    image,
    width: Number(header.match(/^WIDTH (\d+)$/m)[1]),
    height: Number(header.match(/^HEIGHT (\d+)$/m)[1]),
  };
}

function fit(pose, scale) {
  return magick(['pam:-', '-filter', 'Lanczos', '-resize', `${scale * 100}%`,
    '-gravity', 'south', '-background', 'none', '-extent', `${width}x${height}`, '-depth', '8', 'rgba:-'], pose.image);
}

function place(tile, profile, frame) {
  for (let y = 0; y < height; y++) {
    const offset = ((profile * height + y) * atlasWidth + frame * width) * 4;
    tile.copy(atlas, offset, y * width * 4, (y + 1) * width * 4);
  }
}

const standing = openSheet(standPath);
const walking = openSheet(stridePath);
const otherStep = openSheet(otherStridePath);
for (const [index, profile] of residentProfiles.entries()) {
  const personHeight = profile.age < 13 ? 84 : profile.age < 18 ? 96 : 105;
  const poses = [standing, walking, otherStep].map(sheet => extract(sheet, index));
  // Schrittlänge und Kniebeugung ändern den Ausschnitt, der Maßstab bleibt je Figur gleich.
  const scale = Math.min(personHeight / poses[0].height,
    (width - 4) / Math.max(...poses.map(pose => pose.width)),
    (height - 2) / Math.max(...poses.map(pose => pose.height)));
  const [idle, stride, opposite] = poses.map(pose => fit(pose, scale));
  place(idle, index, 0);
  place(stride, index, 1);
  place(idle, index, 2);
  place(opposite, index, 3);
  place(idle, index, 4);
  place(idle, index, 5);
}
magick(['-size', `${atlasWidth}x${atlasHeight}`, '-depth', '8', 'rgba:-', '-strip',
  fileURLToPath(new URL('../game/graphics/linie-farbe/residents.png', import.meta.url))], atlas);
