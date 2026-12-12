import { activateGraphics } from './graphics.js';

const gallery = document.getElementById('resident-gallery');
const control = document.getElementById('gallery-play');
activateGraphics().profiles.forEach(({ name, age, gender, origin }, index) => {
  const tile = document.createElement('li');
  const sprite = document.createElement('span');
  sprite.className = 'person-sprite';
  sprite.style.setProperty('--avatar', index);
  sprite.setAttribute('aria-hidden', 'true');
  const title = document.createElement('strong');
  title.textContent = name;
  const detail = document.createElement('span');
  detail.className = 'profile-detail';
  detail.textContent = `${age} Jahre · ${gender} · ${origin}`;
  tile.append(sprite, title, detail);
  gallery.append(tile);
});

function setPlaying(playing) {
  gallery.classList.toggle('paused', !playing);
  gallery.classList.toggle('playing', playing);
  control.textContent = playing ? 'Animation pausieren' : 'Animation starten';
}

const motion = matchMedia('(prefers-reduced-motion: reduce)');
let playing = !motion.matches;
setPlaying(playing);
control.addEventListener('click', () => setPlaying(playing = !playing));
motion.addEventListener('change', event => setPlaying(playing = !event.matches));
