import { describe, expect, it } from 'vitest'
import { getPriceLevel } from '@/config/priceColors'
import { parseStress } from './stress'
import { createStressFeed, isStressSymbol, stressSymbol } from './stressFeed'

describe('nguồn tải giả của benchmark', () => {
  it('sinh đúng số mã, tên Z0001…, giá trong trần/sàn, cùng seed thì lặp lại', () => {
    const feed = createStressFeed({ count: 2000, seed: 7 })
    const initial = feed.initial()
    expect(initial).toHaveLength(2000)
    expect(initial[0].symbol).toBe('Z0001')
    expect(stressSymbol(1999)).toBe('Z2000')
    expect(isStressSymbol('Z0420')).toBe(true)
    expect(isStressSymbol('FPT')).toBe(false)
    const updates = feed.next()
    expect(updates).toHaveLength(2000)
    for (const update of updates.slice(0, 200)) {
      const base = initial.find((item) => item.symbol === update.symbol)!
      expect(update.last_price).toBeGreaterThanOrEqual(base.floor_price)
      expect(update.last_price).toBeLessThanOrEqual(base.ceiling_price)
      expect(['ceiling', 'up', 'ref', 'down', 'floor']).toContain(getPriceLevel(update.last_price!, base))
      expect(update.depth?.bids).toHaveLength(3)
    }
    expect(createStressFeed({ count: 5, seed: 7 }).initial().map((item) => item.ref_price)).toEqual(initial.slice(0, 5).map((item) => item.ref_price))
  })

  it('cờ ?stress=&hz= có giới hạn', () => {
    expect(parseStress('?stress=2000&hz=10')).toEqual({ count: 2000, hz: 10 })
    expect(parseStress('?stress=99999&hz=500')).toEqual({ count: 5000, hz: 60 })
    expect(parseStress('?e2e=1')).toBeNull()
    expect(parseStress('?stress=abc')).toBeNull()
  })
})
