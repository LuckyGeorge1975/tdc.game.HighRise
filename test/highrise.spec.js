import { test, expect } from '@playwright/test';
import { ROOM_TYPES, GOALS, advanceHour, buildRoom, dayEvent, fire, hourlyNet, newGame as emptyGame, vipVisit } from '../game/simulation.js';
import { createTraffic, tick, TICKS_PER_HOUR, TICKS_PER_MINUTE } from '../game/traffic.js';

// Eingerichteter Beispielturm (früher der Startzustand). Das echte neue Spiel startet leer, siehe letzten Test.
const newGame = () => ({
  ...emptyGame(), cash: 42000,
  floors: [[], [{ type: 'office', start: 0 }, { type: 'flat', start: 7 }], [{ type: 'office', start: 6 }]],
});
test.beforeEach(async ({ page }) => {
  await page.addInitScript(saved => { if (!localStorage.getItem('highrise.save.v1') && !sessionStorage.getItem('leerstart')) localStorage.setItem('highrise.save.v1', saved); },
    JSON.stringify({ ...newGame(), speed: 1 }));
});

async function openMobileBuild(page, tab = 'Räume') {
  await page.getByRole('button', { name: 'Bauen', exact: true }).click();
  await page.getByRole('dialog', { name: 'Bauen' }).getByRole('tab', { name: tab }).click();
}

async function openMobileInfo(page, tab = 'Übersicht') {
  await page.locator('#info-open').click();
  await page.getByRole('dialog', { name: 'Turminfo' }).getByRole('tab', { name: tab }).click();
}

const closeMobileInfo = page => page.getByRole('button', { name: 'Turminfo schließen' }).click();
const confirmPlacement = page => page.getByRole('button', { name: 'Platzierung bestätigen' });

test('Raumgrafiken und die Angaben zu Verkauf und Sicherheit sind auf dem Handy sichtbar', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    const game = {
      ...newGame(), hour: 45, speed: 0, satisfaction: 66, condoSales: 1, milestone: 3, basements: [[]],
      floors: [[], [{ type: 'office', start: 0 }, { type: 'flat', start: 7 }, { type: 'cafe', start: 10 }],
        [{ type: 'condo', start: 0, since: 27 }, { type: 'condo', start: 6, since: 8, soldAt: 38 },
          { type: 'security', start: 10 }], [], [], [], [], []],
    };
    await page.addInitScript(saved => localStorage.setItem('highrise.save.v1', saved), JSON.stringify(game));
    const artwork = ['office', 'flat', 'cafe'].map(type => page.waitForResponse(
      response => response.url().endsWith(`/room-${type}.png`) && response.ok(),
    ));
    await page.goto('./');
    await Promise.all(artwork);
    await expect(page.locator('.room.office')).toHaveCSS('background-image', /room-office\.png/);
    await expect(page.locator('.room.flat')).toHaveCSS('background-image', /room-flat\.png/);
    await expect(page.locator('.room.cafe')).toHaveCSS('background-image', /room-cafe\.png/);

    await page.getByRole('button', { name: 'Bauen', exact: true }).tap();
    const buildMenu = page.getByRole('dialog', { name: 'Bauen' });
    await expect(buildMenu.getByRole('button', { name: /^Eigentumswohnung / })).toContainText('18.500 €');
    await expect(buildMenu.getByRole('button', { name: /^Sicherheit / })).toContainText('aktuell 75 % abgedeckt');
    await page.getByRole('button', { name: 'Baumenü schließen' }).tap();

    const close = () => page.getByRole('button', { name: 'Raumdetails schließen' }).tap();
    await page.getByRole('button', { name: 'Etage 2, Feld 1, Eigentumswohnung' }).tap();
    await expect(page.locator('#room-sale')).toHaveText('18.500 €');
    await expect(page.locator('#room-sale-hint')).toContainText('noch 12 h');
    await expect(page.locator('#room-sale-hint')).toContainText('mind. 72 % Zufriedenheit');
    await close();
    const sold = page.getByRole('button', { name: 'Etage 2, Feld 7, Eigentumswohnung' });
    await sold.tap();
    await expect(page.locator('#room-sale')).toHaveText('Verkauft');
    await expect(page.locator('#room-rent')).toHaveText('12 €/h');
    await expect(page.locator('#room-sale-hint')).toContainText('Keine Gutschrift');
    await close();
    await page.getByRole('button', { name: 'Etage 2, Feld 11, Sicherheit' }).tap();
    await expect(page.locator('#room-rent')).toHaveText('8 €/h');
    await expect(page.locator('#room-service-label')).toHaveText('Einbruch- und Brandschutz');
    await expect(page.locator('#room-service')).toHaveText('75 % abgedeckt');
    await close();
    await openMobileBuild(page, 'Ausbau');
    await page.locator('#demolish').tap();
    await sold.tap();
    await expect(sold).toHaveClass(/demolish-preview/);
    await confirmPlacement(page).tap();
    await expect(page.getByRole('status')).toContainText('ohne Gutschrift abgerissen');
    await page.locator('#undo-demolition').tap();
    await sold.tap();
    await expect(page.locator('#room-sale')).toHaveText('Verkauft');
    await close();

    await openMobileInfo(page, 'Betrieb');
    const services = page.getByRole('region', { name: 'Gebäudebetrieb' });
    await expect(services.locator('#condo-count')).toHaveText('1 offen · 1 verkauft');
    await expect(services.locator('#security-coverage')).toHaveText('75 %');
    await closeMobileInfo(page);
    await openMobileBuild(page, 'Ausbau');
    await page.locator('#demolish').tap();
    await openMobileInfo(page, 'Betrieb');
    await services.getByRole('button', { name: 'Offenen Verkauf ansehen' }).tap();
    await expect(page.locator('#room-sale')).toHaveText('18.500 €');
    await close();
    await openMobileInfo(page, 'Betrieb');
    await services.getByRole('button', { name: 'Sicherheit bauen' }).tap();
    await expect(page.locator('#current-tool')).toContainText('Sicherheit');
    await page.getByRole('button', { name: 'Etage 3, Feld 1, freies Feld' }).tap();
    await confirmPlacement(page).tap();
    await openMobileInfo(page, 'Betrieb');
    await expect(services.locator('#security-coverage')).toHaveText('100 %');
    await expect(services.getByRole('button', { name: 'Sicherheit bauen' })).toBeHidden();
  } finally {
    await context.close();
  }
});

test('Das Grafikset enthält alle Raum- und Turmbilder und einen Platzhalter', async ({ page }) => {
  const floors = [[], [{ type: 'office', start: 0 }, { type: 'flat', start: 6 }, { type: 'cafe', start: 10 }],
    [{ type: 'shop', start: 0 }, { type: 'restaurant', start: 6 }, { type: 'security', start: 10 }],
    [{ type: 'hotel', start: 0 }, { type: 'condo', start: 6 }, { type: 'housekeeping', start: 10 }],
    [{ type: 'cinema', start: 6 }, { type: 'club', start: 0 }], [], [], [], [], [{ type: 'penthouse', start: 0 }]];
  const saved = { ...newGame(), floors, basements: [[{ type: 'parking', start: 6 }]], express: 1, milestone: GOALS.length, speed: 0 };
  await page.addInitScript(game => localStorage.setItem('highrise.save.v1', JSON.stringify(game)), saved);
  await page.goto('./?grafik=linie-farbe');
  await expect(page.locator('html')).toHaveAttribute('data-graphics', 'linie-farbe');
  for (const type of Object.keys(ROOM_TYPES)) {
    await expect(page.locator(`.room.${type}`)).toHaveCSS('background-image', new RegExp(`room-${type}\\.png`));
  }
  for (const [selector, image] of Object.entries({
    '.lobby': 'lobby',
    '.sky-lobby': 'sky-lobby',
    '.shaft': 'shaft',
    '.lift-car:not(.express)': 'lift',
    '.lift-car.express': 'express',
    '.roof-fixture': 'roof',
    '.skyline': 'skyline',
  })) {
    await expect(page.locator(selector).first()).toHaveCSS('background-image', new RegExp(`/${image}\\.png`));
  }
  const images = await page.evaluate(async () => {
    const { activateGraphics } = await import(new URL('./graphics.js', location.href).href);
    const placeholder = activateGraphics().roomArt('unbekannt');
    const elements = document.querySelectorAll('.room, .lobby, .sky-lobby, .shaft, .lift-car, .roof-fixture, .skyline, .person-sprite');
    const backgrounds = [placeholder, ...Array.from(elements, node => getComputedStyle(node).backgroundImage)];
    const urls = new Set(backgrounds.flatMap(value => Array.from(value.matchAll(/url\("([^"]+)"\)/g), match => match[1])));
    await Promise.all(Array.from(urls, async url => {
      const image = new Image();
      image.src = url;
      await image.decode();
    }));
    return [...urls].map(url => new URL(url).pathname.split('/').pop());
  });
  expect(images).toContain('room-placeholder.png');
  expect(images).toHaveLength(Object.keys(ROOM_TYPES).length + 9);
  await expect(page.locator('.gallery-link')).toHaveAttribute('href', /figuren\.html\?grafik=linie-farbe/);
  await page.goto('./figuren.html?grafik=linie-farbe');
  await expect(page.getByRole('link', { name: 'Zum Spiel' })).toHaveAttribute('href', /\?grafik=linie-farbe/);
  await page.goto('./?grafik=unbekannt');
  await expect(page.locator('html')).toHaveAttribute('data-graphics', 'linie-farbe');
});

test('Figurengalerie zeigt dreißig Profile und respektiert reduzierte Bewegung', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const atlas = page.waitForResponse(response => response.url().endsWith('/residents.png'));
  await page.goto('./figuren.html');
  await expect(page.getByRole('listitem')).toHaveCount(30);
  expect((await atlas).headers()['content-type']).toBe('image/png');
  const sprite = page.locator('.person-sprite').first();
  await expect(sprite).toHaveCSS('animation-name', 'none');
  await page.getByRole('button', { name: 'Animation starten' }).click();
  await expect(sprite).toHaveCSS('animation-name', 'gallery-walk');
  await page.getByRole('button', { name: 'Animation pausieren' }).click();
  await expect(sprite).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('button', { name: 'Animation pausieren' }).click();
  await expect(sprite).toHaveCSS('animation-play-state', 'paused');
});

test('Sichtbare Schritte laufen weiter, wenn der simulierte Weg schon beendet ist', async ({ page }) => {
  const game = { ...newGame(), hour: 0, speed: 0 };
  const traffic = createTraffic(game);
  Object.assign(traffic.persons[0], {
    floor: 1, x: 1, state: 'walking', stage: 'final', timer: 3, leg: { at: 0, floor: 1, x: 8 },
  });
  await page.addInitScript(saved => {
    if (!sessionStorage.getItem('eigener-stand')) { sessionStorage.setItem('eigener-stand', '1'); localStorage.setItem('highrise.save.v1', saved); }
  }, JSON.stringify({ ...game, traffic }));
  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));
  await page.goto('./');
  const resident = page.locator('.people .person-sprite').first();
  const left = () => resident.evaluate(element => parseFloat(element.style.left));
  const start = await left();
  const speed = label => page.getByRole('button', { name: label, exact: true }).evaluate(button => button.click());
  await speed('Normales Tempo');
  await page.clock.runFor(370);
  await expect(resident).toHaveAttribute('data-state', 'idle');
  const middle = await left();
  expect(middle - start).toBeGreaterThan(8);
  expect(middle - start).toBeLessThan(20);
  await speed('Pause');
  await page.clock.runFor(250);
  expect(await left()).toBe(middle);
  await speed('Normales Tempo');
  await page.clock.runFor(900);
  expect(await left() - start).toBeGreaterThan(50);
  await expect(resident).toHaveCSS('--frame', '0');
});

test('Ein langsames Bild verschiebt offene Ticks, ohne Spielzeit zu verlieren', async ({ page }) => {
  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));
  await page.goto('./');
  const clock = page.locator('#clock');
  await page.clock.runFor(64);
  await page.clock.fastForward(4800);
  await expect(clock).toHaveText('08:00');
  await page.clock.runFor(550);
  await expect(clock).toHaveText('09:00');
});

test('Build unter dem Pages-Pfad, Bauwerkzeuge und gespeicherter Spielstand', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: /Café/ })).toBeHidden();

  await page.getByRole('button', { name: /Etage 2, Feld 5/ }).click();
  await expect(page.getByRole('status')).toContainText('Aufzugsschacht');
  await expect(page.locator('#population')).toHaveText('21 Pers.');
  await page.getByRole('button', { name: /Etage 2, Feld 1, freies Feld/ }).click();
  await expect(page.locator('#population')).toHaveText('29 Pers.');
  await page.locator('#floor-build').click();
  await expect(page.locator('#floor-count')).toHaveText('4');
  await page.locator('#lift-build').click();
  await expect(page.locator('#capacity')).toHaveText('2 × 8 Plätze');
  await expect(page.locator('.lift-car')).toHaveCount(2);
  await page.getByText('Warteschlangen je Etage', { exact: true }).click();
  await page.getByLabel('Etage anzeigen').selectOption({ label: 'Etage 3' });
  await expect(page.locator('#floor-waiting')).toHaveText('0 Pers.');
  await expect(page.locator('#floor-wait-max')).toHaveText('–');
  await page.reload();
  await expect(page.locator('#population')).toHaveText('29 Pers.');
  await expect(page.locator('#floor-count')).toHaveText('4');
  await expect(page.locator('#capacity')).toHaveText('2 × 8 Plätze');
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: /Abriss/ }).click();
  await page.getByRole('button', { name: /Etage 2, Feld 2, Büro/ }).click();
  await expect(page.locator('#population')).toHaveText('21 Pers.');
  await expect(page.locator('#demolish')).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await page.getByRole('button', { name: 'Abriss rückgängig', exact: true }).click();
  await expect(page.locator('#population')).toHaveText('29 Pers.');
  await expect(page.getByRole('button', { name: /Etage 2, Feld 1, Büro/ })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Abriss rückgängig', exact: true })).toBeHidden();
  await page.reload();
  await expect(page.locator('#population')).toHaveText('29 Pers.');
  await page.getByRole('button', { name: 'Spielhilfe', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('Bauen per Touch im schmalen Fenster', () => {
  test.use({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });

  test('Preise bleiben sichtbar und erneute Auswahl des Büros baut weiter', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Pause', exact: true }).tap();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    expect(await page.locator('.operations').evaluate(panel => panel.scrollWidth)).toBeLessThanOrEqual(296);
    await openMobileInfo(page);
    await expect(page.locator('#goal-title')).toBeInViewport();
    await closeMobileInfo(page);
    await expect(page.locator('.cell.build-start').first()).toBeInViewport({ ratio: 0.5 });
    const build = page.getByRole('button', { name: 'Bauen', exact: true });
    await expect(build).toBeInViewport();
    await build.tap();
    const sheet = page.getByRole('dialog', { name: 'Bauen' });
    await expect(sheet).toBeVisible();
    for (const price of await page.locator('.construction .tool:visible b').all()) {
      const bounds = await price.boundingBox();
      const card = await price.locator('..').boundingBox();
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(card.x + card.width);
    }
    const rooms = page.getByRole('group', { name: 'Räume' });
    await expect(rooms).toHaveAccessibleDescription(/Basismiete pro Spielstunde/);
    for (const { name, people, income, upkeep, soldIncome, available } of Object.values(ROOM_TYPES)) {
      const card = rooms.getByRole('button', { name: new RegExp(`^${name} `) });
      if (available > 1) {
        await expect(card).toBeHidden();
        continue;
      }
      const stats = card.locator('.room-stats');
      const hourly = soldIncome ? `${soldIncome} €/h nach Verkauf` : `${upkeep ? `−${upkeep}` : income} €/h`;
      await expect(stats).toHaveText(`${people} Pers. · ${hourly}`);
      expect(await stats.evaluate(row => row.scrollWidth <= row.clientWidth)).toBe(true);
    }

    await page.locator('#build-list button').first().tap();
    await expect(sheet).toBeHidden();
    await expect(page.locator('#current-tool')).toContainText('Büro');
    await page.getByRole('button', { name: /Etage 2, Feld 5/ }).tap();
    const feedback = page.getByRole('status');
    await expect(feedback).toContainText('Aufzugsschacht');
    await expect(feedback).toBeInViewport();
    await page.getByRole('button', { name: /Etage 2, Feld 1, freies Feld/ }).tap();
    await confirmPlacement(page).tap();
    await expect(feedback).toContainText('Büro in Etage 2 eröffnet');
    await expect(page.locator('#population')).toHaveText('29 Pers.');
    await expect(page.getByRole('button', { name: 'Abwählen', exact: true })).toBeHidden();
  });

  test('Dach, Erdgeschoss und Sky-Lobby sind im hohen Turm ohne Scrollsuche erreichbar', async ({ page }) => {
    const game = { ...newGame(), speed: 0, express: 1 };
    while (game.floors.length < 14) game.floors.push([]);
    await page.addInitScript(saved => {
      localStorage.setItem('highrise.save.v1', saved);
    }, JSON.stringify(game));
    await page.goto('./');
    const navigation = page.getByRole('group', { name: 'Turm-Navigation' });
    const viewport = page.getByRole('region', { name: 'Baufläche' });
    const scrollTop = () => viewport.evaluate(el => el.scrollTop);
    await navigation.scrollIntoViewIfNeeded();
    const start = await scrollTop();
    expect(start).toBeGreaterThan(500);

    await navigation.getByRole('button', { name: /Dach/ }).tap();
    expect(await scrollTop()).toBe(0);
    const roof = page.getByRole('button', { name: '+ Stockwerk · 6.000 €', exact: true });
    await expect(roof).toBeInViewport();

    const floor = navigation.getByRole('combobox', { name: 'Etage im Turm wählen' });
    await floor.selectOption({ label: 'Etage 8 · Sky-Lobby' });
    const target = page.locator('#tower-level-8');
    const view = await viewport.boundingBox();
    const row = await target.boundingBox();
    expect(Math.abs(row.y + row.height / 2 - view.y - view.height / 2)).toBeLessThan(1);
    await expect(target.locator('.cell[tabindex="0"]')).toHaveAttribute('aria-label', /Etage 8/);

    await navigation.getByRole('button', { name: /Erdgeschoss/ }).tap();
    expect(await scrollTop()).toBe(start);
    await expect(page.locator('#current-tool')).toContainText('Büro');
    await expect(page.locator('#floor-count')).toHaveText('14');
  });
});

test('Schmales Fenster und Bau mit der Tastatur', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'HighRise', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: /Etage 2, Feld 1, freies Feld/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: /Etage 2, Feld 2, freies Feld/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(confirmPlacement(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Büro in Etage 2 eröffnet');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status')).toHaveText('Bauwerkzeug abgewählt.');
});

test('Raumdetails sind per Touch erreichbar und erhalten das gewählte Bauwerkzeug', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });
  try {
    const game = { ...newGame(), speed: 0 };
    buildRoom(game, 'shop', 2, 0);
    game.strikes['2:0'] = 2;
    await page.addInitScript(saved => localStorage.setItem('highrise.save.v1', saved), JSON.stringify(game));
    await page.goto('./');
    const room = page.getByRole('button', { name: 'Etage 2, Feld 2, Laden' });
    await room.tap();
    const details = page.getByRole('dialog', { name: 'Laden · Etage 2' });
    await expect(details).toBeVisible();
    await expect(details.locator('#room-people')).toHaveText('3 Pers.');
    await expect(details.locator('#room-rent')).toHaveText('26 €/h');
    await expect(details.locator('#room-forecast')).toHaveText('26 €/h');
    await expect(details.locator('#room-warning')).toContainText('2 von 3 Verwarnungen');
    await expect(details.locator('#room-visits')).toHaveText('Heute – · Gestern –');
    await details.getByRole('button', { name: 'Raumdetails schließen' }).tap();
    await expect(room).toBeFocused();
    await expect(page.locator('#current-tool')).toContainText('Büro');
  } finally { await page.close(); }
});

test('Freigeschaltetes Restaurant zeigt Name und Preis bei 375 Pixeln ohne Überlappung', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(game => localStorage.setItem('highrise.save.v1', JSON.stringify(game)),
    { ...newGame(), speed: 0, milestone: 2 });
  await page.goto('./');
  await openMobileBuild(page);
  const card = page.getByRole('button', { name: /^Restaurant / });
  await expect(card).toBeEnabled();
  await expect(card.locator('b')).toHaveText('9.000 €');
  expect(await card.evaluate(node => {
    const textBounds = selector => {
      const range = document.createRange();
      range.selectNodeContents(node.querySelector(selector));
      return range.getBoundingClientRect();
    };
    const name = textBounds('strong');
    const price = textBounds('b');
    return name.right <= price.left || name.bottom <= price.top;
  })).toBe(true);
});

test('Der mobile Einstieg führt vom Dachbau bis zur ersten Stadtprämie', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.install();
  await page.goto('./');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.locator('#viewport')).toBeInViewport({ ratio: 0.7 });
  await expect(page.locator('#goal-next')).toContainText('2 Stockwerke');
  await expect(page.locator('#hourly-net')).toContainText('/h netto');
  for (const floor of [3, 4]) {
    await page.getByRole('button', { name: '+ Stockwerk · 6.000 €', exact: true }).click();
    const start = page.getByRole('button', { name: `Etage ${floor}, Feld 1, freies Feld`, exact: true });
    await expect(start).toHaveClass(/build-start/);
    await start.click();
    await confirmPlacement(page).click();
  }
  await expect(page.locator('#goal-next')).toHaveText('Setze das Spiel fort, um die Prämie zu erhalten.');
  await page.getByRole('button', { name: 'Normales Tempo', exact: true }).click();
  await page.clock.runFor(4600);
  await expect(page.locator('#goal-title')).toHaveText('Ein neues Stadtviertel');
  const goal = page.getByRole('dialog', { name: 'Stadtziel erreicht' });
  await expect(goal.getByRole('listitem').filter({ hasText: 'Café' }).first()).toBeVisible();
  await expect(goal.getByText('Messe in der Stadt')).toBeVisible();
  await goal.getByRole('button', { name: 'Weiterspielen' }).click();
  await page.getByRole('button', { name: 'Bauen', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Café / })).toBeEnabled();
});

test('Der Verkehr setzt eine laufende Aufzugfahrt nach dem Neuladen fort', async ({ page }) => {
  const game = { ...newGame(), speed: 0 };
  const traffic = createTraffic(game, { seed: 9, minute: game.hour * 60 });
  const limit = traffic.tick + TICKS_PER_HOUR;
  while (!traffic.cars[0].load.length && traffic.tick < limit) tick(traffic);
  const riders = traffic.cars[0].load.length;
  expect(riders).toBeGreaterThan(0);

  await page.addInitScript(saved => {
    if (!sessionStorage.getItem('eigener-stand')) { sessionStorage.setItem('eigener-stand', '1'); localStorage.setItem('highrise.save.v1', saved); }
  }, JSON.stringify({ ...game, traffic }));
  await page.clock.install();
  await page.goto('./');
  await expect(page.locator('#riders')).toHaveText(`${riders} / 8`);
  await page.reload();
  await expect(page.locator('#riders')).toHaveText(`${riders} / 8`);
  const savedTick = () => page.evaluate(() => JSON.parse(localStorage.getItem('highrise.save.v1')).traffic.tick);
  expect(await savedTick()).toBe(traffic.tick);

  await page.getByRole('button', { name: 'Normales Tempo', exact: true }).click();
  await page.clock.runFor(450);
  expect(await savedTick()).toBe(traffic.tick);
  await page.reload();
  expect(await savedTick()).toBeGreaterThan(traffic.tick);
});

test('Eine Kabine bleibt im normalen Tempo sichtbar zwischen den Etagen und hält bei Pause an', async ({ page }) => {
  const game = { ...newGame(), hour: 0, speed: 0 };
  const traffic = createTraffic(game, { seed: 9 });
  Object.assign(traffic.cars[0], { floor: 0, dir: 1, phase: 'moving', timer: 1 });
  await page.addInitScript(saved => {
    localStorage.setItem('highrise.save.v1', saved);
  }, JSON.stringify({ ...game, traffic }));
  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));
  await page.goto('./');

  const car = page.locator('.lift-car').first();
  const y = () => car.evaluate(el => parseFloat(el.style.getPropertyValue('--car-y')));
  const lower = await y();
  await page.getByRole('button', { name: 'Normales Tempo', exact: true }).evaluate(button => button.click());
  await page.clock.runFor(244);
  const between = await y();
  expect(between - lower).toBeGreaterThan(8);
  expect(between - lower).toBeLessThan(35);
  await page.getByRole('button', { name: 'Pause', exact: true }).evaluate(button => button.click());
  await page.clock.runFor(200);
  expect(await y()).toBe(between);
  await page.getByRole('button', { name: 'Normales Tempo', exact: true }).evaluate(button => button.click());
  await page.clock.runFor(180);
  expect(await y() - lower).toBeGreaterThan(55);
});

test('In der Turmansicht steigt ein Fahrgast erst bei sichtbarem Halt ein', async ({ page }) => {
  const game = { ...newGame(), hour: 0, speed: 0 };
  const traffic = createTraffic(game);
  const person = traffic.persons[0];
  Object.assign(person, { state: 'waiting', floor: 1, x: 5, leg: { at: 0, floor: 2, x: 8 } });
  traffic.waiting[1] = [person.id];
  Object.assign(traffic.cars[0], { floor: 0, dir: 1, phase: 'moving', timer: 1 });
  await page.addInitScript(saved => {
    localStorage.setItem('highrise.save.v1', saved);
  }, JSON.stringify({ ...game, traffic }));
  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));
  await page.goto('./');
  const passenger = page.locator(`[data-person="${person.id}"]`);
  const car = page.locator('.lift-car').first();
  const y = () => car.evaluate(el => parseFloat(el.style.getPropertyValue('--car-y')));
  const halt = await passenger.evaluate(el => parseFloat(el.style.bottom));
  await page.getByRole('button', { name: 'Normales Tempo', exact: true }).evaluate(button => button.click());
  await page.clock.runFor(270);
  await expect(passenger).toBeVisible();
  expect(await y()).toBeLessThan(halt);
  for (let frame = 0; frame < 20 && await passenger.count(); frame++) await page.clock.runFor(16);
  await expect(passenger).toHaveCount(0);
  await expect(car).toHaveText('1');
  expect(await y()).toBe(halt);
});

test('Aktive Wartung zeigt nach dem Laden die verbleibenden Kabinen und die genaue Uhrzeit', async ({ page }) => {
  const game = { ...newGame(), lift: 2, hour: 13, speed: 0 };
  const traffic = createTraffic(game, { minute: 13 * 60 + 46, cars: game.lift });
  traffic.cars[1].service = { from: traffic.tick - TICKS_PER_HOUR, until: traffic.tick + TICKS_PER_MINUTE };
  await page.addInitScript(saved => {
    if (!sessionStorage.getItem('eigener-stand')) { sessionStorage.setItem('eigener-stand', '1'); localStorage.setItem('highrise.save.v1', saved); }
  }, JSON.stringify({ ...game, traffic }));
  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));
  await page.goto('./');
  await page.reload();
  await expect(page.locator('#lift-service')).toHaveText('Kabine 2 bis 13:47 in Wartung');
  await expect(page.locator('#capacity')).toHaveText('1 von 2 in Betrieb');
  await page.getByRole('button', { name: 'Normales Tempo', exact: true }).evaluate(button => button.click());
  await page.clock.runFor(250);
  await expect(page.locator('#lift-service')).toBeHidden();
  await expect(page.locator('#capacity')).toHaveText('2 × 8 Plätze');
  await expect(page.locator('#message')).toHaveText('Kabine 2 ist wieder in Betrieb.');
});

test('Der Tab holt die Zeit einmalig nach und respektiert die Spielpause', async ({ page }) => {
  const game = { ...newGame(), hour: 21, speed: 3 };
  await page.addInitScript(saved => {
    if (!sessionStorage.getItem('eigener-stand')) { sessionStorage.setItem('eigener-stand', '1'); localStorage.setItem('highrise.save.v1', saved); }
  }, JSON.stringify(game));
  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 60000));
  await page.goto('./');

  const savedGame = () => page.evaluate(() => JSON.parse(localStorage.getItem('highrise.save.v1')));
  const switchTab = hidden => page.evaluate(hidden => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event(hidden ? 'pagehide' : 'pageshow'));
  }, hidden);
  const initial = await savedGame();

  await switchTab(true);
  await page.clock.runFor(1400);
  expect((await savedGame()).traffic.tick).toBe(initial.traffic.tick);
  await switchTab(false);
  expect((await savedGame()).traffic.tick).toBe(initial.traffic.tick);
  await page.clock.runFor(300);
  const afterShortBreak = await savedGame();
  expect(afterShortBreak.traffic.tick - initial.traffic.tick).toBe(TICKS_PER_HOUR);
  await expect(page.locator('#clock')).toHaveText('22:00');

  await switchTab(true);
  const beforeLongBreak = await savedGame();
  await page.clock.fastForward(60000);
  await switchTab(false);
  await page.clock.runFor(900);
  const afterLongBreak = await savedGame();
  const advanced = afterLongBreak.traffic.tick - beforeLongBreak.traffic.tick;
  expect(advanced).toBeGreaterThanOrEqual(3 * TICKS_PER_HOUR);
  expect(advanced).toBeLessThan(3 * TICKS_PER_HOUR + 24);
  expect(afterLongBreak.cash).toBeGreaterThan(beforeLongBreak.cash);
  await expect(page.locator('#day')).toHaveText('Tag 2');
  await expect(page.locator('#clock')).toHaveText('01:00');

  await page.getByRole('button', { name: 'Pause', exact: true }).evaluate(button => button.click());
  await switchTab(true);
  const paused = await savedGame();
  await page.clock.fastForward(60000);
  await switchTab(false);
  expect((await savedGame()).traffic.tick).toBe(paused.traffic.tick);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('Tagesereignis, Treppenwege, Kino und Endziel sind im Spiel erkennbar', async ({ page }) => {
  const game = { ...newGame(), milestone: GOALS.length, speed: 0 };
  expect(buildRoom(game, 'cinema', 2, 0)).toBe('');
  expect(buildRoom(game, 'hotel', 2, 9)).toBe('');
  const day = Array.from({ length: 60 }, (_, day) => day).find(day => dayEvent(game, day));
  game.hour = day * 24 + 22;
  const traffic = createTraffic(game, { minute: game.hour * 60 });
  traffic.day.stairs = 4;
  await page.addInitScript(saved => {
    localStorage.setItem('highrise.save.v1', saved);
  }, JSON.stringify({ ...game, traffic }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await expect(page.locator('#goal-title')).toHaveText('Der Gipfel ist erreicht');
  await expect(page.locator('#day-event-title')).toHaveText(dayEvent(game).title);
  await expect(page.locator('#day-event-effect')).toHaveText(dayEvent(game).text);
  await expect(page.locator('#stairs')).toHaveText('4');
  await page.getByRole('button', { name: 'Etage 2, Feld 1, Kino', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Kino · Etage 2' })).toBeVisible();
  await expect(page.locator('#room-cinema')).toHaveText(/Morgen · (13:00|18:30)/);
  await page.getByRole('button', { name: 'Raumdetails schließen' }).click();
  await page.getByRole('button', { name: 'Etage 2, Feld 10, Hotel', exact: true }).click();
  await expect(page.locator('#room-service')).toHaveText('0 % abgedeckt');
  await expect(page.locator('#room-rent-source')).toContainText('Hotelbetreuung');
});

test('Der Schnellaufzug lässt sich aus dem Ausbau-Tab zweimal bauen', async ({ page }) => {
  const game = { ...newGame(), speed: 0, cash: 100000 };
  while (game.floors.length < 9) game.floors.push([]);
  await page.addInitScript(saved => localStorage.setItem('highrise.save.v1', saved), JSON.stringify(game));
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto('./');
  await openMobileBuild(page, 'Ausbau');
  const actions = page.locator('#tower-actions');
  const buttons = await actions.getByRole('button').all();
  expect(buttons).toHaveLength(7);
  const positions = await Promise.all(buttons.map(item => item.boundingBox()));
  expect(new Set(positions.map(item => item.y)).size).toBe(buttons.length);

  const button = actions.locator('#express-build');
  await expect(button.locator('#express-price')).toHaveText('15.000 €');
  await button.click();
  await openMobileBuild(page, 'Ausbau');
  await expect(button.locator('#express-label')).toContainText('1 von 2');
  await expect(button.locator('#express-price')).toHaveText('24.000 €');
  await button.click();
  await openMobileBuild(page, 'Ausbau');
  await expect(button).toBeDisabled();
  await expect(button.locator('#express-price')).toHaveText('Voll');
  await page.getByRole('button', { name: 'Baumenü schließen' }).click();
  await expect(page.locator('.lift-car.express')).toHaveCount(2);
  await openMobileInfo(page, 'Betrieb');
  await expect(page.locator('#capacity')).toContainText('2 × Express');
});

test('Einstellungen: Der Debug-Einnahmen-Faktor wirkt sofort, bleibt nach dem Neuladen und lässt sich zurücksetzen', async ({ page }) => {
  const game = { ...newGame(), speed: 0 };
  await page.addInitScript(saved => { if (!sessionStorage.getItem('eigener-stand')) { sessionStorage.setItem('eigener-stand', '1'); localStorage.setItem('highrise.save.v1', saved); } }, JSON.stringify(game));
  await page.goto('./');
  const net = async () => Number((await page.locator('#hourly-net').textContent()).match(/[+-]?\d+/)[0]);
  const base = await net();
  expect(base).toBeGreaterThan(0);
  const debug = page.locator('#debug-indicator');
  await expect(debug).toBeHidden();

  await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Einstellungen' });
  await expect(dialog.getByRole('heading', { name: 'Debug' })).toBeVisible();
  const slider = dialog.getByLabel('Einnahmen-Faktor');
  await expect(slider).toHaveAttribute('min', '0.5');
  await expect(slider).toHaveAttribute('max', '10');
  await expect(dialog.locator('output')).toHaveText('1,0 ×');
  await slider.fill('3');
  await expect(dialog.locator('output')).toHaveText('3,0 ×');
  await page.keyboard.press('Escape');
  await expect(debug).toHaveText('Debug ×3');
  await expect(debug).toBeVisible();
  await expect(page.locator('#goal-reward')).toContainText('24.000 €');
  expect(await net()).toBeGreaterThanOrEqual(base * 3 - 2);

  await page.reload();
  await debug.click();
  await expect(dialog.getByLabel('Einnahmen-Faktor')).toHaveValue('3');
  await dialog.getByRole('button', { name: 'Debug: Standardwerte' }).click();
  await expect(dialog.locator('output')).toHaveText('1,0 ×');
  await page.keyboard.press('Escape');
  await expect(debug).toBeHidden();
  await expect(page.locator('#goal-reward')).toContainText('8.000 €');
  expect(await net()).toBe(base);
});

test('Einstellungen sind auf schmalen Bildschirmen über Turminfo und über die Spielhilfe erreichbar', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('./');
  await expect(page.locator('#settings-open')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  const dialog = page.getByRole('dialog', { name: 'Einstellungen' });
  await openMobileInfo(page);
  await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
  await expect(dialog.getByLabel('Einnahmen-Faktor')).toBeVisible();
  await dialog.getByRole('button', { name: 'Einstellungen schließen' }).click();
  await page.getByRole('button', { name: 'Spielhilfe', exact: true }).click();
  await page.locator('#help').getByRole('button', { name: 'Einstellungen', exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(page.locator('#help')).not.toHaveAttribute('open', '');
  await expect(dialog.getByLabel('Einnahmen-Faktor')).toBeVisible();
});

test.describe('Android-Ansicht für Grundriss und Heatmaps', () => {
  test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });

  test('Erweitern, Schacht versetzen und im Untergeschoss bauen', async ({ page }) => {
    const saved = { ...newGame(), cash: 100000, speed: 0 };
    await page.addInitScript(game => {
      if (!sessionStorage.getItem('eigener-stand')) { sessionStorage.setItem('eigener-stand', '1'); localStorage.setItem('highrise.save.v1', JSON.stringify(game)); }
    }, saved);
    await page.goto('./');
    const checkRoofAlignment = async () => {
      const fixture = await page.locator('.roof-fixture').boundingBox();
      const shaft = await page.locator('.floor .shaft').first().boundingBox();
      const build = await page.locator('.roof-build').boundingBox();
      expect(fixture.x + fixture.width / 2).toBeCloseTo(shaft.x + shaft.width / 2, 1);
      expect(build.y + build.height).toBeLessThan(fixture.y);
    };
    await checkRoofAlignment();
    await openMobileBuild(page, 'Grundriss');
    await page.locator('#extend-west').tap();
    await page.locator('#extend-east').tap();
    await page.locator('#dig-basement').tap();
    await expect(page.locator('#layout-summary')).toHaveText('14 Felder breit · 1 Untergeschoss');
    const street = await page.locator('.street').boundingBox();
    const firstBasement = await page.locator('#tower-level--1').boundingBox();
    const scene = await page.locator('.scene').boundingBox();
    expect(street.y).toBeCloseTo(firstBasement.y);
    expect(street.width).toBeCloseTo(scene.width);
    await checkRoofAlignment();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(412);
    await openMobileBuild(page, 'Grundriss');
    await page.locator('#move-shaft').tap();
    await page.getByRole('button', { name: 'Untergeschoss 1, Feld 1, freies Feld' }).tap();
    await confirmPlacement(page).tap();
    await expect(page.getByRole('button', { name: 'Untergeschoss 1, Feld 1, Aufzug' })).toBeVisible();
    await checkRoofAlignment();
    await openMobileBuild(page);
    await page.getByRole('button', { name: /^Laden / }).tap();
    await page.getByRole('button', { name: 'Untergeschoss 1, Feld 2, freies Feld' }).tap();
    await confirmPlacement(page).tap();
    await expect(page.getByRole('button', { name: 'Untergeschoss 1, Feld 2, Laden' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Untergeschoss 1, Feld 1, Aufzug' })).toBeVisible();
    await checkRoofAlignment();
    await page.getByLabel('Etage im Turm wählen').selectOption({ label: 'Untergeschoss 1' });
    await expect(page.getByRole('button', { name: 'Untergeschoss 1, Feld 2, Laden' })).toBeInViewport();
  });

  test('Sterne und der tatsächlich wirksame Bonus sind am Smartphone erreichbar', async ({ page }) => {
    const saved = { ...newGame(), speed: 0 };
    saved.floors[1].push({ type: 'office', start: 9 });
    saved.floors[1][1].start = 6;
    saved.floors[2].push({ type: 'office', start: 0 });
    await page.addInitScript(game => localStorage.setItem('highrise.save.v1', JSON.stringify(game)), saved);
    await page.goto('./');
    await openMobileInfo(page);
    const rating = page.getByRole('button', { name: /1 von 5 Sternen/ });
    await expect(rating).toBeVisible();
    const expected = new Intl.NumberFormat('de-DE').format(Math.round(hourlyNet(saved) * 1.04));
    await expect(page.locator('#hourly-net')).toHaveText(`+${expected} €/h netto`);
    await rating.tap();
    const details = page.getByRole('dialog', { name: 'Sterne-Wertung' });
    await expect(details).toBeVisible();
    await expect(details.locator('#star-bonus')).toContainText('+4 %');
    await expect(details.locator('#star-next')).toContainText('6 Stockwerken · 90 Personen · 60 %');
    await details.getByRole('button', { name: 'Sterne-Wertung schließen' }).tap();
    await expect(page.locator('#floor-count')).toHaveText('3');
  });

  test('Penthouse zeigt Bauhöhe, Luxusmiete und Anwesenheit', async ({ page }) => {
    const saved = { ...newGame(), cash: 100000, speed: 0, satisfaction: 70, milestone: 4 };
    await page.addInitScript(game => {
      if (!sessionStorage.getItem('eigener-stand')) { sessionStorage.setItem('eigener-stand', '1'); localStorage.setItem('highrise.save.v1', JSON.stringify(game)); }
    }, saved);
    await page.goto('./');
    const card = page.getByRole('button', { name: /^Penthouse / });
    await page.getByRole('button', { name: 'Bauen', exact: true }).tap();
    await expect(card).toBeDisabled();
    await expect(card).toContainText('ab Etage 10');
    await expect(card).toContainText('derzeit 60 €/h');

    while (saved.floors.length <= 10) saved.floors.push([]);
    saved.shafts = [{ column: 8, from: 8, to: 10 }];                       // Etage 10 liegt über der Reichweite des Hauptschachts
    await page.evaluate(game => localStorage.setItem('highrise.save.v1', JSON.stringify(game)), saved);
    await page.reload();
    await page.getByRole('button', { name: 'Bauen', exact: true }).tap();
    await expect(card).toBeEnabled();
    await card.tap();
    await page.getByLabel('Etage im Turm wählen').selectOption({ label: 'Etage 10' });
    const target = page.getByRole('button', { name: 'Etage 10, Feld 1, freies Feld' });
    await expect(target).toHaveClass(/build-start/);
    await target.tap();
    await confirmPlacement(page).tap();
    await page.getByRole('button', { name: 'Etage 10, Feld 1, Penthouse' }).tap();
    await expect(page.locator('#room-rent')).toHaveText('150 €/h');
    await expect(page.locator('#room-forecast')).toHaveText('60 €/h');
    await expect(page.locator('#room-rent-source')).toContainText('Volle Miete ab 85 %');
    await page.getByRole('button', { name: 'Raumdetails schließen' }).tap();
    const mode = page.getByLabel('Ansicht', { exact: true });
    const value = page.locator('.room.penthouse .heatmap-value');
    await mode.selectOption('income');
    await expect(value).toHaveText('+54');
    await mode.selectOption('presence');
    await expect(value).toHaveText('3/3');
  });

  test('Ertrag, Besuche und Anwesenheit bleiben per Touch lesbar und öffnen Raumdetails', async ({ page }) => {
    const saved = {
      ...newGame(), milestone: 4, hour: 51, speed: 0, west: 1,
      basements: [[{ type: 'cafe', start: -1 }, { type: 'shop', start: 6 }, { type: 'restaurant', start: 9 }]],
      floors: [[], [{ type: 'office', start: 0 }, { type: 'flat', start: 7 }],
        [{ type: 'security', start: 0 }, { type: 'office', start: 6 }]],
    };
    const traffic = createTraffic(saved, { minute: saved.hour * 60 });
    traffic.lastDay = { ...traffic.day, visits: { '-1:-0.5': 18 } };
    Object.assign(traffic.visitStarted, { '-1:-0.5': 0, '-1:6.5': 0 });
    traffic.visitAvg['-1:-0.5'] = 18;
    await page.addInitScript(game => localStorage.setItem('highrise.save.v1', JSON.stringify(game)), { ...saved, traffic });
    await page.goto('./');
    const mode = page.getByLabel('Ansicht', { exact: true });
    const room = type => page.locator(`#tower-level--1 .room.${type}`);
    const value = type => room(type).locator('.heatmap-value');
    const close = () => page.getByRole('button', { name: 'Raumdetails schließen' }).tap();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(412);

    await openMobileBuild(page, 'Ausbau');
    await page.locator('#demolish').tap();
    await mode.selectOption({ label: 'Besuche' });
    await expect(page.getByLabel('Zeitraum', { exact: true })).toHaveValue('yesterday');
    await expect(value('cafe')).toHaveText('18');
    await expect(room('cafe')).toHaveAttribute('data-heat', 'high');
    await expect(value('shop')).toHaveText('0');
    await expect(room('shop')).toHaveAttribute('data-heat', 'zero');
    await expect(room('restaurant')).toHaveAttribute('data-heat', 'missing');
    await page.getByRole('button', { name: 'Untergeschoss 1, Feld 1, Café' }).tap();
    await expect(page.locator('#room-heatmap-value')).toHaveText('18 Besuche');
    await expect(page.locator('#room-heatmap-label')).toContainText('Richtwert 16/Tag');
    await close();
    await expect(room('cafe')).toBeVisible();
    await page.getByLabel('Zeitraum', { exact: true }).selectOption({ label: 'Heute' });
    await expect(value('cafe')).toHaveText('0');

    await mode.selectOption({ label: 'Ertrag' });
    await expect(page.locator('.room.security')).toHaveAttribute('data-heat', 'loss');
    await expect(page.locator('.room.security .heatmap-value')).toHaveText('-8');
    await expect(value('cafe')).toHaveText(/^\+?\d/);
    await page.getByRole('button', { name: 'Untergeschoss 1, Feld 1, Café' }).tap();
    await expect(page.locator('#room-heatmap-value')).toContainText('€/h');
    await close();
    await mode.selectOption({ label: 'Anwesenheit' });
    await expect(page.locator('#tower-level-1 .room.flat .heatmap-value')).toHaveText(/\d+\/5/);
    await mode.selectOption({ label: 'Normal' });
    await expect(value('cafe')).toBeHidden();
    await openMobileBuild(page, 'Ausbau');
    await expect(page.locator('#tower-actions')).toBeVisible();
  });
});

test('VIP-Ergebnis auf dem Smartphone bleibt nach dem Neuladen bis Mitternacht sichtbar', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });
  try {
    const saved = {
      ...newGame(), cash: 1000000, milestone: GOALS.length, speed: 0, satisfaction: 90,
      floors: [[], ...Array.from({ length: 10 }, () => [0, 6, 9].map(start => ({ type: 'office', start })))],
    };
    saved.floors[1][0].type = 'hotel';
    saved.floors[10][0].type = 'penthouse';
    const day = Array.from({ length: 200 }, (_, day) => day).find(day => vipVisit(saved, day) && dayEvent(saved, day));
    saved.hour = day * 24 - 1;
    const press = { ...structuredClone(saved), satisfaction: 66 };
    advanceHour(saved, { waiting: 0, meanPeak: 0, reliability: 1 }, { incomeMultiplier: 2 });
    advanceHour(press, { waiting: 0, meanPeak: 0, reliability: 1 });
    await page.addInitScript(game => {
      if (!sessionStorage.getItem('eigener-stand')) { sessionStorage.setItem('eigener-stand', '1'); localStorage.setItem('highrise.save.v1', JSON.stringify(game)); }
    }, saved);
    const banner = page.getByRole('complementary', { name: 'VIP-Besuch' });
    await page.goto('./');
    await expect(page.locator('#info-marker')).toBeVisible();
    await openMobileInfo(page);
    await expect(banner).toContainText('+3.400 € einmalige Prämie');
    await expect(page.locator('#day-event')).toBeVisible();
    await page.reload();
    await openMobileInfo(page);
    await expect(banner).toContainText('+3.400 € einmalige Prämie');
    await page.locator('#stars').tap();
    const stars = page.getByRole('dialog', { name: 'Sterne-Wertung' });
    await expect(stars.locator('#vip-requirements')).toContainText('Ab 2 Sternen');
    await expect(stars.locator('#vip-eligibility')).toContainText('1.700 € Prämie möglich');
    await stars.getByRole('button', { name: 'Sterne-Wertung schließen' }).tap();

    const load = async game => {
      await page.evaluate(game => localStorage.setItem('highrise.save.v1', JSON.stringify(game)), game);
      await page.reload();
      await openMobileInfo(page);
    };
    await load(press);
    await expect(banner).toContainText('Schlechte Presse · −3 Prozentpunkte');
    await page.locator('#stars').tap();
    await expect(stars.locator('#vip-eligibility')).toContainText('kostet schlechte Presse 3 Prozentpunkte');
    await stars.getByRole('button', { name: 'Sterne-Wertung schließen' }).tap();
    await load({ ...press, hour: press.hour + 24 });
    await expect(banner).toBeHidden();
  } finally {
    await page.close();
  }
});

test('Ein neues Spiel startet mit Erdgeschoss und Lobby ohne Räume', async ({ page }) => {
  await page.addInitScript(() => { sessionStorage.setItem('leerstart', '1'); localStorage.removeItem('highrise.save.v1'); });
  await page.goto('./');
  await expect(page.locator('.room')).toHaveCount(0);
  await expect(page.locator('.lobby').first()).toBeVisible();
});

test('Mobiler Leerstart hält Turm und Aktionen ohne Seitenscrollen erreichbar', async ({ browser, baseURL }) => {
  const page = await browser.newPage({
    baseURL, viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true,
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto('./');
    await page.getByRole('button', { name: 'Pause', exact: true }).tap();
    const viewport = page.getByRole('region', { name: 'Baufläche' });
    const checkWorkspace = async () => {
      const area = await viewport.boundingBox();
      expect(area.height).toBeGreaterThan(500);
      expect(await page.evaluate(() => ({
        height: document.documentElement.scrollHeight, width: document.documentElement.scrollWidth, top: window.scrollY,
      }))).toEqual({ height: 915, width: 412, top: 0 });
    };
    await checkWorkspace();
    const street = page.locator('.street');
    await expect(street).toBeInViewport();
    const groundFloor = await page.locator('#tower-level-0').boundingBox();
    expect((await street.boundingBox()).y).toBeCloseTo(groundFloor.y + groundFloor.height);
    await expect(page.getByRole('button', { name: 'Bauen', exact: true })).toBeInViewport();
    await page.getByRole('button', { name: 'Bauen', exact: true }).tap();
    const sheet = page.getByRole('dialog', { name: 'Bauen' });
    const expansion = sheet.getByRole('tab', { name: 'Ausbau' });
    await expect(expansion).toHaveAttribute('aria-selected', 'true');
    await expect(sheet.locator('#floor-build')).toBeInViewport();
    await sheet.locator('#floor-build').tap();
    await expect(sheet).toBeHidden();

    await openMobileBuild(page);
    await expect(sheet.getByRole('button', { name: /^Büro / })).toBeInViewport();
    await expect(sheet.getByRole('button', { name: /^Hotel / })).toBeHidden();
    await sheet.getByRole('button', { name: /^Büro / }).tap();
    const first = page.getByRole('button', { name: 'Etage 1, Feld 1, freies Feld' });
    const cash = page.locator('#cash');
    const balance = await cash.textContent();
    const beforePlacement = await viewport.boundingBox();
    await first.tap();
    await expect(first).toHaveClass(/preview/);
    await expect(page.locator('#placement-ghost')).toHaveText('Büro');
    await expect(confirmPlacement(page)).toBeInViewport();
    expect(await viewport.boundingBox()).toEqual(beforePlacement);
    await expect(cash).toHaveText(balance);
    await page.getByRole('heading', { name: 'Turmansicht' }).tap();
    await expect(first).not.toHaveClass(/preview/);
    await expect(confirmPlacement(page)).toBeHidden();
    expect(await viewport.boundingBox()).toEqual(beforePlacement);
    await expect(cash).toHaveText(balance);

    const otherSide = page.getByRole('button', { name: 'Etage 1, Feld 8, freies Feld' });
    await first.tap();
    await otherSide.tap();
    await expect(first).not.toHaveClass(/preview/);
    await expect(otherSide).toHaveClass(/preview/);
    const session = await page.context().newCDPSession(page);
    await first.tap();
    const third = page.getByRole('button', { name: 'Etage 1, Feld 3, freies Feld' });
    const start = await first.boundingBox();
    const end = await third.boundingBox();
    const drag = (type, target) => session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: target ? [{ x: target.x + target.width / 2, y: target.y + target.height / 2 }] : [],
    });
    await drag('touchStart', start);
    await drag('touchMove', await page.locator('#tower-level-1 .cell[data-column="5"]').boundingBox());
    await expect(confirmPlacement(page)).toBeHidden();
    await expect(cash).toHaveText(balance);
    await drag('touchMove', end);
    await drag('touchEnd');
    await expect(page.locator('#message')).toHaveText('Etage 1 · Feld 3');
    await expect(first).not.toHaveClass(/preview/);
    await expect(third).toHaveClass(/preview/);
    await expect(confirmPlacement(page)).toBeInViewport();
    expect(await viewport.boundingBox()).toEqual(beforePlacement);

    const zoomIn = page.getByRole('button', { name: 'Turm vergrößern' });
    const zoomLevel = page.getByRole('button', { name: /Turmzoom zurücksetzen/ });
    const width = (await first.boundingBox()).width;
    await zoomIn.tap();
    await expect(zoomLevel).toHaveText('125 %');
    expect((await first.boundingBox()).width).toBeGreaterThan(width * 1.2);
    await expect(third).toHaveClass(/preview/);

    const bounds = await viewport.boundingBox();
    const midX = Math.floor(bounds.x + bounds.width / 2);
    const midY = Math.floor(bounds.y + bounds.height / 2);
    const touch = (type, offset = 0) => session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [
        { x: midX - offset, y: midY, id: 1 }, { x: midX + offset, y: midY, id: 2 },
      ],
    });
    await touch('touchStart', 40);
    await touch('touchMove', 56);
    await touch('touchEnd');
    await expect(zoomLevel).toHaveText('175 %');
    await expect(third).toHaveClass(/preview/);
    await expect(cash).toHaveText(balance);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(915);
    await page.screenshot({ path: 'test-results/mobile-zoom.png', scale: 'css' });
    await zoomLevel.tap();
    await expect(zoomLevel).toHaveText('100 %');
    await confirmPlacement(page).tap();
    await expect(cash).not.toHaveText(balance);
    await expect(confirmPlacement(page)).toBeHidden();
    expect(await viewport.boundingBox()).toEqual(beforePlacement);
    await page.getByRole('button', { name: 'Etage 1, Feld 3, Büro' }).tap();
    await expect(page.getByRole('dialog', { name: 'Büro · Etage 1' })).toBeVisible();
    await page.getByRole('button', { name: 'Raumdetails schließen' }).tap();

    await openMobileInfo(page);
    const info = page.getByRole('dialog', { name: 'Turminfo' });
    await info.getByRole('tab', { name: 'Übersicht' }).press('ArrowRight');
    await expect(info.getByRole('tab', { name: 'Betrieb' })).toBeFocused();
    await expect(info.getByRole('heading', { name: 'Aufzugsverkehr' })).toBeVisible();
    await info.getByRole('tab', { name: 'Chronik' }).tap();
    await expect(info.getByRole('heading', { name: 'Chronik' })).toBeVisible();
    await closeMobileInfo(page);
    await checkWorkspace();

    await page.getByLabel('Ansicht', { exact: true }).selectOption('income');
    await expect(page.getByRole('list', { name: 'Legende' })).toBeHidden();
    await page.getByText('Legende', { exact: true }).tap();
    await expect(page.getByRole('list', { name: 'Legende' })).toBeVisible();
    expect(errors).toEqual([]);

    await page.setViewportSize({ width: 1100, height: 900 });
    await expect(page.locator('#construction')).toBeVisible();
    await expect(page.locator('#goal-title')).toBeVisible();
    await expect(page.locator('#tower-actions')).toBeHidden();
    await page.getByLabel('Ansicht', { exact: true }).selectOption('normal');
    await expect(page.locator('#tower-actions')).toBeVisible();
    await expect(page.locator('.operations')).toBeVisible();
  } finally { await page.close(); }
});

test('Desktop-Zoom behält den Turmausschnitt und funktioniert in der Heatmap', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const saved = { ...newGame(), speed: 0 };
  while (saved.floors.length < 14) saved.floors.push([]);
  await page.addInitScript(game => localStorage.setItem('highrise.save.v1', JSON.stringify(game)), saved);
  await page.goto('./');
  await page.getByLabel('Ansicht', { exact: true }).selectOption('paths');
  await page.getByLabel('Etage im Turm wählen').selectOption('7');
  const floor = page.locator('#tower-level-7');
  const viewport = page.locator('#viewport');
  const start = await floor.boundingBox();
  await page.getByRole('button', { name: 'Turm vergrößern' }).click();
  const enlarged = await floor.boundingBox();
  expect(enlarged.height).toBeCloseTo(start.height * 1.25, 0);
  const view = await viewport.boundingBox();
  expect(Math.abs(enlarged.y + enlarged.height / 2 - (view.y + view.height / 2))).toBeLessThan(3);
  const zoomOut = page.getByRole('button', { name: 'Turm verkleinern' });
  for (const step of ['100 %', '75 %', '50 %']) {
    await zoomOut.click();
    await expect(page.getByRole('button', { name: /Turmzoom zurücksetzen/ })).toHaveText(step);
  }
  const zoomLevel = page.getByRole('button', { name: /Turmzoom zurücksetzen/ });
  await expect(zoomLevel).toHaveText('50 %');
  await expect(zoomOut).toBeDisabled();
  await zoomLevel.click();
  await expect(zoomLevel).toHaveText('100 %');
});

test('Brand, Dispo und Nachtclub sind im mobilen Arbeitsbereich sichtbar', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });
  try {
    const saved = { ...newGame(), speed: 0, cash: -2000, milestone: 4, basements: [[{ type: 'club', start: 0 }]] };
    saved.floors.push([]);
    saved.floors[2].push({ type: 'club', start: 0 });
    const day = Array.from({ length: 200 }, (_, day) => day).find(day => fire(saved, day));
    saved.hour = day * 24 - 1;
    advanceHour(saved, { waiting: 0, meanPeak: 0, reliability: 1 });
    await page.addInitScript(game => {
      if (!localStorage.getItem('highrise.save.v1')) localStorage.setItem('highrise.save.v1', JSON.stringify(game));
    }, saved);
    await page.goto('./');
    await expect(page.locator('#info-marker')).toBeVisible();
    await expect(page.locator('#cash')).toHaveClass('overdrawn');
    await openMobileInfo(page);
    await expect(page.locator('#overdraft-info')).toContainText('3 % pro Spieltag');
    await expect(page.locator('#fire-result')).toContainText('Schaden');
    await closeMobileInfo(page);
    await page.reload();
    await openMobileInfo(page);
    await expect(page.locator('#fire-result')).toContainText('Schaden');
    await page.getByRole('tab', { name: 'Betrieb' }).tap();
    await expect(page.locator('#security-summary')).toContainText('Einbruch- und Brandschutz');
    await closeMobileInfo(page);

    await page.getByLabel('Etage im Turm wählen').selectOption({ label: 'Untergeschoss 1' });
    await expect(page.locator('#tower-level--1 .room.club')).toHaveCSS('background-image', /room-club\.png/);
    await page.getByRole('button', { name: 'Untergeschoss 1, Feld 1, Nachtclub' }).tap();
    await expect(page.locator('#room-club-hours')).toHaveText('20:30–22:00');
    await expect(page.locator('#room-visits')).toBeVisible();
    await expect(page.locator('#room-club-noise')).toContainText('−15 %');
    await page.getByRole('button', { name: 'Raumdetails schließen' }).tap();
    await page.getByLabel('Ansicht', { exact: true }).selectOption('income');
    await page.getByLabel('Etage im Turm wählen').selectOption({ label: 'Etage 1' });
    await page.getByRole('button', { name: 'Etage 1, Feld 8, Wohnung' }).tap();
    await expect(page.locator('#room-rent-source')).toContainText('Nachtclub-Lärm · −15 %');
    await expect(page.locator('#room-heatmap-label')).toContainText('Nachtclub-Lärm −15 %');
  } finally { await page.close(); }
});

test('Mobile Statistik zeigt sieben Spieltage und springt zur Engpass-Etage', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  try {
    const game = {
      ...emptyGame(), hour: 10 * 24 + 8, speed: 0, floors: Array.from({ length: 16 }, () => []),
    };
    game.dayStartCash = game.cash;
    game.financeStats = {
      current: { day: 10, operating: 24, construction: 0 },
      history: Array.from({ length: 7 }, (_, index) => ({
        day: index + 3, operating: 800, construction: -6000, cashChange: index === 0 ? 0 : -5100,
      })),
    };
    const traffic = createTraffic(game, { minute: game.hour * 60 });
    traffic.statistics.history = Array.from({ length: 7 }, (_, index) => ({
      day: index + 3, boardings: index === 0 ? 0 : 20, waitSum: index === 0 ? 0 : 240, giveUps: index,
      peak: index === 0 ? null : { floor: 12, waiting: index + 1 },
    }));
    await page.addInitScript(saved => {
      if (!localStorage.getItem('highrise.save.v1')) localStorage.setItem('highrise.save.v1', saved);
    }, JSON.stringify({ ...game, traffic }));

    const open = async () => {
      await page.goto('./');
      await page.getByRole('button', { name: 'Info', exact: true }).tap();
      await page.getByRole('tab', { name: 'Statistik' }).tap();
    };
    const checkFits = async () => {
      const area = await page.locator('#info-sheet .workspace-sheet-content').evaluate(node => ({
        vertical: node.scrollHeight - node.clientHeight, horizontal: node.scrollWidth - node.clientWidth,
        pageHeight: document.documentElement.scrollHeight,
      }));
      expect(area).toEqual({ vertical: 0, horizontal: 0, pageHeight: 915 });
    };

    await open();
    const finance = page.getByRole('group', { name: 'Kassenänderung je Spieltag' });
    await expect(finance.getByRole('button')).toHaveCount(7);
    await expect(page.locator('#finance-day')).toContainText('Tag 10');
    await expect(page.locator('#finance-construction')).toHaveText(/-6\.000\s*€/);
    await expect(page.locator('#finance-one-off')).toHaveText(/\+100\s*€/);
    await finance.getByRole('button', { name: /Tag 4, 0/ }).tap();
    await expect(page.locator('#finance-day')).toHaveText(/Tag 4 · 0\s*€/);
    await checkFits();

    // Die Tageswerte müssen nach dem Speichern und Neuladen verfügbar sein.
    await page.getByRole('button', { name: 'Turminfo schließen' }).tap();
    await open();
    await expect(finance.getByRole('button')).toHaveCount(7);
    await page.getByRole('button', { name: 'Verkehr', exact: true }).tap();
    await expect(page.locator('#statistics-wait')).toHaveText('–');
    await expect(page.locator('#statistics-give-ups')).toHaveText('0');
    await expect(page.locator('#statistics-bottleneck')).toBeHidden();
    const chart = page.getByRole('group', { name: 'Mittlere Wartezeit je Spieltag' });
    await expect(chart.getByRole('button')).toHaveCount(7);
    await chart.getByRole('button', { name: /Tag 10, 2 min/ }).tap();
    await expect(page.locator('#statistics-wait')).toHaveText('2 min');
    await expect(page.locator('#statistics-give-ups')).toHaveText('6');
    await checkFits();
    await expect(page.locator('#tower-level-12')).not.toBeInViewport();
    await page.getByRole('button', { name: /Engpass ansehen · Etage 12.*7 Wartende/ }).tap();
    await expect(page.getByRole('dialog', { name: 'Turminfo' })).toBeHidden();
    await expect(page.locator('#tower-level-12')).toBeInViewport();
    await expect(page.locator('#tower-level-12')).toHaveClass(/statistic-target/);
    await expect(page.getByRole('region', { name: 'Baufläche' })).toBeFocused();
  } finally {
    await page.close();
  }
});

test('Ein eingefügter Spielstand ersetzt den Turm, Unsinn wird abgelehnt', async ({ page }) => {
  await page.goto('./');
  const imported = { ...newGame(), cash: 77777, speed: 0, milestone: 1, pendingGoal: 1, floors: [[], [{ type: 'office', start: 0 }]] };
  const answers = ['das ist kein json', JSON.stringify(imported)];
  page.on('dialog', dialog => dialog.accept(answers.shift()));
  await page.locator('#help-open').click();
  await page.locator('#save-import').click();
  await expect(page.locator('#message')).toContainText('kein gültiger Spielstand');
  await page.locator('#help-open').click();
  await page.locator('#save-import').click();
  await expect(page.locator('#message')).toContainText('Spielstand geladen');
  const goal = page.getByRole('dialog', { name: 'Stadtziel erreicht' });
  await expect(goal.getByText('Ein belebtes Haus', { exact: true })).toBeVisible();
  await goal.getByRole('button', { name: 'Weiterspielen' }).click();
  await expect(page.locator('.room')).toHaveCount(1);
  await expect(page.locator('#cash')).toContainText('77.777');
});

test('Mobiles Stadtziel zeigt neue Räume und Risiken und wartet auf Bestätigung', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  try {
    const saved = {
      ...emptyGame(), milestone: 2, speed: 0, satisfaction: 88,
      floors: [[], ...Array.from({ length: 13 }, () => [{ type: 'office', start: 0 }, { type: 'office', start: 6 }])],
    };
    await page.addInitScript(game => {
      if (!localStorage.getItem('highrise.save.v1')) localStorage.setItem('highrise.save.v1', JSON.stringify(game));
    }, saved);
    await page.clock.install();
    await page.goto('./');
    await openMobileBuild(page);
    const security = page.locator('#build-list .tool').filter({ hasText: 'Sicherheit' });
    await expect(security).toBeHidden();
    await page.getByRole('button', { name: 'Baumenü schließen' }).tap();

    await page.getByRole('button', { name: 'Normales Tempo', exact: true }).tap();
    await page.clock.runFor(4500);
    const goal = page.getByRole('dialog', { name: 'Stadtziel erreicht' });
    await expect(goal).toBeVisible();
    await expect(goal.getByText('Über den Dächern', { exact: true })).toBeVisible();
    await expect(goal.locator('#goal-rooms li')).toHaveText(['Hotel', 'Sicherheit', 'Hausmeister', 'Nachtclub']);
    await expect(goal.locator('#goal-events strong')).toHaveText(['Einbrüche', 'Feuer im Turm', 'VIP-Besuch']);
    const resume = goal.getByRole('button', { name: 'Weiterspielen' });
    await expect(resume).toBeInViewport();
    await expect(resume).toBeFocused();
    expect(await goal.evaluate(dialog => dialog.scrollHeight <= dialog.clientHeight)).toBe(true);
    const stoppedAt = await page.locator('#clock').textContent();
    await page.clock.runFor(5000);
    await expect(page.locator('#clock')).toHaveText(stoppedAt);

    await page.reload();
    await expect(goal).toBeVisible();
    await resume.tap();
    await expect(goal).toBeHidden();
    await openMobileBuild(page);
    await expect(security).toBeVisible();
    await expect(page.locator('#build-list .tool').filter({ hasText: 'Penthouse' })).toBeHidden();
    await page.getByRole('button', { name: 'Baumenü schließen' }).tap();
    await page.clock.runFor(4600);
    await expect(page.locator('#clock')).not.toHaveText(stoppedAt);
    await page.reload();
    await expect(goal).toBeHidden();
  } finally { await page.close(); }
});

test('Mobile Raumstatistik vergleicht Baufelder und Besuche und öffnet die passende Heatmap', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  try {
    const saved = {
      ...emptyGame(), milestone: 4, hour: 51, speed: 0, satisfaction: 80, dayEvents: false, west: 4, east: 4, boulevard: 1,
      floors: [[], ...Array.from({ length: 14 }, () => [{ type: 'office', start: 0 }])],
      basements: [[{ type: 'shop', start: -4 }, { type: 'restaurant', start: 6 }]],
    };
    saved.floors[13].push({ type: 'cafe', start: 14 });
    const traffic = createTraffic(saved, { minute: saved.hour * 60 });
    traffic.lastDay = { ...traffic.day, visits: { '13:14.5': 18 } };
    traffic.day.visits = { '13:14.5': 9 };
    Object.assign(traffic.visitStarted, { '13:14.5': 0, '-1:-3.5': 0 });
    traffic.visitAvg['13:14.5'] = 18;
    await page.addInitScript(game => localStorage.setItem('highrise.save.v1', JSON.stringify(game)), { ...saved, traffic });
    await page.goto('./');

    const info = page.getByRole('dialog', { name: 'Turminfo' });
    const list = info.getByRole('list', { name: 'Räume im Vergleich' });
    const row = name => list.getByRole('button', { name });
    const cafe = page.locator('#tower-level-13 .room.cafe');
    const heatmap = page.getByLabel('Ansicht', { exact: true });
    const openRooms = async () => {
      await page.locator('#info-open').tap();
      await info.getByRole('tab', { name: 'Statistik' }).tap();
      await info.getByRole('button', { name: 'Räume', exact: true }).tap();
    };
    const checkFits = async () => {
      expect(await info.locator('.workspace-sheet-content').evaluate(node => ({
        height: node.scrollHeight - node.clientHeight, width: node.scrollWidth - node.clientWidth,
        pageHeight: document.documentElement.scrollHeight,
      }))).toEqual({ height: 0, width: 0, pageHeight: 915 });
    };

    await openRooms();
    await expect(list.getByRole('button')).toHaveCount(5);
    await expect(row(/^Café /)).toContainText('+22,7 €/h');
    await expect(row(/^Büro /).first()).toContainText('+11,4 €/h');
    await checkFits();
    await info.getByRole('button', { name: 'Weiter', exact: true }).tap();
    await expect(info.locator('#room-statistic-page')).toContainText('2 /');
    await info.getByRole('button', { name: 'Zurück', exact: true }).tap();
    await expect(cafe).not.toBeInViewport();
    await row(/^Café /).tap();
    await expect(info).toBeHidden();
    await expect(heatmap).toHaveValue('income-per-cell');
    await expect(cafe.locator('.heatmap-value')).toHaveText('+22,7');
    await expect(cafe).toHaveClass(/statistic-target/);
    await expect(cafe).toBeInViewport({ ratio: .95 });
    await expect(page.getByRole('button', { name: 'Etage 13, Feld 19, Café' })).toBeFocused();

    await openRooms();
    await info.getByLabel('Kennzahl', { exact: true }).selectOption('visits');
    await expect(list.getByRole('button')).toHaveCount(3);
    await expect(list.getByRole('button').first()).toContainText('Café');
    await expect(row(/^Café /)).toContainText('18 / 16');
    await expect(row(/^Café /)).toContainText(/113\s*%/);
    await expect(row(/^Laden /)).toContainText('0 / 12');
    await expect(row(/^Restaurant /)).toContainText('Keine Messung · Richtwert 24');
    await checkFits();
    await info.getByLabel('Besuchszeitraum').selectOption('today');
    await expect(row(/^Café /)).toContainText('9 / 16');
    await row(/^Café /).tap();
    await expect(info).toBeHidden();
    await expect(heatmap).toHaveValue('visits');
    await expect(page.getByLabel('Zeitraum', { exact: true })).toHaveValue('today');
    await expect(cafe.locator('.heatmap-value')).toHaveText('9');
    await expect(cafe).toBeInViewport({ ratio: .95 });
  } finally { await page.close(); }
});

test('Mobiles Baumenü filtert Räume, merkt Reiter und räumt altes Feedback auf', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  try {
    const saved = { ...emptyGame(), milestone: 4, speed: 0, floors: [[], [], [], [], [], [], []] };
    await page.addInitScript(game => {
      if (!localStorage.getItem('highrise.save.v1')) localStorage.setItem('highrise.save.v1', JSON.stringify(game));
    }, saved);
    await page.goto('./');
    const sheet = page.getByRole('dialog', { name: 'Bauen' });
    const tab = name => sheet.getByRole('tab', { name, exact: true });
    const open = () => page.getByRole('button', { name: 'Bauen', exact: true }).tap();
    const close = () => sheet.getByRole('button', { name: 'Baumenü schließen' }).tap();
    const category = sheet.getByRole('combobox', { name: 'Raumtyp' });
    const cards = sheet.getByRole('group', { name: 'Räume' }).getByRole('button');
    const checkFits = async () => {
      expect(await sheet.locator('.workspace-sheet-content').evaluate(area => ({
        scroll: area.scrollHeight - area.clientHeight, page: document.documentElement.scrollHeight,
      }))).toEqual({ scroll: 0, page: 915 });
    };

    await open();
    await expect(sheet.getByRole('tab')).toHaveText(['Räume', 'Ausbau', 'Grundriss', 'Betrieb']);
    await expect(cards).toHaveCount(13);
    for (const [filter, count] of [['Wohnen', 3], ['Gewerbe', 7], ['Service', 3]]) {
      await category.selectOption({ label: filter });
      await expect(cards).toHaveCount(count);
      await checkFits();
    }
    await tab('Betrieb').tap();
    await expect(sheet.getByRole('tabpanel', { name: 'Betrieb' }).getByRole('button')).toHaveCount(4);
    await expect(sheet.locator('#express-build')).toBeHidden();
    await checkFits();
    await sheet.locator('#ad-build').tap();
    await expect(sheet.locator('#build-feedback')).toContainText('lohnt keine Werbung');
    await tab('Grundriss').tap();
    await expect(sheet.locator('#build-feedback')).toBeHidden();
    await expect(page.locator('#message')).not.toContainText('lohnt keine Werbung');
    await checkFits();
    await close();
    await open();
    await expect(tab('Grundriss')).toHaveAttribute('aria-selected', 'true');
    await page.reload();
    await open();
    await expect(tab('Grundriss')).toHaveAttribute('aria-selected', 'true');
    await tab('Grundriss').press('ArrowRight');
    await expect(tab('Betrieb')).toBeFocused();
    await expect(sheet.locator('#build-feedback')).toBeHidden();

    await tab('Räume').tap();
    await category.selectOption({ label: 'Wohnen' });
    await sheet.getByRole('button', { name: /^Wohnung / }).tap();
    await expect(sheet).toBeHidden();
    await page.getByRole('button', { name: 'Etage 1, Feld 1, freies Feld', exact: true }).tap();
    await confirmPlacement(page).tap();
    await expect(page.getByRole('button', { name: 'Etage 1, Feld 1, Wohnung', exact: true })).toBeVisible();
  } finally { await page.close(); }
});

test('Aussparungen lassen sich setzen, werden als Fassadenloch gezeichnet und in der Wege-Ansicht ausgewertet', async ({ page }) => {
  const game = { ...newGame(), speed: 0, cash: 50000, floors: [[], [{ type: 'office', start: 0 }], []] };
  await page.addInitScript(saved => { if (!sessionStorage.getItem('eigener-stand')) { sessionStorage.setItem('eigener-stand', '1'); localStorage.setItem('highrise.save.v1', saved); } }, JSON.stringify(game));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./');
  await page.getByText('Grundriss erweitern').click();
  await page.locator('#toggle-void').click();
  const cell = page.locator('#tower-level-2 .cell').last();
  await cell.click();
  await expect(page.locator('.cell.void')).toHaveCount(1);
  await expect(page.locator('#message')).toContainText('Aussparung geschaffen');
  await page.locator('#heatmap-mode').selectOption('paths');
  await expect(page.locator('.room[data-heat]')).toHaveCount(1);
  await expect(page.locator('#heatmap-legend')).toContainText('bis 3 Felder');
});

test('Ein Zwischenaufzug wird in zwei Klicks gebaut, hat ein Aufzugshäuschen und eine eigene Kabine', async ({ page }) => {
  const floors = [[]];
  for (let floor = 1; floor <= 8; floor++) floors.push(floor === 4 ? [{ type: 'office', start: 0 }] : []);
  const game = { ...newGame(), speed: 0, cash: 90000, floors };
  await page.addInitScript(saved => { if (!sessionStorage.getItem('eigener-stand')) { sessionStorage.setItem('eigener-stand', '1'); localStorage.setItem('highrise.save.v1', saved); } }, JSON.stringify(game));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./');
  await page.getByText('Grundriss erweitern').click();
  await page.locator('#build-extra-shaft').click();
  await page.locator('#tower-level-2 .cell[data-column="8"]').click();
  await expect(page.locator('#message')).toContainText('markiertes oberes Ende');
  await page.locator('#tower-level-5 .cell[data-column="8"]').click();
  await expect(page.locator('#message')).toContainText('Zwischenaufzug von');
  await expect(page.locator('.shaft.extra')).toHaveCount(4);
  await expect(page.locator('.shaft-cap')).toHaveCount(1);
  await expect(page.locator('#tower-level-6 .shaft-cap')).toHaveCount(1);
  await expect(page.locator('.lift-car.shuttle')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/extra-shaft.png' });
});

test('Mobiler Zwischenaufzug zeigt Reichweite und behält die Startetage nach einer falschen Auswahl', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  try {
    const saved = { ...emptyGame(), cash: 100000, speed: 0, floors: Array.from({ length: 15 }, () => []), basements: [[]] };
    await page.addInitScript(game => {
      if (!localStorage.getItem('highrise.save.v1')) localStorage.setItem('highrise.save.v1', JSON.stringify(game));
    }, saved);
    await page.goto('./');
    const navigation = page.getByLabel('Etage im Turm wählen');
    const cell = (floor, column) => page.locator(`#tower-level-${floor} .cell[data-column="${column}"]`);
    await navigation.selectOption('13');
    await expect(cell(13, 5)).toHaveAccessibleName(/Hauptschacht außerhalb der regulären Reichweite/);
    await cell(13, 0).tap();
    await expect(page.locator('#message')).toContainText('Baue einen Zwischenaufzug');

    const sheet = page.getByRole('dialog', { name: 'Bauen' });
    await openMobileBuild(page, 'Grundriss');
    await expect(sheet.locator('#shaft-range')).toHaveText('Hauptschacht derzeit bis Etage 8 · max. 10 Halte');
    await expect(sheet.locator('#build-extra-shaft')).toContainText('11.000 €');
    await sheet.locator('#build-extra-shaft').tap();
    await navigation.selectOption('4');
    await expect(cell(4, 9)).toHaveClass(/build-start/);
    await cell(4, 9).tap();
    await expect(cell(4, 9)).toHaveClass(/shaft-start/);
    await expect(cell(5, 9)).not.toHaveClass(/build-start/);
    await navigation.selectOption('14');
    await expect(cell(14, 9)).not.toHaveClass(/build-start/);
    await cell(14, 9).tap();
    await expect(page.locator('#message')).toContainText('höchstens 10 Etagen');
    await expect(cell(4, 9)).toHaveClass(/shaft-start/);
    await expect(cell(13, 9)).not.toHaveClass(/blocked/);

    await navigation.selectOption('13');
    await expect(cell(13, 9)).toHaveClass(/build-start/);
    await cell(13, 9).tap();
    await expect(page.locator('.shaft.extra')).toHaveCount(0);
    await confirmPlacement(page).tap();
    await expect(page.locator('.shaft.extra')).toHaveCount(10);
    await expect(page.locator('#tower-level-14 .shaft-cap')).toHaveCount(1);
    await expect(page.locator('.lift-car.shuttle')).toHaveCount(1);
    await openMobileBuild(page);
    await sheet.getByRole('button', { name: /^Büro / }).tap();
    await navigation.selectOption('13');
    await expect(cell(13, 0)).toHaveClass(/build-start/);
    await cell(13, 0).tap();
    await confirmPlacement(page).tap();
    await expect(cell(13, 0)).toHaveAccessibleName(/Büro/);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(915);
  } finally { await page.close(); }
});

test('Mobile Aufzugsansicht zeigt Halte und springt zu begehbaren Umstiegen', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  try {
    const saved = {
      ...emptyGame(), speed: 0, express: 1, floors: Array.from({ length: 16 }, () => []), basements: [[]],
      shafts: [{ column: 9, from: 7, to: 12 }, { column: 1, from: 11, to: 14 }], voids: { 8: [7] },
    };
    await page.addInitScript(game => localStorage.setItem('highrise.save.v1', JSON.stringify(game)), saved);
    await page.goto('./');
    const view = page.getByLabel('Ansicht', { exact: true });
    const row = floor => page.locator(`#tower-level-${floor}`);
    const labels = floor => row(floor).locator('.elevator-map-stop');
    const select = page.getByRole('combobox', { name: 'Umstieg wählen' });
    await view.selectOption('elevators');
    await expect(select).toBeInViewport();
    await expect(labels(0)).toHaveText(['H·S']);
    await expect(labels(7)).toHaveText(['H', 'Z1']);
    await expect(labels(8)).toHaveText(['H·S', 'Z1']);
    await expect(labels(9)).toHaveText(['Z1']);
    await expect(labels(11)).toHaveText(['Z2', 'Z1']);
    await expect(labels(15)).toHaveCount(0); // Nur das Häuschen von Z2 liegt auf Etage 15.
    await expect(row(7).locator('.elevator-map-link')).toHaveCount(1);
    await expect(row(8).locator('.elevator-map-link')).toHaveCount(0);
    await expect(row(8)).toHaveAccessibleName(/Umstieg H ↔ S$/);
    await expect(row(11)).toHaveAccessibleName(/Umstieg Z2 ↔ Z1$/);

    await page.getByRole('button', { name: 'Turm vergrößern' }).tap();
    await expect(page.getByRole('button', { name: /Turmzoom zurücksetzen/ })).toHaveText('125 %');
    await select.selectOption('11');
    await expect(labels(11).first()).toBeInViewport();
    await expect(labels(11).last()).toBeInViewport();
    await page.getByText('Halte je Schacht', { exact: true }).tap();
    const legend = page.locator('#elevator-map-legend');
    await expect(legend).toContainText('Hauptschacht · Untergeschoss 1 bis Etage 8');
    await expect(legend).toContainText('Zwischenaufzug 1 · Etage 7 bis Etage 12');
    await expect(legend).toContainText('Zwischenaufzug 2 · Etage 11 bis Etage 14');
    await expect(legend).toContainText('Schnellaufzug · EG, 4, 8');
    expect(await page.evaluate(() => ({
      width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
    }))).toEqual({ width: 412, height: 915 });
    await view.selectOption('normal');
    await expect(labels(11)).toHaveCount(0);
    await expect(select).toBeHidden();
  } finally { await page.close(); }
});
