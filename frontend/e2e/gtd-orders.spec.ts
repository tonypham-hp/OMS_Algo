import { chooseStrategy, demoId, expect, loginAs, navigate, test } from './fixtures'

test('đặt lệnh GTD → hiển thị hiệu lực đúng trên sổ lệnh', async ({ page }) => {
  await loginAs(page, 'CUSTOMER')
  await navigate(page, '/dat-lenh')

  // Điền thông tin lệnh cơ bản: Iceberg BUY FPT
  await chooseStrategy(page, 'Iceberg')
  await page.getByRole('textbox', { name: 'Khối lượng', exact: true }).fill('10.000')
  await page.getByRole('textbox', { name: 'KL mỗi phần' }).fill('1.000')
  await page.getByRole('textbox', { name: 'Giá giới hạn' }).fill('118.000')

  // Chọn hiệu lực GTD: click SelectTrigger#persistence_mode rồi chọn option GTD
  await page.locator('#persistence_mode').click()
  await page.getByRole('option', { name: 'GTD' }).click()

  // Điền ngày hết hạn: thứ Sáu 20/11/2026 — ngày giao dịch hợp lệ
  await page.locator('#valid_to').fill('2026-11-20')

  // Đặt lệnh
  await page.getByRole('button', { name: 'Đặt lệnh', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Xác nhận đặt lệnh' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Xác nhận đặt lệnh' }).click()
  await expect(dialog.getByRole('heading', { name: 'Đặt lệnh thành công' })).toBeVisible()
  const orderId = (await dialog.getByText(/^PO-\d{8}-\d{4}$/).innerText()).trim()
  await dialog.getByRole('button', { name: 'Đóng', exact: true }).click()

  // Chuyển sang Sổ lệnh
  await navigate(page, '/so-lenh')
  const row = demoId(page, `order-row-${orderId}`)
  await expect(row).toBeVisible()

  // Cột Hiệu lực phải hiển thị badge GTD và ngày hết hạn
  await expect(row.getByText('GTD')).toBeVisible()
  await expect(row.getByText('2026-11-20')).toBeVisible()
})
