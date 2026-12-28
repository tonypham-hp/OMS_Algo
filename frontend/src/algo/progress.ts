// Chỉ số tiến độ của lệnh thuật toán: % đã khớp thực tế so với % kỳ vọng theo lịch. Hàm thuần.

export type ProgressState =
  /** Không có lịch để so sánh (thiếu tham số, hoặc POV chưa biết KL thị trường). */
  | 'NO_PLAN'
  /** Chưa tới giờ bắt đầu, chưa khớp gì. */
  | 'NOT_STARTED'
  | 'AHEAD'
  | 'ON_TRACK'
  | 'BEHIND'
  /** Đã khớp đủ tổng KL. */
  | 'DONE'

export interface ProgressInput {
  totalQty: number
  executedQty: number
  /** KL lũy kế kỳ vọng tại thời điểm hiện tại (expectedQtyAt). null = không có lịch. */
  expectedQty: number | null
  /** Lệch trong khoảng ±này (điểm phần trăm) là đúng lịch. */
  tolerancePct: number
}

export interface AlgoProgress {
  state: ProgressState
  /** % đã khớp thực tế / tổng KL, làm tròn 2 chữ số. */
  actualPct: number
  /** % kỳ vọng theo lịch / tổng KL. null khi không có lịch. */
  expectedPct: number | null
  /** actualPct - expectedPct (điểm phần trăm). Dương = vượt lịch, âm = chậm lịch. null khi không có lịch. */
  gapPct: number | null
  /** executedQty - expectedQty (CP). */
  gapQty: number | null
}

const round2 = (value: number) => Math.round(value * 100) / 100

export const PROGRESS_LABELS: Record<ProgressState, string> = {
  NO_PLAN: 'Không có lịch',
  NOT_STARTED: 'Chưa bắt đầu',
  AHEAD: 'Vượt lịch',
  ON_TRACK: 'Đúng lịch',
  BEHIND: 'Chậm lịch',
  DONE: 'Đã khớp đủ',
}

/**
 * Tiến độ so với lịch. Quy ước:
 * - Đủ KL thì DONE, bất kể lịch.
 * - Không có lịch thì NO_PLAN (chỉ có % thực tế).
 * - Lịch kỳ vọng 0 và chưa khớp gì thì NOT_STARTED.
 * - Còn lại so gap = actual% - expected%: > +tolerance là AHEAD, < -tolerance là BEHIND, ngược lại ON_TRACK
 *   (đúng bằng ngưỡng vẫn là ON_TRACK).
 */
export function computeProgress({ totalQty, executedQty, expectedQty, tolerancePct }: ProgressInput): AlgoProgress {
  const toPct = (qty: number) => (totalQty > 0 ? round2((qty / totalQty) * 100) : 0)
  const actualPct = toPct(executedQty)
  if (totalQty > 0 && executedQty >= totalQty) {
    return { state: 'DONE', actualPct, expectedPct: expectedQty === null ? null : toPct(expectedQty), gapPct: null, gapQty: null }
  }
  if (expectedQty === null) return { state: 'NO_PLAN', actualPct, expectedPct: null, gapPct: null, gapQty: null }

  const expectedPct = toPct(expectedQty)
  const gapPct = round2(actualPct - expectedPct)
  const gapQty = executedQty - expectedQty
  let state: ProgressState
  if (expectedQty === 0 && executedQty === 0) state = 'NOT_STARTED'
  else if (gapPct > tolerancePct) state = 'AHEAD'
  else if (gapPct < -tolerancePct) state = 'BEHIND'
  else state = 'ON_TRACK'
  return { state, actualPct, expectedPct, gapPct, gapQty }
}
