import { describe, expect, it } from 'vitest'
import { computeProgress, type ProgressState } from './progress'

const base = { totalQty: 10_000, tolerancePct: 5 }

describe('computeProgress: ahead / on track / behind', () => {
  // Tổng 10.000 CP, kỳ vọng 5.000 (50%), ngưỡng đúng lịch ±5 điểm.
  it.each<[string, number, number | null, ProgressState, number | null]>([
    ['khớp đúng lịch', 5_000, 5_000, 'ON_TRACK', 0],
    ['nhanh hơn 3 điểm: vẫn đúng lịch', 5_300, 5_000, 'ON_TRACK', 3],
    ['nhanh đúng bằng ngưỡng (+5): vẫn đúng lịch', 5_500, 5_000, 'ON_TRACK', 5],
    ['nhanh hơn ngưỡng (+5,01): vượt lịch', 5_501, 5_000, 'AHEAD', 5.01],
    ['nhanh rõ rệt', 8_000, 5_000, 'AHEAD', 30],
    ['chậm 3 điểm: vẫn đúng lịch', 4_700, 5_000, 'ON_TRACK', -3],
    ['chậm đúng bằng ngưỡng (-5): vẫn đúng lịch', 4_500, 5_000, 'ON_TRACK', -5],
    ['chậm hơn ngưỡng (-5,01): chậm lịch', 4_499, 5_000, 'BEHIND', -5.01],
    ['chậm rõ rệt, chưa khớp gì', 0, 5_000, 'BEHIND', -50],
    ['chưa tới giờ, chưa khớp gì', 0, 0, 'NOT_STARTED', 0],
    ['chưa tới giờ nhưng đã khớp trước: vượt lịch', 1_000, 0, 'AHEAD', 10],
    ['không có lịch', 2_000, null, 'NO_PLAN', null],
  ])('%s', (_label, executedQty, expectedQty, state, gapPct) => {
    const progress = computeProgress({ ...base, executedQty, expectedQty })
    expect(progress.state).toBe(state)
    expect(progress.gapPct).toBe(gapPct)
  })

  it('trả về % thực tế, % kỳ vọng và chênh lệch theo CP', () => {
    expect(computeProgress({ ...base, executedQty: 3_000, expectedQty: 5_000 })).toEqual({
      state: 'BEHIND',
      actualPct: 30,
      expectedPct: 50,
      gapPct: -20,
      gapQty: -2_000,
    })
  })

  it('khớp đủ tổng KL thì DONE, bất kể lịch', () => {
    expect(computeProgress({ ...base, executedQty: 10_000, expectedQty: 4_000 }).state).toBe('DONE')
    expect(computeProgress({ ...base, executedQty: 10_000, expectedQty: null }).state).toBe('DONE')
  })

  it('ngưỡng là tham số: ngưỡng 0 thì lệch 1 CP đã tính là chậm/vượt', () => {
    expect(computeProgress({ ...base, tolerancePct: 0, executedQty: 4_900, expectedQty: 5_000 }).state).toBe('BEHIND')
    expect(computeProgress({ ...base, tolerancePct: 0, executedQty: 5_100, expectedQty: 5_000 }).state).toBe('AHEAD')
    expect(computeProgress({ ...base, tolerancePct: 20, executedQty: 3_100, expectedQty: 5_000 }).state).toBe('ON_TRACK')
  })

  it('tổng KL bằng 0 không chia cho 0', () => {
    expect(computeProgress({ totalQty: 0, executedQty: 0, expectedQty: 0, tolerancePct: 5 }).actualPct).toBe(0)
  })
})
