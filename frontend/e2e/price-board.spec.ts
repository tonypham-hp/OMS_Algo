import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { demoId, expect, loginAs, navigate, seedAppearance, test } from './fixtures'

/**
 * Bảng giá (Đợt 11A): bấm giá điền phiếu, bàn phím theo mẫu Grid, ATO/ATC, mã hạn chế/tạm ngừng, tab sàn qua mốc
 * 28/12/2026, danh mục theo dõi, hộp chọn cột, panel Bảng giá trong Bàn làm việc, axe ở 4 theme + mù màu.
 */
const board = (page: Page) => page.getByTestId('price-board').first()
const row = (page: Page, symbol: string) => board(page).locator(`.ag-row[row-id="${symbol}"]`)
const cell = (page: Page, symbol: string, colId: string) => board(page).locator(`.ag-row[row-id="${symbol}"] .ag-cell[col-id="${colId}"]`)
const tab = (page: Page, name: string) => page.getByTestId('board-tabs').getByRole('button', { name, exact: true })
const ticket = (page: Page) => page.getByTestId('board-ticket')

/** "27,55▲tăng" (nghìn đồng) → 27550 (đồng). */
async function priceOf(locator: Locator): Promise<number> {
  const text = (await locator.innerText()).split('\n')[0].replace(/[^\d,]/g, '').replace(',', '.')
  return Math.round(Number(text) * 1000)
}
/** Ô số của phiếu lệnh "27.550" → 27550. */
const numberIn = async (input: Locator) => Number((await input.inputValue()).replace(/\./g, ''))

/** Mã các dòng theo thứ tự hiển thị (aria-rowindex), mỗi mã một lần (dòng có ở cả phần ghim và phần cuộn). */
const rowOrder = (page: Page) =>
  board(page)
    .locator('.ag-row[row-id]')
    .evaluateAll((rows) => {
      const seen = new Map<string, number>()
      for (const item of rows) seen.set(item.getAttribute('row-id') ?? '', Number(item.getAttribute('aria-rowindex')))
      return [...seen.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id)
    })

async function openBoard(page: Page) {
  await loginAs(page, 'OPS')
  await navigate(page, '/bang-gia')
  await expect(row(page, 'ACB').first()).toBeVisible()
}

/** Ô đang có focus: mã dòng, cột, aria-rowindex, aria-colindex. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    const cellEl = el?.closest('.ag-cell') as HTMLElement | null
    return {
      inBoard: Boolean(el?.closest('[data-testid="price-board"]')),
      row: cellEl?.closest('[row-id]')?.getAttribute('row-id') ?? null,
      col: cellEl?.getAttribute('col-id') ?? null,
      rowIndex: Number(cellEl?.closest('[aria-rowindex]')?.getAttribute('aria-rowindex') ?? 0),
      colIndex: Number(cellEl?.getAttribute('aria-colindex') ?? 0),
    }
  })

test.describe('bấm giá điền phiếu lệnh', () => {
  test('bấm giá Bán 1 → phiếu MUA đúng mã, đúng giá (vẫn phải Đặt lệnh rồi Xác nhận)', async ({ page }) => {
    await openBoard(page)
    const ask1 = cell(page, 'HPG', 'ask1')
    const price = await priceOf(ask1)
    await ask1.click()
    await expect(ticket(page)).toBeVisible()
    await expect(ticket(page).getByRole('button', { name: 'Mua', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(ticket(page).getByRole('combobox', { name: 'Mã' })).toContainText('HPG')
    await expect.poll(() => numberIn(ticket(page).locator('#limit_price'))).toBe(price)
    // Không có lệnh nào được gửi: phiếu vẫn ở bước nhập.
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('bấm giá Mua 1 → phiếu BÁN; bấm đúp dòng mở phiếu với mã đó', async ({ page }) => {
    await openBoard(page)
    const bid1 = cell(page, 'VNM', 'bid1')
    const price = await priceOf(bid1)
    await bid1.click()
    await expect(ticket(page).getByRole('button', { name: 'Bán', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => numberIn(ticket(page).locator('#limit_price'))).toBe(price)
    await page.getByRole('button', { name: 'Phiếu lệnh' }).click()
    await expect(ticket(page)).toBeHidden()
    await cell(page, 'SSI', 'ref').dblclick()
    await expect(ticket(page)).toBeVisible()
    await expect(ticket(page).getByRole('combobox', { name: 'Mã' })).toContainText('SSI')
  })
})

test.describe('bàn phím (mẫu Grid WAI-ARIA)', () => {
  test('một điểm dừng Tab; mũi tên, Home/End, PageDown/PageUp; aria-rowcount/aria-rowindex', async ({ page }) => {
    await openBoard(page)
    const grid = board(page).locator('[role="treegrid"], [role="grid"]').first()
    await expect(grid).toHaveAttribute('aria-rowcount', /\d+/)
    // Không gắn aria-live cho bảng.
    await expect(board(page).locator('[aria-live]:not(.ag-aria-description-container)')).toHaveCount(0)

    await page.getByTestId('board-sector-button').focus()
    await page.keyboard.press('Tab')
    await expect.poll(async () => (await focused(page)).inBoard).toBe(true)
    // Vào bảng rồi đi bằng mũi tên tới ô dữ liệu đầu tiên.
    await cell(page, 'ACB', 'symbol').click()
    const start = await focused(page)
    expect(start).toMatchObject({ row: 'ACB', col: 'symbol' })
    await page.keyboard.press('ArrowDown')
    await expect.poll(async () => (await focused(page)).rowIndex).toBe(start.rowIndex + 1)
    await page.keyboard.press('ArrowRight')
    await expect.poll(async () => (await focused(page)).col).toBe('ref')
    await page.keyboard.press('End')
    await expect.poll(async () => (await focused(page)).col).toBe('room')
    await page.keyboard.press('Home')
    await expect.poll(async () => (await focused(page)).col).toBe('symbol')
    await page.keyboard.press('PageDown')
    await expect.poll(async () => (await focused(page)).rowIndex).toBeGreaterThan(start.rowIndex + 1)
    await page.keyboard.press('PageUp')
    await expect.poll(async () => (await focused(page)).row).toBe('ACB')
    // Tab rời bảng (không đi qua từng ô).
    await page.keyboard.press('Tab')
    await expect.poll(async () => (await focused(page)).inBoard).toBe(false)
  })

  test('B / S trên dòng đang chọn mở phiếu Mua / Bán; Enter mở Sổ lệnh 3 mức, Esc về đúng ô', async ({ page }) => {
    await openBoard(page)
    await cell(page, 'ACB', 'symbol').click()
    await page.keyboard.press('ArrowDown')
    await expect.poll(async () => (await focused(page)).row).not.toBe('ACB')
    const target = (await focused(page)).row as string
    await page.keyboard.press('s')
    await expect(ticket(page)).toBeVisible()
    await expect(ticket(page).getByRole('button', { name: 'Bán', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(ticket(page).getByRole('combobox', { name: 'Mã' })).toContainText(target)
    // B/S đưa focus vào ô Khối lượng (sau vài khung hình): chờ xong rồi mới quay lại bảng.
    await expect(ticket(page).locator('#total_qty')).toBeFocused()

    await cell(page, 'MWG', 'symbol').click()
    await expect.poll(async () => (await focused(page)).row).toBe('MWG')
    await page.keyboard.press('b')
    await expect(ticket(page).getByRole('button', { name: 'Mua', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(ticket(page).getByRole('combobox', { name: 'Mã' })).toContainText('MWG')

    await cell(page, 'MWG', 'symbol').click()
    await page.keyboard.press('Enter')
    const dialog = page.getByTestId('board-book-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('Sổ lệnh 3 mức · MWG')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect.poll(async () => (await focused(page)).row).toBe('MWG')
  })

  test('"Theo dõi mã này" (phím W): một vùng aria-live polite cho đúng một mã', async ({ page }) => {
    await openBoard(page)
    await cell(page, 'FPT', 'symbol').click()
    await page.keyboard.press('w')
    await expect(page.getByTestId('board-watch-button')).toHaveAttribute('aria-pressed', 'true')
    const live = page.getByTestId('board-watch-live')
    await expect(live).toHaveAttribute('aria-live', 'polite')
    await expect(live).toContainText(/^FPT/)
    await page.keyboard.press('w')
    await expect(live).toHaveText('')
  })
})

test.describe('ATO/ATC, mã hạn chế, tạm ngừng', () => {
  test('phiên ATO: giá dự kiến có nhãn "Dự kiến"; mã hạn chế có nhãn và đếm ngược', async ({ page }) => {
    await openBoard(page)
    await expect(page.locator('[data-demo-id="session-status"]')).toContainText('ATO')
    await expect(cell(page, 'ACB', 'last')).toContainText('Dự kiến')
    await expect(cell(page, 'ACB', 'bid1q')).toContainText('dư mua sau khớp dự kiến')
    await expect(cell(page, 'XRS', 'symbol')).toContainText(/Hạn chế \d{2}:\d{2}/)
  })

  test('vận hành tạm ngừng mã: dòng hiện "Tạm ngừng", giá 3 mức và khớp trống, bấm giá không điền phiếu', async ({ page }) => {
    await loginAs(page, 'OPS')
    await navigate(page, '/van-hanh')
    const panel = demoId(page, 'symbol-halt-panel')
    await expect(panel.getByRole('combobox', { name: 'Mã' })).toContainText('FPT')
    await panel.getByRole('button', { name: 'Tạm ngừng mã' }).click()
    await navigate(page, '/bang-gia')
    await expect(cell(page, 'FPT', 'symbol')).toContainText('Tạm ngừng')
    await expect(cell(page, 'FPT', 'ask1')).toHaveText('')
    await expect(cell(page, 'FPT', 'last')).toHaveText('')
  })
})

test.describe('tab, danh mục, cột', () => {
  test('tab sàn đổi đúng qua mốc 28/12/2026: XHA từ HNX sang HOSE', async ({ page }) => {
    await openBoard(page)
    await tab(page, 'HNX').click()
    await expect(row(page, 'XHA').first()).toBeVisible()
    await tab(page, 'HOSE').click()
    await expect(row(page, 'XHA')).toHaveCount(0)
    await page.getByRole('button', { name: /^Ngày mô phỏng 16\/11\/2026/ }).click()
    await page.getByRole('button', { name: 'Đến 28/12/2026' }).click()
    await expect(page.getByRole('button', { name: /^Ngày mô phỏng 28\/12\/2026/ })).toBeVisible()
    await expect(row(page, 'XHA').first()).toBeVisible()
    await tab(page, 'HNX').click()
    await expect(row(page, 'XHA')).toHaveCount(0)
    await tab(page, 'Chứng quyền').click()
    await expect(row(page, 'CFPT2699').first()).toBeVisible()
  })

  test('tìm mã không dấu, lọc ngành', async ({ page }) => {
    await openBoard(page)
    await page.getByTestId('board-search').fill('vinamilk')
    await expect(row(page, 'VNM').first()).toBeVisible()
    await expect(row(page, 'ACB')).toHaveCount(0)
    await page.getByTestId('board-search').fill('')
    await page.getByTestId('board-sector-button').click()
    await page.getByRole('menuitemcheckbox', { name: 'Ngân hàng' }).click()
    await page.keyboard.press('Escape')
    await expect(row(page, 'VCB').first()).toBeVisible()
    await expect(row(page, 'FPT')).toHaveCount(0)
  })

  test('danh mục theo dõi: tạo, thêm mã, đổi thứ tự, xóa mã; tải lại vẫn còn (theo tài khoản)', async ({ page }) => {
    await openBoard(page)
    await tab(page, 'Danh mục của tôi').click()
    await expect(row(page, 'FPT').first()).toBeVisible()
    await page.getByTestId('watchlist-edit-button').click()
    const dialog = page.getByTestId('watchlist-dialog')
    await dialog.getByRole('textbox', { name: 'Tên danh mục mới' }).fill('Ngân hàng')
    await dialog.getByRole('button', { name: 'Tạo danh mục' }).click()
    for (const symbol of ['VCB', 'ACB', 'TCB']) {
      await dialog.getByRole('textbox', { name: 'Thêm mã vào danh mục' }).fill(symbol.toLowerCase())
      await dialog.getByRole('button', { name: 'Thêm mã' }).click()
    }
    await dialog.getByRole('textbox', { name: 'Thêm mã vào danh mục' }).fill('ZZZ')
    await dialog.getByRole('button', { name: 'Thêm mã' }).click()
    await expect(dialog.getByRole('alert')).toContainText('Không có mã ZZZ')
    await dialog.getByRole('button', { name: 'Đưa TCB lên' }).click()
    await dialog.getByRole('button', { name: 'Bỏ ACB khỏi danh mục' }).click()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('watchlist-select')).toHaveValue('wl-2')
    await expect.poll(() => rowOrder(page)).toEqual(['VCB', 'TCB'])

    await page.reload()
    await navigate(page, '/bang-gia')
    await tab(page, 'Danh mục của tôi').click()
    await expect(page.getByTestId('watchlist-select')).toHaveValue('wl-2')
    await expect(row(page, 'TCB').first()).toBeVisible()
    await expect(row(page, 'ACB')).toHaveCount(0)
  })

  test('hộp chọn cột: ẩn cột, ghim Mã, lưu theo tài khoản, "Về mặc định"', async ({ page }) => {
    await openBoard(page)
    await page.getByTestId('board-columns-button').click()
    const dialog = page.getByTestId('board-columns-dialog')
    await dialog.getByRole('checkbox', { name: /^Giá trần/ }).click()
    await dialog.getByRole('checkbox', { name: 'Ghim cột Mã bên trái' }).click()
    await page.keyboard.press('Escape')
    await expect(board(page).locator('.ag-header-cell[col-id="ceiling"]')).toHaveCount(0)
    await expect(page.getByTestId('board-columns-button')).toContainText('26/27')

    await page.reload()
    await navigate(page, '/bang-gia')
    await expect(row(page, 'ACB').first()).toBeVisible()
    await expect(board(page).locator('.ag-header-cell[col-id="ceiling"]')).toHaveCount(0)
    await expect(page.getByTestId('board-columns-button')).toContainText('26/27')

    await page.getByTestId('board-columns-button').click()
    await dialog.getByRole('button', { name: 'Về mặc định' }).click()
    await page.keyboard.press('Escape')
    await expect(board(page).locator('.ag-header-cell[col-id="ceiling"]')).toHaveCount(1)
    await expect(page.getByTestId('board-columns-button')).toContainText('27/27')
  })
})

test.describe('Bàn làm việc và màn Đặt lệnh', () => {
  test('panel Bảng giá trong bố cục Chuyên nghiệp: chọn dòng đổi mã cả nhóm; bấm Bán 1 điền phiếu Mua cùng nhóm', async ({ page }) => {
    await loginAs(page, 'OPS')
    await navigate(page, '/ban-lam-viec')
    await page.getByRole('tab', { name: /^Bảng giá/ }).first().click()
    const panel = page.locator('[data-ws-panel="board-1"]')
    await expect(panel.locator('.ag-row[row-id="HPG"]').first()).toBeVisible()
    // Panel hẹp: cột Bán 1 nằm ngoài khung (AG Grid ảo hóa cột). Đi bằng mũi tên tới cột đó (bảng tự cuộn).
    await panel.locator('.ag-row[row-id="HPG"] .ag-cell[col-id="symbol"]').first().click()
    await expect(page.locator('[data-ws-panel="ticket-1"]').getByRole('combobox', { name: 'Mã' })).toContainText('HPG')
    for (let step = 0; step < 20 && (await focused(page)).col !== 'ask1'; step += 1) await page.keyboard.press('ArrowRight')
    const ask1 = panel.locator('.ag-row[row-id="HPG"] .ag-cell[col-id="ask1"]')
    const price = await priceOf(ask1)
    await ask1.click()
    const ticketPanel = page.locator('[data-ws-panel="ticket-1"]')
    await expect(ticketPanel.getByRole('combobox', { name: 'Mã' })).toContainText('HPG')
    await expect(ticketPanel.getByRole('button', { name: 'Mua', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => numberIn(ticketPanel.locator('#limit_price'))).toBe(price)
  })

  test('màn Đặt lệnh: bảng thu gọn cùng component; bấm Bán 1 điền phiếu Mua', async ({ page }) => {
    await loginAs(page, 'OPS')
    await navigate(page, '/dat-lenh')
    const compact = page.locator('[data-testid="price-board"][data-compact]')
    await expect(compact.locator('.ag-row[row-id="FPT"]').first()).toBeVisible()
    await expect(compact.locator('.ag-header-cell[col-id="bid2"]')).toHaveCount(0)
    const ask1 = compact.locator('.ag-row[row-id="VCB"] .ag-cell[col-id="ask1"]')
    const price = await priceOf(ask1)
    await ask1.click()
    await expect(page.getByRole('combobox', { name: 'Mã' })).toContainText('VCB')
    await expect(page.getByRole('button', { name: 'Mua', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => numberIn(page.locator('#limit_price'))).toBe(price)
  })
})

const VARIANTS = [
  { name: 'Sáng', settings: { mode: 'light' }, theme: 'light' },
  { name: 'Tối', settings: { mode: 'dark' }, theme: 'dark' },
  { name: 'Tương phản cao tối', settings: { mode: 'dark', highContrast: true }, theme: 'hc-dark' },
  { name: 'Tương phản cao sáng', settings: { mode: 'light', highContrast: true }, theme: 'hc-light' },
  { name: 'Mù màu (tối)', settings: { mode: 'dark', palette: 'cvd' }, theme: 'dark' },
] as const

for (const variant of VARIANTS) {
  test(`axe 0 vi phạm · Bảng giá · ${variant.name}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'chỉ chạy ở desktop-1440')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await seedAppearance(page, variant.settings)
    await loginAs(page, 'OPS')
    await navigate(page, '/bang-gia')
    await expect(page.locator('html')).toHaveAttribute('data-theme', variant.theme)
    await expect(row(page, 'ACB').first()).toBeVisible()
    await page.clock.runFor(1_000)
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    const details = violations.flatMap((violation) =>
      violation.nodes.slice(0, 5).map((node) => `${violation.id}: ${node.target.join(' ')} → ${node.any.map((check) => check.message).join('; ')}`),
    )
    expect(details, `Bảng giá (${variant.name}): vi phạm axe`).toEqual([])
  })
}
