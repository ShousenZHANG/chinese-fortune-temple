import { expect, test } from '@playwright/test';

// The 3D pilgrim and guide monk (v2 spec 3D 场景, 人物): built on Kenney's CC0 Mini Characters, credited on 缘起 with the
// licence text and where the model comes from. The clip check for both figures runs in CI as scripts/clip-check.mjs.
test('缘起 names the 3D figures’ model, where it comes from and its CC0 licence', async ({ page }) => {
  await page.goto('/#/yuanqi');
  const part = page.getByRole('region', { name: '三维人物' });
  await expect(part).toContainText('Mini Characters 2.0');
  await expect(part).toContainText('character-male-d');
  await expect(part).toContainText('Creative Commons Zero, CC0');
  await expect(part.getByRole('link', { name: 'kenney.nl/assets/mini-characters' })).toHaveAttribute('href', 'https://kenney.nl/assets/mini-characters');
  await expect(part.getByRole('link', { name: /publicdomain\/zero\/1\.0/ })).toHaveAttribute('href', 'http://creativecommons.org/publicdomain/zero/1.0/');
});

test('the 3D court with ?scene=3d names the pilgrim and the guide monk standing in it', async ({ page }) => {
  await page.goto('/?scene=3d');
  await expect(page.getByRole('img', { name: /三维中庭.*香客和小和尚/ })).toBeVisible();
});
