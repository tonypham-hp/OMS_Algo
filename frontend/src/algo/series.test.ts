import { describe, expect, it } from 'vitest'
import { buildAlgoSeries, secondsOfTimestamp } from './series'
import type { AlgoSpec } from './types'

const T10 = 10 * 3600
const MIN = 60
const twap: AlgoSpec = {
  kind: 'TWAP',
  totalQty: 3_000,
  baseQty: 0,
  startSec: T10,
  endSec: T10 + 30 * MIN,
  intervalSec: 10 * MIN,
  participationPct: null,
  maxPct: null,
}
const pov: AlgoSpec = { ...twap, kind: 'POV', startSec: null, endSec: null, intervalSec: null, participationPct: 10, maxPct: 20 }

describe('secondsOfTimestamp', () => {
  it.each([
    ['2026-11-06T10:05:30', T10 + 5 * MIN + 30],
    ['2026-11-06T10:05', T10 + 5 * MIN],
    ['09:15:00', 9 * 3600 + 15 * MIN],
    ['không phải giờ', null],
  ])('%s', (text, expected) => {
    expect(secondsOfTimestamp(text)).toBe(expected)
  })
})

describe('buildAlgoSeries: TWAP', () => {
  // 3.000 CP, 30 phút, chu kỳ 10 phút: kỳ vọng 1.000 / 2.000 / 3.000 tại 10:00 / 10:10 / 10:20, đủ 3.000 lúc 10:30.
  it('đường kỳ vọng là bậc thang theo lịch, đường thực tế cộng dồn các lần khớp', () => {
    const { points, expectedNow } = buildAlgoSeries({
      spec: twap,
      fills: [
        { sec: T10 + 2 * MIN, qty: 600 },
        { sec: T10 + 12 * MIN, qty: 300 },
      ],
      nowSec: T10 + 15 * MIN,
    })
    expect(points.map((p) => [p.sec - T10, p.expected, p.actual])).toEqual([
      [0, 1_000, 0],
      [2 * MIN, 1_000, 600],
      [10 * MIN, 2_000, 600],
      [12 * MIN, 2_000, 900],
      [15 * MIN, 2_000, 900],
      [20 * MIN, 3_000, null],
      [30 * MIN, 3_000, null],
    ])
    expect(expectedNow).toBe(2_000)
  })

  it('thực tế bằng null sau thời điểm hiện tại, kỳ vọng vẫn có tới hết lịch', () => {
    const { points } = buildAlgoSeries({ spec: twap, fills: [], nowSec: T10 + 5 * MIN })
    expect(points.filter((p) => p.actual === null).every((p) => p.sec > T10 + 5 * MIN)).toBe(true)
    expect(points.at(-1)).toMatchObject({ sec: T10 + 30 * MIN, expected: 3_000 })
  })

  it('đã khớp từ các ngày trước (baseQty) thì đường thực tế xuất phát từ đó', () => {
    const { points } = buildAlgoSeries({ spec: { ...twap, totalQty: 4_000, baseQty: 1_000 }, fills: [], nowSec: T10 })
    expect(points[0]).toMatchObject({ sec: T10, expected: 2_000, actual: 1_000 })
  })

  it('lần khớp trùng giờ với mốc lịch chỉ tạo một điểm', () => {
    const { points } = buildAlgoSeries({ spec: twap, fills: [{ sec: T10, qty: 100 }], nowSec: T10 })
    expect(points.filter((p) => p.sec === T10)).toHaveLength(1)
    expect(points[0].actual).toBe(100)
  })
})

describe('buildAlgoSeries: POV', () => {
  it('không có lịch theo giờ: chỉ có đường thực tế, kỳ vọng hiện tại tính từ KL thị trường', () => {
    const { points, expectedNow } = buildAlgoSeries({ spec: pov, fills: [{ sec: T10 + MIN, qty: 500 }], nowSec: T10 + 5 * MIN, marketVolume: 20_000 })
    expect(points.every((p) => p.expected === null)).toBe(true)
    expect(points.at(-1)?.actual).toBe(500)
    expect(expectedNow).toBe(2_000)
  })

  it('chưa biết KL thị trường thì không có kỳ vọng hiện tại', () => {
    expect(buildAlgoSeries({ spec: pov, fills: [], nowSec: T10 }).expectedNow).toBeNull()
  })
})
