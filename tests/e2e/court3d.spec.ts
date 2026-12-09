import { expect, test, type Page } from '@playwright/test';

// The 3D courtyard (v2 spec 3D step 2, Testing Decisions): the plaques, 进殿 and the words over the canvas are web
// elements, the same ones a screen reader uses, so the tests drive the court through them and assert nothing about
// the 3D scene itself. 3D is behind ?scene=3d until it is finished.

const WALK = { timeout: 30_000 };
const view = (page: Page) => page.locator('section.scene-3d');
const enterButton = (page: Page) => page.getByRole('button', { name: /^进殿/ });

async function walkToCoinHallAndGoIn(page: Page) {
  await page.goto('/?scene=3d');
  await page.getByRole('button', { name: '求签殿', exact: true }).click();
  await expect(enterButton(page)).toHaveText('进殿 · 求签殿', WALK);
  await page.keyboard.press('KeyE');
  await expect(page.getByRole('heading', { name: '求签殿' })).toBeVisible();
}

test('a plaque walks the pilgrim to its door, where 进殿 appears and E goes in', async ({ page }) => {
  await walkToCoinHallAndGoIn(page);
  await expect(page).toHaveURL(/\?scene=3d#\/qiuqian$/);
});

test('with the keyboard alone: Enter on a plaque walks there, the arrival is announced, and Enter goes in', async ({ page }) => {
  await page.goto('/?scene=3d');
  await page.getByRole('button', { name: '求签殿', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(enterButton(page)).toBeFocused(WALK);
  await expect(view(page).getByRole('status')).toHaveText('到了求签殿门口，按 E 或回车进去。');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: '求签殿' })).toBeVisible();
});

test('coming back out, the pilgrim is at that door again, and walking away with the keys hides 进殿', async ({ page }) => {
  await walkToCoinHallAndGoIn(page);
  await page.getByRole('link', { name: '回中庭' }).click();
  await expect(enterButton(page)).toHaveText('进殿 · 求签殿');
  // The camera looks at the door from the courtyard, so S walks away from it.
  await view(page).focus();
  await page.keyboard.down('KeyS');
  await expect(enterButton(page)).toBeHidden({ timeout: 10_000 });
  await page.keyboard.up('KeyS');
});

test('a thumb on the left half of the view walks the pilgrim', async ({ page }) => {
  await walkToCoinHallAndGoIn(page);
  await page.getByRole('link', { name: '回中庭' }).click();
  await expect(enterButton(page)).toBeVisible();
  const box = await view(page).locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  const at = { x: box.x + box.width * 0.25, y: box.y + box.height * 0.6 };
  const canvas = view(page).locator('canvas');
  const touch = { pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true };
  await canvas.dispatchEvent('pointerdown', { ...touch, clientX: at.x, clientY: at.y });
  await canvas.dispatchEvent('pointermove', { ...touch, clientX: at.x, clientY: at.y + 60 });
  await expect(enterButton(page)).toBeHidden({ timeout: 10_000 });
  await canvas.dispatchEvent('pointerup', { ...touch, clientX: at.x, clientY: at.y + 60 });
});

test('the pilgrim carries the visitor’s 法名, and the guide welcomes them by it', async ({ page }) => {
  await page.goto('/?scene=3d');
  const name = (await page.getByTestId('dharma-name').textContent()) ?? '';
  expect(name).not.toBe('');
  await expect(page.getByTestId('pilgrim-name')).toHaveText(name);
  await expect(view(page).getByRole('status')).toContainText(`${name}，想问哪件事，就进哪座殿`, { timeout: 20_000 });
});

test('every place in the painting has its plaque in the 3D court', async ({ page }) => {
  await page.goto('/?scene=3d');
  for (const name of ['求签殿', '月老殿', '问心堂', '紫微殿', '黄历亭', '许愿树', '香客簿']) {
    await expect(view(page).getByRole('button', { name, exact: true, includeHidden: true })).toHaveCount(1);
  }
  await expect(view(page).getByRole('button', { name: '求签殿', exact: true })).toBeVisible();
});

test.describe('in English', () => {
  test.use({ locale: 'en-US' });

  test('the plaques and the door button read in English', async ({ page }) => {
    await page.goto('/?scene=3d');
    await page.getByRole('button', { name: 'Coin Hall', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Enter/ })).toHaveText('Enter · Coin Hall', WALK);
  });
});
