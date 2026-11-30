import { describe, expect, it } from 'vitest'
import type { SymbolQuote } from '@/types'
import { boardCellLevel, flashDirection, hasPriceMark, shownMatchPrice } from './cellStyle'
import { columnById } from './columns'

const base: SymbolQuote = {
  symbol: 'FPT',
  ref_price: 118_000,
  ceiling_price: 126_200,
  floor_price: 109_800,
  last_price: 118_000,
  indicative_price: null,
  last_qty: 100,
  total_volume: 1_000,
  bid_price: 117_900,
  ask_price: 118_100,
  tick_direction: 0,
}
const col = (id: string) => columnById(id)!
const at = (price: number, extra: Partial<SymbolQuote> = {}) => ({ ...base, last_price: price, ...extra })

describe('màu theo tham chiếu / trần / sàn (không theo chiều tick)', () => {
  it.each([
    [126_200, 'ceiling'],
    [120_000, 'up'],
    [118_000, 'ref'],
    [117_000, 'down'],
    [109_800, 'floor'],
  ] as const)('giá khớp %d → %s; +/−, %, KL khớp và ô Mã cùng màu', (price, level) => {
    for (const id of ['last', 'change', 'pct', 'lastq', 'symbol']) expect(boardCellLevel(col(id), at(price))).toBe(level)
  })

  it('giá vừa giảm một bước nhưng vẫn trên tham chiếu: vẫn xanh (không đỏ theo chiều tick)', () => {
    expect(boardCellLevel(col('last'), at(119_000, { tick_direction: -1 }))).toBe('up')
  })

  it('cột TC / Trần / Sàn luôn màu của chính nó', () => {
    expect(boardCellLevel(col('ref'), base)).toBe('ref')
    expect(boardCellLevel(col('ceiling'), base)).toBe('ceiling')
    expect(boardCellLevel(col('floor'), base)).toBe('floor')
  })

  it('3 mức giá và KL tương ứng theo giá của mức đó', () => {
    const quote = { ...base, depth: { bids: [{ price: 109_800, qty: 500 }], asks: [{ price: 126_200, qty: 100 }] } }
    expect(boardCellLevel(col('bid1'), quote)).toBe('floor')
    expect(boardCellLevel(col('bid1q'), quote)).toBe('floor')
    expect(boardCellLevel(col('ask1'), quote)).toBe('ceiling')
    expect(boardCellLevel(col('ask2'), quote)).toBeNull()
  })

  it('chưa khớp: ô khớp không màu; cột trung tính (Tổng KL, NN, room) không màu', () => {
    const fresh = { ...base, total_volume: 0 }
    expect(boardCellLevel(col('last'), fresh)).toBeNull()
    for (const id of ['total', 'fbuy', 'fsell', 'room']) expect(boardCellLevel(col(id), base)).toBeNull()
  })

  it('Cao / Thấp / TB theo chính giá đó', () => {
    const quote = { ...base, high_price: 126_200, low_price: 117_000, avg_price: 118_000 }
    expect([boardCellLevel(col('high'), quote), boardCellLevel(col('low'), quote), boardCellLevel(col('avg'), quote)]).toEqual(['ceiling', 'down', 'ref'])
  })

  it('phiên ATO/ATC: màu theo giá dự kiến', () => {
    const quote = { ...base, total_volume: 0, indicative_price: 120_000 }
    expect(shownMatchPrice(quote)).toBe(120_000)
    expect(boardCellLevel(col('last'), quote)).toBe('up')
  })
})

describe('ký hiệu và nhấp nháy', () => {
  it('ký hiệu ▲▼TS ở ô giá đổi được, không ở TC/Trần/Sàn và cột KL', () => {
    expect(hasPriceMark(col('last'))).toBe(true)
    expect(hasPriceMark(col('bid1'))).toBe(true)
    expect(hasPriceMark(col('ref'))).toBe(false)
    expect(hasPriceMark(col('total'))).toBe(false)
  })

  it('hướng nháy theo giá trị mới so với cũ', () => {
    expect(flashDirection(100, 200)).toBe('up')
    expect(flashDirection(200, 100)).toBe('down')
    expect(flashDirection(null, 100)).toBe('same')
    expect(flashDirection(100, 100)).toBe('same')
  })
})
