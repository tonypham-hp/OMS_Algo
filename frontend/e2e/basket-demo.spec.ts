import { demoId, expect, loginAs, test } from './fixtures'

// Kịch bản Demo 15 (tổng kết Đợt 12) chạy từ đầu đến cuối ở tốc độ x4; bước cuối là Sổ lệnh có lệnh mang nhãn Rổ.
test('Demo 15 chạy hết 13 bước, mọi điều kiện ĐẠT, rổ lệnh hiển thị trên Sổ lệnh', async ({ page }) => {
  test.setTimeout(240_000)
  await loginAs(page, 'OPS')

  await page.getByRole('button', { name: 'Demo', exact: true }).click()
  await page.getByRole('dialog', { name: 'Chọn kịch bản Demo' }).getByRole('button', { name: /^Scenario 15 ·/ }).click()
  await expect(demoId(page, 'demo-badge')).toHaveText('ĐANG CHẠY DEMO · Scenario 15')

  const controller = demoId(page, 'demo-controller')
  await controller.getByRole('group', { name: 'Tốc độ Demo' }).getByRole('button', { name: 'x4' }).click()
  const play = controller.getByRole('button', { name: 'Phát' })
  if (await play.isVisible()) await play.click()

  const result = demoId(page, 'demo-result')
  await expect(async () => {
    await page.clock.runFor(2_000)
    await expect(result).toBeVisible({ timeout: 200 })
  }).toPass({ timeout: 120_000 })
  await expect(result.getByRole('heading', { name: /^Kết quả · Scenario 15:/ })).toBeVisible()
  await expect(result).toContainText('Mọi điều kiện kiểm tra đều ĐẠT.')

  // Bước cuối đã mở Sổ lệnh: 3 lệnh của rổ mang nhãn Rổ (lệnh PRO bị từ chối không có trong sổ).
  await expect(page).toHaveURL(/\/so-lenh$/)
  await expect(page.locator('[data-testid="basket-badge"]')).toHaveCount(3)
  await expect(page.locator('[data-testid="basket-badge"]').first()).toContainText('Rổ BK-DEMO-basket')

  await result.getByRole('button', { name: 'Thoát Demo' }).click()
  await expect(demoId(page, 'demo-badge')).toHaveCount(0)
})
