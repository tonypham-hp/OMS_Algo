/**
 * Sinh mô tả tiếng Việt cho một điều kiện cảnh báo. Pure function, không phụ thuộc state.
 */
import type { Condition, ConditionGroup } from './types'

function n(value: number): string {
  return value.toLocaleString('vi-VN')
}

/** Mô tả một điều kiện đơn thành câu tiếng Việt. */
export function describeCondition(cond: Condition): string {
  const sym = cond.symbol
  switch (cond.kind) {
    case 'PRICE': {
      if (cond.operator === 'GTE' || cond.operator === 'GT') {
        const eq = cond.operator === 'GTE' ? ' trở lên' : ''
        return `Giá ${sym} ≥ ${n(cond.value)}đ${eq}`
      }
      if (cond.operator === 'LTE' || cond.operator === 'LT') {
        return `Giá ${sym} ≤ ${n(cond.value)}đ`
      }
      return `Giá ${sym} = ${n(cond.value)}đ`
    }
    case 'PRICE_CHANGE_PCT': {
      if (cond.operator === 'GTE' || cond.operator === 'GT') {
        return `${sym} tăng ≥ ${cond.value}%`
      }
      if (cond.operator === 'LTE' || cond.operator === 'LT') {
        return `${sym} giảm ≥ ${Math.abs(cond.value)}%`
      }
      return `${sym} thay đổi = ${cond.value}%`
    }
    case 'VOLUME': {
      if (cond.operator === 'GTE' || cond.operator === 'GT') {
        return `${sym} khối lượng ≥ ${n(cond.value)}`
      }
      if (cond.operator === 'LTE' || cond.operator === 'LT') {
        return `${sym} khối lượng ≤ ${n(cond.value)}`
      }
      return `${sym} khối lượng = ${n(cond.value)}`
    }
    case 'TIME_WINDOW': {
      const from = cond.validFrom ?? '?'
      const to = cond.validTo ?? '?'
      return `Trong khung giờ ${from}–${to}`
    }
    case 'TRAILING':
      return `Trailing stop ${sym} cách ${n(cond.value)}đ`
    default:
      return `Điều kiện không xác định`
  }
}

/** Mô tả toàn bộ nhóm điều kiện (AND-joined). */
export function describeGroup(group: ConditionGroup): string {
  if (group.conditions.length === 0) return 'Không có điều kiện'
  const parts = group.conditions.map(describeCondition)
  return parts.join(' và ')
}
