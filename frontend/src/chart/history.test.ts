import { describe, expect, it } from 'vitest'
import { isValidTick } from '@/rules/price'
import { defaultRules } from '@/rules/registry'
import { continuousSpans, generateHistoryCandles, generateHistoryTrades, seedFor } from './history'

const rules = defaultRules()
const BASE = {
  symbol: 'FPT',
  date: '2026-12-01',
  rules,
  secType: 'STOCK' as const,
  band: { ref: 100_000, ceiling: 107_000, floor: 93_000 },
}

const secondsOfDay = (time: string) => {
  const [h, m, s] = time.split('T')[1].split(':').map(Number)
  return h * 3600 + m * 60 + s
}

describe('generateHistoryTrades', () => {
  it('seed cố định ⇒ cùng kết quả', () => {
    expect(generateHistoryTrades(BASE)).toEqual(generateHistoryTrades(BASE))
  })

  it('seed khác (mã/ngày khác) ⇒ khác', () => {
    expect(seedFor('FPT', '2026-12-01')).not.toBe(seedFor('FPT', '2026-12-02'))
    expect(generateHistoryTrades(BASE)).not.toEqual(generateHistoryTrades({ ...BASE, date: '2026-12-02' }))
  })

  it('mọi giá đúng bước giá và trong trần/sàn', () => {
    for (const trade of generateHistoryTrades(BASE)) {
      expect(isValidTick(trade.price, 'STOCK', rules)).toBe(true)
      expect(trade.price).toBeGreaterThanOrEqual(BASE.band.floor)
      expect(trade.price).toBeLessThanOrEqual(BASE.band.ceiling)
      expect(trade.qty).toBeGreaterThan(0)
    }
  })

  it('chỉ sinh trong khung khớp liên tục, bỏ nghỉ trưa và ngoài giờ', () => {
    const spans = continuousSpans(rules)
    expect(spans.length).toBeGreaterThanOrEqual(2) // sáng + chiều
    for (const trade of generateHistoryTrades(BASE)) {
      const sec = secondsOfDay(trade.time)
      expect(spans.some((span) => sec >= span.start && sec < span.end)).toBe(true)
    }
  })

  it('tick xếp theo thời gian tăng dần', () => {
    const times = generateHistoryTrades(BASE).map((trade) => trade.time)
    expect(times).toEqual([...times].sort())
  })
})

describe('generateHistoryCandles', () => {
  it('seed cố định ⇒ cùng nến ở mọi khung', () => {
    for (const tf of ['1m', '5m', '15m', '1D'] as const) {
      expect(generateHistoryCandles(BASE, tf)).toEqual(generateHistoryCandles(BASE, tf))
    }
    expect(generateHistoryCandles(BASE, '1D')).toHaveLength(1)
  })
})
