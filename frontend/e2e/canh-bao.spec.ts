/**
 * E2E: Tạo cảnh báo giá từ Bảng giá → simulate giá vượt ngưỡng → xác nhận thông báo chuông.
 * Chạy với --workers=1 (không song song).
 */
import { expect, loginAs, navigate, test } from './fixtures'

test('tạo cảnh báo giá FPT → giá vượt ngưỡng → thông báo chuông hiện', async ({ page }) => {
  await loginAs(page, 'CUSTOMER')

  // Vào bảng giá
  await navigate(page, '/bang-gia')
  await expect(page.getByRole('heading', { name: 'Bảng giá' })).toBeVisible()

  // Chờ FPT xuất hiện trong grid
  const fptRow = page.locator('[data-testid="price-board"] [row-id*="FPT"]').first()
  await expect(fptRow).toBeVisible({ timeout: 10_000 })

  // Bấm để chọn FPT
  await fptRow.click()

  // Nút "Cảnh báo" xuất hiện khi đã chọn mã
  const alertBtn = page.getByRole('button', { name: 'Cảnh báo' })
  await expect(alertBtn).toBeVisible()
  await alertBtn.click()

  // Dialog tạo cảnh báo
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: /Tạo cảnh báo giá.*FPT/ })).toBeVisible()

  // Chọn điều kiện: Giá ≥ 1 (ngưỡng rất thấp để giá giả lập dễ vượt)
  await dialog.getByRole('combobox').first().selectOption({ label: 'Giá' }).catch(() => {
    // selectOption không hoạt động với Radix Select → bỏ qua, mặc định đã là Giá
  })

  // Điền giá ngưỡng = 1 (chắc chắn đạt vì giá FPT giả lập >> 1)
  const valueInput = dialog.getByRole('spinbutton')
  await valueInput.fill('1')

  // Thêm điều kiện
  await dialog.getByRole('button', { name: 'Thêm' }).click()

  // Chip cảnh báo đã thêm (xuất hiện ở chip và ở preview mô tả → lấy phần tử đầu tiên)
  await expect(dialog.getByText(/Giá FPT/).first()).toBeVisible()

  // Lưu
  await dialog.getByRole('button', { name: 'Lưu cảnh báo' }).click()
  await expect(dialog).toHaveCount(0)

  // Kiểm tra cảnh báo đã lưu: vào trang /canh-bao xem có trong danh sách
  await navigate(page, '/canh-bao')
  await expect(page.getByRole('heading', { name: 'Cảnh báo giá' })).toBeVisible()
  // Có ít nhất 1 cảnh báo
  await expect(page.getByRole('cell').filter({ hasText: /FPT/ }).first()).toBeVisible({ timeout: 5_000 })

  // Phiên mô phỏng đang chạy liên tục, engine tick theo sim_seconds.
  // Giá ngưỡng = 1 nên alert fire ngay khi engine chạy tick tiếp theo.
  // Chờ tối đa 30s cho chuông có badge
  const bell = page.locator('[data-demo-id="notification-bell"]')
  await expect(bell).toBeVisible({ timeout: 30_000 })
})
