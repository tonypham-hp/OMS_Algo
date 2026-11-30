import { describe, expect, it } from 'vitest'
import type { SymbolQuote } from '@/types'
import { announcement, createAnnouncer } from './announcer'

const quote = (last_price: number, extra: Partial<SymbolQuote> = {}): SymbolQuote => ({
  symbol: 'FPT',
  ref_price: 118_000,
  ceiling_price: 126_200,
  floor_price: 109_800,
  last_price,
  indicative_price: null,
  last_qty: 100,
  total_volume: 1_000,
  bid_price: last_price - 100,
  ask_price: last_price + 100,
  tick_direction: 0,
  ...extra,
})

describe('câu đọc "Theo dõi mã này"', () => {
  it('giá, chiều so tham chiếu, phần trăm; trần/sàn; giá dự kiến', () => {
    expect(announcement(quote(118_500))).toBe('FPT 118,50 nghìn đồng, tăng 0,42 phần trăm')
    expect(announcement(quote(118_000))).toBe('FPT 118,00 nghìn đồng, đứng giá tham chiếu')
    expect(announcement(quote(109_800))).toBe('FPT 109,80 nghìn đồng, giảm 6,95 phần trăm, giá sàn')
    expect(announcement(quote(118_000, { indicative_price: 119_000 }))).toBe('FPT dự kiến 119,00 nghìn đồng, tăng 0,85 phần trăm')
    expect(announcement(quote(118_500), 'dong')).toBe('FPT 118.500 đồng, tăng 0,42 phần trăm')
    expect(announcement(quote(118_000, { total_volume: 0 }))).toBeNull()
  })
})

describe('giới hạn tần suất đọc', () => {
  it('bật theo dõi: đọc ngay; giá không đổi: không đọc; đổi trong 5 giây: chờ, rồi đọc giá mới nhất', () => {
    const read = createAnnouncer({ minIntervalMs: 5_000 })
    expect(read(quote(118_500), 0)).toContain('118,50')
    expect(read(quote(118_500), 6_000)).toBeNull()
    expect(read(quote(118_600), 7_000)).toContain('118,60')
    expect(read(quote(118_700), 8_000)).toBeNull()
    expect(read(quote(118_800), 9_000)).toBeNull()
    expect(read(quote(118_900), 12_100)).toContain('118,90')
  })

  it('100 lần đổi giá trong 60 giây: đọc tối đa 13 lần (1 + 60/5)', () => {
    const read = createAnnouncer()
    let spoken = 0
    for (let index = 0; index <= 100; index += 1) if (read(quote(118_000 + (index % 2 ? 100 : 200) + index * 10), index * 600)) spoken += 1
    expect(spoken).toBeLessThanOrEqual(13)
  })
})
