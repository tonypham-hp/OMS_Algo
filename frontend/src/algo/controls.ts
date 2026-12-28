import type { ParentOrder, ParentOrderStatus } from '@/types'
import { isRunningStatus, isTerminalStatus } from '@/utils/orderActions'

// Điều khiển lệnh thuật toán (Đợt 14.4): Tạm dừng / Tiếp tục / Kết thúc sớm. Hàm thuần mô tả LUẬT: thao tác nào được phép
// ở trạng thái nào và trạng thái sau đó là gì. Việc thật (dừng/sinh lệnh con) do engine làm: pauseOrder, resumeOrder,
// cancelOrder; test integration (controls.test.ts) kiểm engine đúng với bảng luật này.

export type AlgoAction = 'PAUSE' | 'RESUME' | 'TERMINATE'

export const ALGO_ACTION_LABELS: Record<AlgoAction, string> = {
  PAUSE: 'Tạm dừng',
  RESUME: 'Tiếp tục',
  TERMINATE: 'Kết thúc sớm',
}

export interface AlgoActionAvailability {
  allowed: boolean
  /** Lý do bị khóa (hiện khi rê chuột vào nút). */
  reason?: string
}

type OrderState = Pick<ParentOrder, 'status' | 'executed_qty'>

/** Engine chỉ sinh lệnh con mới khi lệnh đang chạy (ACTIVE, PARTIALLY_EXECUTED). */
export function generatesChildren(status: ParentOrderStatus): boolean {
  return isRunningStatus(status)
}

export function algoActionAvailability(order: Pick<ParentOrder, 'status'>, action: AlgoAction): AlgoActionAvailability {
  const { status } = order
  switch (action) {
    case 'PAUSE':
      if (isRunningStatus(status)) return { allowed: true }
      return { allowed: false, reason: status === 'PAUSED_USER' ? 'Lệnh đã tạm dừng' : 'Chỉ tạm dừng được lệnh đang chạy' }
    case 'RESUME':
      if (status === 'PAUSED_USER') return { allowed: true }
      // Hệ thống tạm dừng thì do vận hành mở lại (có kiểm tra kill switch, dữ liệu giá), không tiếp tục trực tiếp.
      return {
        allowed: false,
        reason: status === 'PAUSED_SYSTEM' ? 'Hệ thống tạm dừng lệnh: vận hành phải mở lại' : 'Chỉ tiếp tục được lệnh người dùng đã tạm dừng',
      }
    case 'TERMINATE':
      if (status === 'CANCEL_PENDING') return { allowed: false, reason: 'Lệnh đang chờ hủy' }
      if (isTerminalStatus(status)) return { allowed: false, reason: 'Lệnh đã kết thúc' }
      return { allowed: true }
  }
}

/**
 * Trạng thái lệnh sau thao tác (khi thao tác được phép):
 * - Tạm dừng: PAUSED_USER, hủy các lệnh con đang chờ.
 * - Tiếp tục: ACTIVE nếu chưa khớp gì, PARTIALLY_EXECUTED nếu đã khớp một phần; chạy lại sinh lệnh con theo lịch.
 * - Kết thúc sớm: CANCELLED (phần đã khớp được giữ nguyên, phần còn lại bị hủy); nếu đã khớp đủ thì COMPLETED.
 * null nếu thao tác không được phép.
 */
export function statusAfter(order: OrderState & { total_qty?: number }, action: AlgoAction): ParentOrderStatus | null {
  if (!algoActionAvailability(order, action).allowed) return null
  switch (action) {
    case 'PAUSE':
      return 'PAUSED_USER'
    case 'RESUME':
      return order.executed_qty > 0 ? 'PARTIALLY_EXECUTED' : 'ACTIVE'
    case 'TERMINATE':
      return order.total_qty !== undefined && order.executed_qty >= order.total_qty ? 'COMPLETED' : 'CANCELLED'
  }
}
