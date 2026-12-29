import { demoId, expect, loginAs, navigate, test } from './fixtures'

test.describe('Trợ lý nháp lệnh tiếng Việt', () => {
  test('gõ một câu → thấy đúng bản nháp → bấm Xác nhận → lệnh xuất hiện trên Sổ lệnh', async ({ page }) => {
    await loginAs(page, 'CUSTOMER')
    await navigate(page, '/dat-lenh')
    await expect(page.getByRole('combobox', { name: 'Mã' })).toHaveText('FPT')

    await page.getByTestId('assistant-input').fill('mua 1000 FPT giá 118')
    await page.getByTestId('assistant-submit').click()

    // Bản nháp hiển thị đúng điều đã hiểu, và CHƯA gửi lệnh nào.
    const draft = page.getByTestId('assistant-draft')
    await expect(draft).toBeVisible()
    await expect(draft.getByTestId('assistant-draft-Chiều')).toHaveText('Mua')
    await expect(draft.getByTestId('assistant-draft-Mã')).toHaveText('FPT')
    await expect(draft.getByTestId('assistant-draft-Khối lượng')).toHaveText('1.000 CP')
    await expect(draft.getByTestId('assistant-draft-Giá')).toHaveText('118.000đ')
    await expect(page.getByTestId('assistant-done')).toHaveCount(0)

    await page.getByTestId('assistant-confirm').click()
    const done = page.getByTestId('assistant-done')
    await expect(done).toContainText(/Đã gửi lệnh PO-\d{8}-\d{4}/)
    const orderId = ((await done.innerText()).match(/PO-\d{8}-\d{4}/) ?? [''])[0]

    await page.locator('[data-demo-id="nav-so-lenh"]').click()
    const row = demoId(page, `order-row-${orderId}`)
    await expect(row).toBeVisible()
    await expect(row).toContainText('FPT')
    await expect(row).toContainText('1.000')
  })
})
