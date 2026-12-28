import { QTY_LOT_SIZE } from '@/config/hose'
import { getCycleCount, getTwapTarget, getVwapTarget, VWAP_CYCLE_SECONDS } from '@/utils/schedule'
import type { AlgoSpec } from './types'

// Lịch kỳ vọng của lệnh thuật toán: KL LŨY KẾ lệnh phải đạt tới từng mốc thời gian. Hàm thuần.
// TWAP, VWAP dùng đúng công thức của engine (src/utils/schedule.ts), nên lịch ở đây khớp lệnh con mà engine sinh ra.

export interface ScheduleMilestone {
  /** Giây trong ngày. */
  atSec: number
  /** KL lũy kế kỳ vọng tại mốc này (đã gồm baseQty). */
  cumQty: number
}

/** Điểm của "đường KL thị trường dự kiến", dùng dựng lịch POV. */
export interface MarketVolumePoint {
  atSec: number
  /** KL khớp toàn thị trường lũy kế từ lúc lệnh bắt đầu. */
  cumVolume: number
}

/**
 * KL lũy kế POV phải đạt khi thị trường đã khớp `marketVolume` CP kể từ lúc đặt lệnh: tỷ lệ tham gia x KL thị trường,
 * làm tròn xuống bội số lô, không vượt tổng KL. Cùng cách chia lô của engine (stepPov).
 */
export function expectedPovQty(spec: AlgoSpec, marketVolume: number): number {
  const pct = spec.participationPct ?? 0
  const wanted = Math.floor((Math.max(0, marketVolume) * pct) / (100 * QTY_LOT_SIZE)) * QTY_LOT_SIZE
  return Math.min(spec.totalQty, spec.baseQty + wanted)
}

/**
 * KL lũy kế kỳ vọng tại thời điểm `nowSec`. null khi không tính được:
 * POV mà chưa biết KL thị trường (`marketVolume` undefined).
 * - TWAP, VWAP: trước giờ bắt đầu = baseQty; từ giờ kết thúc = totalQty; giữa chừng theo bậc của chu kỳ.
 * - POV: theo KL thị trường đã khớp, không phụ thuộc giờ.
 */
export function expectedQtyAt(spec: AlgoSpec, nowSec: number, marketVolume?: number): number | null {
  if (spec.kind === 'POV') return marketVolume === undefined ? null : expectedPovQty(spec, marketVolume)
  const { startSec, endSec } = spec
  if (startSec === null || endSec === null) return null
  if (nowSec < startSec) return spec.baseQty
  if (nowSec >= endSec) return spec.totalQty

  const planQty = spec.totalQty - spec.baseQty
  const windowSeconds = endSec - startSec
  const elapsed = nowSec - startSec
  const target =
    spec.kind === 'TWAP'
      ? getTwapTarget(planQty, windowSeconds, spec.intervalSec ?? windowSeconds, elapsed)
      : getVwapTarget(planQty, windowSeconds, elapsed)
  return spec.baseQty + target
}

/**
 * Các mốc của lịch: đầu mỗi chu kỳ (bậc tăng KL) và mốc kết thúc (đủ totalQty).
 * - TWAP, VWAP: chu kỳ = `intervalSec` (TWAP) hoặc 5 phút (VWAP).
 * - POV: chỉ dựng được khi có `volumeProfile` (đường KL thị trường dự kiến); không có thì rỗng.
 */
export function buildAlgoSchedule(spec: AlgoSpec, volumeProfile: MarketVolumePoint[] = []): ScheduleMilestone[] {
  if (spec.kind === 'POV') {
    return [...volumeProfile]
      .sort((a, b) => a.atSec - b.atSec)
      .map((point) => ({ atSec: point.atSec, cumQty: expectedPovQty(spec, point.cumVolume) }))
  }
  const { startSec, endSec } = spec
  if (startSec === null || endSec === null || endSec <= startSec) return []
  if (spec.totalQty - spec.baseQty <= 0) return []

  const cycleSeconds = spec.kind === 'TWAP' ? (spec.intervalSec ?? 0) : VWAP_CYCLE_SECONDS
  if (cycleSeconds <= 0) return []
  const cycles = getCycleCount(endSec - startSec, cycleSeconds)
  const milestones: ScheduleMilestone[] = Array.from({ length: cycles }, (_, cycle) => {
    const atSec = startSec + cycle * cycleSeconds
    return { atSec, cumQty: expectedQtyAt(spec, atSec) ?? spec.baseQty }
  })
  return [...milestones, { atSec: endSec, cumQty: spec.totalQty }]
}
