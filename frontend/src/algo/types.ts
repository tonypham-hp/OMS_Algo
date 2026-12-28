import type { ChildOrder, ParentOrder, StrategyParameter, StrategyType } from '@/types'
import { parseTimeToSeconds } from '@/utils/hose'

// Đợt 14.1: lệnh thuật toán (TWAP, VWAP, POV) dưới dạng dữ liệu thuần, tách khỏi engine và giao diện.
// Engine đã có sẵn ba loại này (src/mocks/engine.ts); src/algo chỉ đọc lệnh cha và tham số để TÍNH
// lịch kỳ vọng, tiến độ, ngoại lệ. Không sinh lệnh con, không đụng store.

export type AlgoKind = 'TWAP' | 'VWAP' | 'POV'

export const ALGO_KINDS: ReadonlyArray<AlgoKind> = ['TWAP', 'VWAP', 'POV']

export function isAlgoKind(strategy: StrategyType): strategy is AlgoKind {
  return strategy === 'TWAP' || strategy === 'VWAP' || strategy === 'POV'
}

/** Dữ liệu một lệnh thuật toán do API `/api/algo/overview` trả về. */
export interface AlgoOverviewItem {
  order: ParentOrder
  parameters: StrategyParameter[]
  children: ChildOrder[]
  /** KL khớp toàn thị trường từ lúc đặt lệnh (chỉ POV cần để tính kỳ vọng). null khi không có. */
  market_volume: number | null
}

/** Mô tả tối thiểu của một lệnh thuật toán: đủ để dựng lịch kỳ vọng. */
export interface AlgoSpec {
  kind: AlgoKind
  /** Tổng KL của lệnh. */
  totalQty: number
  /** KL đã khớp từ các ngày trước (lệnh nhiều phiên); lịch chỉ chia phần còn lại. 0 với lệnh trong ngày. */
  baseQty: number
  /** Khoảng thời gian chạy (giây trong ngày). Chỉ TWAP, VWAP; POV không có khung giờ. */
  startSec: number | null
  endSec: number | null
  /** Chu kỳ chia lệnh (giây). Chỉ TWAP. */
  intervalSec: number | null
  /** Tỷ lệ tham gia thị trường (%). Chỉ POV. */
  participationPct: number | null
  /** Trần tham gia mỗi nhịp (%). Chỉ POV. */
  maxPct: number | null
}

const paramOf = (parameters: StrategyParameter[], code: string) =>
  parameters.find((item) => item.parameter_code === code)?.parameter_value

function numberOf(parameters: StrategyParameter[], code: string): number | null {
  const raw = paramOf(parameters, code)
  if (raw === undefined || raw === '') return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

/**
 * Dựng AlgoSpec từ lệnh cha và tham số. null khi không phải TWAP/VWAP/POV hoặc thiếu tham số bắt buộc
 * (khi đó không có lịch để so sánh).
 */
export function specFromOrder(order: ParentOrder, parameters: StrategyParameter[], baseQty = 0): AlgoSpec | null {
  const kind = order.strategy_type
  if (!isAlgoKind(kind)) return null
  const base = { kind, totalQty: order.total_qty, baseQty }

  if (kind === 'POV') {
    const participationPct = numberOf(parameters, 'participation_pct')
    if (participationPct === null) return null
    return {
      ...base,
      startSec: null,
      endSec: null,
      intervalSec: null,
      participationPct,
      maxPct: numberOf(parameters, 'max_pct'),
    }
  }

  const startSec = parseTimeToSeconds(paramOf(parameters, 'start_time') ?? '')
  const endSec = parseTimeToSeconds(paramOf(parameters, 'end_time') ?? '')
  if (startSec === null || endSec === null || endSec <= startSec) return null
  const intervalMin = numberOf(parameters, 'interval_min')
  if (kind === 'TWAP' && (intervalMin === null || intervalMin <= 0)) return null
  return {
    ...base,
    startSec,
    endSec,
    intervalSec: kind === 'TWAP' && intervalMin !== null ? intervalMin * 60 : null,
    participationPct: null,
    maxPct: null,
  }
}
