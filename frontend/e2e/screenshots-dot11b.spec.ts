import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, loginAs, navigate, placeIceberg, runUntilSession, seedAppearance, test } from './fixtures'

/**
 * Ảnh nghiệm thu Đợt 11B (Biểu đồ nến và lệnh trên biểu đồ), 1440×900. Không nằm trong test:e2e;
 * chạy bằng `npm run screenshots:dot11b`.
 */
const OUT = join(import.meta.dirname, '..', '..', 'docs', 'screenshots', 'dot11b')

async function shot(page: Page, name: string) {
  await expect(page.getByRole('status').filter({ hasText: /^Đang tải/ })).toHaveCount(0)
  await page.screenshot({ path: join(OUT, `${name}.png`) })
}

async function openChart(page: Page) {
  test.setTimeout(300_000)
  await seedAppearance(page, { mode: 'dark' })
  await loginAs(page, 'CUSTOMER')
  await runUntilSession(page, 'Khớp lệnh liên tục')
  const id = await placeIceberg(page, { price: '109.800' })
  await navigate(page, `/so-lenh/${id}`)
  await expect(page.getByRole('heading', { name: 'Biểu đồ FPT' })).toBeVisible()
  await page.clock.runFor(1_000)
  return id
}

test('biểu đồ nến với đường lệnh chờ · theme tối', async ({ page }) => {
  await openChart(page)
  await shot(page, 'bieu-do-nen-lenh-cho-dark')
})

test('biểu đồ nến với đường lệnh chờ · theme sáng', async ({ page }) => {
  test.setTimeout(300_000)
  await seedAppearance(page, { mode: 'light' })
  await loginAs(page, 'CUSTOMER')
  await runUntilSession(page, 'Khớp lệnh liên tục')
  const id = await placeIceberg(page, { price: '109.800' })
  await navigate(page, `/so-lenh/${id}`)
  await expect(page.getByRole('heading', { name: 'Biểu đồ FPT' })).toBeVisible()
  await page.clock.runFor(1_000)
  await shot(page, 'bieu-do-nen-lenh-cho-light')
})

test('đang kéo đường giá lên 1 bước', async ({ page }) => {
  await openChart(page)
  const handle = page.getByTestId('order-line-handle-limit')
  await expect(handle).toBeVisible()
  await handle.press('ArrowUp')
  await page.clock.runFor(500)
  await shot(page, 'keo-duong-gia-draft')
})

test('panel Biểu đồ trong Bàn làm việc', async ({ page }) => {
  test.setTimeout(180_000)
  await seedAppearance(page, { mode: 'dark' })
  await loginAs(page, 'DEALER')
  await runUntilSession(page, 'Khớp lệnh liên tục')
  await page.clock.runFor(5_000)
  await navigate(page, '/ban-lam-viec')
  await page.getByRole('tab', { name: /^Biểu đồ/ }).first().click()
  await expect(page.getByTestId('price-chart-canvas').first()).toBeVisible()
  await page.clock.runFor(1_000)
  await shot(page, 'panel-ban-lam-viec')
})
