// Đổi bản nháp thành dữ liệu của phiếu lệnh và kiểm tra bằng ĐÚNG luật của form đặt lệnh (không viết luật riêng).
// Hàm thuần: kết quả chỉ là dữ liệu; việc gửi lệnh nằm ở UI, sau khi người dùng bấm Xác nhận.
import { ruleMessage } from '@/explain/reasons'
import { validateOrderValues, type OrderFormValues, type OrderValidationContext } from '@/pages/PlaceOrder/orderSchema'
import { buildRuleContext } from '@/rules/context'
import { blocking, validateOrder } from '@/rules/validate'
import type { LotKind } from '@/rules/types'
import type { StrategyType } from '@/types'
import type { OrderDraft } from './types'

export interface DraftCheck {
  /** Dữ liệu phiếu lệnh nếu hệ thống nhận được loại lệnh này; null nếu chưa nhận (xem `blocker`). */
  values: OrderFormValues | null
  /** Lỗi theo luật đặt lệnh (giá, bước giá, lô, phiên, ...): chặn nút Xác nhận. */
  errors: string[]
  /** Lý do hệ thống hiện chưa gửi được loại lệnh này, dù đã hiểu đúng. Null nếu gửi được. */
  blocker: string | null
}

const lotOf = (qty: number): LotKind => (qty > 0 && qty < 100 ? 'ODD' : 'ROUND')

/** Lệnh điều kiện theo hướng giá: Stop Limit khi đi theo đà (mua khi giá lên, bán khi giá xuống), Take Profit khi ngược đà. */
export function conditionalStrategy(draft: Pick<OrderDraft, 'side' | 'condition'>): StrategyType | null {
  if (!draft.condition) return null
  const down = draft.condition.operator === 'LT' || draft.condition.operator === 'LTE'
  const up = draft.condition.operator === 'GT' || draft.condition.operator === 'GTE'
  if (!down && !up) return null
  const buy = draft.side === 'BUY'
  return buy === up ? 'STOP_LIMIT' : 'TAKE_PROFIT'
}

/** Dữ liệu phiếu lệnh của bản nháp; null với loại lệnh hệ thống chưa nhận. */
export function draftToFormValues(draft: OrderDraft, accountNo: string): OrderFormValues | null {
  if (draft.priceType !== 'LO' || draft.price === null) return null
  const base: OrderFormValues = {
    account_no: accountNo,
    symbol: draft.symbol,
    side: draft.side,
    strategy_type: 'LIMIT',
    total_qty: draft.qty,
    persistence_mode: 'DAY',
    limit_price: draft.price,
    ...(lotOf(draft.qty) === 'ODD' ? { lot_type: 'ODD' as const } : {}),
  }
  if (!draft.condition) return base
  const strategy = conditionalStrategy(draft)
  if (!strategy) return null
  return { ...base, strategy_type: strategy, trigger_price: draft.condition.value }
}

const TYPE_BLOCKER = (type: string) =>
  `Hệ thống hiện chỉ nhận lệnh LO có giá (kể cả lệnh điều kiện), chưa nhận ${type} đặt trực tiếp. Bản nháp đã được kiểm tra theo luật phiên; hãy đặt lệnh LO kèm giá hoặc dùng phiếu lệnh.`

export function checkDraft(draft: OrderDraft, accountNo: string, context: OrderValidationContext): DraftCheck {
  if (draft.priceType !== 'LO') {
    const quote = context.getQuote(draft.symbol)
    const errors: string[] = []
    if (!quote) errors.push('Mã chứng khoán không hợp lệ')
    else {
      const rule = buildRuleContext(quote, context.today)
      const orderType = draft.priceType === 'MP' ? 'MTL' : draft.priceType
      const violations = validateOrder(
        { side: draft.side, orderType, price: null, qty: draft.qty, lot: lotOf(draft.qty), immediate: true },
        rule.rules,
        context.getSession?.(draft.symbol) ?? 'CONTINUOUS',
        rule.symbol,
        context.getAccount?.(accountNo) ?? { isForeign: false },
      )
      errors.push(...new Set(blocking(violations).map(ruleMessage)))
    }
    return { values: null, errors, blocker: TYPE_BLOCKER(draft.priceType) }
  }
  if (draft.condition && !conditionalStrategy(draft)) {
    return { values: null, errors: [], blocker: 'Điều kiện "bằng" một mức giá chưa hỗ trợ. Hãy dùng "xuống dưới" hoặc "lên trên".' }
  }
  const values = draftToFormValues(draft, accountNo)
  if (!values) return { values: null, errors: ['Bản nháp chưa đủ giá để đặt lệnh'], blocker: null }
  return { values, errors: [...new Set(validateOrderValues(values, context).map((error) => error.message))], blocker: null }
}
