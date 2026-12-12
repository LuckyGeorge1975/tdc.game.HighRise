// Einstellungen: reine Logik ohne DOM. Sie liegen unter einem eigenen Schlüssel im Browser und überstehen
// deshalb das Zurücksetzen des Spielstands.
//
// Neue Einstellungen kommen so dazu:
// 1. In `SETTINGS_SECTIONS` einen Abschnitt oder ein Feld ergänzen (Schlüssel, Typ, Grenzen, Standardwert).
// 2. Mit `getSetting(settings, 'abschnitt.schluessel')` im Spiel lesen.
// Die Einstellungsseite (`settings-ui.js`) und die Prüfung beim Laden richten sich nach dieser Liste.
export const SETTINGS_KEY = 'highrise.settings.v1';

export const SETTINGS_SECTIONS = [
  {
    id: 'debug',
    title: 'Debug',
    description: 'Hilfen zum Testen. Sie verändern die Spielwirtschaft und sind nicht für ein normales Spiel gedacht.',
    fields: [
      {
        key: 'incomeMultiplier', type: 'range', label: 'Einnahmen-Faktor',
        hint: 'Wirkt auf positive Stundenergebnisse, Stadtprämien und Wohnungsverkäufe. Mit 1,0 × gelten die Standardbeträge.',
        min: 0.5, max: 10, step: 0.5, default: 1, unit: '×',
      },
    ],
  },
];

const fieldsOf = () => SETTINGS_SECTIONS.flatMap(section => section.fields.map(field => ({ ...field, section: section.id })));

export function defaultSettings() {
  const settings = {};
  for (const section of SETTINGS_SECTIONS) {
    settings[section.id] = Object.fromEntries(section.fields.map(field => [field.key, field.default]));
  }
  return settings;
}

// Wert auf die erlaubten Grenzen und Schritte bringen. Ungültiges ergibt den Standardwert.
export function normalizeSetting(field, value) {
  if (field.type === 'range') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return field.default;
    const steps = Math.round((Math.min(field.max, Math.max(field.min, value)) - field.min) / field.step);
    return Math.round((field.min + steps * field.step) * 1e6) / 1e6;
  }
  if (field.type === 'toggle') return typeof value === 'boolean' ? value : field.default;
  return field.default;
}

export function loadSettings(raw) {
  const settings = defaultSettings();
  let saved;
  try {
    saved = JSON.parse(raw);
  } catch {
    return settings;
  }
  if (!saved || typeof saved !== 'object') return settings;
  for (const field of fieldsOf()) {
    const stored = saved[field.section]?.[field.key];
    if (stored !== undefined) settings[field.section][field.key] = normalizeSetting(field, stored);
  }
  return settings;
}

export function setSetting(settings, path, value) {
  const [section, key] = path.split('.');
  const field = fieldsOf().find(candidate => candidate.section === section && candidate.key === key);
  if (!field) throw new Error(`Unbekannte Einstellung ${path}`);
  settings[section][key] = normalizeSetting(field, value);
  return settings[section][key];
}

export function getSetting(settings, path) {
  const [section, key] = path.split('.');
  return settings?.[section]?.[key] ?? defaultSettings()[section]?.[key];
}

export const incomeMultiplier = settings => getSetting(settings, 'debug.incomeMultiplier');
export const isDefaultSettings = settings => JSON.stringify(settings) === JSON.stringify(defaultSettings());
