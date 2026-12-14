const paths = {
  tower: 'M3 21h18M5 21V10h5v11m0 0V3h8v18M13 7h2m-2 4h2m-2 4h2M7 14h1m-1 3h1',
  pause: 'M9 5v14m6-14v14',
  play: 'm9 5 10 7-10 7z',
  fast: 'm4 6 8 6-8 6zm8 0 8 6-8 6z',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9.5 9a2.5 2.5 0 1 1 4 2l-1.5 1v1m0 3h.01',
  wallet: 'M20 8V5H5a2 2 0 0 0 0 4h16v11H5a2 2 0 0 1-2-2V7m18 6h-5v4h5',
  people: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-4a4 4 0 0 1 0 8',
  smile: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM8 14a5 5 0 0 0 8 0M9 9h.01m5.99 0h.01',
  layers: 'm12 3 10 5-10 5L2 8zm-10 9 10 5 10-5M2 16l10 5 10-5',
  hammer: 'm14 13-7.5 8a2 2 0 0 1-3-3L11 10m8-1 2 2-4 4-2-2v-2l-3-3h-2L7 5c4-3 7-2 10 1l2 2z',
  lift: 'M4 3h16v18H4zM12 4v16M7 13v-3m10 3v3',
  target: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Zm-5 0a5 5 0 1 1-10 0 5 5 0 0 1 10 0Zm-5 0h.01',
  activity: 'M3 12h4l3-7 4 14 3-7h4',
  office: 'M3 6h18v12H3zm9 12v3m-4 0h8M3 15h18',
  flat: 'M3 19V9l9-6 9 6v10zm6 0v-7h6v7',
  shop: 'M4 10V6l2-3h12l2 3v4M3 10h18m-16 0v11h14V10m-9 11v-6h4v6',
  cafe: 'M4 8h13v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zm13 1h2a2 2 0 0 1 0 4h-2M3 21h18M8 3v2m4-2v2',
  restaurant: 'M7 3v7M4 3v5a3 3 0 0 0 6 0V3M7 11v10m10 0V3c-2.5 1.2-3.5 4-3.5 8H17',
  hotel: 'M3 19V6m0 9h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6M7.5 12.5h.01',
  parking: 'M6 3h7a5 5 0 0 1 0 10H9v8H6zM9 6v4h4a2 2 0 0 0 0-4z',
  club: 'M9 18V5l10-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm10-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  cinema: 'M3 5h18v14H3zM3 9h18M3 15h18M7 5v4m5-4v4m5-4v4M7 15v4m5-4v4m5-4v4',
  condo: 'M3 19V9l9-6 9 6v10zm6 0v-7h6v7M12 6v.01',
  settings: 'M4 6h10m4 0h2M4 12h4m4 0h8M4 18h12m3 0h1M16 4v4M10 10v4M18 16v4',
  penthouse: 'M3 20h18M5 20V9l4 4 3-7 3 7 4-4v11M9 20v-4m6 4v-4',
  security: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6zm-3 9 2 2 4-4',
  housekeeping: 'M12 3v9m-3 0h6l3 9H6zM9 16h6',
  close: 'm6 6 12 12M18 6 6 18',
  room: 'M4 5h16v14H4zm5 14V9h6v10m-2-5h.01',
};

const masks = new Map();
export function drawIcons(overrides = {}) {
  for (const element of document.querySelectorAll('[data-icon]')) {
    const name = element.dataset.icon;
    const path = overrides[name] ?? paths[name] ?? paths.room;
    if (!masks.has(path)) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 48;
      const paint = canvas.getContext('2d');
      paint.scale(2, 2);
      paint.lineCap = 'round';
      paint.lineJoin = 'round';
      paint.lineWidth = 1.65;
      paint.stroke(new Path2D(path));
      masks.set(path, `url(${canvas.toDataURL()})`);
    }
    element.style.setProperty('--icon-mask', masks.get(path));
  }
}
