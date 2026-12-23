import { z } from 'zod'
import { STRATEGIES, type StrategyField, type StrategyFieldName } from '@/config/strategies'
import { DEFAULT_ORDER_RULES } from '@/config/systemParams'
import { formatNumber } from '@/lib/format'
import type { CreateOrderRequest, OrderRules, StrategyParameter, SymbolQuote } from '@/types'
import { formatClock } from '@/lib/format'
import { expirySeconds, marketOpenSeconds } from '@/rules/session'
import { ruleMessage } from '@/explain/reasons'
import { buildRuleContext, type RuleContext } from '@/rules/context'
import { defaultRules } from '@/rules/registry'
import type { AccountInfo, LotKind, OrderType } from '@/rules/types'
import { validateProOrder } from '@/rules/pro'
import { blocking, checkPrice, checkQty, validateOrder } from '@/rules/validate'
import type { SessionCode } from '@/types'
import { getTickSize, parseTimeToSeconds, rulesForQuote } from '@/utils/hose'
import { validateGtdDate } from '@/orders/gtdDate'

// Mọi trường đều để optional ở đây để luôn chạy hết phần kiểm tra bên dưới
// và báo được tất cả lỗi cùng lúc, thay vì dừng ở trường thiếu đầu tiên.
const orderFormShape = z.object({
  account_no: z.string(),
  symbol: z.string(),
  side: z.enum(['BUY', 'SELL']),
  strategy_type: z.enum([
    'STOP',
    'STOP_LIMIT',
    'TAKE_PROFIT',
    'TRAILING_STOP',
    'OCO',
    'BRACKET',
    'ICEBERG',
    'TWAP',
    'VWAP',
    'POV',
    'HUNT',
    'LIMIT',
    'PRO',
  ]),
  total_qty: z.number().optional(),
  lot_type: z.enum(['ROUND', 'ODD']).optional(),
  persistence_mode: z.enum(['DAY', 'GTD', 'MULTI_SESSION']),
  valid_to: z.string().optional(),
  limit_price: z.number().optional(),
  trigger_price: z.number().optional(),
  trailing_value: z.number().optional(),
  tp_price: z.number().optional(),
  sl_price: z.number().optional(),
  slice_qty: z.number().optional(),
  start_time: z.string().optional(),
  end_time: z.string().optional(),
  interval_min: z.number().optional(),
  participation_pct: z.number().optional(),
  max_pct: z.number().optional(),
  hunt_price: z.number().optional(),
  max_wait_min: z.number().optional(),
  max_levels: z.number().optional(),
  remainder_passive: z.number().optional(),
})

export type OrderFormValues = z.infer<typeof orderFormShape>

export interface OrderValidationContext {
  getQuote: (symbol: string) => SymbolQuote | undefined
  /** Ngày hiện tại, dạng YYYY-MM-DD. */
  today: string
  /** Luật đặt lệnh của cấu hình hệ thống. Không truyền thì dùng giá trị mặc định. */
  orderRules?: OrderRules
  /** Tài khoản có phải nhà đầu tư nước ngoài không (room ngoại). Không truyền: coi là trong nước. */
  getAccount?: (accountNo: string) => AccountInfo
  /** Phiên hiện tại của bảng giao dịch của mã. Không truyền thì bỏ qua luật phiên. */
  getSession?: (symbol: string) => SessionCode
}

export interface OrderFieldError {
  field: keyof OrderFormValues
  message: string
}

function isMissing(value: unknown) {
  return value === undefined || value === null || value === ''
}

/** Câu lỗi đầu tiên của bộ kiểm tra theo gói luật, hoặc null. */
const firstMessage = (violations: ReturnType<typeof checkPrice>) => (violations[0] ? ruleMessage(violations[0]) : null)

function validateField(
  field: StrategyField,
  value: number | string,
  totalQty: number | undefined,
  quote: SymbolQuote,
  rule: RuleContext,
): string | null {
  switch (field.kind) {
    case 'price':
      return firstMessage(checkPrice(value as number, rule.rules, rule.symbol))
    case 'money': {
      const money = value as number
      const { rules, secType } = rulesForQuote(quote)
      const tick = getTickSize(quote.ref_price, secType, rules)
      if (money <= 0) return `${field.label} phải lớn hơn 0`
      if (money % tick !== 0) return `${field.label} phải là bội số của bước giá ${formatNumber(tick)}đ`
      return null
    }
    case 'qty': {
      const error = firstMessage(checkQty(value as number, 'ROUND', rule.rules))
      if (error) return error
      if (totalQty !== undefined && (value as number) > totalQty) {
        return `${field.label} không được lớn hơn khối lượng đặt`
      }
      return null
    }
    case 'select': {
      const allowed = field.options?.some((option) => option.value === value) ?? false
      return allowed ? null : `${field.label}: lựa chọn không hợp lệ`
    }
    case 'number': {
      const number = value as number
      if (field.min !== undefined && number < field.min) return `${field.label} tối thiểu là ${field.min}`
      if (field.max !== undefined && number > field.max) return `${field.label} tối đa là ${field.max}`
      return null
    }
    case 'time': {
      const seconds = parseTimeToSeconds(value as string)
      if (seconds === null) return 'Giờ không hợp lệ'
      const { rules } = rulesForQuote(quote)
      const open = marketOpenSeconds(rules)
      const close = expirySeconds(rules)
      if (seconds < open || seconds > close) {
        return `Giờ phải nằm trong khoảng ${formatClock(open).slice(0, 5)} đến ${formatClock(close).slice(0, 5)}`
      }
      return null
    }
  }
}

/** Kiểm tra quan hệ giữa các trường. Chỉ gọi khi từng trường đã hợp lệ. */
function validateCrossFields(values: OrderFormValues, quote: SymbolQuote): OrderFieldError[] {
  const errors: OrderFieldError[] = []
  const add = (field: keyof OrderFormValues, message: string) => errors.push({ field, message })
  const isBuy = values.side === 'BUY'
  const last = quote.last_price
  const lastText = formatNumber(last)
  const { limit_price: limit, trigger_price: trigger, tp_price: tp, sl_price: sl } = values

  switch (values.strategy_type) {
    case 'STOP':
    case 'STOP_LIMIT':
      if (trigger !== undefined) {
        if (isBuy && trigger <= last) add('trigger_price', `Stop mua: giá kích hoạt phải cao hơn giá khớp ${lastText}`)
        if (!isBuy && trigger >= last) add('trigger_price', `Stop bán: giá kích hoạt phải thấp hơn giá khớp ${lastText}`)
      }
      break
    case 'TAKE_PROFIT':
      if (trigger !== undefined) {
        if (isBuy && trigger >= last) add('trigger_price', `Take Profit mua: giá kích hoạt phải thấp hơn giá khớp ${lastText}`)
        if (!isBuy && trigger <= last) add('trigger_price', `Take Profit bán: giá kích hoạt phải cao hơn giá khớp ${lastText}`)
      }
      break
    case 'OCO':
      if (tp !== undefined) {
        if (isBuy && tp >= last) add('tp_price', `OCO mua: giá chốt lời phải thấp hơn giá khớp ${lastText}`)
        if (!isBuy && tp <= last) add('tp_price', `OCO bán: giá chốt lời phải cao hơn giá khớp ${lastText}`)
      }
      if (sl !== undefined) {
        if (isBuy && sl <= last) add('sl_price', `OCO mua: giá cắt lỗ phải cao hơn giá khớp ${lastText}`)
        if (!isBuy && sl >= last) add('sl_price', `OCO bán: giá cắt lỗ phải thấp hơn giá khớp ${lastText}`)
      }
      break
    case 'BRACKET':
      if (limit !== undefined && tp !== undefined) {
        if (isBuy && tp <= limit) add('tp_price', 'Bracket mua: giá chốt lời phải cao hơn giá vào lệnh')
        if (!isBuy && tp >= limit) add('tp_price', 'Bracket bán: giá chốt lời phải thấp hơn giá vào lệnh')
      }
      if (limit !== undefined && sl !== undefined) {
        if (isBuy && sl >= limit) add('sl_price', 'Bracket mua: giá cắt lỗ phải thấp hơn giá vào lệnh')
        if (!isBuy && sl <= limit) add('sl_price', 'Bracket bán: giá cắt lỗ phải cao hơn giá vào lệnh')
      }
      break
    case 'HUNT':
      if (limit !== undefined && values.hunt_price !== undefined) {
        if (isBuy && limit < values.hunt_price) add('limit_price', 'HUNT mua: giá giới hạn không được thấp hơn giá săn')
        if (!isBuy && limit > values.hunt_price) add('limit_price', 'HUNT bán: giá giới hạn không được cao hơn giá săn')
      }
      break
    case 'TWAP':
    case 'VWAP': {
      const start = parseTimeToSeconds(values.start_time ?? '')
      const end = parseTimeToSeconds(values.end_time ?? '')
      if (start !== null && end !== null) {
        if (start >= end) add('end_time', 'Giờ kết thúc phải sau giờ bắt đầu')
        else if (values.interval_min !== undefined && values.interval_min * 60 > end - start) {
          add('interval_min', 'Chu kỳ không được dài hơn khoảng thời gian chạy lệnh')
        }
      }
      break
    }
    case 'POV':
      if (
        values.participation_pct !== undefined &&
        values.max_pct !== undefined &&
        values.participation_pct > values.max_pct
      ) {
        add('participation_pct', 'Tỷ lệ tham gia không được lớn hơn tỷ lệ tối đa')
      }
      break
  }

  // Stop Limit, Take Profit: khi kích hoạt, giá giới hạn phải đủ để lệnh có cơ hội khớp.
  if ((values.strategy_type === 'STOP_LIMIT' || values.strategy_type === 'TAKE_PROFIT') && limit !== undefined && trigger !== undefined) {
    if (isBuy && limit < trigger) add('limit_price', 'Lệnh mua: giá giới hạn không được thấp hơn giá kích hoạt')
    if (!isBuy && limit > trigger) add('limit_price', 'Lệnh bán: giá giới hạn không được cao hơn giá kích hoạt')
  }

  return errors
}

/** Luật kiểm tra lệnh, dùng chung cho form và API giả lập. Trả về rỗng nếu hợp lệ. */
export function validateOrderValues(
  values: OrderFormValues,
  context: OrderValidationContext,
): OrderFieldError[] {
  const errors: OrderFieldError[] = []

  if (!values.account_no) errors.push({ field: 'account_no', message: 'Vui lòng chọn tài khoản' })

  const quote = context.getQuote(values.symbol)
  const rule = quote ? buildRuleContext(quote, context.today) : null
  const lot = getLot(values)
  if (values.total_qty === undefined) {
    errors.push({ field: 'total_qty', message: 'Vui lòng nhập khối lượng' })
  } else {
    const qtyError = firstMessage(checkQty(values.total_qty, lot, rule?.rules ?? defaultRules()))
    if (qtyError) errors.push({ field: 'total_qty', message: qtyError })
  }

  if (values.persistence_mode !== 'DAY') {
    const gtdError = validateGtdDate(values.valid_to ?? '', context.today)
    if (gtdError) errors.push({ field: 'valid_to', message: gtdError })
  }

  if (!quote || !rule) {
    errors.push({ field: 'symbol', message: 'Mã chứng khoán không hợp lệ' })
    return errors
  }

  const fieldErrors: OrderFieldError[] = []
  const ruleErrors = validateOrderRules(values, context.orderRules ?? DEFAULT_ORDER_RULES)
  const strategyError = ruleErrors.find((error) => error.field === 'strategy_type')
  if (strategyError) errors.push(strategyError)
  for (const field of STRATEGIES[values.strategy_type].fields) {
    const value = values[field.name]
    if (isMissing(value)) {
      if (field.optional) continue
      fieldErrors.push({ field: field.name, message: `Vui lòng nhập ${field.label.toLowerCase()}` })
      continue
    }
    const message = validateField(field, value as number | string, values.total_qty, quote, rule)
    if (message) fieldErrors.push({ field: field.name, message })
  }
  errors.push(...fieldErrors)

  // Trường đã sai thì không so sánh tiếp, tránh báo hai lỗi cho cùng một ô.
  const invalid = new Set(fieldErrors.map((error) => error.field))
  for (const error of ruleErrors) {
    if (error.field === 'strategy_type' || invalid.has(error.field)) continue
    errors.push(error)
    invalid.add(error.field)
  }
  const crossErrors = validateCrossFields(onlyValidFields(values, invalid), quote)
  errors.push(...crossErrors)

  // Mã hạn chế giao dịch chỉ khớp định kỳ 15 phút một lần: HUNT (săn giá, quét sổ lệnh) không có ý nghĩa, bị chặn.
  if (rule.symbol.restricted && values.strategy_type === 'HUNT') {
    errors.push({ field: 'strategy_type', message: ruleMessage({ code: 'RESTRICTED_NO_HUNT', params: { symbol: values.symbol } }) })
  }

  // Lệnh PRO: đúng phiên, lô chẵn, giá ưu tiên. Giá chưa hợp lệ thì để ô giá báo, không báo thêm lỗi giá ưu tiên.
  if (values.strategy_type === 'PRO') {
    const priceBad = invalid.has('limit_price')
    const proInput = { side: values.side, price: priceBad ? null : (values.limit_price ?? null), lot }
    for (const violation of validateProOrder(proInput, rule.rules, getSessionOf(context, values.symbol), rule.symbol)) {
      const field: keyof OrderFormValues = violation.field === 'price' ? 'limit_price' : violation.field === 'qty' ? 'total_qty' : 'strategy_type'
      if (errors.some((error) => error.field === field)) continue
      errors.push({ field, message: ruleMessage(violation) })
    }
  }

  // Lô lẻ chỉ đặt lệnh LO thường (LIMIT), không đặt lệnh thuật toán.
  if (lot === 'ODD' && values.strategy_type !== 'LIMIT' && values.strategy_type !== 'PRO' && !errors.some((error) => error.field === 'strategy_type')) {
    errors.push({ field: 'strategy_type', message: ruleMessage({ code: 'ODD_LOT_LO_ONLY', params: { orderType: STRATEGIES[values.strategy_type].label } }) })
  }

  // Phần còn lại của ma trận luật: mã ngừng giao dịch, loại lệnh theo phiên, lô lẻ, room ngoại.
  // Giá và KL đã kiểm theo từng ô ở trên nên bỏ qua ở đây để không báo trùng.
  for (const violation of blocking(validateOrder(toOrderInput(values, lot), rule.rules, getSessionOf(context, values.symbol), rule.symbol, getAccountOf(context, values.account_no)))) {
    if (FIELD_CHECKED.has(violation.code)) continue
    const field: keyof OrderFormValues = violation.field === 'symbol' ? 'symbol' : violation.field === 'qty' ? 'total_qty' : 'strategy_type'
    if (invalid.has(field) || errors.some((error) => error.field === field)) continue
    errors.push({ field, message: ruleMessage(violation) })
  }

  return errors
}

/** Mã lỗi đã được kiểm theo từng ô (giá, KL). */
const FIELD_CHECKED = new Set([
  'PRICE_REQUIRED',
  'PRICE_NOT_ALLOWED',
  'PRICE_INVALID',
  'PRICE_OUT_OF_BAND',
  'PRICE_TICK',
  'PRICE_BELOW_MIN',
  'QTY_INVALID',
  'LOT_ROUND_MULTIPLE',
  'LOT_ODD_RANGE',
  'MAX_QTY',
])

/** Loại lô của lệnh: lô chẵn mặc định, lô lẻ (1–99 CP, chỉ LO) khi chọn ở phiếu lệnh. */
export function getLot(values: OrderFormValues): LotKind {
  return values.lot_type ?? 'ROUND'
}

/**
 * Loại lệnh con đầu tiên mà chiến lược gửi lên sàn, và có gửi ngay khi đặt hay không.
 * LIMIT gửi ngay một lệnh LO nên chịu luật phiên đầy đủ; lệnh thuật toán chỉ nhận cảnh báo.
 */
export function strategyOrderType(values: OrderFormValues): { orderType: OrderType; immediate: boolean } {
  if (values.strategy_type === 'LIMIT' || values.strategy_type === 'PRO') return { orderType: 'LO', immediate: true }
  return { orderType: STRATEGIES[values.strategy_type].usesMtl ? 'MTL' : 'LO', immediate: false }
}

function toOrderInput(values: OrderFormValues, lot: LotKind) {
  const { orderType, immediate } = strategyOrderType(values)
  // Giá, KL đã kiểm theo từng ô; ở đây chỉ cần giá có mặt đúng loại lệnh để không sinh lỗi giả.
  const price = orderType === 'LO' ? (values.limit_price ?? 1) : null
  return { side: values.side, orderType, price, qty: values.total_qty ?? 0, lot, immediate }
}

function getSessionOf(context: OrderValidationContext, symbol: string): SessionCode {
  // Không biết phiên (form không truyền, test): coi như phiên liên tục, không sinh lỗi phiên.
  return context.getSession?.(symbol) ?? 'CONTINUOUS'
}

function getAccountOf(context: OrderValidationContext, accountNo: string): AccountInfo {
  return context.getAccount?.(accountNo) ?? { isForeign: false }
}

/**
 * Luật đặt lệnh của cấu hình hệ thống: loại lệnh đang bật, khoảng KL mỗi phần Iceberg, trần tỷ lệ POV.
 * Chỉ áp cho lệnh mới, nên engine gọi riêng hàm này khi tạo lệnh, còn lệnh đang chạy giữ tham số lúc đặt.
 */
export function validateOrderRules(values: OrderFormValues, rules: OrderRules): OrderFieldError[] {
  const errors: OrderFieldError[] = []
  if (!rules.enabledStrategies.includes(values.strategy_type)) {
    errors.push({
      field: 'strategy_type',
      message: `Loại lệnh ${STRATEGIES[values.strategy_type].label} đang tạm ngừng, chưa đặt mới được`,
    })
  }
  if (values.strategy_type === 'ICEBERG' && typeof values.slice_qty === 'number') {
    if (values.slice_qty < rules.icebergMinSlice) {
      errors.push({ field: 'slice_qty', message: `KL mỗi phần tối thiểu là ${formatNumber(rules.icebergMinSlice)} CP` })
    } else if (values.slice_qty > rules.icebergMaxSlice) {
      errors.push({ field: 'slice_qty', message: `KL mỗi phần tối đa là ${formatNumber(rules.icebergMaxSlice)} CP` })
    }
  }
  if (values.strategy_type === 'POV') {
    const cap = `${rules.povMaxPct}%`
    if (typeof values.participation_pct === 'number' && values.participation_pct > rules.povMaxPct) {
      errors.push({ field: 'participation_pct', message: `Tỷ lệ tham gia không được vượt trần hệ thống ${cap}` })
    }
    if (typeof values.max_pct === 'number' && values.max_pct > rules.povMaxPct) {
      errors.push({ field: 'max_pct', message: `Tỷ lệ tối đa không được vượt trần hệ thống ${cap}` })
    }
  }
  return errors
}

function onlyValidFields(values: OrderFormValues, invalid: Set<keyof OrderFormValues>): OrderFormValues {
  const copy: OrderFormValues = { ...values }
  for (const field of invalid) delete copy[field]
  return copy
}

export function createOrderSchema(getContext: () => OrderValidationContext) {
  return orderFormShape.superRefine((values, refinement) => {
    for (const error of validateOrderValues(values, getContext())) {
      refinement.addIssue({ code: 'custom', path: [error.field], message: error.message })
    }
  })
}

/** Đổi dữ liệu form sang dữ liệu gửi API. Chỉ lấy tham số của loại lệnh đang chọn. */
export function toCreateOrderRequest(
  values: OrderFormValues,
  clientRequestId: string,
  options: { templateId?: string } = {},
): CreateOrderRequest {
  const fields = STRATEGIES[values.strategy_type].fields
  const hasLimitPrice = fields.some((field) => field.name === 'limit_price')
  const parameters: StrategyParameter[] = fields
    .filter((field) => field.name !== 'limit_price')
    // Ô không bắt buộc mà để trống thì không gửi.
    .filter((field) => !(field.optional && isMissing(values[field.name])))
    .map((field) => ({
      parameter_code: field.name,
      parameter_value: String(values[field.name]),
      data_type: field.kind === 'time' ? 'TIME' : 'INTEGER',
    }))

  return {
    client_request_id: clientRequestId,
    account_no: values.account_no,
    symbol: values.symbol,
    side: values.side,
    total_qty: values.total_qty as number,
    limit_price: hasLimitPrice ? (values.limit_price as number) : null,
    strategy_type: values.strategy_type,
    persistence_mode: values.persistence_mode,
    valid_to: values.persistence_mode === 'DAY' ? null : (values.valid_to ?? null),
    parameters,
    ...(options.templateId ? { template_id: options.templateId } : {}),
    ...(values.lot_type === 'ODD' ? { lot_type: 'ODD' as const } : {}),
  }
}

/** Chiều ngược lại, để API giả lập kiểm tra lại bằng đúng luật của form. */
export function fromCreateOrderRequest(request: CreateOrderRequest): OrderFormValues {
  const values: OrderFormValues = {
    account_no: request.account_no,
    symbol: request.symbol,
    side: request.side,
    strategy_type: request.strategy_type,
    total_qty: request.total_qty,
    persistence_mode: request.persistence_mode,
    valid_to: request.valid_to ?? undefined,
    limit_price: request.limit_price ?? undefined,
    ...(request.lot_type ? { lot_type: request.lot_type } : {}),
  }
  for (const parameter of request.parameters) {
    const name = parameter.parameter_code as StrategyFieldName
    if (parameter.data_type === 'TIME') {
      values[name as 'start_time' | 'end_time'] = parameter.parameter_value
    } else {
      values[name as Exclude<StrategyFieldName, 'start_time' | 'end_time'>] = Number(parameter.parameter_value)
    }
  }
  return values
}
