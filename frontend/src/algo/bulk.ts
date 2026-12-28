import { STRATEGIES } from '@/config/strategies'
import type { ParentOrder, StrategyParameter } from '@/types'
import { ALGO_ACTION_LABELS, algoActionAvailability, type AlgoAction } from './controls'

// Sửa hàng loạt (Đợt 14.5): chọn nhiều lệnh thuật toán, áp MỘT thay đổi chung cho cả nhóm. Hàm thuần: lập kế hoạch
// (planBulkEdit) tách khỏi thực thi (executeBulkPlan nhận hàm thực thi từ ngoài), nên test không cần UI hay engine.

export type BulkChange =
  | { kind: 'PAUSE' }
  | { kind: 'RESUME' }
  | { kind: 'TERMINATE' }
  /** Đổi tỷ lệ tham gia của lệnh POV; `maxPct` không có thì giữ trần hiện tại của từng lệnh. */
  | { kind: 'SET_POV'; participationPct: number; maxPct?: number }

export interface BulkTarget {
  id: string
  strategy_type: ParentOrder['strategy_type']
  status: ParentOrder['status']
  /** Trần tham gia hiện tại (%) của lệnh POV. */
  maxPct: number | null
}

export interface BulkOp {
  id: string
  change: BulkChange
}

export interface BulkSkip {
  id: string
  reason: string
}

export interface BulkPlan {
  /** Chỉ gồm lệnh ĐƯỢC CHỌN và hợp lệ, theo thứ tự chọn. */
  ops: BulkOp[]
  skipped: BulkSkip[]
  /** Thay đổi không hợp lệ (vd tỷ lệ ngoài 1–100): không có thao tác nào. */
  error: string | null
}

const POV_FIELDS = STRATEGIES.POV.fields
const rangeOf = (name: 'participation_pct' | 'max_pct') => {
  const field = POV_FIELDS.find((item) => item.name === name)
  return { min: field?.min ?? 1, max: field?.max ?? 100 }
}

const isWholeInRange = (value: number, range: { min: number; max: number }) =>
  Number.isInteger(value) && value >= range.min && value <= range.max

/** Lỗi của thay đổi POV (độc lập với từng lệnh), null nếu hợp lệ. */
export function validatePovChange(change: { participationPct: number; maxPct?: number }): string | null {
  const participation = rangeOf('participation_pct')
  if (!isWholeInRange(change.participationPct, participation)) {
    return `Tỷ lệ tham gia phải là số nguyên từ ${participation.min} đến ${participation.max}%.`
  }
  if (change.maxPct !== undefined) {
    const max = rangeOf('max_pct')
    if (!isWholeInRange(change.maxPct, max)) return `Tỷ lệ tối đa phải là số nguyên từ ${max.min} đến ${max.max}%.`
    if (change.maxPct < change.participationPct) return 'Tỷ lệ tối đa không được nhỏ hơn tỷ lệ tham gia.'
  }
  return null
}

const ACTION_OF: Record<'PAUSE' | 'RESUME' | 'TERMINATE', AlgoAction> = { PAUSE: 'PAUSE', RESUME: 'RESUME', TERMINATE: 'TERMINATE' }

/** Lý do một lệnh không áp được thay đổi này; null nếu áp được. */
function blockReason(target: BulkTarget, change: BulkChange): string | null {
  if (change.kind !== 'SET_POV') {
    const availability = algoActionAvailability(target, ACTION_OF[change.kind])
    return availability.allowed ? null : (availability.reason ?? `Không ${ALGO_ACTION_LABELS[ACTION_OF[change.kind]].toLowerCase()} được`)
  }
  if (target.strategy_type !== 'POV') return 'Chỉ lệnh POV có tỷ lệ tham gia'
  if (target.status === 'COMPLETED' || target.status === 'CANCELLED' || target.status === 'EXPIRED' || target.status === 'CANCEL_PENDING') {
    return 'Lệnh đã kết thúc hoặc đang chờ hủy'
  }
  const cap = change.maxPct ?? target.maxPct
  if (cap !== null && change.participationPct > cap) return `Tỷ lệ tham gia vượt trần hiện tại ${cap}%`
  return null
}

/**
 * Lập kế hoạch sửa hàng loạt. Chỉ lệnh có trong `selectedIds` mới có thể có thao tác; mỗi lệnh được kiểm riêng,
 * lệnh không áp được vào `skipped` kèm lý do (không làm hỏng cả nhóm). Id chọn trùng chỉ tính một lần.
 */
export function planBulkEdit(orders: BulkTarget[], selectedIds: ReadonlyArray<string>, change: BulkChange): BulkPlan {
  if (change.kind === 'SET_POV') {
    const error = validatePovChange(change)
    if (error) return { ops: [], skipped: [], error }
  }
  const byId = new Map(orders.map((order) => [order.id, order]))
  const ops: BulkOp[] = []
  const skipped: BulkSkip[] = []
  for (const id of new Set(selectedIds)) {
    const target = byId.get(id)
    if (!target) {
      skipped.push({ id, reason: 'Không tìm thấy lệnh' })
      continue
    }
    const reason = blockReason(target, change)
    if (reason) skipped.push({ id, reason })
    else ops.push({ id, change })
  }
  return { ops, skipped, error: null }
}

export interface BulkResult {
  done: string[]
  failed: Array<{ id: string; message: string }>
}

/**
 * Thực thi kế hoạch lần lượt từng lệnh. Một lệnh lỗi (engine từ chối) không dừng các lệnh còn lại: lỗi được gom vào
 * `failed`. `run` là hàm gọi API/engine thật, được truyền từ ngoài.
 */
export async function executeBulkPlan(plan: BulkPlan, run: (op: BulkOp) => Promise<unknown>): Promise<BulkResult> {
  const result: BulkResult = { done: [], failed: [] }
  for (const op of plan.ops) {
    try {
      await run(op)
      result.done.push(op.id)
    } catch (error) {
      result.failed.push({ id: op.id, message: error instanceof Error ? error.message : String(error) })
    }
  }
  return result
}

export interface PovParamResult {
  parameters: StrategyParameter[]
  error: string | null
}

const upsert = (parameters: StrategyParameter[], code: string, value: number): StrategyParameter[] => {
  const next = String(value)
  return parameters.some((item) => item.parameter_code === code)
    ? parameters.map((item) => (item.parameter_code === code ? { ...item, parameter_value: next } : item))
    : [...parameters, { parameter_code: code, parameter_value: next, data_type: 'INTEGER' }]
}

/**
 * Áp thay đổi POV lên danh sách tham số của một lệnh (engine dùng khi nhận yêu cầu). Không đổi đầu vào.
 * Lỗi nếu tỷ lệ ngoài 1–100 hoặc tham gia vượt trần (trần mới hoặc trần hiện tại).
 */
export function applyPovParameters(
  parameters: StrategyParameter[],
  change: { participationPct: number; maxPct?: number },
): PovParamResult {
  const error = validatePovChange(change)
  if (error) return { parameters, error }
  const currentMax = Number(parameters.find((item) => item.parameter_code === 'max_pct')?.parameter_value)
  const cap = change.maxPct ?? (Number.isFinite(currentMax) ? currentMax : null)
  if (cap !== null && change.participationPct > cap) {
    return { parameters, error: `Tỷ lệ tham gia vượt trần hiện tại ${cap}%.` }
  }
  let next = upsert(parameters, 'participation_pct', change.participationPct)
  if (change.maxPct !== undefined) next = upsert(next, 'max_pct', change.maxPct)
  return { parameters: next, error: null }
}
