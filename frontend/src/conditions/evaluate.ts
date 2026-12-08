import { getSessionAt, parseTimeToSeconds } from '@/rules/session'
import type { RulePack } from '@/rules/types'
import type { Condition, ConditionDetail, ConditionGroup, ConditionOperator, ConditionSnapshot, EvalResult } from './types'

function compare(actual: number, operator: ConditionOperator, threshold: number): boolean {
  switch (operator) {
    case 'GTE': return actual >= threshold
    case 'LTE': return actual <= threshold
    case 'GT': return actual > threshold
    case 'LT': return actual < threshold
    case 'EQ': return actual === threshold
  }
}

/** Evaluate một điều kiện đơn với snapshot thị trường hiện tại. Hàm thuần. */
export function evaluateSingle(cond: Condition, snap: ConditionSnapshot): boolean {
  switch (cond.kind) {
    case 'PRICE':
    case 'TRAILING':
      return compare(snap.lastPrice, cond.operator, cond.value)

    case 'PRICE_CHANGE_PCT': {
      if (snap.prevClose === 0) return false
      const pct = ((snap.lastPrice - snap.prevClose) / snap.prevClose) * 100
      return compare(pct, cond.operator, cond.value)
    }

    case 'VOLUME':
      return compare(snap.volume, cond.operator, cond.value)

    case 'TIME_WINDOW': {
      const from = cond.validFrom ? parseTimeToSeconds(cond.validFrom) : null
      const to = cond.validTo ? parseTimeToSeconds(cond.validTo) : null
      if (from !== null && snap.secondsOfDay < from) return false
      if (to !== null && snap.secondsOfDay >= to) return false
      return true
    }
  }
}

/**
 * Evaluate toàn bộ nhóm điều kiện.
 * - Nếu `group.fired` → `{met: false}` ngay (one-shot lock).
 * - Session guard: chỉ xét trong CONTINUOUS, PERIODIC, PERIODIC_LOCK; ngoài phiên → `{met: false}`.
 * - Tất cả conditions phải đạt (AND).
 */
export function evaluateGroup(group: ConditionGroup, snap: ConditionSnapshot, rules: RulePack): EvalResult {
  if (group.fired) return { met: false, detail: [] }

  const session = getSessionAt(snap.secondsOfDay, rules)
  if (session !== 'CONTINUOUS' && session !== 'PERIODIC' && session !== 'PERIODIC_LOCK') {
    return { met: false, detail: [] }
  }

  const detail: ConditionDetail[] = []
  for (const cond of group.conditions) {
    detail.push({ conditionId: cond.id, met: evaluateSingle(cond, snap) })
  }

  return { met: detail.length > 0 && detail.every((d) => d.met), detail }
}
