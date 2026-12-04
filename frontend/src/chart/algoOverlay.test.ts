import { describe, expect, it } from 'vitest'
import { iso, makeChild, makeExecution, makeOrder, TODAY } from '@/test/fixtures'
import type { MarketSnapshot, MarketWindowStats } from '@/types'
import { tradeTimeToUnix } from './candles'
import { buildAlgoOverlay } from './algoOverlay'

const snapshot: MarketSnapshot = {
  arrival_price: 100_000,
  arrival_bid: 99_950,
  arrival_ask: 100_050,
  arrival_timestamp: iso(TODAY, '09:30:00'),
}

const order = makeOrder('PO-1', { strategy_type: 'TWAP', side: 'BUY', total_qty: 1_000, executed_qty: 600, status: 'ACTIVE' })
const children = [makeChild('C-1', 'PO-1', 'FILLED', 'BUY'), makeChild('C-2', 'PO-1', 'FILLED', 'BUY')]
const executions = [
  makeExecution('E-1', 'C-1', 'PO-1', 300, 99_900, iso(TODAY, '09:35:00')),
  makeExecution('E-2', 'C-2', 'PO-1', 300, 100_100, iso(TODAY, '09:45:00')),
]
const market: MarketWindowStats = { volume: 6_000, value: 600_000_000 } // VWAP = 100.000

describe('buildAlgoOverlay', () => {
  const overlay = buildAlgoOverlay({ order, children, executions, snapshot, market, now: iso(TODAY, '10:00:00') })

  it('arrival và VWAP lấy từ getExecQuality (không tính lại)', () => {
    expect(overlay.arrivalPrice).toBe(100_000)
    expect(overlay.vwap).toBeCloseTo(100_000, 6)
    expect(overlay.participation).toBeCloseTo(600 / 6_000, 6)
  })

  it('một chấm cho mỗi lần khớp của lệnh con, đúng KL/giá/chiều, xếp theo thời gian', () => {
    expect(overlay.markers).toHaveLength(executions.length)
    expect(overlay.markers.map((m) => m.unix)).toEqual([...overlay.markers.map((m) => m.unix)].sort((a, b) => a - b))
    expect(overlay.markers[0]).toMatchObject({ childId: 'C-1', side: 'BUY', qty: 300, price: 99_900 })
  })

  it('vùng thời gian chạy từ arrival tới hiện tại (lệnh đang chạy)', () => {
    expect(overlay.window).toEqual({
      fromUnix: tradeTimeToUnix(iso(TODAY, '09:30:00')),
      toUnix: tradeTimeToUnix(iso(TODAY, '10:00:00')),
    })
  })

  it('chưa có arrival thì không có vùng thời gian', () => {
    const none = buildAlgoOverlay({ order, children, executions, snapshot: null, market, now: iso(TODAY, '10:00:00') })
    expect(none.window).toBeNull()
    expect(none.arrivalPrice).toBeNull()
  })
})
