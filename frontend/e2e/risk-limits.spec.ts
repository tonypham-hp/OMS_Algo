import { chooseStrategy, expect, loginAs, navigate, test } from './fixtures'

// Bộ kiểm tra rủi ro trước khi gửi lệnh (Đợt 13.1 + 13.2): lệnh vượt hạn mức bị form chặn và hiện đúng lý do.
// Hạn mức mặc định ở src/risk/defaultLimits.ts: giá trị lệnh tối đa 50 tỷ, KL tối đa 300.000 CP/mã.
test('đặt lệnh vượt hạn mức → form chặn gửi và hiện đúng lý do; sắp chạm hạn mức chỉ cảnh báo', async ({ page }) => {
  await loginAs(page, 'CUSTOMER')
  await navigate(page, '/dat-lenh')
  await expect(page.getByRole('combobox', { name: 'Mã' })).toHaveText('FPT')

  await chooseStrategy(page, 'Iceberg')
  const qty = page.getByRole('textbox', { name: 'Khối lượng', exact: true })
  const price = page.getByRole('textbox', { name: 'Giá giới hạn' })
  const submit = page.getByRole('button', { name: 'Đặt lệnh', exact: true })
  await page.getByRole('textbox', { name: 'KL mỗi phần' }).fill('1.000')
  await price.fill('118.000')

  // 300.000 CP × 118.000 = 35,4 tỷ: đúng hạn mức KL của mã, chưa vượt → cảnh báo vàng, vẫn gửi được.
  await qty.fill('300.000')
  const warnings = page.getByTestId('risk-warnings')
  await expect(warnings).toContainText('đã dùng 100% hạn mức 300.000 CP/mã')
  await expect(page.getByTestId('risk-failures')).toHaveCount(0)
  await expect(submit).toBeEnabled()
  await expect(page.getByTestId('risk-usage')).toContainText('KL theo mã')

  // 500.000 CP × 118.000 = 59 tỷ: vượt hạn mức giá trị lệnh (50 tỷ) và KL theo mã (300.000 CP).
  await qty.fill('500.000')
  const failures = page.getByTestId('risk-failures')
  await expect(failures).toContainText('Giá trị lệnh 59.000.000.000 đ vượt hạn mức tối đa 50.000.000.000 đ/lệnh.')
  await expect(failures).toContainText('vượt hạn mức 300.000 CP/mã')
  await expect(failures.locator('[data-risk-code="RISK_MAX_ORDER_VALUE"]')).toHaveCount(1)
  await expect(submit).toBeDisabled()

  // Bấm Enter trong ô nhập cũng không gửi được: không mở hộp xác nhận.
  await price.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
