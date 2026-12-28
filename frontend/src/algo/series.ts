import { buildAlgoSchedule, expectedQtyAt } from './schedule'
import type { AlgoSpec } from './types'

// Dữ liệu biểu đồ tiến độ (Đợt 14.3): đường KL khớp thực tế và đường kỳ vọng theo lịch, theo giây trong ngày. Hàm thuần.

export interface SeriesFill {
  /** Giây trong ngày lúc khớp. */
  sec: number
  qty: number
}

export interface SeriesPoint {
  sec: number
  /** KL lũy kế kỳ vọng (đường bậc thang). null trước giờ bắt đầu lịch, và với POV (không có lịch theo giờ). */
  expected: number | null
  /** KL lũy kế khớp thực tế. null sau thời điểm hiện tại (tương lai chưa có thực tế). */
  actual: number | null
}

export interface AlgoSeries {
  points: SeriesPoint[]
  /** KL kỳ vọng tại thời điểm hiện tại; với POV đây là cách duy nhất thể hiện kỳ vọng. null khi không tính được. */
  expectedNow: number | null
}

/** Giây trong ngày của chuỗi thời điểm "YYYY-MM-DDTHH:mm:ss" (hoặc "HH:mm:ss"). null nếu sai định dạng. */
export function secondsOfTimestamp(timestamp: string): number | null {
  const match = /(?:T|^)(\d{2}):(\d{2})(?::(\d{2}))?/.exec(timestamp)
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] ?? 0) : null
}

export function buildAlgoSeries(input: {
  spec: AlgoSpec
  fills: SeriesFill[]
  nowSec: number
  /** KL thị trường từ lúc đặt lệnh, để tính kỳ vọng hiện tại của POV. */
  marketVolume?: number
}): AlgoSeries {
  const { spec, nowSec, marketVolume } = input
  const fills = [...input.fills].sort((a, b) => a.sec - b.sec)
  const milestones = buildAlgoSchedule(spec)
  const expectedNow = expectedQtyAt(spec, nowSec, marketVolume)

  const times = new Set<number>([...milestones.map((m) => m.atSec), ...fills.map((fill) => fill.sec), nowSec])
  const sorted = [...times].sort((a, b) => a - b)

  let milestoneIndex = 0
  let fillIndex = 0
  let expected: number | null = null
  let actual = spec.baseQty
  const points = sorted.map((sec): SeriesPoint => {
    while (milestoneIndex < milestones.length && milestones[milestoneIndex].atSec <= sec) expected = milestones[milestoneIndex++].cumQty
    while (fillIndex < fills.length && fills[fillIndex].sec <= sec) actual += fills[fillIndex++].qty
    return { sec, expected, actual: sec <= nowSec ? actual : null }
  })
  return { points, expectedNow }
}
