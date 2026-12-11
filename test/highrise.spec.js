import { test, expect } from '@playwright/test';

test('Build unter dem Pages-Pfad, Bauwerkzeuge und gespeicherter Spielstand', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('./');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: /Café/ })).toBeDisabled();

  await page.getByRole('button', { name: /Etage 2, Feld 5/ }).click();
  await expect(page.getByRole('status')).toContainText('Aufzugsschacht');
  await expect(page.locator('#population')).toHaveText('21 Pers.');
  await page.getByRole('button', { name: /Etage 2, Feld 1, freies Feld/ }).click();
  await expect(page.locator('#population')).toHaveText('29 Pers.');
  await page.locator('#floor-build').click();
  await expect(page.locator('#floor-count')).toHaveText('4');
  await page.locator('#lift-build').click();
  await expect(page.locator('#capacity')).toHaveText('2 × 8 Plätze');
  await page.reload();
  await expect(page.locator('#population')).toHaveText('29 Pers.');
  await expect(page.locator('#floor-count')).toHaveText('4');
  await expect(page.locator('#capacity')).toHaveText('2 × 8 Plätze');
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: /Abriss/ }).click();
  await page.getByRole('button', { name: /Etage 2, Feld 2, Büro/ }).click();
  await expect(page.locator('#population')).toHaveText('21 Pers.');
  await page.getByRole('button', { name: 'Spielhilfe', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(errors).toEqual([]);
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
  await expect(page.getByRole('status')).toContainText('Büro in Etage 2 eröffnet');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status')).toHaveText('Bauwerkzeug abgewählt.');
});
