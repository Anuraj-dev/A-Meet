import { test, expect } from '@playwright/test';
import { stubAuth } from '../helpers/auth.js';

const user = { id: 'f7f7f7f7f7f7f7f7f7f7f7f7', name: 'Pat Palette', email: 'pat@example.com', avatar: '' };

test('Ctrl+K finds and runs any action by typing', async ({ browser }) => {
  const context = await browser.newContext();
  await stubAuth(context, user);
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'New meeting' }).click();
  await page.waitForURL(/\/room\//);
  await expect(page.getByRole('button', { name: 'Leave call' })).toBeVisible({ timeout: 15_000 });

  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: 'Search actions' });
  await expect(search).toBeFocused();
  await search.fill('draw');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Whiteboard canvas')).toBeVisible({ timeout: 15_000 });

  // Also reachable from the More menu.
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: /Search all actions/ }).click();
  await page.getByRole('combobox', { name: 'Search actions' }).fill('people');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'People' })).toBeVisible();
  await context.close();
});
