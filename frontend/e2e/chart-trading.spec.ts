import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { demoId, expect, loginAs, navigate, placeIceberg, runUntilSession, test } from './fixtures'

/** Mở Chi tiết lệnh của một lệnh LO đang chạy và chờ tay nắm kéo-sửa giá của biểu đồ hiện ra. */
async function openOrderChart(page: Page) {
  await loginAs(page, 'CUSTOMER')
  await runUntilSession(page, 'Khớp lệnh liên tục')
  const id = await placeIceberg(page, { price: '109.800' })
  await navigate(page, `/so-lenh/${id}`)
  await expect(page.getByRole('heading', { name: `Biểu đồ FPT` })).toBeVisible()
  const handle = page.getByTestId('order-line-handle-limit')
  await expect(handle).toBeVisible()
  return { id, handle }
}

test.describe('Biểu đồ: lệnh và kéo sửa giá', () => {
  test('kéo đường lệnh LO lên 2 bước bằng bàn phím → hộp Sửa hiện giá mới, xác nhận → nhật ký MODIFY giá', async ({ page }) => {
    const { handle } = await openOrderChart(page)
    expect(await handle.getAttribute('aria-valuenow')).toBe('109800')

    // Mũi tên lên: mỗi lần 1 bước giá (HOSE ≥50k: 100 đ).
    await handle.press('ArrowUp')
    await handle.press('ArrowUp')
    expect(await handle.getAttribute('aria-valuenow')).toBe('110000')

    // Enter mở hộp Sửa lệnh với giá mới điền sẵn; vẫn phải xác nhận.
    await handle.press('Enter')
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: /^Sửa lệnh/ })).toBeVisible()
    await expect(dialog.getByRole('textbox', { name: 'Giá giới hạn' })).toHaveValue('110.000')
    await expect(dialog.getByText(/ưu tiên/)).toBeVisible()
    await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click()
    await expect(dialog).toHaveCount(0)

    // Nhật ký ghi MODIFY loại giá.
    await expect(page.getByText('Sửa lệnh').first()).toBeVisible()
    await expect(page.getByText('Giá giới hạn').first()).toBeVisible()
  })

  test('Esc khi đang kéo thì hủy, đường trở về giá cũ', async ({ page }) => {
    const { handle } = await openOrderChart(page)
    await handle.press('ArrowUp')
    expect(await handle.getAttribute('aria-valuenow')).toBe('109900')
    await handle.press('Escape')
    expect(await handle.getAttribute('aria-valuenow')).toBe('109800')
  })

  test('ghi công TradingView: liên kết trên trang Giới thiệu và tệp NOTICE ở gốc kho mã', async ({ page }) => {
    await page.goto('/login')
    const link = page.getByTestId('tradingview-attribution')
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', 'https://www.tradingview.com/')

    const notice = readFileSync(join(import.meta.dirname, '..', '..', 'NOTICE'), 'utf8')
    expect(notice).toContain('TradingView')
    expect(notice).toContain('https://www.tradingview.com/')
  })

  test('axe: Chi tiết lệnh có biểu đồ không vi phạm', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'chỉ chạy ở desktop-1440')
    await openOrderChart(page)
    const { violations } = await new AxeBuilder({ page }).include('[data-testid="price-chart"]').analyze()
    const details = violations.flatMap((violation) => violation.nodes.map((node) => `${violation.id}: ${node.target.join(' ')}`))
    expect(details).toEqual([])
  })

  test('kéo giá xuống dưới sàn thì tay nắm cảnh báo và Enter không mở hộp Sửa', async ({ page }) => {
    const { handle } = await openOrderChart(page)
    expect(await handle.getAttribute('aria-valuenow')).toBe('109800')

    // Lệnh đặt tại sàn 109.800; ArrowDown → 109.700, dưới sàn → draft ngoài biên.
    await handle.press('ArrowDown')
    expect(await handle.getAttribute('aria-valuenow')).toBe('109700')

    // Enter khi giá dưới sàn → commit() chặn vì bandBlockReason != null, hộp Sửa không mở.
    await handle.press('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('số chấm khớp trên biểu đồ bằng số dòng trong bảng lịch sử khớp', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'chỉ chạy ở desktop-1440')
    await loginAs(page, 'OPS')
    // Tìm lệnh đã hoàn tất → có executions → algoOverlay tạo markers.
    await navigate(page, '/so-lenh')
    const row = page.locator('[data-demo-id^="order-row-"]').filter({ hasText: 'Hoàn tất' }).first()
    await expect(row).toBeVisible()
    const id = (await row.getAttribute('data-order-id'))!
    await navigate(page, `/so-lenh/${id}`)
    await expect(page.getByRole('heading', { name: /^Biểu đồ / })).toBeVisible()

    // Đếm dòng bảng khớp (trừ hàng tiêu đề).
    const execRows = demoId(page, 'executions').getByRole('row')
    const execCount = (await execRows.count()) - 1

    // data-exec-marker-count = algo.markers.length phải bằng số execution.
    const chart = page.getByTestId('price-chart')
    await expect
      .poll(async () => parseInt((await chart.getAttribute('data-exec-marker-count')) ?? '0', 10))
      .toBe(execCount)
  })

  test('kịch bản Demo 14 "kéo sửa giá biểu đồ" chạy hết các bước và ĐẠT', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'chỉ chạy ở desktop-1440')
    test.setTimeout(120_000)
    await loginAs(page, 'OPS')
    await page.getByRole('button', { name: 'Demo', exact: true }).click()
    const picker = page.getByRole('dialog', { name: 'Chọn kịch bản Demo' })
    await picker.getByRole('button', { name: /^Scenario 14 ·/ }).click()
    await expect(demoId(page, 'demo-badge')).toContainText('Scenario 14')

    const controller = demoId(page, 'demo-controller')
    await controller.getByRole('group', { name: 'Tốc độ Demo' }).getByRole('button', { name: 'x4' }).click()
    const play = controller.getByRole('button', { name: 'Phát' })
    if (await play.isVisible()) await play.click()

    const result = demoId(page, 'demo-result')
    await expect(async () => {
      await page.clock.runFor(2_000)
      await expect(result).toBeVisible({ timeout: 200 })
    }).toPass({ timeout: 60_000 })
    await expect(result.getByRole('heading', { name: /^Kết quả · Scenario 14:/ })).toBeVisible()
    await expect(result).toContainText('Mọi điều kiện kiểm tra đều ĐẠT.')
    await result.getByRole('button', { name: 'Thoát Demo' }).click()
    await expect(demoId(page, 'demo-badge')).toHaveCount(0)
  })
})

test.describe('Biểu đồ: đặt lệnh từ biểu đồ', () => {
  test('chuột phải tại một mức giá → menu Mua/Bán LO, chọn thì phiếu điền giá đó', async ({ page }) => {
    await loginAs(page, 'DEALER')
    await runUntilSession(page, 'Khớp lệnh liên tục')
    await navigate(page, '/ban-lam-viec')
    await page.getByRole('tab', { name: /^Biểu đồ/ }).first().click()
    const canvas = page.getByTestId('price-chart-canvas').first()
    await expect(canvas).toBeVisible()

    const box = (await canvas.boundingBox())!
    await canvas.click({ button: 'right', position: { x: box.width / 2, y: box.height / 2 } })
    const menu = page.getByTestId('chart-trade-menu')
    await expect(menu).toBeVisible()
    const buyText = await menu.getByRole('menuitem', { name: /^Mua LO tại/ }).innerText()
    const price = buyText.replace(/[^\d.]/g, '')
    await menu.getByRole('menuitem', { name: /^Mua LO tại/ }).click()
    await expect(menu).toHaveCount(0)

    // Phiếu lệnh cùng nhóm nhận giá vừa chọn.
    await expect(page.getByRole('textbox', { name: 'Giá giới hạn' }).first()).toHaveValue(price)
  })
})
