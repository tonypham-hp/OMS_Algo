import type { RulePack } from '@/rules/types'
import type { OrderCondition, Side } from '@/types'
import { evaluateGroup } from './evaluate'
import type { Condition, ConditionGroup, ConditionOperator, ConditionSnapshot } from './types'

/**
 * Ánh xạ `(condition_type, side)` → toán tử so sánh, giữ đúng hành vi của `isConditionHit`:
 * - STOP / TRAILING_STOP: BUY → GTE (giá tăng tới ngưỡng), SELL → LTE (giá giảm tới ngưỡng).
 * - TAKE_PROFIT / HUNT / các loại khác: SELL → GTE, BUY → LTE.
 */
function operatorFor(conditionType: string, side: Side): ConditionOperator {
  const hitsWhenRising = conditionType === 'STOP' || conditionType === 'TRAILING_STOP' ? side === 'BUY' : side === 'SELL'
  return hitsWhenRising ? 'GTE' : 'LTE'
}

/** Chuyển một `OrderCondition` (kiểu ERD) thành `ConditionGroup` để evaluate. */
export function orderConditionToGroup(cond: OrderCondition, side: Side): ConditionGroup {
  const condition: Condition = {
    id: cond.condition_id,
    kind: cond.condition_type === 'TRAILING_STOP' ? 'TRAILING' : 'PRICE',
    symbol: '',
    operator: operatorFor(cond.condition_type, side),
    value: cond.trigger_price ?? 0,
  }
  return {
    id: cond.condition_id,
    conditions: [condition],
    action: 'SEND_ORDER',
    fired: cond.status !== 'ACTIVE',
  }
}

/**
 * Kiểm một `OrderCondition` với giá hiện tại và phiên.
 * Trả `true` nếu điều kiện đạt và engine nên kích hoạt.
 * `trigger_price === null` (Trailing chưa tính được) → luôn `false`.
 */
export function checkOrderCondition(
  cond: OrderCondition,
  side: Side,
  snap: ConditionSnapshot,
  rules: RulePack,
): boolean {
  if (cond.trigger_price === null) return false
  const group = orderConditionToGroup(cond, side)
  const snapWithValue: ConditionSnapshot = { ...snap, lastPrice: snap.lastPrice }
  return evaluateGroup(group, snapWithValue, rules).met
}
