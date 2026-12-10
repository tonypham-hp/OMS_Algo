/**
 * E2E: Trung tâm thông báo gộp – kích hoạt cảnh báo giá → thông báo xuất hiện → click → điều hướng đúng.
 * Chạy với --workers=1 (không song song).
 */
import { advance, demoId, expect, loginAs, navigate, runUntilSession, test } from './fixtures'

test('cảnh báo giá FPT fire → thông báo trong trung tâm → click → /canh-bao', async ({ page }) => {
  await loginAs(page, 'CUSTOMER')

  // Advance đến phiên CONTINUOUS để session guard trong alert engine cho qua
  await runUntilSession(page, 'Khớp lệnh liên tục')

  // Vào bảng giá, tạo cảnh báo ngưỡng = 1 (chắc chắn fire vì giá giả lập >> 1)
  await navigate(page, '/bang-gia')
  await expect(page.getByRole('heading', { name: 'Bảng giá' })).toBeVisible()

  const fptRow = page.locator('[data-testid="price-board"] [row-id*="FPT"]').first()
  await expect(fptRow).toBeVisible({ timeout: 10_000 })
  await fptRow.click()

  const alertBtn = page.getByRole('button', { name: 'Cảnh báo' })
  await expect(alertBtn).toBeVisible()
  await alertBtn.click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: /Tạo cảnh báo giá.*FPT/ })).toBeVisible()

  await dialog.getByRole('spinbutton').fill('1')
  await dialog.getByRole('button', { name: 'Thêm' }).click()
  await expect(dialog.getByText(/Giá FPT/).first()).toBeVisible()
  await dialog.getByRole('button', { name: 'Lưu cảnh báo' }).click()
  await expect(dialog).toHaveCount(0)

  // Advance nhiều tick để alert engine fire trong CONTINUOUS (20 giây sim-time)
  for (let i = 0; i < 20; i++) {
    await advance(page, 1_000)
  }

  // Mở trung tâm thông báo
  const bell = demoId(page, 'notification-bell')
  await expect(bell).toBeVisible({ timeout: 5_000 })
  await bell.click()

  // Danh sách thông báo
  const notifList = page.locator('ul[aria-label="Danh sách thông báo"]')
  await expect(notifList).toBeVisible({ timeout: 5_000 })

  // Thông báo cảnh báo FPT xuất hiện trong danh sách
  const notifBtn = notifList.locator('[data-notification-id]').filter({ hasText: /Cảnh báo.*FPT/ }).first()
  await expect(notifBtn).toBeVisible({ timeout: 5_000 })

  // Click → điều hướng đến /canh-bao
  await notifBtn.click()
  await expect(page).toHaveURL(/\/canh-bao$/, { timeout: 5_000 })
})
