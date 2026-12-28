import { REASON_TEXT } from '@/explain/reasonText'
import { formatNumber } from '@/lib/format'
import type { ChildOrder, ParentOrder } from '@/types'
import { isTerminalStatus } from '@/utils/orderActions'
import type { AlgoProgress } from './progress'
import type { AlgoThresholds } from './thresholds'

// Hàng đợi ngoại lệ (Đợt 14.4): lệnh thuật toán đang lệch lịch quá ngưỡng hoặc bị lỗi, cần người dùng chú ý. Hàm thuần.

export type AlgoExceptionCode =
  /** Chậm lịch từ ngưỡng `behindExceptionPct` trở lên. */
  | 'BEHIND_SCHEDULE'
  /** Hệ thống tạm dừng lệnh (giá ngoài biên độ, dữ liệu trễ, kill switch, mã tạm ngừng...). */
  | 'SYSTEM_PAUSED'
  /** Có lệnh con bị Core từ chối hoặc chưa rõ trạng thái (chờ đối soát). */
  | 'CHILD_ERROR'

export type ExceptionSeverity = 'error' | 'warn'

export interface AlgoException {
  orderId: string
  code: AlgoExceptionCode
  severity: ExceptionSeverity
  message: string
}

export interface ExceptionInput {
  order: Pick<ParentOrder, 'parent_order_id' | 'status' | 'reason_code' | 'symbol'>
  children: Array<Pick<ChildOrder, 'status'>>
  progress: AlgoProgress
}

/**
 * Các ngoại lệ của MỘT lệnh. Quy ước:
 * - Lệnh đã kết thúc (COMPLETED, CANCELLED, EXPIRED) không có ngoại lệ.
 * - Người dùng tự tạm dừng (PAUSED_USER) là chủ ý, không báo "chậm lịch" (vẫn báo lỗi lệnh con nếu có).
 * - Hệ thống tạm dừng là lỗi (severity error). Lệnh con REJECTED/UNKNOWN cũng là lỗi.
 * - Chậm lịch là cảnh báo (warn); chậm gấp đôi ngưỡng trở lên là lỗi (error).
 * - Chậm đúng bằng ngưỡng thì vào hàng đợi (>= ngưỡng).
 */
export function detectOrderExceptions(input: ExceptionInput, thresholds: AlgoThresholds): AlgoException[] {
  const { order, children, progress } = input
  if (isTerminalStatus(order.status)) return []
  const orderId = order.parent_order_id
  const found: AlgoException[] = []

  if (order.status === 'PAUSED_SYSTEM') {
    const why = order.reason_code ? REASON_TEXT[order.reason_code] : 'Hệ thống tạm dừng lệnh.'
    found.push({ orderId, code: 'SYSTEM_PAUSED', severity: 'error', message: `Hệ thống tạm dừng lệnh: ${why}` })
  }

  const broken = children.filter((child) => child.status === 'REJECTED' || child.status === 'UNKNOWN').length
  if (broken > 0) {
    found.push({ orderId, code: 'CHILD_ERROR', severity: 'error', message: `${broken} lệnh con bị từ chối hoặc chưa rõ trạng thái, cần xem lại.` })
  }

  const gap = progress.gapPct
  if (order.status !== 'PAUSED_USER' && progress.state === 'BEHIND' && gap !== null && gap <= -thresholds.behindExceptionPct) {
    const behindQty = Math.abs(progress.gapQty ?? 0)
    found.push({
      orderId,
      code: 'BEHIND_SCHEDULE',
      severity: gap <= -2 * thresholds.behindExceptionPct ? 'error' : 'warn',
      message: `Chậm lịch ${String(Math.abs(gap)).replace('.', ',')} điểm % (thiếu ${formatNumber(behindQty)} CP so với kỳ vọng).`,
    })
  }
  return found
}

const SEVERITY_ORDER: Record<ExceptionSeverity, number> = { error: 0, warn: 1 }

/** Ngoại lệ của nhiều lệnh, lỗi lên trước cảnh báo, cùng mức thì giữ thứ tự đầu vào. */
export function detectExceptions(inputs: ExceptionInput[], thresholds: AlgoThresholds): AlgoException[] {
  return inputs
    .flatMap((input) => detectOrderExceptions(input, thresholds))
    .map((exception, index) => ({ exception, index }))
    .sort((a, b) => SEVERITY_ORDER[a.exception.severity] - SEVERITY_ORDER[b.exception.severity] || a.index - b.index)
    .map((entry) => entry.exception)
}
