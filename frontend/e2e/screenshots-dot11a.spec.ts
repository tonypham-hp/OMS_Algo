import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, loginAs, navigate, runUntilSession, seedAppearance, test } from './fixtures'

/**
 * Ảnh nghiệm thu Đợt 11A (Bảng giá), 1440×900: phiên liên tục, phiên ATO (giá dự kiến), danh mục theo dõi,
 * hộp chọn cột, panel Bảng giá trong Bàn làm việc. Không nằm trong test:e2e; chạy bằng `npm run screenshots:dot11a`.
 */
const OUT = join(import.meta.dirname, '..', '..', 'docs', 'screenshots', 'dot11a')

async function shot(page: Page, name: string) {
  await expect(page.getByRole('status').filter({ hasText: /^Đang tải/ })).toHaveCount(0)
  await page.screenshot({ path: join(OUT, `${name}.png`) })
}

async function open(page: Page, continuous: boolean) {
  test.setTimeout(180_000)
  await seedAppearance(page, { mode: 'dark' })
  await loginAs(page, 'OPS')
  if (continuous) {
    await runUntilSession(page, 'Khớp lệnh liên tục')
    await page.clock.runFor(20_000)
  }
  await navigate(page, '/bang-gia')
  await expect(page.getByTestId('price-board').locator('.ag-row[row-id="ACB"]').first()).toBeVisible()
  await page.clock.runFor(1_000)
}

test('bảng giá · phiên liên tục', async ({ page }) => {
  await open(page, true)
  await page.getByTestId('price-board').locator('.ag-row[row-id="HPG"] .ag-cell[col-id="symbol"]').first().click()
  await page.clock.runFor(500)
  await shot(page, 'bang-gia-lien-tuc')
})

test('bảng giá · phiên ATO (giá dự kiến)', async ({ page }) => {
  await open(page, false)
  await expect(page.getByTestId('price-board').locator('.ag-cell[col-id="last"]').filter({ hasText: 'Dự kiến' }).first()).toBeVisible()
  await shot(page, 'bang-gia-ato')
})

test('danh mục theo dõi', async ({ page }) => {
  await open(page, true)
  await page.getByTestId('board-tabs').getByRole('button', { name: 'Danh mục của tôi', exact: true }).click()
  await page.getByTestId('watchlist-edit-button').click()
  const dialog = page.getByTestId('watchlist-dialog')
  for (const symbol of ['VCB', 'SSI', 'XHA']) {
    await dialog.getByRole('textbox', { name: 'Thêm mã vào danh mục' }).fill(symbol)
    await dialog.getByRole('button', { name: 'Thêm mã' }).click()
  }
  await shot(page, 'danh-muc-theo-doi')
})

test('hộp chọn cột', async ({ page }) => {
  await open(page, true)
  await page.getByTestId('board-columns-button').click()
  await expect(page.getByTestId('board-columns-dialog')).toBeVisible()
  await shot(page, 'hop-chon-cot')
})

test('panel Bảng giá trong Bàn làm việc', async ({ page }) => {
  test.setTimeout(180_000)
  await seedAppearance(page, { mode: 'dark' })
  await loginAs(page, 'DEALER')
  await runUntilSession(page, 'Khớp lệnh liên tục')
  await page.clock.runFor(10_000)
  await navigate(page, '/ban-lam-viec')
  await page.getByRole('tab', { name: /^Bảng giá/ }).first().click()
  const panel = page.locator('[data-ws-panel="board-1"]')
  await expect(panel.locator('.ag-row[row-id="HPG"]').first()).toBeVisible()
  // Chọn dòng HPG: cả nhóm liên kết (Sổ lệnh 3 mức, Phiếu lệnh) đổi theo.
  await panel.locator('.ag-row[row-id="HPG"] .ag-cell[col-id="symbol"]').first().click()
  await page.clock.runFor(1_000)
  await shot(page, 'panel-ban-lam-viec')
})
