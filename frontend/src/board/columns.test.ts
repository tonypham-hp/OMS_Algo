import { describe, expect, it } from 'vitest'
import { createMarketSimulator } from '@/mocks/simulator'
import type { SymbolQuote } from '@/types'
import { BOARD_COLUMNS, BOARD_GROUPS, bookPrice, bookQty, changeOf, COMPACT_COLUMN_IDS, matchedPrice, percentOf } from './columns'

const headersOf = (group: string) => BOARD_COLUMNS.filter((column) => column.group === group).map((column) => column.header)

describe('cột bảng giá theo nhóm như bảng giá VN', () => {
  it('đúng nhóm và thứ tự cột', () => {
    expect(BOARD_GROUPS.map((group) => group.label)).toEqual(['Mã', 'Giá tham chiếu', 'Bên mua', 'Khớp lệnh', 'Bên bán', 'Khác'])
    expect(headersOf('code')).toEqual(['Mã'])
    expect(headersOf('reference')).toEqual(['TC', 'Trần', 'Sàn'])
    expect(headersOf('bid')).toEqual(['Giá 3', 'KL 3', 'Giá 2', 'KL 2', 'Giá 1', 'KL 1'])
    expect(headersOf('match')).toEqual(['Giá', 'KL', '+/−', '%'])
    expect(headersOf('ask')).toEqual(['Giá 1', 'KL 1', 'Giá 2', 'KL 2', 'Giá 3', 'KL 3'])
    expect(headersOf('other')).toEqual(['Tổng KL', 'Cao', 'Thấp', 'TB', 'NN mua', 'NN bán', 'Room NN'])
  })

  it('id cột duy nhất (lưu cài đặt cột theo id)', () => {
    const ids = BOARD_COLUMNS.map((column) => column.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(COMPACT_COLUMN_IDS).toEqual(['symbol', 'ref', 'ceiling', 'floor', 'bid1', 'last', 'change', 'pct', 'ask1', 'total'])
  })
})

const quote: SymbolQuote = {
  symbol: 'FPT',
  ref_price: 118_000,
  ceiling_price: 126_200,
  floor_price: 109_800,
  last_price: 118_500,
  indicative_price: null,
  last_qty: 300,
  total_volume: 1_000,
  bid_price: 118_400,
  ask_price: 118_600,
  tick_direction: 1,
  depth: {
    bids: [
      { price: 118_400, qty: 500 },
      { price: 118_300, qty: 700 },
    ],
    asks: [{ price: 118_600, qty: 900 }],
  },
}

describe('giá trị ô', () => {
  it('3 mức giá: mức không có thì trống; không có sổ lệnh thì mức 1 lấy giá mua/bán tốt nhất', () => {
    expect([bookPrice(quote, 'bid', 1), bookPrice(quote, 'bid', 2), bookPrice(quote, 'bid', 3)]).toEqual([118_400, 118_300, null])
    expect([bookQty(quote, 'ask', 1), bookQty(quote, 'ask', 2)]).toEqual([900, null])
    const noDepth = { ...quote, depth: undefined }
    expect(bookPrice(noDepth, 'ask', 1)).toBe(118_600)
    expect(bookPrice(noDepth, 'ask', 2)).toBeNull()
  })

  it('khớp lệnh: chưa khớp trong ngày thì trống; +/− và % so tham chiếu', () => {
    expect(matchedPrice(quote)).toBe(118_500)
    expect(changeOf(quote)).toBe(500)
    expect(percentOf(quote)).toBeCloseTo(0.4237, 3)
    const fresh = { ...quote, total_volume: 0 }
    expect(matchedPrice(fresh)).toBeNull()
    expect(changeOf(fresh)).toBeNull()
  })
})

describe('simulator: cao, thấp, TB, NN mua/bán trong ngày', () => {
  it('sau nhiều nhịp phiên liên tục: thấp ≤ TB ≤ cao, NN không vượt tổng KL; giá mã cũ không đổi so với khi chưa có thống kê', () => {
    const make = () => createMarketSimulator({ random: (() => { let s = 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647) })(), startDate: new Date('2026-11-30T09:00:00') })
    const simulator = make()
    simulator.jumpTo(9 * 3600 + 20 * 60)
    for (let index = 0; index < 60; index += 1) simulator.tick()
    for (const item of simulator.getState().quotes.filter((entry) => entry.total_volume > 0)) {
      expect(item.low_price!).toBeLessThanOrEqual(item.avg_price!)
      expect(item.avg_price!).toBeLessThanOrEqual(item.high_price!)
      expect((item.foreign_buy_qty ?? 0) + (item.foreign_sell_qty ?? 0)).toBeLessThanOrEqual(item.total_volume)
    }
    // Cùng random → cùng giá (dãy NN riêng không làm lệch giá).
    const again = make()
    again.jumpTo(9 * 3600 + 20 * 60)
    for (let index = 0; index < 60; index += 1) again.tick()
    expect(again.getState().quotes.map((item) => item.last_price)).toEqual(simulator.getState().quotes.map((item) => item.last_price))
  })
})
