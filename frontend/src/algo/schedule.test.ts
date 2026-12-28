import { describe, expect, it } from 'vitest'
import type { ParentOrder, StrategyParameter } from '@/types'
import { buildAlgoSchedule, expectedPovQty, expectedQtyAt } from './schedule'
import { specFromOrder, type AlgoSpec } from './types'

const H = 3600
const MIN = 60
const T10 = 10 * H

const twap = (over: Partial<AlgoSpec> = {}): AlgoSpec => ({
  kind: 'TWAP',
  totalQty: 6_000,
  baseQty: 0,
  startSec: T10,
  endSec: T10 + H,
  intervalSec: 10 * MIN,
  participationPct: null,
  maxPct: null,
  ...over,
})
const vwap = (over: Partial<AlgoSpec> = {}): AlgoSpec =>
  twap({ kind: 'VWAP', totalQty: 9_800, intervalSec: null, endSec: T10 + 25 * MIN, ...over })
const pov = (over: Partial<AlgoSpec> = {}): AlgoSpec => ({
  kind: 'POV',
  totalQty: 20_000,
  baseQty: 0,
  startSec: null,
  endSec: null,
  intervalSec: null,
  participationPct: 10,
  maxPct: 20,
  ...over,
})

describe('expectedQtyAt: TWAP chia đều theo chu kỳ', () => {
  // 6.000 CP, 10:00 → 11:00, chu kỳ 10 phút = 6 bậc, mỗi bậc 1.000 CP. Bậc mới bắt đầu ngay đầu chu kỳ.
  it.each([
    ['trước giờ bắt đầu', T10 - 1, 0],
    ['đúng giờ bắt đầu: bậc 1', T10, 1_000],
    ['cuối chu kỳ 1 vẫn bậc 1', T10 + 9 * MIN + 59, 1_000],
    ['đầu chu kỳ 2: bậc 2', T10 + 10 * MIN, 2_000],
    ['đầu chu kỳ 3: bậc 3', T10 + 20 * MIN, 3_000],
    ['đầu chu kỳ 5: bậc 5', T10 + 40 * MIN, 5_000],
    ['chu kỳ cuối: đủ tổng KL', T10 + 50 * MIN, 6_000],
    ['đúng giờ kết thúc', T10 + H, 6_000],
    ['sau giờ kết thúc', T10 + H + 1, 6_000],
  ])('%s', (_label, now, expected) => {
    expect(expectedQtyAt(twap(), now)).toBe(expected)
  })

  it('KL không chia hết thì làm tròn LÊN bội số lô, bậc cuối vẫn đúng tổng', () => {
    // 1.000 CP, 3 chu kỳ: 400, 700, 1.000
    const spec = twap({ totalQty: 1_000, endSec: T10 + 30 * MIN })
    expect([0, 10 * MIN, 20 * MIN].map((offset) => expectedQtyAt(spec, T10 + offset))).toEqual([400, 700, 1_000])
  })

  it('lệnh nhiều phiên: phần đã khớp từ trước (baseQty) cộng vào, chỉ chia phần còn lại', () => {
    // total 8.000, đã khớp 2.000 → chia 6.000 như trên, kỳ vọng = 2.000 + bậc
    const spec = twap({ totalQty: 8_000, baseQty: 2_000 })
    expect(expectedQtyAt(spec, T10 - 1)).toBe(2_000)
    expect(expectedQtyAt(spec, T10)).toBe(3_000)
    expect(expectedQtyAt(spec, T10 + 20 * MIN)).toBe(5_000)
    expect(expectedQtyAt(spec, T10 + H)).toBe(8_000)
  })

  it('chu kỳ dài hơn cả khung giờ vẫn có 1 bậc (đủ tổng KL ngay từ đầu)', () => {
    expect(expectedQtyAt(twap({ intervalSec: 2 * H }), T10)).toBe(6_000)
  })
})

describe('expectedQtyAt: VWAP chia theo tỷ trọng thanh khoản hình chữ U', () => {
  // 25 phút = 5 chu kỳ 5 phút, tỷ trọng 2,6 / 1,8 / 1 / 1,8 / 2,6 (tổng 9,8) → 9.800 CP chia 2.600, 1.800, 1.000, 1.800, 1.600... cộng dồn:
  it.each([
    ['chu kỳ 1', 0, 2_600],
    ['chu kỳ 2', 5 * MIN, 4_400],
    ['chu kỳ 3 (giữa phiên, ít nhất)', 10 * MIN, 5_400],
    ['chu kỳ 4', 15 * MIN, 7_200],
    ['chu kỳ cuối', 20 * MIN, 9_800],
  ])('%s', (_label, offset, expected) => {
    expect(expectedQtyAt(vwap(), T10 + offset)).toBe(expected)
  })

  it('hai đầu khung giờ nặng hơn giữa: bậc đầu lớn hơn bậc giữa', () => {
    const first = expectedQtyAt(vwap(), T10)!
    const middle = expectedQtyAt(vwap(), T10 + 10 * MIN)! - expectedQtyAt(vwap(), T10 + 5 * MIN)!
    expect(first).toBeGreaterThan(middle)
  })
})

describe('expectedQtyAt / expectedPovQty: POV theo KL thị trường', () => {
  it.each([
    ['chưa có KL thị trường', 0, 0],
    ['10% của 50.000', 50_000, 5_000],
    ['làm tròn XUỐNG bội số lô: 10% của 55.050 = 5.505 → 5.500', 55_050, 5_500],
    ['dưới một lô thì chưa kỳ vọng gì: 10% của 999 = 99', 999, 0],
    ['không vượt tổng KL của lệnh', 1_000_000, 20_000],
  ])('%s', (_label, volume, expected) => {
    expect(expectedPovQty(pov(), volume)).toBe(expected)
    expect(expectedQtyAt(pov(), T10, volume)).toBe(expected)
  })

  it('không biết KL thị trường thì không tính được lịch (null), giờ không ảnh hưởng', () => {
    expect(expectedQtyAt(pov(), T10)).toBeNull()
  })

  it('tỷ lệ tham gia khác nhau cho kỳ vọng khác nhau', () => {
    expect([5, 10, 25].map((pct) => expectedPovQty(pov({ participationPct: pct }), 40_000))).toEqual([2_000, 4_000, 10_000])
  })

  it('lệnh nhiều phiên: cộng phần đã khớp từ trước', () => {
    expect(expectedPovQty(pov({ baseQty: 3_000 }), 50_000)).toBe(8_000)
  })
})

describe('buildAlgoSchedule', () => {
  it('TWAP: một mốc đầu mỗi chu kỳ rồi mốc kết thúc, KL không giảm, cuối = tổng', () => {
    const schedule = buildAlgoSchedule(twap())
    expect(schedule.map((m) => m.atSec - T10)).toEqual([0, 600, 1200, 1800, 2400, 3000, 3600])
    expect(schedule.map((m) => m.cumQty)).toEqual([1_000, 2_000, 3_000, 4_000, 5_000, 6_000, 6_000])
  })

  it('VWAP: mốc theo chu kỳ 5 phút', () => {
    const schedule = buildAlgoSchedule(vwap())
    expect(schedule.map((m) => m.cumQty)).toEqual([2_600, 4_400, 5_400, 7_200, 9_800, 9_800])
    expect(schedule.at(-1)!.atSec).toBe(T10 + 25 * MIN)
  })

  it('POV: dựng từ đường KL thị trường dự kiến, sắp theo giờ', () => {
    const schedule = buildAlgoSchedule(pov(), [
      { atSec: T10 + 2 * MIN, cumVolume: 100_000 },
      { atSec: T10, cumVolume: 0 },
    ])
    expect(schedule).toEqual([
      { atSec: T10, cumQty: 0 },
      { atSec: T10 + 2 * MIN, cumQty: 10_000 },
    ])
  })

  it('POV không có đường KL thị trường thì không có lịch', () => {
    expect(buildAlgoSchedule(pov())).toEqual([])
  })

  it.each([
    ['thiếu khung giờ', twap({ startSec: null })],
    ['khung giờ ngược', twap({ endSec: T10 - 1 })],
    ['TWAP thiếu chu kỳ', twap({ intervalSec: null })],
    ['đã khớp đủ từ các ngày trước', twap({ baseQty: 6_000 })],
  ])('lịch rỗng khi %s', (_label, spec) => {
    expect(buildAlgoSchedule(spec)).toEqual([])
  })
})

describe('specFromOrder', () => {
  const order = (strategy_type: ParentOrder['strategy_type'], total_qty = 6_000) => ({ strategy_type, total_qty }) as ParentOrder
  const param = (parameter_code: string, parameter_value: string): StrategyParameter => ({
    parameter_code,
    parameter_value,
    data_type: parameter_code.endsWith('_time') ? 'TIME' : 'INTEGER',
  })

  it('TWAP: đọc giờ, chu kỳ (phút → giây)', () => {
    const spec = specFromOrder(order('TWAP'), [param('start_time', '10:00'), param('end_time', '11:00'), param('interval_min', '10')])
    expect(spec).toMatchObject({ kind: 'TWAP', totalQty: 6_000, startSec: T10, endSec: T10 + H, intervalSec: 600 })
  })

  it('VWAP: không cần chu kỳ', () => {
    const spec = specFromOrder(order('VWAP'), [param('start_time', '10:00'), param('end_time', '10:25')])
    expect(spec).toMatchObject({ kind: 'VWAP', intervalSec: null, endSec: T10 + 25 * MIN })
  })

  it('POV: đọc tỷ lệ tham gia và trần', () => {
    const spec = specFromOrder(order('POV'), [param('participation_pct', '10'), param('max_pct', '20')])
    expect(spec).toMatchObject({ kind: 'POV', participationPct: 10, maxPct: 20, startSec: null })
  })

  it.each([
    ['không phải thuật toán', order('LIMIT'), []],
    ['TWAP thiếu chu kỳ', order('TWAP'), [param('start_time', '10:00'), param('end_time', '11:00')]],
    ['giờ kết thúc không sau giờ bắt đầu', order('VWAP'), [param('start_time', '11:00'), param('end_time', '10:00')]],
    ['POV thiếu tỷ lệ', order('POV'), [param('max_pct', '20')]],
  ])('null khi %s', (_label, parent, params) => {
    expect(specFromOrder(parent, params)).toBeNull()
  })
})
