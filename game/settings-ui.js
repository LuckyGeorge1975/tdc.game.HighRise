// Einstellungsseite: baut sich aus `SETTINGS_SECTIONS` (settings.js) auf. Neue Abschnitte und Felder brauchen
// hier keine Änderung. Zugriff auf das Spiel nur über die übergebenen Funktionen.
import { SETTINGS_SECTIONS, SETTINGS_KEY, defaultSettings, normalizeSetting, setSetting } from './settings.js';

const numberFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ohne Speicherplatz gelten die Einstellungen nur bis zum Neuladen.
  }
}

const formatValue = (field, value) => field.type === 'range' ? `${numberFormat.format(value)} ${field.unit ?? ''}`.trim() : String(value);

function fieldElement(section, field, settings, onChange) {
  const id = `setting-${section.id}-${field.key}`;
  const row = document.createElement('div');
  row.className = 'setting-row';
  const label = document.createElement('label');
  label.htmlFor = id;
  label.textContent = field.label;
  const output = document.createElement('output');
  output.htmlFor = id;
  const input = document.createElement('input');
  input.id = id;
  if (field.type === 'range') {
    Object.assign(input, { type: 'range', min: field.min, max: field.max, step: field.step });
  } else {
    input.type = 'checkbox';
  }
  const hint = document.createElement('small');
  hint.id = `${id}-hint`;
  hint.textContent = field.hint ?? '';
  input.setAttribute('aria-describedby', hint.id);
  const show = () => {
    const value = settings[section.id][field.key];
    if (field.type === 'range') input.value = String(value);
    else input.checked = value;
    output.textContent = formatValue(field, value);
  };
  input.addEventListener('input', () => {
    const raw = field.type === 'range' ? Number(input.value) : input.checked;
    setSetting(settings, `${section.id}.${field.key}`, raw);
    show();
    onChange(settings, `${section.id}.${field.key}`);
  });
  row.append(label, output, input, hint);
  return { row, show };
}

// dialog: <dialog id="settings"> mit .settings-nav und .settings-body; die openButtons öffnen ihn.
export function initSettingsUI({ dialog, openButtons, settings, onChange }) {
  const nav = dialog.querySelector('.settings-nav');
  const body = dialog.querySelector('.settings-body');
  const panels = new Map();
  const views = [];
  nav.hidden = SETTINGS_SECTIONS.length < 2;

  const select = id => {
    for (const [sectionId, panel] of panels) panel.hidden = sectionId !== id;
    for (const button of nav.children) button.setAttribute('aria-pressed', String(button.dataset.section === id));
  };

  for (const section of SETTINGS_SECTIONS) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.dataset.section = section.id;
    tab.textContent = section.title;
    tab.addEventListener('click', () => select(section.id));
    nav.append(tab);

    const panel = document.createElement('section');
    panel.id = `settings-${section.id}`;
    panel.setAttribute('aria-labelledby', `settings-${section.id}-title`);
    const title = document.createElement('h3');
    title.id = `settings-${section.id}-title`;
    title.textContent = section.title;
    const description = document.createElement('p');
    description.textContent = section.description ?? '';
    panel.append(title, description);
    for (const field of section.fields) {
      const view = fieldElement(section, field, settings, onChange);
      views.push(view);
      panel.append(view.row);
    }
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'setting-reset';
    reset.textContent = `${section.title}: Standardwerte`;
    reset.addEventListener('click', () => {
      const defaults = defaultSettings()[section.id];
      for (const field of section.fields) setSetting(settings, `${section.id}.${field.key}`, normalizeSetting(field, defaults[field.key]));
      views.forEach(view => view.show());
      onChange(settings, section.id);
    });
    panel.append(reset);
    panels.set(section.id, panel);
    body.append(panel);
  }
  select(SETTINGS_SECTIONS[0].id);
  views.forEach(view => view.show());
  for (const button of openButtons) {
    button.addEventListener('click', () => {
      views.forEach(view => view.show());
      for (const open of document.querySelectorAll('dialog[open]')) if (open !== dialog) open.close();
      dialog.showModal();
    });
  }
}
