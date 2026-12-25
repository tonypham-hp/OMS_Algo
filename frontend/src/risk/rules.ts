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

const priceOfPosition = (position: { symbol: string; avg_cost: number }, ctx: RiskContext): number =>
  ctx.prices[position.symbol] ?? position.avg_cost

/** Tổng danh mục của tài khoản: giá trị thị trường của các vị thế cộng tiền khả dụng. */
export function portfolioValue(accountNo: string, ctx: RiskContext): number {
  const positions = ctx.positions
    .filter((position) => position.account_no === accountNo)
    .reduce((sum, position) => sum + position.qty * priceOfPosition(position, ctx), 0)
  return positions + Math.max(0, ctx.availableCash)
}

/**
 * Luật 3: tỷ trọng của mã trên tổng danh mục SAU lệnh mua, tính cả vị thế đang giữ và phần mua còn treo.
 * Mua bằng tiền không làm đổi tổng danh mục (tiền khả dụng chuyển thành cổ phiếu) nên mẫu số giữ nguyên;
 * mẫu số không bao giờ nhỏ hơn giá trị vị thế sau lệnh để tỷ trọng không vượt 100%. Lệnh bán chỉ làm giảm
 * tỷ trọng nên không bao giờ vi phạm: báo mức hiện tại để hiển thị.
 */
export function checkPositionConcentration(order: RiskOrder, ctx: RiskContext): RiskCheckResult {
  const heldPosition = ctx.positions.find((position) => position.account_no === order.account_no && position.symbol === order.symbol)
  const held = heldPosition?.qty ?? 0
  const pendingBuy = openOrdersOf(order, ctx)
    .filter((item) => item.symbol === order.symbol && item.side === 'BUY')
    .reduce((sum, item) => sum + remainingQty(item), 0)
  const qty = Number.isFinite(order.qty) && order.qty > 0 ? order.qty : 0
  // Giá định giá: giá lệnh, không có thì giá khớp gần nhất, không có nữa thì giá vốn của vị thế đang giữ.
  const price = Number.isFinite(order.price) && order.price > 0 ? order.price : (ctx.prices[order.symbol] ?? heldPosition?.avg_cost ?? 0)
  const nav = portfolioValue(order.account_no, ctx)
  const max = ctx.limits.maxConcentrationPct

  const symbolQty = order.side === 'BUY' ? held + pendingBuy + qty : held
  const value = symbolQty * price
  const denominator = Math.max(nav, value)
  const used = denominator > 0 ? (value / denominator) * 100 : 0
  const rounded = Math.round(used * 100) / 100

  if (order.side === 'SELL') return { rule: 'POSITION_CONCENTRATION', status: 'pass', used: rounded, limit: max, ratio: max > 0 ? rounded / max : 0, violation: null }
  return evaluateUsage('POSITION_CONCENTRATION', rounded, max, ctx.limits.warnRatio, () => ({
    code: 'RISK_POSITION_CONCENTRATION',
    field: 'qty',
    params: { symbol: order.symbol, used: rounded, max, value },
  }))
}

/** Lệnh thăm dò (KL 0) chỉ đo mức đang dùng, không tính thêm một lệnh mới. */
const newOrderCount = (order: Pick<RiskOrder, 'qty'>): number => (order.qty > 0 ? 1 : 0)

/** Luật 4a: số lệnh đang mở của một mã (cùng tài khoản), tính cả lệnh mới. */
export function checkMaxOpenOrdersPerSymbol(order: RiskOrder, ctx: RiskContext): RiskCheckResult {
  const count = openOrdersOf(order, ctx).filter((item) => item.symbol === order.symbol).length + newOrderCount(order)
  const max = ctx.limits.maxOpenOrdersPerSymbol
  return evaluateUsage('MAX_OPEN_ORDERS_SYMBOL', count, max, ctx.limits.warnRatio, () => ({
    code: 'RISK_MAX_OPEN_ORDERS_SYMBOL',
    field: 'symbol',
    params: { symbol: order.symbol, count, max },
  }))
}

/** Luật 4b: số lệnh đang mở của cả tài khoản, tính cả lệnh mới. */
export function checkMaxOpenOrdersPerAccount(order: RiskOrder, ctx: RiskContext): RiskCheckResult {
  const count = openOrdersOf(order, ctx).length + newOrderCount(order)
  const max = ctx.limits.maxOpenOrdersPerAccount
  return evaluateUsage('MAX_OPEN_ORDERS_ACCOUNT', count, max, ctx.limits.warnRatio, () => ({
    code: 'RISK_MAX_OPEN_ORDERS_ACCOUNT',
    field: 'account',
    params: { account: order.account_no, count, max },
  }))
}

/** Tiền đang bị các lệnh mua đang mở giữ lại: phần còn lại chưa khớp × giá (giá giới hạn, không có thì giá khớp gần nhất). */
export function reservedCash(accountNo: string, ctx: RiskContext): number {
  return openOrdersOf({ account_no: accountNo }, ctx)
    .filter((item) => item.side === 'BUY')
    .reduce((sum, item) => sum + remainingQty(item) * priceOfOpenOrder(item, ctx), 0)
}

/**
 * Luật 5: sức mua. Lệnh mua cần giá trị lệnh cộng tiền đã bị lệnh mua đang treo giữ, không vượt tiền khả dụng.
 * Lệnh bán không dùng sức mua nên luôn đạt. Chưa tính phí giao dịch và tiền chờ về (chưa có dữ liệu).
 */
export function checkBuyingPower(order: RiskOrder, ctx: RiskContext): RiskCheckResult {
  const reserved = reservedCash(order.account_no, ctx)
  const available = Math.max(0, ctx.availableCash)
  if (order.side === 'SELL') {
    return { rule: 'BUYING_POWER', status: 'pass', used: reserved, limit: available, ratio: available > 0 ? reserved / available : 0, violation: null }
  }
  const value = orderValue(order)
  const required = reserved + value
  return evaluateUsage('BUYING_POWER', required, available, ctx.limits.warnRatio, () => ({
    code: 'RISK_BUYING_POWER',
    field: 'account',
    params: { value, reserved, required, available },
  }))
}
