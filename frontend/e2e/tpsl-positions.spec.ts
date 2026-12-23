import { demoId, expect, loginAs, navigate, test } from './fixtures'

test('cấu hình TP theo giá vốn → bảng vị thế hiện đúng mức giá TP', async ({ page }) => {
  await loginAs(page, 'CUSTOMER')
  await navigate(page, '/vi-the')

  // MWG: giá vốn trung bình 58.735,5. Chốt lời 15% → 58.735,5 × 1,15 = 67.545,825, làm tròn lên theo bước 100 là 67.600.
  const rowId = '058C123456-MWG'
  await expect(demoId(page, `position-row-${rowId}`)).toBeVisible()
  await expect(demoId(page, `position-cost-${rowId}`)).toHaveText('58.735,5')
  await expect(demoId(page, `position-tp-${rowId}`)).toHaveCount(0)

  await demoId(page, `position-edit-${rowId}`).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: /TP\/SL theo giá vốn · MWG/ })).toBeVisible()
  await dialog.getByLabel('Chốt lời (TP)', { exact: true }).fill('15')
  await expect(demoId(page, 'tpsl-preview-tp')).toContainText('Mức giá tính ra: 67.600đ')
  await dialog.getByRole('button', { name: 'Lưu TP/SL' }).click()
  await expect(dialog).toHaveCount(0)

  await expect(demoId(page, `position-tp-${rowId}`)).toHaveText('67.600')
  await expect(demoId(page, `position-tp-gap-${rowId}`)).toContainText('Cần tăng')
  await expect(demoId(page, `position-sl-${rowId}`)).toHaveCount(0)
})
