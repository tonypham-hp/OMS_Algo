// Các luật rủi ro: mỗi luật là một hàm thuần (lệnh mới, ngữ cảnh) → kết quả. Không đọc store, không có hạn mức viết cứng.
import type { RuleCode, RuleField, RuleViolation } from '@/rules/types'
import type { ParentOrderStatus } from '@/types'
import type { RiskCheckResult, RiskContext, RiskOpenOrder, RiskOrder, RiskRuleId } from './types'

/** Trạng thái còn chiếm hạn mức: lệnh đang chạy, đang tạm dừng, hoặc chờ hủy (chưa chắc đã hủy được). */
const OPEN_STATUSES: ReadonlySet<ParentOrderStatus> = new Set([
  'ACTIVE',
  'PARTIALLY_EXECUTED',
  'PAUSED_USER',
  'PAUSED_SYSTEM',
  'CANCEL_PENDING',
])

export const isOpenOrder = (order: Pick<RiskOpenOrder, 'status'>): boolean => OPEN_STATUSES.has(order.status)

/** KL còn lại chưa khớp của một lệnh đang mở. */
export const remainingQty = (order: Pick<RiskOpenOrder, 'total_qty' | 'executed_qty'>): number =>
  Math.max(0, order.total_qty - order.executed_qty)

/** Giá để định giá: giá giới hạn của lệnh, không có thì giá khớp gần nhất của mã, không có nữa thì 0. */
export const priceOfOpenOrder = (order: RiskOpenOrder, ctx: RiskContext): number => order.limit_price ?? ctx.prices[order.symbol] ?? 0

/** Giá trị của lệnh mới. Giá hoặc KL không hợp lệ thì coi là 0 (các luật khác của form đã báo lỗi nhập). */
export function orderValue(order: Pick<RiskOrder, 'qty' | 'price'>): number {
  return Number.isFinite(order.qty) && Number.isFinite(order.price) && order.qty > 0 && order.price > 0 ? order.qty * order.price : 0
}

/** Lệnh đang mở của đúng tài khoản. */
export const openOrdersOf = (order: Pick<RiskOrder, 'account_no'>, ctx: RiskContext): RiskOpenOrder[] =>
  ctx.openOrders.filter((open) => open.account_no === order.account_no && isOpenOrder(open))

const pctOf = (ratio: number) => Math.round(ratio * 100)

/**
 * Dựng kết quả từ mức đã dùng và hạn mức. Vượt hạn mức (used > limit) là không đạt; đúng bằng hạn mức vẫn đạt vì
 * hạn mức là mức TỐI ĐA được phép. Dùng quá `warnRatio` mà chưa vượt thì cảnh báo mềm, vẫn cho gửi.
 */
export function evaluateUsage(
  rule: RiskRuleId,
  used: number,
  limit: number,
  warnRatio: number,
  build: (flags: { near: boolean; pct: number }) => { code: RuleCode; field: RuleField; params: RuleViolation['params'] },
): RiskCheckResult {
  const ratio = limit > 0 ? used / limit : used > 0 ? Infinity : 0
  const status = used > limit ? 'fail' : ratio > warnRatio ? 'warn' : 'pass'
  if (status === 'pass') return { rule, status, used, limit, ratio, violation: null }
  const { code, field, params } = build({ near: status === 'warn', pct: pctOf(ratio) })
  const violation: RuleViolation = {
    code,
    field,
    severity: status === 'fail' ? 'error' : 'warn',
    params: status === 'warn' ? { ...params, near: 1, pct: pctOf(ratio) } : params,
  }
  return { rule, status, used, limit, ratio, violation }
}

/** Luật 1: giá trị của một lệnh (KL × giá) không vượt hạn mức giá trị tối đa. */
export function checkMaxOrderValue(order: RiskOrder, ctx: RiskContext): RiskCheckResult {
  const value = orderValue(order)
  const max = ctx.limits.maxOrderValue
  return evaluateUsage('MAX_ORDER_VALUE', value, max, ctx.limits.warnRatio, () => ({
    code: 'RISK_MAX_ORDER_VALUE',
    field: 'qty',
    params: { value, max },
  }))
}

/**
 * Luật 2: KL của một mã, cộng dồn lệnh mới với phần còn lại chưa khớp của các lệnh đang mở cùng tài khoản, cùng mã,
 * cùng chiều. Hai chiều ngược nhau không cộng dồn vì không làm tăng rủi ro cùng một phía.
 */
export function checkMaxSymbolQty(order: RiskOrder, ctx: RiskContext): RiskCheckResult {
  const open = openOrdersOf(order, ctx)
    .filter((item) => item.symbol === order.symbol && item.side === order.side)
    .reduce((sum, item) => sum + remainingQty(item), 0)
  const qty = Number.isFinite(order.qty) && order.qty > 0 ? order.qty : 0
  const total = open + qty
  const max = ctx.limits.maxQtyPerSymbol
  return evaluateUsage('MAX_SYMBOL_QTY', total, max, ctx.limits.warnRatio, () => ({
    code: 'RISK_MAX_SYMBOL_QTY',
    field: 'qty',
    params: { symbol: order.symbol, qty, open, total, max },
  }))
}
