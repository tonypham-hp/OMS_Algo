// Lệnh PRO (lệnh ưu tiên): hàm thuần kiểm phiên, lô và giá ưu tiên theo pack. Gọi thêm sau validateOrder.
import type { SessionCode, Side } from '@/types'
import type { LotKind, RuleViolation, RulePack, SymbolInfo } from './types'

export interface ProOrderInput {
  side: Side
  /** null: chưa có giá (ô giá đã báo thiếu riêng). */
  price: number | null
  lot: LotKind
}

/** Giá ưu tiên của lệnh PRO: mua tại giá trần, bán tại giá sàn. */
export function priorityPrice(side: Side, symbol: Pick<SymbolInfo, 'ceiling' | 'floor'>): number {
  return side === 'BUY' ? symbol.ceiling : symbol.floor
}

function violation(code: RuleViolation['code'], field: RuleViolation['field'], params: RuleViolation['params']): RuleViolation {
  return { code, field, severity: 'error', params }
}

/**
 * Kiểm lệnh PRO theo thứ tự: cờ tắt, phiên, lô, giá. Trả mọi vi phạm (rỗng là hợp lệ).
 * Bảng không khai `proOrder` thì không nhận PRO ở mọi phiên.
 */
export function validateProOrder(input: ProOrderInput, rules: RulePack, session: SessionCode, symbol: SymbolInfo): RuleViolation[] {
  const flag = rules.flags.PRO_ORDER
  if (flag && !flag.enabled) {
    return [violation('ORDER_TYPE_DISABLED', 'orderType', { orderType: 'PRO', board: rules.board, label: flag.label })]
  }
  const errors: RuleViolation[] = []
  const allowed = rules.proOrder?.sessions ?? []
  if (!allowed.includes(session)) {
    errors.push(violation('PRO_SESSION_NOT_ALLOWED', 'session', { session, board: rules.board, allowed: allowed.join(', ') }))
  }
  if (input.lot === 'ODD') errors.push(violation('PRO_ROUND_LOT_ONLY', 'qty', { lot: rules.lots.round }))
  if (input.price !== null) {
    const expected = priorityPrice(input.side, symbol)
    if (input.price !== expected) {
      errors.push(violation('PRO_PRICE_NOT_PRIORITY', 'price', { side: input.side, price: input.price, expected }))
    }
  }
  return errors
}
