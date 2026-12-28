import type { ChildOrder, ParentOrder, StrategyParameter } from '@/types'
import { detectExceptions, type AlgoException } from './exceptions'
import { computeProgress, type AlgoProgress } from './progress'
import { expectedQtyAt } from './schedule'
import type { AlgoThresholds } from './thresholds'
import { specFromOrder, type AlgoSpec } from './types'

// Dòng của blotter lệnh thuật toán (Đợt 14.2): lệnh cha + lệnh con + chỉ số tiến độ + ngoại lệ. Hàm thuần.

/** Dữ liệu một lệnh thuật toán do API `/api/algo/overview` trả về. */
export interface AlgoOverviewItem {
  order: ParentOrder
  parameters: StrategyParameter[]
  children: ChildOrder[]
  /** KL khớp toàn thị trường từ lúc đặt lệnh (chỉ POV cần để tính kỳ vọng). null khi không có. */
  market_volume: number | null
}

export interface AlgoRow {
  id: string
  order: ParentOrder
  spec: AlgoSpec | null
  children: ChildOrder[]
  /** KL lũy kế kỳ vọng tại thời điểm hiện tại; null khi không có lịch. */
  expectedQty: number | null
  progress: AlgoProgress
  exceptions: AlgoException[]
}

/**
 * KL kỳ vọng của một lệnh tại `nowSec`. Lệnh đã hủy/hết hạn không còn lịch (null); lệnh đã khớp đủ thì = tổng KL.
 */
export function expectedQtyOf(item: AlgoOverviewItem, spec: AlgoSpec | null, nowSec: number): number | null {
  const { order } = item
  if (order.status === 'COMPLETED') return order.total_qty
  if (order.status === 'CANCELLED' || order.status === 'EXPIRED' || spec === null) return null
  return expectedQtyAt(spec, nowSec, item.market_volume ?? undefined)
}

export function buildAlgoRows(items: AlgoOverviewItem[], nowSec: number, thresholds: AlgoThresholds): AlgoRow[] {
  const rows = items.map((item): AlgoRow => {
    const spec = specFromOrder(item.order, item.parameters)
    const expectedQty = expectedQtyOf(item, spec, nowSec)
    const progress = computeProgress({
      totalQty: item.order.total_qty,
      executedQty: item.order.executed_qty,
      expectedQty,
      tolerancePct: thresholds.onTrackTolerancePct,
    })
    return { id: item.order.parent_order_id, order: item.order, spec, children: item.children, expectedQty, progress, exceptions: [] }
  })
  const byOrder = new Map<string, AlgoException[]>()
  for (const exception of detectExceptions(
    rows.map((row) => ({ order: row.order, children: row.children, progress: row.progress })),
    thresholds,
  )) {
    byOrder.set(exception.orderId, [...(byOrder.get(exception.orderId) ?? []), exception])
  }
  return rows.map((row) => ({ ...row, exceptions: byOrder.get(row.id) ?? [] }))
}
