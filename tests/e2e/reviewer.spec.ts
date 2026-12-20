import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => route.request().url().startsWith('http://127.0.0.1:4239/')
    ? route.continue() : route.abort());
});

test('desktop reviewer walks through all three labelled local previews', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Can these plans share a room?' })).toBeVisible();
  const bounds = await page.locator('.shell').boundingBox();
  expect(bounds?.width).toBe(1240);
  expect(bounds?.x).toBe(100);
  await expect(page.getByRole('heading', { name: 'Awaiting a request' })).toBeVisible();
  const preview = page.getByRole('button', { name: 'Preview scenario' });
  await preview.click();
  await expect(page.getByRole('heading', { name: 'Co-use approved' })).toBeVisible();
  await expect(page.getByText('Illustrative result · no transaction')).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  await page.screenshot({ path: 'evidence/desktop.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('radio', { name: /Silent reading club/ }).check();
  await preview.click();
  await expect(page.getByRole('heading', { name: 'Activities conflict' })).toBeVisible();
  await page.screenshot({ path: 'evidence/conflict.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('radio', { name: /Independent study/ }).check();
  await preview.click();
  await expect(page.getByRole('heading', { name: 'More detail needed' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Second activity' }).fill('Custom text stays out of local illustrative outcomes.');
  await expect(preview).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Awaiting a request' })).toBeVisible();
});

test('mobile clarification fits without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('radio', { name: /Independent study/ }).check();
  await page.getByRole('button', { name: 'Preview scenario' }).click();
  await expect(page.getByRole('heading', { name: 'More detail needed' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect((await page.locator('.shell').boundingBox())?.width).toBe(366);
  await page.screenshot({ path: 'evidence/mobile.png', fullPage: true, animations: 'disabled' });
});

test('preview connects an injected wallet but exposes no signing action', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'ethereum', { value: { request: async ({ method }: { method: string }) => {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return ['0xf6dbf59ccaa56d044c3e7bb72a136b96c277d52b'];
      if (method === 'eth_chainId') return '0x107d';
      throw new Error(`Unexpected wallet method: ${method}`);
    } } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect wallet' }).click();
  await expect(page.getByRole('button', { name: '0xf6db…d52b' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review wallet transaction' })).toHaveCount(0);
});

test('wallet absence has an actionable error and leaves the preview usable', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect wallet' }).click();
  await expect(page.getByRole('alert')).toContainText('EIP-1193 wallet');
  await page.getByRole('button', { name: 'Preview scenario' }).click();
  await expect(page.getByRole('heading', { name: 'Co-use approved' })).toBeVisible();
});
