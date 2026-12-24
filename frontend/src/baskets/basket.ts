import type { CreateOrderRequest, ParentOrder, ParentOrderStatus, PersistenceMode, Side, StrategyType } from '@/types'

// Rổ lệnh (Đợt 12.6): một nhóm lệnh đơn gửi cùng lúc. Mỗi lệnh con của rổ là một lệnh thường của hệ thống
// (LO, GTD, PRO hoặc có điều kiện), đi qua đúng đường kiểm tra luật và engine như khi đặt từng lệnh.
// Toàn bộ logic ở file này là hàm thuần: engine, API và đồng hồ đều được truyền vào, không import UI.

/** Loại lệnh được đưa vào rổ: lệnh giới hạn, PRO, hoặc lệnh có điều kiện giá (Stop Limit, Take Profit). */
export const BASKET_STRATEGIES = ['LIMIT', 'PRO', 'STOP_LIMIT', 'TAKE_PROFIT'] as const satisfies ReadonlyArray<StrategyType>
export type BasketStrategy = (typeof BASKET_STRATEGIES)[number]

export const MAX_BASKET_LEGS = 20

/** Một lệnh trong rổ (chưa gửi). `trigger_price` chỉ dùng cho lệnh có điều kiện. */
export interface BasketLeg {
  id: string
  symbol: string
  side: Side
  strategy_type: BasketStrategy
  total_qty: number
  limit_price: number
  trigger_price: number | null
  persistence_mode: Extract<PersistenceMode, 'DAY' | 'GTD'>
  /** YYYY-MM-DD, bắt buộc khi persistence_mode = GTD. */
  valid_to: string | null
}

export interface Basket {
  id: string
  name: string
  account_no: string
  legs: BasketLeg[]
}

/** Kết quả gửi một lệnh trong rổ: có mã lệnh nếu được nhận, có câu lỗi nếu bị từ chối. */
export interface LegOutcome {
  leg: BasketLeg
  order_id: string | null
  error: string | null
}

export interface BasketSubmission {
  basket_id: string
  name: string
  account_no: string
  submitted_at: string
  legs: LegOutcome[]
}

/** Trạng thái hiển thị của một lệnh trong rổ. */
export type LegStatus = 'WAITING' | 'PARTIAL' | 'FILLED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED'

export const LEG_STATUS_LABELS: Record<LegStatus, string> = {
  WAITING: 'Chờ khớp',
  PARTIAL: 'Khớp một phần',
  FILLED: 'Khớp hết',
  REJECTED: 'Bị từ chối',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Hết hạn',
}

export interface BasketIssue {
  /** Lệnh bị lỗi; null với lỗi của cả rổ. */
  legId: string | null
  message: string
}

// ===== Tạo và sửa rổ =====

export function createBasket(id: string, name: string, accountNo: string, legs: BasketLeg[] = []): Basket {
  return { id, name, account_no: accountNo, legs }
}

/** Mã lệnh trong rổ kế tiếp (L1, L2, …), không trùng mã đã có kể cả khi đã xóa bớt. */
export function nextLegId(legs: ReadonlyArray<BasketLeg>): string {
  const max = legs.reduce((highest, leg) => Math.max(highest, Number(leg.id.replace(/^L/, '')) || 0), 0)
  return `L${max + 1}`
}

export function addLeg(basket: Basket, leg: Omit<BasketLeg, 'id'>): Basket {
  return { ...basket, legs: [...basket.legs, { ...leg, id: nextLegId(basket.legs) }] }
}

export function removeLeg(basket: Basket, legId: string): Basket {
  return { ...basket, legs: basket.legs.filter((leg) => leg.id !== legId) }
}

export function updateLeg(basket: Basket, legId: string, patch: Partial<Omit<BasketLeg, 'id'>>): Basket {
  return { ...basket, legs: basket.legs.map((leg) => (leg.id === legId ? { ...leg, ...patch } : leg)) }
}

/** Giá trị dự kiến của một lệnh (KL × giá giới hạn). */
export function legValue(leg: Pick<BasketLeg, 'total_qty' | 'limit_price'>): number {
  return leg.total_qty * leg.limit_price
}

/** Tổng giá trị dự kiến của rổ (đồng). */
export function estimateBasketValue(legs: ReadonlyArray<BasketLeg>): number {
  return legs.reduce((sum, leg) => sum + legValue(leg), 0)
}

function needsTrigger(strategy: BasketStrategy) {
  return strategy === 'STOP_LIMIT' || strategy === 'TAKE_PROFIT'
}

/**
 * Kiểm tra hình thức của rổ trước khi gửi (đủ trường, số hợp lệ, GTD có ngày).
 * Luật giao dịch (bước giá, biên độ, phiên) do engine kiểm tra khi từng lệnh được gửi, như lệnh đơn lẻ.
 */
export function validateBasket(basket: Basket): BasketIssue[] {
  const issues: BasketIssue[] = []
  if (basket.name.trim() === '') issues.push({ legId: null, message: 'Vui lòng đặt tên rổ' })
  if (basket.legs.length === 0) issues.push({ legId: null, message: 'Rổ chưa có lệnh nào' })
  if (basket.legs.length > MAX_BASKET_LEGS) issues.push({ legId: null, message: `Một rổ tối đa ${MAX_BASKET_LEGS} lệnh` })
  for (const leg of basket.legs) {
    const add = (message: string) => issues.push({ legId: leg.id, message })
    if (leg.symbol.trim() === '') add('Thiếu mã chứng khoán')
    if (!Number.isInteger(leg.total_qty) || leg.total_qty <= 0) add('Khối lượng phải là số nguyên dương')
    if (!(leg.limit_price > 0)) add('Giá phải lớn hơn 0')
    if (needsTrigger(leg.strategy_type) && !(leg.trigger_price !== null && leg.trigger_price > 0)) add('Thiếu giá kích hoạt')
    if (leg.persistence_mode === 'GTD' && !leg.valid_to) add('Lệnh GTD cần ngày hết hạn')
  }
  return issues
}

// ===== Gửi rổ =====

/** Đổi một lệnh của rổ thành yêu cầu đặt lệnh. Mã yêu cầu cố định theo rổ và lệnh để gửi lại không tạo lệnh trùng. */
export function legRequest(basket: Pick<Basket, 'id' | 'account_no'>, leg: BasketLeg): CreateOrderRequest {
  return {
    client_request_id: `${basket.id}-${leg.id}`,
    account_no: basket.account_no,
    symbol: leg.symbol,
    side: leg.side,
    total_qty: leg.total_qty,
    limit_price: leg.limit_price,
    strategy_type: leg.strategy_type,
    persistence_mode: leg.persistence_mode,
    valid_to: leg.persistence_mode === 'GTD' ? leg.valid_to : null,
    parameters:
      needsTrigger(leg.strategy_type) && leg.trigger_price !== null
        ? [{ parameter_code: 'trigger_price', parameter_value: String(leg.trigger_price), data_type: 'INTEGER' }]
        : [],
    basket_id: basket.id,
  }
}

export type SubmitOrderFn = (request: CreateOrderRequest) => { parent_order_id: string }
export type SubmitOrderAsyncFn = (request: CreateOrderRequest) => Promise<{ parent_order_id: string }>

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

function assertValid(basket: Basket) {
  const issues = validateBasket(basket)
  if (issues.length > 0) throw new Error(issues[0].message)
}

function toSubmission(basket: Basket, legs: LegOutcome[], submittedAt: string): BasketSubmission {
  return { basket_id: basket.id, name: basket.name, account_no: basket.account_no, submitted_at: submittedAt, legs }
}

/**
 * Gửi cả rổ. Từng lệnh được gửi độc lập: lệnh bị từ chối không chặn các lệnh còn lại, câu lỗi được ghi vào kết quả.
 * Rổ sai hình thức (validateBasket) thì không gửi gì và báo lỗi.
 */
export function submitBasket(basket: Basket, submit: SubmitOrderFn, submittedAt: string): BasketSubmission {
  assertValid(basket)
  const legs = basket.legs.map((leg): LegOutcome => {
    try {
      return { leg, order_id: submit(legRequest(basket, leg)).parent_order_id, error: null }
    } catch (error) {
      return { leg, order_id: null, error: messageOf(error) }
    }
  })
  return toSubmission(basket, legs, submittedAt)
}

/** Như submitBasket nhưng gửi qua API (bất đồng bộ), lần lượt từng lệnh theo thứ tự trong rổ. */
export async function submitBasketAsync(basket: Basket, submit: SubmitOrderAsyncFn, submittedAt: string): Promise<BasketSubmission> {
  assertValid(basket)
  const legs: LegOutcome[] = []
  for (const leg of basket.legs) {
    try {
      legs.push({ leg, order_id: (await submit(legRequest(basket, leg))).parent_order_id, error: null })
    } catch (error) {
      legs.push({ leg, order_id: null, error: messageOf(error) })
    }
  }
  return toSubmission(basket, legs, submittedAt)
}

// ===== Theo dõi =====

/** Lệnh còn hiệu lực: còn chạy hoặc đang tạm dừng, chưa kết thúc và chưa có yêu cầu hủy. */
const CANCELLABLE: ReadonlySet<ParentOrderStatus> = new Set(['ACTIVE', 'PARTIALLY_EXECUTED', 'PAUSED_USER', 'PAUSED_SYSTEM'])

export function isLegCancellable(order: Pick<ParentOrder, 'status'> | undefined): boolean {
  return order !== undefined && CANCELLABLE.has(order.status)
}

export function legStatus(outcome: Pick<LegOutcome, 'order_id'>, order: ParentOrder | undefined): LegStatus {
  if (outcome.order_id === null || order === undefined) return 'REJECTED'
  if (order.status === 'COMPLETED' || order.executed_qty >= order.total_qty) return 'FILLED'
  if (order.status === 'CANCELLED') return 'CANCELLED'
  if (order.status === 'EXPIRED') return 'EXPIRED'
  return order.executed_qty > 0 ? 'PARTIAL' : 'WAITING'
}

export interface LegView {
  outcome: LegOutcome
  order: ParentOrder | undefined
  status: LegStatus
  /** Giá trị dự kiến của lệnh (KL × giá). */
  value: number
  /** Giá trị đã khớp ước tính (KL đã khớp × giá của lệnh). */
  executedValue: number
}

export interface BasketSummary {
  legs: LegView[]
  /** Tổng giá trị dự kiến của các lệnh được nhận (lệnh bị từ chối không tính). */
  plannedValue: number
  executedValue: number
  /** % đã khớp theo giá trị, 0–100. */
  filledPct: number
  counts: Record<LegStatus, number>
  /** Số lệnh còn hiệu lực, hủy rổ sẽ hủy ngần này lệnh. */
  cancellableCount: number
}

function emptyCounts(): Record<LegStatus, number> {
  return { WAITING: 0, PARTIAL: 0, FILLED: 0, REJECTED: 0, CANCELLED: 0, EXPIRED: 0 }
}

/** Tổng quan rổ từ kết quả gửi và danh sách lệnh hiện tại (tra theo mã lệnh). */
export function summarizeBasket(submission: BasketSubmission, orders: ReadonlyArray<ParentOrder>): BasketSummary {
  const byId = new Map(orders.map((order) => [order.parent_order_id, order]))
  const counts = emptyCounts()
  let plannedValue = 0
  let executedValue = 0
  let cancellableCount = 0
  const legs = submission.legs.map((outcome): LegView => {
    const order = outcome.order_id === null ? undefined : byId.get(outcome.order_id)
    const status = legStatus(outcome, order)
    const value = legValue(outcome.leg)
    const executed = order ? Math.min(order.executed_qty, order.total_qty) * outcome.leg.limit_price : 0
    counts[status] += 1
    if (status !== 'REJECTED') plannedValue += value
    executedValue += executed
    if (isLegCancellable(order)) cancellableCount += 1
    return { outcome, order, status, value, executedValue: executed }
  })
  return {
    legs,
    plannedValue,
    executedValue,
    filledPct: plannedValue === 0 ? 0 : (executedValue / plannedValue) * 100,
    counts,
    cancellableCount,
  }
}

// ===== Hủy rổ =====

export interface CancelBasketResult {
  /** Mã lệnh đã được hủy. */
  cancelled: string[]
  /** Lệnh bỏ qua vì đã kết thúc (khớp hết, đã hủy, hết hạn) hoặc bị từ chối từ đầu. */
  skipped: string[]
  /** Lệnh còn hiệu lực nhưng hủy không được (ví dụ ngoài phiên cho hủy), kèm lý do. */
  failed: Array<{ order_id: string; message: string }>
}

/** Hủy các lệnh còn hiệu lực của rổ bằng một thao tác. Lệnh đã khớp hết hoặc đã kết thúc được giữ nguyên. */
export function cancelBasket(
  submission: BasketSubmission,
  orders: ReadonlyArray<ParentOrder>,
  cancel: (orderId: string) => unknown,
): CancelBasketResult {
  const byId = new Map(orders.map((order) => [order.parent_order_id, order]))
  const result: CancelBasketResult = { cancelled: [], skipped: [], failed: [] }
  for (const outcome of submission.legs) {
    if (outcome.order_id === null) continue
    if (!isLegCancellable(byId.get(outcome.order_id))) {
      result.skipped.push(outcome.order_id)
      continue
    }
    try {
      cancel(outcome.order_id)
      result.cancelled.push(outcome.order_id)
    } catch (error) {
      result.failed.push({ order_id: outcome.order_id, message: messageOf(error) })
    }
  }
  return result
}

/** Như cancelBasket nhưng hủy qua API (bất đồng bộ). */
export async function cancelBasketAsync(
  submission: BasketSubmission,
  orders: ReadonlyArray<ParentOrder>,
  cancel: (orderId: string) => Promise<unknown>,
): Promise<CancelBasketResult> {
  const byId = new Map(orders.map((order) => [order.parent_order_id, order]))
  const result: CancelBasketResult = { cancelled: [], skipped: [], failed: [] }
  for (const outcome of submission.legs) {
    if (outcome.order_id === null) continue
    if (!isLegCancellable(byId.get(outcome.order_id))) {
      result.skipped.push(outcome.order_id)
      continue
    }
    try {
      await cancel(outcome.order_id)
      result.cancelled.push(outcome.order_id)
    } catch (error) {
      result.failed.push({ order_id: outcome.order_id, message: messageOf(error) })
    }
  }
  return result
}

// ===== Mẫu (template) =====

/** Rổ lưu làm mẫu: chỉ giữ nội dung các lệnh, không gắn với lần gửi nào. */
export interface BasketTemplate {
  id: string
  name: string
  saved_at: string
  legs: BasketLeg[]
}

export function toTemplate(basket: Basket, templateId: string, savedAt: string): BasketTemplate {
  return { id: templateId, name: basket.name.trim(), saved_at: savedAt, legs: basket.legs.map((leg) => ({ ...leg })) }
}

/** Tạo rổ mới từ mẫu: mã rổ mới, tài khoản hiện tại, các lệnh được sao chép nguyên giá trị (sửa được trước khi gửi). */
export function basketFromTemplate(template: BasketTemplate, basketId: string, accountNo: string): Basket {
  return createBasket(
    basketId,
    template.name,
    accountNo,
    template.legs.map((leg) => ({ ...leg })),
  )
}
