import { demoId, expect, loginAs, test } from './fixtures'

// Kịch bản Demo 16 (giám sát lệnh thuật toán, Đợt 14) chạy từ đầu đến cuối ở tốc độ x4:
// TWAP → chậm lịch vào hàng đợi ngoại lệ → tạm dừng → tiếp tục → kết thúc sớm. Bước cuối là trang Giám sát.
test('Demo 16 chạy hết các bước, mọi điều kiện ĐẠT, lệnh TWAP được kết thúc sớm và rời hàng đợi ngoại lệ', async ({ page }) => {
  test.setTimeout(240_000)
  await loginAs(page, 'OPS')

  await page.getByRole('button', { name: 'Demo', exact: true }).click()
  await page.getByRole('dialog', { name: 'Chọn kịch bản Demo' }).getByRole('button', { name: /^Scenario 16 ·/ }).click()
  await expect(demoId(page, 'demo-badge')).toHaveText('ĐANG CHẠY DEMO · Scenario 16')

  const controller = demoId(page, 'demo-controller')
  await controller.getByRole('group', { name: 'Tốc độ Demo' }).getByRole('button', { name: 'x4' }).click()
  const play = controller.getByRole('button', { name: 'Phát' })
  if (await play.isVisible()) await play.click()

  const result = demoId(page, 'demo-result')
  await expect(async () => {
    await page.clock.runFor(2_000)
    await expect(result).toBeVisible({ timeout: 200 })
  }).toPass({ timeout: 120_000 })
  await expect(result.getByRole('heading', { name: /^Kết quả · Scenario 16:/ })).toBeVisible()
  await expect(result).toContainText('Mọi điều kiện kiểm tra đều ĐẠT.')

  // Bước cuối ("Kết thúc sớm") nằm ở trang Giám sát: lệnh TWAP đã hủy, giữ 1.000/6.000 CP, hàng đợi ngoại lệ trống.
  await expect(page).toHaveURL(/\/giam-sat-thuat-toan$/)
  const row = page.getByTestId('algo-row')
  await expect(row).toHaveCount(1)
  await expect(row.getByTestId('algo-status')).toHaveText('Đã hủy')
  await expect(row).toContainText('1.000/6.000 CP')
  await expect(page.getByTestId('algo-exception-empty')).toBeVisible()

  await result.getByRole('button', { name: 'Thoát Demo' }).click()
  await expect(demoId(page, 'demo-badge')).toHaveCount(0)
})
