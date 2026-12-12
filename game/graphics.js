import lineAndColor from './graphics/linie-farbe/pack.js';

const defaultSet = 'linie-farbe';
const sets = new Map([[defaultSet, lineAndColor]]);
const key = 'grafik';
const asset = (directory, file) => `url("${new URL(file, directory).href}")`;

export function activateGraphics() {
  const requested = new URLSearchParams(location.search).get(key);
  const active = sets.has(requested) ? requested : defaultSet;
  const pack = sets.get(active);
  const root = document.documentElement;
  root.dataset.graphics = active;

  for (const [part, fallback] of Object.entries(lineAndColor.tower)) {
    const file = pack.tower?.[part];
    root.style.setProperty(`--art-${part}`, file ? asset(pack.directory, file) : asset(lineAndColor.directory, fallback));
  }
  for (const [name, fallback] of Object.entries(lineAndColor.colors)) {
    root.style.setProperty(`--art-${name}`, pack.colors?.[name] ?? fallback);
  }
  const residents = pack.residents ?? lineAndColor.residents;
  root.style.setProperty('--resident-atlas', asset(pack.residents ? pack.directory : lineAndColor.directory, residents.image));
  root.style.setProperty('--sprite-aspect', residents.width / residents.height);
  root.style.setProperty('--sprite-rows', residents.profiles.length);

  if (sets.has(requested)) {
    for (const link of document.querySelectorAll('[data-graphics-link]')) {
      const target = new URL(link.href);
      target.searchParams.set(key, active);
      link.href = target.href;
    }
  }

  const placeholder = pack.placeholder ? asset(pack.directory, pack.placeholder) : asset(lineAndColor.directory, lineAndColor.placeholder);
  return {
    profiles: residents.profiles,
    icons: pack.icons,
    roomArt(type) {
      return Object.hasOwn(pack.rooms ?? {}, type) ? asset(pack.directory, pack.rooms[type]) : placeholder;
    },
  };
}
