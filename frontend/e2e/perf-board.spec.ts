import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, loginAs, navigate, test } from './fixtures'

/**
 * Benchmark Bảng giá (Đợt 11A), không nằm trong test:all; chạy bằng `npm run perf:board` (bản build có chế độ tải).
 * - Chế độ tải: 2.000 mã giả × 10 cập nhật/giây, sinh trong Web Worker (giống backend đẩy qua WebSocket), qua lớp gộp
 *   tick theo khung hình vào cùng store và bảng AG Grid.
 * - Đo 60 giây thật sau khi bảng đã dựng: PerformanceObserver('longtask'), khoảng cách khung hình (rAF), số cập nhật đã áp.
 * - Ngưỡng: KHÔNG có long task > 50 ms. Không đạt thì báo số đo, không tự hạ ngưỡng.
 * Kết quả ghi docs/perf/perf-board.json và test-results/…/perf-board.json.
 */
const MEASURE_MS = 60_000
const STRESS = { count: 2000, hz: 10 }

test('Bảng giá 2.000 mã × 10 cập nhật/giây trong 60 giây: không có long task > 50 ms', async ({ page }, testInfo) => {
  test.setTimeout(240_000)
  await page.addInitScript((stress) => window.sessionStorage.setItem('oms-stress', JSON.stringify(stress)), STRESS)
  // Long task lúc dựng trang (trước cửa sổ đo) ghi riêng.
  await page.addInitScript(() => {
    const store = { setup: [] as number[], measure: [] as number[], at: [] as number[], frames: [] as number[], measuring: false, start: 0, scrollAt: 0 }
    ;(window as unknown as { __perf: typeof store }).__perf = store
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (store.measuring) {
          store.measure.push(entry.duration)
          store.at.push(Math.round(entry.startTime - store.start))
        } else store.setup.push(entry.duration)
      }
    }).observe({ type: 'longtask', buffered: true })
  })
  await loginAs(page, 'OPS')
  await navigate(page, '/bang-gia')
  const board = page.getByTestId('price-board')
  await expect(board.locator('.ag-row[row-id="Z0001"]').first()).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/^20\d\d mã · /)).toBeVisible()
  const stats = () => page.evaluate(() => (window as unknown as { __omsMarketStats: () => Record<string, number> }).__omsMarketStats())
  // Cho luồng giá chạy ổn định vài giây rồi mới đo.
  await page.waitForTimeout(3_000)
  const before = await stats()
  await page.evaluate(() => {
    const store = (window as unknown as { __perf: { measuring: boolean; frames: number[]; start: number } }).__perf
    store.measuring = true
    store.start = performance.now()
    let last = performance.now()
    const loop = (now: number) => {
      if (!store.measuring) return
      store.frames.push(now - last)
      last = now
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  })
  // Cuộn bảng giữa chừng (người dùng xem các mã khác trong lúc giá chạy).
  await page.waitForTimeout(MEASURE_MS / 2)
  await board.locator('.ag-row[row-id="Z0001"]').first().hover()
  await page.evaluate(() => {
    const store = (window as unknown as { __perf: { scrollAt: number; start: number } }).__perf
    store.scrollAt = Math.round(performance.now() - store.start)
  })
  await page.mouse.wheel(0, 20_000)
  await page.waitForTimeout(MEASURE_MS / 2)
  const after = await stats()
  const raw = await page.evaluate(() => {
    const store = (window as unknown as { __perf: { setup: number[]; measure: number[]; at: number[]; frames: number[]; measuring: boolean; scrollAt: number } }).__perf
    store.measuring = false
    return { setup: store.setup, measure: store.measure, at: store.at, frames: store.frames, scrollAt: store.scrollAt }
  })

  const sorted = [...raw.frames].sort((a, b) => a - b)
  const pick = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
  const over50 = raw.measure.filter((duration) => duration > 50)
  const result = {
    date: new Date().toISOString().slice(0, 10),
    project: testInfo.project.name,
    load: `${STRESS.count} mã × ${STRESS.hz} cập nhật/giây (Web Worker)`,
    measuredSeconds: MEASURE_MS / 1000,
    workerUpdatesReceived: after.workerUpdates - before.workerUpdates,
    storeBatches: after.batches - before.batches,
    longTasksMeasured: raw.measure.length,
    longTasksOver50ms: over50.length,
    longestTaskMs: Number(Math.max(0, ...raw.measure).toFixed(1)),
    /** Long task > 50 ms: thời điểm (ms từ đầu cửa sổ đo) và độ dài; cuộn bảng ở mốc scrollAtMs. */
    longTasksOver50msAt: raw.measure.flatMap((duration, index) => (duration > 50 ? [{ atMs: raw.at[index], ms: Math.round(duration) }] : [])),
    scrollAtMs: raw.scrollAt,
    setupLongTasks: raw.setup.length,
    setupLongestTaskMs: Number(Math.max(0, ...raw.setup).toFixed(1)),
    frames: raw.frames.length,
    frameMedianMs: Number(pick(0.5).toFixed(1)),
    frameP95Ms: Number(pick(0.95).toFixed(1)),
    frameMaxMs: Number((sorted.at(-1) ?? 0).toFixed(1)),
  }
  console.log('PERF', JSON.stringify(result))
  const json = JSON.stringify(result, null, 2)
  writeFileSync(join(testInfo.project.outputDir, 'perf-board.json'), json)
  const docs = join(process.cwd(), '..', 'docs', 'perf')
  mkdirSync(docs, { recursive: true })
  writeFileSync(join(docs, 'perf-board.json'), `${json}\n`)

  // Tải thật sự chạy: ~10 cập nhật/giây/mã trong cửa sổ đo (cho phép hụt 20% do lập lịch của trình duyệt).
  expect(result.workerUpdatesReceived).toBeGreaterThan(STRESS.count * STRESS.hz * (MEASURE_MS / 1000) * 0.8)
  expect(over50, `long task > 50 ms: ${JSON.stringify(over50)}`).toEqual([])
})
