import { QTY_LOT_SIZE } from '@/config/hose'
import { PARENT_STATUS_STYLES } from '@/config/orderStatus'
import { STRATEGIES } from '@/config/strategies'
import { DEFAULT_ORDER_RULES, SYSTEM_PARAM_DEFAULTS } from '@/config/systemParams'
import { formatClock, toDateString } from '@/lib/format'
import { fromCreateOrderRequest, validateOrderRules, validateOrderValues } from '@/pages/PlaceOrder/orderSchema'
import type {
  CreatePutThroughRequest,
  PutThroughDeal,
  PutThroughStatus,
  ChildOrder,
  ChildOrderStatus,
  ChildOrderType,
  CoreLedgerEntry,
  CoreOrderStatus,
  CoreRejectCode,
  CreateOrderRequest,
  EventReasonCode,
  Execution,
  MarketSnapshot,
  KillSwitchRequest,
  KillSwitchState,
  MarketState,
  MarketTrade,
  Notification,
  NotificationType,
  OpsAlert,
  OpsOverview,
  OrderRules,
  OrderCondition,
  OrderEvent,
  OrderEventAction,
  OrderPriceField,
  OrderReasonCode,
  ParentOrder,
  ParentOrderStatus,
  PendingFault,
  PriceFieldName,
  RepriceOrderRequest,
  Side,
  StrategyParameter,
  SessionCode,
  SymbolQuote,
  SystemParameterCode,
  SystemParameterValues,
  UpdateOrderRequest,
} from '@/types'
import { formatDate, formatNumber } from '@/lib/format'
import { ruleMessage } from '@/explain/reasons'
import { buildRuleContext, symbolInfoFromQuote } from '@/rules/context'
import { mtlRemainderPrice } from '@/rules/price'
import type { AmendKind } from '@/rules/types'
import { checkForeignRoom, checkPrice, classifyAmend, losesPriority } from '@/rules/validate'
import { validatePutThrough } from '@/rules/putThrough'
import { isAuctionSession, isMatchingOver, parseTimeToSeconds, rulesForQuote } from '@/utils/hose'
import {
  getAllowedActions,
  getReopenBlock,
  isRepriceRequired,
  isTerminalStatus,
  type OrderAction,
} from '@/utils/orderActions'
import { getTwapTarget, getVwapTarget } from '@/utils/schedule'
import { applyPovParameters } from '@/algo/bulk'
import { countLevelsInLimit, planHuntSweep } from '@/utils/huntSweep'
import { checkOrderCondition } from '@/conditions/adapter'
import type { ConditionSnapshot } from '@/conditions/types'
import type { DerivedOrderConfig } from '@/types/order'
import { buildDerivedOrderRequest, checkDerivedDepth } from '@/orders/derivedOrder'
import { isForeignAccount } from './data'
import { type BookSide, getBookLevels, oppositeBookSide } from './depth'

/** Một lần lệnh của OMS lấy thanh khoản ở một mức của sổ lệnh; runtime trừ KL này khỏi sổ lệnh của bộ giả lập. */
export interface DepthTake {
  symbol: string
  side: BookSide
  price: number
  qty: number
}

const LOT = QTY_LOT_SIZE
const SECONDS_PER_DAY = 86_400
/** Mỗi nhịp, một lệnh con khớp tối đa từng này lô, để thấy khớp dần. */
const MAX_FILL_LOTS_PER_TICK = 5
/**
 * Child UNKNOWN do mất ACK được đối soát sau từng này nhịp, tức khoảng 5 giây thật ở mọi tốc độ.
 * Cố định vì đây là thời gian giả lập việc tra Core, không phải tham số vận hành.
 * Các ngưỡng vận hành (số lần từ chối, độ trễ giá, thời gian chờ ACK) lấy từ cấu hình hệ thống.
 */
const RECOVERY_TICKS = 5

const TERMINAL_CHILD_STATUSES: ReadonlySet<ChildOrderStatus> = new Set([
  'FILLED',
  'CANCELLED',
  'REJECTED',
  'EXPIRED',
])

/** Lỗi nghiệp vụ. `status` là mã HTTP mà API giả lập sẽ trả về. */
export class EngineError extends Error {
  status: number
  /** Lỗi theo từng trường (kiểm tra lệnh theo gói luật), có mã lý do nếu có. */
  errors?: Array<{ field: string; message: string; code?: string }>

  constructor(message: string, status = 409, errors?: EngineError['errors']) {
    super(message)
    this.name = 'EngineError'
    this.status = status
    this.errors = errors
  }
}

export interface ExecutionReport {
  child_order_id: string
  exchange_match_id: string
  price: number
  qty: number
}

export interface SeedData {
  orders: ParentOrder[]
  parameters: Map<string, StrategyParameter[]>
  conditions: OrderCondition[]
  children: ChildOrder[]
  executions: Execution[]
  snapshots: Map<string, MarketSnapshot>
  events: OrderEvent[]
  notifications: Notification[]
  /** Tick khớp thị trường mẫu cho báo cáo hiệu quả. Engine không dùng, runtime nạp vào băng tick. */
  tape?: MarketTrade[]
  /** Chỗ sổ phía Core ghi khác OMS (dữ liệu đối soát mẫu). Phần còn lại của sổ Core dựng từ lệnh con. */
  coreOverrides?: CoreOverride[]
}

/** Sổ phía Core ghi khác OMS ở một lệnh con. */
export interface CoreOverride {
  child_order_id: string
  status?: CoreOrderStatus
  filled_qty?: number
}

/** Nơi engine đọc tham số hệ thống. Đọc lại ở mỗi quyết định, nên giá trị vừa duyệt có hiệu lực ngay nhịp sau. */
export interface EngineConfig {
  getValue: <Code extends SystemParameterCode>(code: Code) => SystemParameterValues[Code]
  getOrderRules: () => OrderRules
}

const DEFAULT_CONFIG: EngineConfig = {
  getValue: (code) => SYSTEM_PARAM_DEFAULTS[code],
  getOrderRules: () => DEFAULT_ORDER_RULES,
}

interface EngineOptions {
  /** Truyền hàm random có seed khi test để kết quả lặp lại được. */
  random?: () => number
  /** Không truyền thì dùng giá trị mặc định của tham số hệ thống. */
  config?: EngineConfig
  /**
   * Kiểm lệnh mới theo gói luật giao dịch (src/rules/validate.ts) ngay trong engine, như backend thật.
   * App và Demo bật; test đơn vị của engine để tắt (chỉ kiểm luật cấu hình) để dựng được lệnh giá ngoài biên.
   */
  enforceRules?: boolean
}

/** Dữ liệu engine tự nhớ cho từng lệnh cha, không thuộc ERD. */
interface ParentRuntime {
  createdAtSeconds: number
  cycleNo: number
  /** Điều kiện đã kích hoạt: từ đây lệnh chỉ còn việc sinh lệnh con cho phần còn lại. */
  triggeredConditionId: string | null
  /** TWAP, VWAP: KL đã khớp lúc bắt đầu lịch hiện tại. Sang phiên mới, lịch chia lại phần còn lại. */
  scheduleBaseQty: number
  /** Đỉnh (lệnh bán) hoặc đáy (lệnh mua) của Trailing Stop. */
  trailingExtreme: number | null
  /** POV: tổng KL thị trường đã thấy ở nhịp trước. */
  lastVolume: number | null
  /** POV: phần được phép tham gia đang cộng dồn, tính bằng (cổ phiếu x %) để giữ số nguyên. */
  povAccumulated: number
  /** Số lệnh con liên tiếp bị Core từ chối. */
  rejectStreak: number
  /** HUNT có `max_levels`: đã quét sổ lệnh xong. Trường tùy chọn để bản lưu cũ vẫn đọc được. */
  huntSwept?: boolean
  /** HUNT: các lệnh con quét sổ lệnh, khớp theo KL của mức giá thay vì theo giá khớp gần nhất. */
  sweepChildIds?: string[]
  /** HUNT: đã ghi event "chưa có mức trong giới hạn" (chỉ ghi một lần). */
  huntWaitLogged?: boolean
  /** POV: nhịp trước đang bị chặn bởi max_pct, để chỉ ghi event lúc bắt đầu bị chặn. */
  povThrottled?: boolean
}

/** Thông tin thêm của một event, ngoài các trường ERD. */
type EventExtra = Pick<OrderEvent, 'fill_detail' | 'reason' | 'sweep_plan' | 'template_id' | 'reason_code' | 'reject_code' | 'amend_kind'>

/** Nguyên nhân lệnh cha hết hạn. */
type ExpireReasonCode = Extract<EventReasonCode, 'DAY_END' | 'VALID_TO_REACHED' | 'WINDOW_END' | 'HUNT_MAX_WAIT' | 'HUNT_NO_LEVEL'>

/** Lệnh con đã gửi, đang chờ ACK (SENDING). Hết thời gian chờ thì chuyển UNKNOWN. */
interface PendingAck {
  child_order_id: string
  ticksLeft: number
  core_received: boolean
}

/** Child UNKNOWN đang chờ đối soát tự động. */
interface PendingRecovery {
  child_order_id: string
  ticksLeft: number
  core_received: boolean
}

/** Toàn bộ trạng thái của engine ở dạng JSON được, để lưu lại khi tải lại trang. */
export interface EngineState {
  parents: ParentOrder[]
  children: ChildOrder[]
  conditions: OrderCondition[]
  executions: Execution[]
  events: OrderEvent[]
  notifications: Notification[]
  parameters: Array<[string, StrategyParameter[]]>
  snapshots: Array<[string, MarketSnapshot]>
  runtimes: Array<[string, ParentRuntime]>
  seenMatchIds: string[]
  pendingFaults: PendingFault[]
  pendingAcks: PendingAck[]
  pendingRecoveries: PendingRecovery[]
  killSwitch: KillSwitchState
  closedDate: string | null
  currentDate: string | null
  previousSession: SessionCode | null
  /** Phiên của nhịp trước theo từng mã (mã HNX, UPCoM có lịch phiên riêng). Tùy chọn cho bản lưu cũ. */
  previousSessions?: Record<string, SessionCode>
  /** Bảng đã xử lý đóng cửa, dạng "ngày|bảng". Tùy chọn cho bản lưu cũ. */
  closedBoards?: string[]
  orderSequence: number
  eventSequence: number
  matchSequence: number
  coreSequence: number
  /** Sổ phía Core. Tùy chọn để bản lưu cũ vẫn đọc được: thiếu thì dựng lại từ lệnh con. */
  coreLedger?: CoreLedgerEntry[]
  /** Lệnh thỏa thuận và nhật ký của chúng (Đợt 8B). Tùy chọn cho bản lưu cũ. */
  putThroughs?: PutThroughDeal[]
  putThroughEvents?: OrderEvent[]
  putThroughSequence?: number
  /** Cấu hình lệnh phát sinh theo parent_order_id (Đợt 12.4). Tùy chọn cho bản lưu cũ. */
  derivedConfigs?: Array<[string, import('@/types/order').DerivedOrderConfig]>
}

/** Trạng thái OMS mà Core cũng ghi y như vậy khi lệnh con đổi trạng thái. */
const CORE_MIRRORED_STATUSES: ReadonlySet<ChildOrderStatus> = new Set(['PARTIAL_FILLED', 'FILLED', 'CANCELLED', 'EXPIRED'])

/** Trạng thái Core suy ra từ lệnh con OMS. Lệnh con chưa có ACK nhưng Core đã có mã thì Core coi là đã nhận. */
function toCoreStatus(status: ChildOrderStatus): CoreOrderStatus {
  return CORE_MIRRORED_STATUSES.has(status) ? (status as CoreOrderStatus) : 'ACKNOWLEDGED'
}

/**
 * Dựng sổ phía Core từ lệnh con: mỗi lệnh con có core_order_id là một lệnh Core đang giữ, cùng trạng thái và KL khớp.
 * Lệnh con bị Core từ chối không có trong sổ.
 */
export function buildCoreLedger(children: ChildOrder[], overrides: CoreOverride[] = []): CoreLedgerEntry[] {
  const entries = children
    .filter((child) => child.core_order_id !== null && child.status !== 'REJECTED')
    .map((child) => ({
      child_order_id: child.child_order_id,
      parent_order_id: child.parent_order_id,
      core_order_id: child.core_order_id,
      status: toCoreStatus(child.status),
      filled_qty: child.filled_qty,
      updated_at: child.sent_at ?? child.created_at,
    }))
  for (const override of overrides) {
    const entry = entries.find((item) => item.child_order_id === override.child_order_id)
    if (entry) Object.assign(entry, { ...override })
  }
  return entries
}

export function isChildLive(status: ChildOrderStatus): boolean {
  return !TERMINAL_CHILD_STATUSES.has(status)
}

/** Đã gửi mà chưa rõ Core có giữ lệnh không (đang chờ ACK, hoặc đã mất phản hồi): không tự hủy hay cho hết hạn. */
function isAwaitingCore(child: ChildOrder) {
  return child.status === 'SENDING' || child.status === 'UNKNOWN'
}

/**
 * Điều kiện đã chạm giá chưa. Với Bracket, `side` là chiều của lệnh thoát.
 * Export giữ nguyên cho test cũ; nội bộ dùng checkOrderCondition qua adapter.
 */
export function isConditionHit(conditionType: string, side: Side, lastPrice: number, triggerPrice: number) {
  const hitsWhenRising = conditionType === 'STOP' || conditionType === 'TRAILING_STOP' ? side === 'BUY' : side === 'SELL'
  return hitsWhenRising ? lastPrice >= triggerPrice : lastPrice <= triggerPrice
}

export function createOrderEngine(options: EngineOptions = {}) {
  /** Đổi được bằng setRandom: Chế độ Demo chạy với seed cố định để kết quả lặp lại được. */
  let random = options.random ?? Math.random
  const config = options.config ?? DEFAULT_CONFIG
  const enforceRules = options.enforceRules ?? false
  const getToday = () => market?.trading_date ?? toDateString(new Date())

  let parents: ParentOrder[] = []
  let children: ChildOrder[] = []
  let conditions: OrderCondition[] = []
  let executions: Execution[] = []
  let events: OrderEvent[] = []
  let notifications: Notification[] = []
  const parameters = new Map<string, StrategyParameter[]>()
  const snapshots = new Map<string, MarketSnapshot>()
  const runtimes = new Map<string, ParentRuntime>()
  const seenMatchIds = new Set<string>()
  /** Sổ phía Core theo child_order_id: trạng thái và KL khớp mà Core ghi nhận, để đối soát với OMS. */
  const coreLedger = new Map<string, CoreLedgerEntry>()
  let pendingFaults: PendingFault[] = []
  let pendingAcks: PendingAck[] = []
  let pendingRecoveries: PendingRecovery[] = []
  let killSwitch: KillSwitchState = { global: false, accounts: [] }
  let market: MarketState | null = null
  /** Ngày đã xử lý đóng cửa, để lệnh nhiều phiên chỉ được mang sang một lần mỗi ngày. */
  let closedDate: string | null = null
  /** Ngày và phiên của nhịp trước, để nhận ra lúc sang ngày mới và lúc hết phiên khớp định kỳ. */
  let currentDate: string | null = null
  let previousSession: SessionCode | null = null
  let previousSessions = new Map<string, SessionCode>()
  /** Lượt khớp của nhịp trước theo mã (mã hạn chế khớp định kỳ theo lượt 15 phút). Không cần lưu: chỉ so hai nhịp liền nhau. */
  let previousCallKeys = new Map<string, string>()
  const closedBoards = new Set<string>()
  let orderSequence = 0
  let eventSequence = 0
  let matchSequence = 0
  let coreSequence = 0
  /** Lệnh thỏa thuận: danh sách, nhật ký và bộ đếm riêng, không trộn với lệnh cha, lệnh con, khớp lệnh. */
  let putThroughs: PutThroughDeal[] = []
  let putThroughEvents: OrderEvent[] = []
  let putThroughSequence = 0
  /** Cấu hình lệnh phát sinh theo parent_order_id (Đợt 12.4). */
  const derivedConfigs = new Map<string, DerivedOrderConfig>()
  /**
   * Room ngoại lệnh mua của nhà đầu tư nước ngoài vừa giữ (âm) hoặc trả lại (dương), chờ runtime ghi vào bộ giả lập.
   * `roomInFlight`: phần đã chuyển cho bộ giả lập nhưng engine chưa thấy trong nhịp giá mới.
   */
  let roomChanges: Array<{ symbol: string; delta: number }> = []
  const roomInFlight = new Map<string, number>()
  /** KL lệnh của OMS đã lấy ở sổ lệnh, chờ runtime trừ khỏi bộ giả lập. */
  let depthTakes: DepthTake[] = []
  /** KL đã lấy ở từng mức trong nhịp hiện tại, để nhiều lệnh con cùng mức không lấy quá KL đang có. */
  const tickTakes = new Map<string, number>()

  // ===== Đọc dữ liệu =====

  function nowIso() {
    return `${getToday()}T${formatClock(market?.sim_seconds ?? 0)}`
  }

  function currentSeconds() {
    return market?.sim_seconds ?? 0
  }

  function getQuote(symbol: string): SymbolQuote | undefined {
    return market?.quotes.find((quote) => quote.symbol === symbol)
  }

  /** Room ngoại còn lại theo engine: room của bảng giá trừ phần đã giữ mà bảng giá chưa phản ánh. */
  function pendingRoom(symbol: string) {
    const pending = roomChanges.filter((change) => change.symbol === symbol).reduce((sum, change) => sum + change.delta, 0)
    return pending + (roomInFlight.get(symbol) ?? 0)
  }

  function roomQuote(symbol: string): SymbolQuote | undefined {
    const quote = getQuote(symbol)
    if (!quote || quote.foreign_room === undefined) return quote
    return { ...quote, foreign_room: Math.max(0, quote.foreign_room + pendingRoom(symbol)) }
  }

  /** Lệnh mua của nhà đầu tư nước ngoài trên mã có giới hạn room. */
  function needsRoom(parent: ParentOrder) {
    return parent.side === 'BUY' && isForeignAccount(parent.account_no) && getQuote(parent.symbol)?.foreign_room !== undefined
  }

  /** Lệnh đang giữ room (đặt qua engine). Lệnh mẫu nạp sẵn không giữ room nên cũng không trả lại. */
  function holdsRoom(parent: ParentOrder) {
    return parent.foreign_room_held === true
  }

  /** Giữ (delta âm) hoặc trả lại (dương) room ngoại cho lệnh mua của nhà đầu tư nước ngoài. */
  function changeRoom(parent: ParentOrder, delta: number) {
    if (delta !== 0 && holdsRoom(parent)) roomChanges.push({ symbol: parent.symbol, delta })
  }

  /**
   * Phiên của một mã: theo bảng giao dịch của mã (HOSE, HNX, UPCoM có lịch phiên khác nhau).
   * Mã ngừng giao dịch coi như đóng cửa. Trạng thái không có phiên theo bảng (dữ liệu cũ, test) thì theo phiên chung.
   */
  function sessionOf(symbol: string, state: MarketState | null = market): SessionCode {
    if (!state) return 'CLOSED'
    const quote = state.quotes.find((item) => item.symbol === symbol)
    if (quote?.board === null) return 'CLOSED'
    // Phiên riêng của mã (mã hạn chế: lượt khớp định kỳ) đè phiên của bảng.
    if (quote?.phase) return quote.phase.session
    return state.board_sessions?.[quote?.board ?? 'STO'] ?? state.session
  }

  /** Khóa "lượt khớp" của mã: mã lượt định kỳ (mã hạn chế), không thì tên phiên. Đổi khóa là lượt trước vừa khớp. */
  function callKeyOf(symbol: string, state: MarketState) {
    const quote = state.quotes.find((item) => item.symbol === symbol)
    return quote?.phase?.call_id ?? sessionOf(symbol, state)
  }

  /** Gói luật đang áp cho mã: theo bảng giao dịch của mã trong ngày. */
  function rulesOfSymbol(symbol: string) {
    return rulesForQuote(getQuote(symbol), getToday()).rules
  }

  /** Ngữ cảnh kiểm tra lệnh theo thị trường engine đang thấy (room ngoại tính cả phần vừa giữ). */
  function validationContext() {
    return {
      getQuote: roomQuote,
      today: getToday(),
      orderRules: config.getOrderRules(),
      getAccount: (accountNo: string) => ({ isForeign: isForeignAccount(accountNo) }),
      getSession: (symbol: string) => sessionOf(symbol),
    }
  }

  function boardKey(symbol: string, state: MarketState) {
    const quote = state.quotes.find((item) => item.symbol === symbol)
    return `${state.trading_date}|${quote?.board ?? 'STO'}`
  }

  function requireParent(parentOrderId: string) {
    const parent = parents.find((item) => item.parent_order_id === parentOrderId)
    if (!parent) throw new EngineError('Không tìm thấy lệnh', 404)
    return parent
  }

  function childrenOf(parent: ParentOrder) {
    return children.filter((child) => child.parent_order_id === parent.parent_order_id)
  }

  function isExitChild(parent: ParentOrder, child: ChildOrder) {
    return child.side !== parent.side
  }

  function getParam(parent: ParentOrder, code: string) {
    const list = parameters.get(parent.parent_order_id) ?? []
    return list.find((item) => item.parameter_code === code)?.parameter_value
  }

  function getNumberParam(parent: ParentOrder, code: string) {
    return Number(getParam(parent, code) ?? 0)
  }

  function runtimeOf(parent: ParentOrder): ParentRuntime {
    let runtime = runtimes.get(parent.parent_order_id)
    if (!runtime) {
      runtime = {
        createdAtSeconds: currentSeconds(),
        cycleNo: childrenOf(parent).length,
        triggeredConditionId: null,
        scheduleBaseQty: parent.executed_qty,
        trailingExtreme: null,
        lastVolume: null,
        povAccumulated: 0,
        rejectStreak: 0,
      }
      runtimes.set(parent.parent_order_id, runtime)
    }
    return runtime
  }

  function getTriggeredCondition(parent: ParentOrder) {
    const id = runtimeOf(parent).triggeredConditionId
    return id === null ? undefined : conditions.find((condition) => condition.condition_id === id)
  }

  // ===== Luật lõi (mục 8 của spec) =====

  /** KL đang chờ khớp của lệnh vào. Child UNKNOWN vẫn được tính cho tới khi đối soát xong. */
  function workingOf(parent: ParentOrder) {
    return childrenOf(parent)
      .filter((child) => !isExitChild(parent, child) && isChildLive(child.status))
      .reduce((sum, child) => sum + child.quantity - child.filled_qty, 0)
  }

  /** allowed = total_qty − executed_qty − working. Mọi lệnh con mới đều bị chặn trần bởi hàm này. */
  function allowedOf(parent: ParentOrder) {
    return parent.total_qty - parent.executed_qty - workingOf(parent)
  }

  // ===== Ghi nhận thay đổi: mọi đổi trạng thái đều đi qua đây để luôn có OrderEvent =====

  function logEvent(
    parentOrderId: string,
    childOrderId: string | null,
    action: OrderEventAction,
    oldValue: string | null,
    newValue: string | null,
    userId = 'SYSTEM',
    extra?: EventExtra,
  ) {
    eventSequence += 1
    events.push({
      event_id: `E-${String(eventSequence).padStart(6, '0')}`,
      parent_order_id: parentOrderId,
      child_order_id: childOrderId,
      action,
      user_id: userId,
      channel: userId === 'SYSTEM' ? 'ENGINE' : 'WEB',
      old_value: oldValue,
      new_value: newValue,
      event_time: nowIso(),
      ...extra,
    })
  }

  function setParentStatus(
    parent: ParentOrder,
    next: ParentOrderStatus,
    action: OrderEventAction,
    userId?: string,
    extra?: EventExtra,
  ) {
    const previous = parent.status
    parent.status = next
    parent.updated_at = nowIso()
    logEvent(parent.parent_order_id, null, action, previous, next, userId, extra)
    // Lệnh mua của nhà đầu tư nước ngoài kết thúc: phần chưa khớp trả lại room.
    if (isTerminalStatus(next) && !isTerminalStatus(previous)) changeRoom(parent, parent.total_qty - parent.executed_qty)
  }

  function setChildStatus(
    child: ChildOrder,
    next: ChildOrderStatus,
    action: OrderEventAction,
    userId?: string,
    extra?: EventExtra,
  ) {
    const previous = child.status
    child.status = next
    // Core thấy cùng kết cục (khớp, hủy, hết hạn) với lệnh con mà Core đang giữ.
    const entry = coreLedger.get(child.child_order_id)
    if (entry && CORE_MIRRORED_STATUSES.has(next)) {
      entry.status = next as CoreOrderStatus
      entry.updated_at = nowIso()
    }
    logEvent(child.parent_order_id, child.child_order_id, action, previous, next, userId, extra)
  }

  /** Core đã nhận lệnh con. Đã có trong sổ (Core nhận trước khi OMS có ACK) thì chỉ ghi thêm mã lệnh Core. */
  function recordCoreOrder(child: ChildOrder) {
    const entry = coreLedger.get(child.child_order_id)
    if (entry) {
      entry.core_order_id = child.core_order_id
      return
    }
    coreLedger.set(child.child_order_id, {
      child_order_id: child.child_order_id,
      parent_order_id: child.parent_order_id,
      core_order_id: child.core_order_id,
      status: child.filled_qty > 0 ? 'PARTIAL_FILLED' : 'ACKNOWLEDGED',
      filled_qty: child.filled_qty,
      updated_at: nowIso(),
    })
  }

  function notify(parentOrderId: string, type: NotificationType, message: string) {
    notifications.push({ notification_type: type, parent_order_id: parentOrderId, message, sent_at: nowIso() })
  }

  /** Hệ thống tạm dừng lệnh: hủy lệnh con đang chờ (Child UNKNOWN giữ nguyên), ghi event và báo lý do. */
  function pauseBySystem(parent: ParentOrder, reason: OrderReasonCode, message: string, userId?: string) {
    cancelOpenChildren(parent, userId)
    parent.reason_code = reason
    // Chỉ lệnh dừng vì giá trễ mới tự chạy lại. Lệnh khác không còn gửi lệnh con, lỗi đang chờ sẽ treo mãi.
    if (reason !== 'MARKET_DATA_STALE') {
      pendingFaults = pendingFaults.filter((fault) => fault.parent_order_id !== parent.parent_order_id)
    }
    setParentStatus(parent, 'PAUSED_SYSTEM', 'PAUSE', userId, { reason_code: reason })
    notify(parent.parent_order_id, 'PARENT_PAUSED', `Lệnh ${parent.parent_order_id} tạm dừng: ${message}`)
  }

  /** Sinh lệnh con; trả về mã lệnh con, hoặc undefined nếu KL không dương. */
  function createChild(
    parent: ParentOrder,
    side: Side,
    orderType: ChildOrderType,
    price: number | null,
    quantity: number,
  ): string | undefined {
    if (quantity <= 0) return undefined
    // MTL không hợp lệ trong ATO, ATC: lệnh không có giá ở hai phiên này là lệnh ATO, ATC.
    const session = sessionOf(parent.symbol)
    const finalType = orderType === 'MTL' && (session === 'ATO' || session === 'ATC') ? (session as ChildOrderType) : orderType
    const runtime = runtimeOf(parent)
    runtime.cycleNo += 1
    const childId = `${parent.parent_order_id}-CH${String(runtime.cycleNo).padStart(3, '0')}`
    children.push({
      child_order_id: childId,
      parent_order_id: parent.parent_order_id,
      cycle_no: runtime.cycleNo,
      side,
      order_type: finalType,
      price,
      quantity,
      filled_qty: 0,
      status: 'CREATED',
      client_order_id: `CL-${childId}`,
      idempotency_key: `IDEM-${childId}`,
      core_order_id: null,
      created_at: nowIso(),
      sent_at: null,
      priority_at: nowIso(),
    })
    logEvent(parent.parent_order_id, childId, 'CHILD_CREATE', null, 'CREATED')
    return childId
  }

  /** Hủy lệnh con đang chờ. Child SENDING, UNKNOWN giữ nguyên vì chưa biết Core đang giữ gì. */
  function cancelOpenChildren(parent: ParentOrder, userId?: string) {
    for (const child of childrenOf(parent)) {
      if (isChildLive(child.status) && !isAwaitingCore(child)) {
        setChildStatus(child, 'CANCELLED', 'CANCEL', userId)
      }
    }
  }

  function cancelConditions(parent: ParentOrder, except: OrderCondition | null, userId?: string) {
    for (const condition of conditions) {
      if (
        condition.parent_order_id === parent.parent_order_id &&
        condition.status === 'ACTIVE' &&
        condition !== except
      ) {
        condition.status = 'CANCELLED'
        logEvent(parent.parent_order_id, null, 'CANCEL', `CONDITION:${condition.condition_type}:ACTIVE`, 'CANCELLED', userId)
      }
    }
  }

  function expireParent(parent: ParentOrder, reasonCode: ExpireReasonCode) {
    for (const child of childrenOf(parent)) {
      if (!isChildLive(child.status)) continue
      setChildStatus(child, 'EXPIRED', isAwaitingCore(child) ? 'RECOVERY' : 'DECISION', undefined, { reason_code: reasonCode })
    }
    cancelConditions(parent, null)
    parent.expire_reason = reasonCode
    setParentStatus(parent, 'EXPIRED', 'DECISION', undefined, { reason_code: reasonCode })
  }

  /** Tính giá khớp trung bình của lệnh cha từ danh sách lần khớp. */
  function avgExecPrice(parentOrderId: string): number {
    const execs = executions.filter((e) => e.parent_order_id === parentOrderId)
    const totalValue = execs.reduce((sum, e) => sum + e.price * e.qty, 0)
    const totalQty = execs.reduce((sum, e) => sum + e.qty, 0)
    return totalQty > 0 ? totalValue / totalQty : 0
  }

  /** Tạo lệnh phát sinh khi lệnh cha vừa hoàn tất (Đợt 12.4). */
  function triggerDerivedOrder(parent: ParentOrder) {
    const derivedConfig = derivedConfigs.get(parent.parent_order_id)
    if (!derivedConfig) return
    const avgPrice = avgExecPrice(parent.parent_order_id)
    if (avgPrice <= 0) return
    // Bước giá: lấy từ rules (mặc định 100 đồng cho demo nếu không có quote).
    const quote = getQuote(parent.symbol)
    const { rules } = quote ? rulesForQuote(quote) : { rules: null }
    const tick = rules ? (rules.priceBand ? 100 : 100) : 100
    const req = buildDerivedOrderRequest(derivedConfig, parent, avgPrice, tick)
    if (!req) return
    req.client_request_id = `DERIVED-${parent.parent_order_id}-${nowIso()}`
    req.derived_from_id = parent.parent_order_id
    try {
      createOrder(req, parent.account_no)
    } catch {
      // Lệnh phát sinh bị lỗi (giá ngoài biên, v.v.): ghi event nhưng không dừng engine.
      logEvent(parent.parent_order_id, null, 'DECISION', `DERIVED_CREATE_FAILED:${req.symbol}`, 'ERROR')
    }
  }

  /** Chốt trạng thái lệnh cha sau khi có thay đổi. */
  function settleParent(parent: ParentOrder) {
    if (isTerminalStatus(parent.status)) return

    if (parent.status === 'CANCEL_PENDING') {
      if (!childrenOf(parent).some((child) => isChildLive(child.status))) {
        setParentStatus(parent, 'CANCELLED', 'CANCEL', undefined, { reason_code: 'USER_CANCEL' })
      }
      return
    }

    const isFull = parent.executed_qty >= parent.total_qty && workingOf(parent) === 0
    if (!isFull) return

    if (parent.strategy_type === 'BRACKET') {
      const exited = childrenOf(parent)
        .filter((child) => isExitChild(parent, child))
        .reduce((sum, child) => sum + child.filled_qty, 0)
      if (exited < parent.executed_qty) return
    }
    cancelConditions(parent, null)
    setParentStatus(parent, 'COMPLETED', 'DECISION', undefined, { reason_code: 'COMPLETED' })
    // Lệnh phát sinh: tạo lệnh mới khi lệnh gốc hoàn tất (Đợt 12.4).
    triggerDerivedOrder(parent)
  }

  /**
   * Lối duy nhất để cộng KL khớp.
   * Trùng exchange_match_id thì bỏ qua. KL vượt phần còn lại thì cắt bớt, nên không bao giờ vượt total_qty.
   * Trả về true nếu báo khớp được ghi nhận.
   */
  function applyExecution(report: ExecutionReport): boolean {
    const child = children.find((item) => item.child_order_id === report.child_order_id)
    if (!child) return false
    const parent = requireParent(child.parent_order_id)
    if (seenMatchIds.has(report.exchange_match_id)) {
      logEvent(parent.parent_order_id, child.child_order_id, 'DECISION', `DUPLICATE_FILL:${report.exchange_match_id}`, 'IGNORED')
      notify(
        parent.parent_order_id,
        'DUPLICATE_FILL_IGNORED',
        `Bỏ qua báo khớp trùng ${report.exchange_match_id} của lệnh ${parent.parent_order_id}, khối lượng không đổi.`,
      )
      return false
    }
    seenMatchIds.add(report.exchange_match_id)

    if (!isChildLive(child.status)) return false
    const exit = isExitChild(parent, child)
    const childRemaining = child.quantity - child.filled_qty
    const parentRemaining = exit ? childRemaining : parent.total_qty - parent.executed_qty
    const qty = Math.min(report.qty, childRemaining, parentRemaining)
    if (qty <= 0) return false

    const now = nowIso()
    executions.push({
      execution_id: `X-${report.exchange_match_id}`,
      child_order_id: child.child_order_id,
      parent_order_id: parent.parent_order_id,
      exchange_match_id: report.exchange_match_id,
      price: report.price,
      qty,
      match_time: now,
    })
    child.filled_qty += qty
    // Core ghi nhận lần khớp này đúng một lần: báo khớp trùng đã bị loại ở trên.
    const coreEntry = coreLedger.get(child.child_order_id)
    if (coreEntry) coreEntry.filled_qty += qty
    setChildStatus(child, child.filled_qty >= child.quantity ? 'FILLED' : 'PARTIAL_FILLED', 'FILL', undefined, {
      fill_detail: { qty, price: report.price, exchange_match_id: report.exchange_match_id },
    })

    if (!exit) parent.executed_qty += qty
    parent.updated_at = now
    if (parent.status === 'ACTIVE') setParentStatus(parent, 'PARTIALLY_EXECUTED', 'DECISION')
    settleParent(parent)
    return true
  }

  // ===== Các bước trong một nhịp =====

  function sendCreatedChildren(parent: ParentOrder) {
    for (const child of childrenOf(parent)) {
      if (child.status !== 'CREATED') continue
      child.sent_at = nowIso()
      const fault = takePendingFault(parent)
      if (fault?.type === 'REJECT') rejectChild(parent, child, fault.reject_code ?? 'OTHER')
      else if (fault) awaitAck(child, fault.type === 'TIMEOUT_AFTER_CORE')
      else acknowledgeChild(parent, child, 'CHILD_SEND')
    }
  }

  function acknowledgeChild(parent: ParentOrder, child: ChildOrder, action: OrderEventAction, userId?: string, extra?: EventExtra) {
    coreSequence += 1
    child.core_order_id = `CORE-${String(coreSequence).padStart(6, '0')}`
    recordCoreOrder(child)
    runtimeOf(parent).rejectStreak = 0
    setChildStatus(child, 'ACKNOWLEDGED', action, userId, extra)
  }

  function takePendingFault(parent: ParentOrder) {
    const index = pendingFaults.findIndex((fault) => fault.parent_order_id === parent.parent_order_id)
    return index === -1 ? undefined : pendingFaults.splice(index, 1)[0]
  }

  /** Core từ chối: lệnh con kết thúc nên lệnh cha sinh lại ở nhịp sau, nhưng lặp lại thì phải dừng. */
  function rejectChild(parent: ParentOrder, child: ChildOrder, rejectCode: CoreRejectCode) {
    setChildStatus(child, 'REJECTED', 'REJECT', undefined, { reason_code: 'CORE_REJECT', reject_code: rejectCode })
    notify(
      parent.parent_order_id,
      'CHILD_REJECTED',
      `Core từ chối lệnh con chu kỳ ${child.cycle_no} của lệnh ${parent.parent_order_id}.`,
    )
    const runtime = runtimeOf(parent)
    runtime.rejectStreak += 1
    if (runtime.rejectStreak >= config.getValue('MAX_CONSECUTIVE_REJECTS')) {
      pauseBySystem(parent, 'CHILD_REJECTED_REPEAT', `Core từ chối ${runtime.rejectStreak} lệnh con liên tiếp.`)
    }
  }

  /** Đã gửi nhưng chưa có ACK: chờ đúng ACK_TIMEOUT_SECONDS nhịp (giây thật) rồi mới coi là mất phản hồi. */
  function awaitAck(child: ChildOrder, coreReceived: boolean) {
    setChildStatus(child, 'SENDING', 'CHILD_SEND')
    // Timeout sau khi Core tạo lệnh: Core đã có lệnh dù OMS chưa nhận được ACK.
    if (coreReceived) recordCoreOrder(child)
    pendingAcks.push({
      child_order_id: child.child_order_id,
      ticksLeft: config.getValue('ACK_TIMEOUT_SECONDS'),
      core_received: coreReceived,
    })
  }

  /** Đếm lùi thời gian chờ ACK. Lệnh con đã rời SENDING (bị hủy, hết hạn) thì bỏ khỏi danh sách. */
  function processAcks() {
    pendingAcks = pendingAcks.filter((item) => {
      const child = children.find((entry) => entry.child_order_id === item.child_order_id)
      if (child?.status !== 'SENDING') return false
      item.ticksLeft -= 1
      if (item.ticksLeft > 0) return true
      timeOutChild(requireParent(child.parent_order_id), child, item.core_received)
      return false
    })
  }

  /** Timeout: chưa biết Core đã tạo lệnh hay chưa, nên vẫn tính là working để không gửi trùng. */
  function timeOutChild(parent: ParentOrder, child: ChildOrder, coreReceived: boolean) {
    setChildStatus(child, 'UNKNOWN', 'CHILD_UNKNOWN', undefined, { reason_code: 'ACK_TIMEOUT' })
    pendingRecoveries.push({
      child_order_id: child.child_order_id,
      ticksLeft: RECOVERY_TICKS,
      core_received: coreReceived,
    })
    notify(
      parent.parent_order_id,
      'CHILD_UNKNOWN',
      `Mất phản hồi từ Core với lệnh con chu kỳ ${child.cycle_no} của lệnh ${parent.parent_order_id}, đang chờ đối soát.`,
    )
  }

  function processRecoveries() {
    pendingRecoveries = pendingRecoveries.filter((item) => {
      item.ticksLeft -= 1
      if (item.ticksLeft > 0) return true
      recoverChild(item)
      return false
    })
  }

  /**
   * Đối soát ra trạng thái thật. Core đã nhận thì vẫn là lệnh con đó, không gửi lại.
   * Core chưa nhận, hoặc lệnh cha đã ngừng chạy, thì hủy để giải phóng phần KL.
   */
  function recoverChild(item: Pick<PendingRecovery, 'child_order_id' | 'core_received'>, userId?: string) {
    const child = children.find((entry) => entry.child_order_id === item.child_order_id)
    if (child?.status !== 'UNKNOWN') return
    const parent = requireParent(child.parent_order_id)
    const isKept = item.core_received && isRunning(parent)
    if (isKept) acknowledgeChild(parent, child, 'RECOVERY', userId, { reason_code: 'RECONCILED_KEPT' })
    else reconcileUnknownChild(child.child_order_id, userId)
    notify(
      parent.parent_order_id,
      'CHILD_RECOVERED',
      `Đối soát xong lệnh con chu kỳ ${child.cycle_no} của lệnh ${parent.parent_order_id}: ${
        isKept ? 'Core đã nhận lệnh, không gửi lại.' : 'lệnh không còn hiệu lực trên Core, đã hủy.'
      }`,
    )
  }

  /** Giá trễ thì lệnh đang chạy phải dừng, vì quyết định theo giá cũ. Có giá mới thì chỉ chạy lại lệnh dừng vì lý do này. */
  /**
   * Mã tạm ngừng giao dịch: lệnh cha đang chạy của mã chuyển PAUSED_SYSTEM (SYMBOL_HALTED), hủy lệnh con chờ.
   * Mã giao dịch lại: lệnh tự chạy lại (SYMBOL_RESUMED), vào phiên khớp định kỳ sau tạm ngừng.
   */
  // ===== Lệnh thỏa thuận (Đợt 8B) =====

  /** Phiên của bảng giao dịch của mã (lệnh thỏa thuận theo giờ của bảng, không theo lượt định kỳ riêng của mã). */
  function boardSessionOf(symbol: string, state: MarketState | null = market): SessionCode {
    if (!state) return 'CLOSED'
    const quote = state.quotes.find((item) => item.symbol === symbol)
    if (!quote || quote.board === null) return 'CLOSED'
    return state.board_sessions?.[quote.board ?? 'STO'] ?? state.session
  }

  function logPutThroughEvent(deal: PutThroughDeal, action: OrderEventAction, oldValue: string | null, newValue: string, userId: string) {
    putThroughEvents.push({
      event_id: `PTE-${String(putThroughEvents.length + 1).padStart(6, '0')}`,
      parent_order_id: deal.deal_id,
      child_order_id: null,
      action,
      user_id: userId,
      channel: userId === 'SYSTEM' ? 'ENGINE' : 'WEB',
      old_value: oldValue,
      new_value: newValue,
      event_time: nowIso(),
    })
  }

  function setPutThroughStatus(deal: PutThroughDeal, next: PutThroughStatus, action: OrderEventAction, userId: string) {
    const previous = deal.status
    deal.status = next
    deal.updated_at = nowIso()
    if (next === 'MATCHED') deal.matched_at = deal.updated_at
    logPutThroughEvent(deal, action, previous, next, userId)
  }

  function ruleError(violations: ReturnType<typeof validatePutThrough>) {
    const errors = violations.map((item) => ({ field: item.field, message: ruleMessage(item), code: item.code }))
    return new EngineError(errors[0].message, 422, errors)
  }

  /** Gửi lệnh thỏa thuận: kiểm theo gói luật của mã (KL tối thiểu, bước giá 1 đ, biên, phiên), chờ bên đối ứng xác nhận. */
  function createPutThrough(request: CreatePutThroughRequest, userId: string): PutThroughDeal {
    const quote = getQuote(request.symbol)
    if (!quote) throw new EngineError('Mã chứng khoán không hợp lệ', 422)
    const rule = buildRuleContext(quote, getToday())
    const violations = validatePutThrough(
      { side: request.side, qty: request.qty, price: request.price, accountNo: request.account_no, counterparty: request.counterparty_account },
      rule.rules,
      boardSessionOf(request.symbol),
      rule.symbol,
    )
    if (violations.length > 0) throw ruleError(violations)
    putThroughSequence += 1
    const now = nowIso()
    const deal: PutThroughDeal = {
      deal_id: `PT-${getToday().replaceAll('-', '')}-${String(putThroughSequence).padStart(4, '0')}`,
      account_no: request.account_no,
      counterparty_account: request.counterparty_account.trim(),
      symbol: request.symbol,
      side: request.side,
      qty: request.qty,
      price: request.price,
      status: 'PENDING_CONFIRM',
      user_id: userId,
      created_at: now,
      updated_at: now,
      matched_at: null,
    }
    putThroughs.push(deal)
    logPutThroughEvent(deal, 'CREATE', null, 'PENDING_CONFIRM', userId)
    return deal
  }

  function requirePutThrough(dealId: string) {
    const deal = putThroughs.find((item) => item.deal_id === dealId)
    if (!deal) throw new EngineError('Không tìm thấy lệnh thỏa thuận', 404)
    return deal
  }

  /**
   * Bên đối ứng (mô phỏng) xác nhận thì khớp ngay; từ chối thì kết thúc. Khớp thỏa thuận không vào `executions`,
   * không ghi băng tick, không đụng sổ lệnh: OrderBook3 và VWAP khớp lệnh của báo cáo không đổi.
   */
  function decidePutThrough(dealId: string, next: 'MATCHED' | 'REJECTED', userId: string) {
    const deal = requirePutThrough(dealId)
    if (deal.status !== 'PENDING_CONFIRM') {
      throw ruleError([{ code: 'PT_NOT_PENDING', field: 'session', severity: 'error', params: { deal: deal.deal_id, status: deal.status } }])
    }
    setPutThroughStatus(deal, next, next === 'MATCHED' ? 'FILL' : 'REJECT', userId)
    return deal
  }

  /** Chỉ hủy được lệnh thỏa thuận chưa khớp; đã khớp thì không sửa, không hủy. */
  function cancelPutThrough(dealId: string, userId: string) {
    const deal = requirePutThrough(dealId)
    if (deal.status === 'MATCHED') {
      throw ruleError([{ code: 'PT_MATCHED_LOCKED', field: 'session', severity: 'error', params: { deal: deal.deal_id } }])
    }
    if (deal.status !== 'PENDING_CONFIRM') {
      throw ruleError([{ code: 'PT_NOT_PENDING', field: 'session', severity: 'error', params: { deal: deal.deal_id, status: deal.status } }])
    }
    setPutThroughStatus(deal, 'CANCELLED', 'CANCEL', userId)
    return deal
  }

  /** Lệnh thỏa thuận chưa khớp hết hiệu lực lúc `putThrough.expiryTime` của pack, hoặc khi sang ngày. */
  function expirePutThroughs(state: MarketState) {
    for (const deal of putThroughs) {
      if (deal.status !== 'PENDING_CONFIRM') continue
      const quote = state.quotes.find((item) => item.symbol === deal.symbol)
      const rules = rulesForQuote(quote, state.trading_date).rules
      const expiry = parseTimeToSeconds(rules.putThrough?.expiryTime ?? '15:00') ?? Number.POSITIVE_INFINITY
      if (deal.created_at.slice(0, 10) < state.trading_date || state.sim_seconds >= expiry) {
        setPutThroughStatus(deal, 'EXPIRED', 'DECISION', 'SYSTEM')
      }
    }
  }

  function checkSymbolHalts(state: MarketState) {
    for (const parent of parents) {
      const halted = sessionOf(parent.symbol, state) === 'HALTED'
      if (halted && isRunning(parent)) {
        pauseBySystem(parent, 'SYMBOL_HALTED', `mã ${parent.symbol} tạm ngừng giao dịch.`)
      } else if (!halted && parent.status === 'PAUSED_SYSTEM' && parent.reason_code === 'SYMBOL_HALTED') {
        const runtime = runtimeOf(parent)
        runtime.lastVolume = null
        runtime.povAccumulated = 0
        parent.reason_code = null
        setParentStatus(parent, parent.executed_qty > 0 ? 'PARTIALLY_EXECUTED' : 'ACTIVE', 'RESUME', undefined, {
          reason_code: 'SYMBOL_RESUMED',
        })
        notify(parent.parent_order_id, 'PARENT_RESUMED', `Lệnh ${parent.parent_order_id} chạy lại: mã ${parent.symbol} giao dịch lại.`)
        settleParent(parent)
      }
    }
  }

  function checkMarketData(state: MarketState) {
    const isStale = isQuoteStale(state.quote_age_seconds)
    for (const parent of parents) {
      if (isStale && isRunning(parent)) {
        pauseBySystem(parent, 'MARKET_DATA_STALE', 'dữ liệu giá thị trường bị trễ.')
      } else if (!isStale && parent.status === 'PAUSED_SYSTEM' && parent.reason_code === 'MARKET_DATA_STALE') {
        const runtime = runtimeOf(parent)
        runtime.lastVolume = null // Không tính bù KL của POV trong lúc tạm dừng.
        runtime.povAccumulated = 0
        parent.reason_code = null
        setParentStatus(parent, parent.executed_qty > 0 ? 'PARTIALLY_EXECUTED' : 'ACTIVE', 'RESUME', undefined, {
          reason_code: 'MARKET_DATA_RESUMED',
        })
        notify(parent.parent_order_id, 'PARENT_RESUMED', `Lệnh ${parent.parent_order_id} chạy lại: đã có giá mới.`)
        settleParent(parent)
      }
    }
  }

  function isQuoteStale(quoteAgeSeconds: number) {
    return quoteAgeSeconds >= config.getValue('MAX_DATA_DELAY_SECONDS')
  }

  /** Lệnh không giá (MTL, ATO, ATC) luôn khớp được. LO khớp khi giá không tệ hơn giá đặt. */
  function isMarketable(child: ChildOrder, price: number) {
    if (child.price === null) return true
    return child.side === 'BUY' ? price <= child.price : price >= child.price
  }

  function fillChild(child: ChildOrder, price: number, qty: number) {
    matchSequence += 1
    applyExecution({
      child_order_id: child.child_order_id,
      exchange_match_id: `M-${String(matchSequence).padStart(7, '0')}`,
      price,
      qty,
    })
  }

  function getOpenChildren(parent: ParentOrder) {
    return childrenOf(parent).filter((child) => child.status === 'ACKNOWLEDGED' || child.status === 'PARTIAL_FILLED')
  }

  /**
   * Lệnh con quét của HUNT lấy thanh khoản ngay tại mức giá của nó trong sổ lệnh, tối đa KL đang có ở mức đó
   * (trừ phần lệnh khác đã lấy trong nhịp này). Mức không còn trong sổ lệnh thì chờ như một lệnh LO.
   */
  function fillSweepChild(parent: ParentOrder, child: ChildOrder, quote: SymbolQuote) {
    if (!quote.depth || child.price === null) return
    const side = oppositeBookSide(child.side)
    const level = quote.depth[side].find((item) => item.price === child.price)
    if (!level) return
    const key = `${quote.symbol}|${side}|${level.price}`
    const available = level.qty - (tickTakes.get(key) ?? 0)
    const qty = Math.min(child.quantity - child.filled_qty, available)
    if (qty <= 0) return
    const before = child.filled_qty
    fillChild(child, level.price, qty)
    const taken = child.filled_qty - before
    if (taken <= 0) return
    tickTakes.set(key, (tickTakes.get(key) ?? 0) + taken)
    depthTakes.push({ symbol: parent.symbol, side, price: level.price, qty: taken })
  }

  /** Phiên liên tục: khớp dần từng phần. */
  function fillChildren(parent: ParentOrder, quote: SymbolQuote) {
    const sweepIds = quote.depth ? runtimeOf(parent).sweepChildIds : undefined
    for (const child of getOpenChildren(parent)) {
      if (sweepIds?.includes(child.child_order_id)) {
        fillSweepChild(parent, child, quote)
        continue
      }
      if (!isMarketable(child, quote.last_price)) continue
      fillChild(child, quote.last_price, (1 + Math.floor(random() * MAX_FILL_LOTS_PER_TICK)) * LOT)
      if (child.order_type === 'MTL' && child.status === 'PARTIAL_FILLED') convertMtlRemainder(parent, child, quote)
    }
  }

  /**
   * KRX: MTL khớp một phần thì phần còn lại chuyển thành LO tại giá khớp gần nhất + 1 bước giá (mua) / − 1 bước (bán),
   * kẹp trong trần – sàn. Pack nào để mtlRemainder = CANCEL thì hủy phần còn lại.
   */
  function convertMtlRemainder(parent: ParentOrder, child: ChildOrder, quote: SymbolQuote) {
    const { rules, secType } = rulesForQuote(quote, getToday())
    if (rules.mtlRemainder === 'CANCEL') {
      setChildStatus(child, 'CANCELLED', 'CANCEL')
      return
    }
    const price = mtlRemainderPrice(quote.last_price, child.side, secType, rules, {
      ceiling: quote.ceiling_price,
      floor: Math.max(quote.floor_price, rules.minPrice),
    })
    child.order_type = 'LO'
    child.price = price
    logEvent(parent.parent_order_id, child.child_order_id, 'DECISION', 'MTL', `MTL_TO_LO:${price}`, 'SYSTEM', {
      reason_code: 'MTL_REMAINDER_TO_LO',
    })
  }

  /** Hết phiên ATO, ATC: khớp một lần duy nhất tại giá khớp định kỳ, lệnh đủ điều kiện khớp hết. */
  function matchAuctionChildren(parent: ParentOrder, quote: SymbolQuote) {
    for (const child of getOpenChildren(parent)) {
      if (isMarketable(child, quote.last_price)) {
        fillChild(child, quote.last_price, child.quantity - child.filled_qty)
      }
    }
  }

  /** Vào ATC: MTL còn sót không còn hợp lệ, hủy để nhịp sau sinh lại thành lệnh ATC. */
  function cancelOpenMtlChildren(parent: ParentOrder) {
    for (const child of getOpenChildren(parent)) {
      if (child.order_type === 'MTL') setChildStatus(child, 'CANCELLED', 'CANCEL')
    }
  }

  /**
   * Các giá lệnh còn dùng tới, nên phải nằm trong biên độ. Giá đã hết tác dụng không tính:
   * giá giới hạn khi đã vào đủ KL (Bracket đang chờ thoát), giá kích hoạt khi đã kích hoạt,
   * giá SL sau khi kích hoạt (lệnh con là MTL). Giá TP vẫn tính vì lệnh con LO đặt đúng giá đó.
   * Trailing Stop không có ở đây vì giá kích hoạt do engine tính, bám theo thị trường.
   */
  function getActivePriceFields(parent: ParentOrder): OrderPriceField[] {
    const triggered = getTriggeredCondition(parent)
    const isUsed: Record<PriceFieldName, boolean> = {
      limit_price: parent.executed_qty < parent.total_qty,
      trigger_price: !triggered,
      hunt_price: !triggered,
      sl_price: !triggered,
      tp_price: !triggered || triggered.condition_type === 'TAKE_PROFIT',
    }
    const fields: OrderPriceField[] = []
    for (const field of STRATEGIES[parent.strategy_type].fields) {
      if (field.kind !== 'price') continue
      const name = field.name as PriceFieldName
      if (!isUsed[name]) continue
      const value = name === 'limit_price' ? parent.limit_price : getNumberParam(parent, name)
      if (value !== null) fields.push({ name, value })
    }
    return fields
  }

  /**
   * Đầu ngày mới: giá của lệnh mang sang có thể nằm ngoài trần, sàn mới.
   * Lệnh đó không được sinh lệnh con nữa, chuyển PAUSED_SYSTEM và báo lý do.
   */
  function checkCarriedPrices(parent: ParentOrder) {
    const quote = getQuote(parent.symbol)
    if (!quote) return
    if (parent.status === 'PAUSED_SYSTEM' || parent.status === 'CANCEL_PENDING') return
    const outOfBand = getActivePriceFields(parent).filter(
      (field) => field.value < quote.floor_price || field.value > quote.ceiling_price,
    )
    if (outOfBand.length === 0) return

    parent.reason_code = 'PRICE_OUT_OF_BAND'
    setParentStatus(parent, 'PAUSED_SYSTEM', 'PAUSE', undefined, { reason_code: 'PRICE_OUT_OF_BAND' })
    logEvent(
      parent.parent_order_id,
      null,
      'DECISION',
      outOfBand.map((field) => `${field.name}=${field.value}`).join(','),
      `PRICE_OUT_OF_BAND:floor=${quote.floor_price},ceiling=${quote.ceiling_price}`,
      'SYSTEM',
      { reason_code: 'PRICE_OUT_OF_BAND' },
    )
    const labels = STRATEGIES[parent.strategy_type].fields
    const prices = outOfBand
      .map((item) => `${labels.find((field) => field.name === item.name)?.label} ${formatNumber(item.value)}`)
      .join(', ')
    notifications.push({
      notification_type: 'PARENT_PAUSED',
      parent_order_id: parent.parent_order_id,
      message: `Lệnh ${parent.parent_order_id} tạm dừng: ${prices} nằm ngoài biên độ ngày ${formatDate(getToday())} (sàn ${formatNumber(quote.floor_price)}, trần ${formatNumber(quote.ceiling_price)}).`,
      sent_at: nowIso(),
    })
  }

  function triggerCondition(parent: ParentOrder, condition: OrderCondition) {
    condition.status = 'TRIGGERED'
    condition.triggered_at = nowIso()
    runtimeOf(parent).triggeredConditionId = condition.condition_id
    logEvent(parent.parent_order_id, null, 'TRIGGER', `CONDITION:${condition.condition_type}:ACTIVE`, 'TRIGGERED')
    // OCO: một bên kích hoạt thì bên kia bị hủy.
    cancelConditions(parent, condition)
  }

  function checkConditions(parent: ParentOrder, side: Side, last: number) {
    if (runtimeOf(parent).triggeredConditionId !== null) return
    // Trong ATO, ATC chưa có giao dịch mới nên giá khớp chỉ là giá cũ, không được dùng để kích hoạt.
    // Mã hạn chế không có phiên liên tục: giá chỉ đổi lúc khớp lượt định kỳ, nên điều kiện xét cả trong lượt.
    const conditionSession = sessionOf(parent.symbol)
    if (conditionSession !== 'CONTINUOUS' && conditionSession !== 'PERIODIC' && conditionSession !== 'PERIODIC_LOCK') return
    const quote = getQuote(parent.symbol)
    const { rules } = rulesForQuote(quote)
    const snap: ConditionSnapshot = {
      symbol: parent.symbol,
      lastPrice: last,
      prevClose: quote?.ref_price ?? last,
      volume: quote?.total_volume ?? 0,
      secondsOfDay: market?.sim_seconds ?? 0,
    }
    for (const condition of conditions) {
      if (condition.parent_order_id !== parent.parent_order_id || condition.status !== 'ACTIVE') continue
      if (checkOrderCondition(condition, side, snap, rules)) {
        triggerCondition(parent, condition)
        return
      }
    }
  }

  function updateTrailing(parent: ParentOrder, last: number) {
    const runtime = runtimeOf(parent)
    const condition = conditions.find((item) => item.parent_order_id === parent.parent_order_id)
    if (!condition || runtime.triggeredConditionId !== null) return
    const value = getNumberParam(parent, 'trailing_value')
    if (parent.side === 'SELL') {
      runtime.trailingExtreme = Math.max(runtime.trailingExtreme ?? last, last)
      condition.trigger_price = runtime.trailingExtreme - value
    } else {
      runtime.trailingExtreme = Math.min(runtime.trailingExtreme ?? last, last)
      condition.trigger_price = runtime.trailingExtreme + value
    }
  }

  /** Lệnh con sau khi một điều kiện kích hoạt: SL và Stop là MTL, còn lại là LO. */
  function getTriggeredChildSpec(parent: ParentOrder, condition: OrderCondition): { type: ChildOrderType; price: number | null } {
    switch (parent.strategy_type) {
      case 'OCO':
      case 'BRACKET':
        return condition.condition_type === 'TAKE_PROFIT'
          ? { type: 'LO', price: condition.trigger_price }
          : { type: 'MTL', price: null }
      case 'STOP':
      case 'TRAILING_STOP':
        return { type: 'MTL', price: null }
      default:
        return { type: 'LO', price: parent.limit_price }
    }
  }

  function stepConditional(parent: ParentOrder, last: number) {
    if (parent.strategy_type === 'TRAILING_STOP') updateTrailing(parent, last)
    checkConditions(parent, parent.side, last)
    const triggered = getTriggeredCondition(parent)
    if (!triggered) return
    const spec = getTriggeredChildSpec(parent, triggered)
    // Stop Limit có KL mỗi phần (tham số tùy chọn): kích hoạt xong thì chia như Iceberg, mỗi lần một phần.
    const slice = parent.strategy_type === 'STOP_LIMIT' ? getNumberParam(parent, 'slice_qty') : 0
    if (slice > 0) {
      if (workingOf(parent) === 0) createChild(parent, parent.side, spec.type, spec.price, Math.min(slice, allowedOf(parent)))
      return
    }
    createChild(parent, parent.side, spec.type, spec.price, allowedOf(parent))
  }

  /** HUNT có `max_levels`: quét sổ lệnh khi giá về mức săn, rồi xử lý phần còn lại theo `remainder_passive`. */
  function isSweepHunt(parent: ParentOrder) {
    return parent.strategy_type === 'HUNT' && getNumberParam(parent, 'max_levels') > 0
  }

  /**
   * Quét tối đa `max_levels` mức phía đối ứng, chỉ các mức không vượt giá giới hạn (giá tối đa khi mua).
   * Mỗi mức một lệnh con LO đúng giá mức đó. Chưa có mức nào hợp lệ thì chờ nhịp sau, tới hạn `max_wait_min`.
   * Quét xong, phần còn lại: `remainder_passive` = 1 đặt bị động tại giá tốt nhất cùng phía, 0 thì kết thúc lệnh.
   */
  function stepHuntSweep(parent: ParentOrder, quote: SymbolQuote) {
    checkConditions(parent, parent.side, quote.last_price)
    if (!getTriggeredCondition(parent)) return
    const runtime = runtimeOf(parent)

    if (!runtime.huntSwept) {
      const plan = planHuntSweep({
        side: parent.side,
        levels: getBookLevels(quote, parent.side),
        qty: allowedOf(parent),
        limitPrice: parent.limit_price,
        maxLevels: getNumberParam(parent, 'max_levels'),
        remainderPolicy: getNumberParam(parent, 'remainder_passive') === 1 ? 'WAIT' : 'CANCEL',
      })
      const inLimit = plan.steps.filter((step) => step.status !== 'OUT_OF_LIMIT')
      if (inLimit.length === 0) {
        // Ghi một lần để giải thích được vì sao lệnh đang chờ, không ghi lại ở mọi nhịp.
        if (!runtime.huntWaitLogged) {
          runtime.huntWaitLogged = true
          const best = plan.steps[0]?.price
          logEvent(parent.parent_order_id, null, 'DECISION', best === undefined ? null : `BEST:${best}`, `HUNT_WAITING_LEVEL:limit=${parent.limit_price ?? ''}`, 'SYSTEM', {
            reason_code: 'HUNT_WAITING_LEVEL',
          })
        }
        return
      }
      const sweepChildIds: string[] = []
      for (const step of plan.steps) {
        if (step.status !== 'TAKE') continue
        const created = createChild(parent, parent.side, 'LO', step.price, step.take)
        if (created) {
          step.child_order_id = created
          sweepChildIds.push(created)
        }
      }
      runtime.huntSwept = true
      runtime.sweepChildIds = sweepChildIds
      if (quote.depth) plan.book = { bids: quote.depth.bids.map(({ price, qty }) => ({ price, qty })), asks: quote.depth.asks.map(({ price, qty }) => ({ price, qty })) }
      logEvent(
        parent.parent_order_id,
        null,
        'DECISION',
        `HUNT_SWEEP:${countLevelsInLimit(plan)}`,
        `LEVELS:${inLimit.map((step) => step.price).join(',')}`,
        'SYSTEM',
        { sweep_plan: plan },
      )
      return
    }

    // Chờ các lệnh con quét khớp xong rồi mới xử lý phần còn lại.
    if (workingOf(parent) > 0 || allowedOf(parent) <= 0) return
    if (getNumberParam(parent, 'remainder_passive') !== 1) {
      expireParent(parent, 'HUNT_NO_LEVEL')
      return
    }
    const best = parent.side === 'BUY' ? quote.bid_price : quote.ask_price
    const price = parent.limit_price === null ? best : parent.side === 'BUY' ? Math.min(best, parent.limit_price) : Math.max(best, parent.limit_price)
    createChild(parent, parent.side, 'LO', price, allowedOf(parent))
  }

  function stepBracket(parent: ParentOrder, last: number) {
    const allowed = allowedOf(parent)
    if (allowed > 0) {
      createChild(parent, parent.side, 'LO', parent.limit_price, allowed)
      return
    }
    if (workingOf(parent) > 0) return

    // Lệnh vào đã khớp đủ: chuyển sang theo dõi cặp TP/SL với chiều ngược lại.
    const exitSide: Side = parent.side === 'BUY' ? 'SELL' : 'BUY'
    checkConditions(parent, exitSide, last)
    const triggered = getTriggeredCondition(parent)
    if (!triggered) return
    const exitChildren = childrenOf(parent).filter((child) => isExitChild(parent, child))
    const covered = exitChildren.reduce(
      (sum, child) => sum + (isChildLive(child.status) ? child.quantity : child.filled_qty),
      0,
    )
    const spec = getTriggeredChildSpec(parent, triggered)
    createChild(parent, exitSide, spec.type, spec.price, parent.executed_qty - covered)
  }

  function getWindow(parent: ParentOrder) {
    const start = parseTimeToSeconds(getParam(parent, 'start_time') ?? '')
    const end = parseTimeToSeconds(getParam(parent, 'end_time') ?? '')
    return start === null || end === null ? null : { start, end }
  }

  function stepSchedule(parent: ParentOrder) {
    const window = getWindow(parent)
    const seconds = currentSeconds()
    if (!window || seconds < window.start || seconds >= window.end) return
    const elapsed = seconds - window.start
    const windowSeconds = window.end - window.start
    const base = runtimeOf(parent).scheduleBaseQty
    const planQty = parent.total_qty - base
    const target =
      base +
      (parent.strategy_type === 'TWAP'
        ? getTwapTarget(planQty, windowSeconds, getNumberParam(parent, 'interval_min') * 60, elapsed)
        : getVwapTarget(planQty, windowSeconds, elapsed))
    const qty = Math.min(target - parent.executed_qty - workingOf(parent), allowedOf(parent))
    createChild(parent, parent.side, 'LO', parent.limit_price, qty)
  }

  function stepPov(parent: ParentOrder, quote: SymbolQuote) {
    const runtime = runtimeOf(parent)
    const previous = runtime.lastVolume
    runtime.lastVolume = quote.total_volume
    if (previous === null) return
    const delta = quote.total_volume - previous
    runtime.povAccumulated += delta * getNumberParam(parent, 'participation_pct')
    // Chia cho (100 x lô) rồi nhân lại: chỉ lấy phần đủ lô, phần lẻ để dành cho nhịp sau.
    const wanted = Math.floor(runtime.povAccumulated / (100 * LOT)) * LOT
    const cap = Math.floor((delta * getNumberParam(parent, 'max_pct')) / (100 * LOT)) * LOT
    const allowed = allowedOf(parent)
    const qty = Math.min(wanted, cap, allowed)
    // Bị chặn bởi % tham gia tối đa: ghi một lần lúc bắt đầu bị chặn, hết chặn thì xóa cờ.
    const isThrottled = cap < wanted && cap < allowed
    if (isThrottled && !runtime.povThrottled) {
      logEvent(parent.parent_order_id, null, 'DECISION', `WANTED:${wanted}`, `POV_CAP:max_pct=${getNumberParam(parent, 'max_pct')},cap=${cap},market=${delta}`, 'SYSTEM', {
        reason_code: 'POV_THROTTLED',
      })
    }
    runtime.povThrottled = isThrottled
    if (qty <= 0) return
    runtime.povAccumulated -= qty * 100
    createChild(parent, parent.side, 'LO', parent.limit_price, qty)
  }

  function stepParent(parent: ParentOrder, quote: SymbolQuote) {
    const last = quote.last_price
    switch (parent.strategy_type) {
      case 'STOP':
      case 'STOP_LIMIT':
      case 'TAKE_PROFIT':
      case 'TRAILING_STOP':
      case 'OCO':
        stepConditional(parent, last)
        break
      case 'HUNT':
        if (isSweepHunt(parent)) stepHuntSweep(parent, quote)
        else stepConditional(parent, last)
        break
      case 'BRACKET':
        stepBracket(parent, last)
        break
      case 'ICEBERG':
        if (workingOf(parent) === 0) {
          createChild(parent, parent.side, 'LO', parent.limit_price, Math.min(getNumberParam(parent, 'slice_qty'), allowedOf(parent)))
        }
        break
      case 'TWAP':
      case 'VWAP':
        stepSchedule(parent)
        break
      case 'POV':
        stepPov(parent, quote)
        break
      case 'LIMIT':
      case 'PRO':
        // Lệnh LO thường (PRO: LO tại giá ưu tiên): một lệnh con cho toàn bộ phần còn lại, tại giá đặt.
        if (workingOf(parent) === 0) createChild(parent, parent.side, 'LO', parent.limit_price, allowedOf(parent))
        break
    }
  }

  function isRunning(parent: ParentOrder) {
    return parent.status === 'ACTIVE' || parent.status === 'PARTIALLY_EXECUTED'
  }

  /** Các loại lệnh có hạn riêng trong ngày: chạy ở mọi phiên, vì giờ hết hạn có thể rơi vào lúc nghỉ trưa. */
  function checkOwnDeadline(parent: ParentOrder) {
    const seconds = currentSeconds()
    if (parent.strategy_type === 'TWAP' || parent.strategy_type === 'VWAP') {
      const window = getWindow(parent)
      if (!window || seconds < window.end) return
      // Hết khung giờ: lệnh trong ngày kết thúc, còn lệnh nhiều phiên chờ khung giờ của phiên sau.
      if (parent.persistence_mode === 'DAY') expireParent(parent, 'WINDOW_END')
      else cancelOpenChildren(parent)
    } else if (
      parent.strategy_type === 'HUNT' &&
      // HUNT quét sổ lệnh: đã chạm giá săn nhưng chưa có mức hợp lệ để quét thì vẫn trong thời gian săn.
      (runtimeOf(parent).triggeredConditionId === null || (isSweepHunt(parent) && !runtimeOf(parent).huntSwept))
    ) {
      const deadline = runtimeOf(parent).createdAtSeconds + getNumberParam(parent, 'max_wait_min') * 60
      if (seconds >= deadline) expireParent(parent, 'HUNT_MAX_WAIT')
    }
  }

  /**
   * Hết ngày giao dịch, xử lý theo persistence_mode:
   * DAY hết hạn. GTD và MULTI_SESSION chưa tới valid_to thì mang phần còn lại sang phiên sau.
   */
  function closeDay(parent: ParentOrder) {
    const today = getToday()
    if (parent.persistence_mode === 'DAY' || parent.valid_to <= today) {
      expireParent(parent, parent.persistence_mode === 'DAY' ? 'DAY_END' : 'VALID_TO_REACHED')
      return
    }

    // Lệnh con không qua được ngày mới. Child SENDING, UNKNOWN giữ nguyên vì chưa đối soát xong.
    for (const child of childrenOf(parent)) {
      if (isChildLive(child.status) && !isAwaitingCore(child)) setChildStatus(child, 'EXPIRED', 'DECISION')
    }

    const runtime = runtimeOf(parent)
    runtime.scheduleBaseQty = parent.executed_qty
    runtime.lastVolume = null // KL thị trường đếm lại từ 0 vào ngày mới.
    runtime.povAccumulated = 0
    runtime.createdAtSeconds -= SECONDS_PER_DAY // Giữ đúng hạn chờ của HUNT khi giờ trong ngày quay về đầu.
    logEvent(
      parent.parent_order_id,
      null,
      'DECISION',
      `SESSION:${today}`,
      `CARRY_OVER:${parent.total_qty - parent.executed_qty}`,
    )
  }

  /** Một nhịp của thị trường: gửi lệnh con, khớp, kiểm tra điều kiện, sinh lệnh con mới, chốt trạng thái. */
  function onMarketTick(state: MarketState) {
    // Đổi tốc độ cũng phát lại trạng thái, nhưng đồng hồ chưa nhích thì chưa phải một nhịp mới.
    const isSameMoment = market?.sim_seconds === state.sim_seconds && market?.trading_date === state.trading_date
    market = state
    // Trạng thái mới của bộ giả lập đã gồm phần room đã chuyển ở nhịp trước.
    roomInFlight.clear()
    tickTakes.clear()
    // Ba việc này phải chạy cả khi đồng hồ đứng yên (đã tới 15:00), nếu không lệnh sẽ kẹt mãi.
    // Đối soát trước, chờ ACK sau: Child vừa sang UNKNOWN ở nhịp này bắt đầu đếm đối soát từ nhịp sau.
    processRecoveries()
    processAcks()
    checkMarketData(state)
    checkSymbolHalts(state)
    expirePutThroughs(state)
    if (isSameMoment) return

    const previousOf = previousSessions
    const isNewDay = currentDate !== null && currentDate !== state.trading_date
    // Phiên trước của mã chưa từng thấy: lấy phiên chung của nhịp trước, như trước khi có phiên theo bảng.
    const previousFallback = previousSession
    previousSession = state.session
    previousSessions = new Map(state.quotes.map((quote) => [quote.symbol, sessionOf(quote.symbol, state)]))
    const previousKeysOf = previousCallKeys
    previousCallKeys = new Map(state.quotes.map((quote) => [quote.symbol, callKeyOf(quote.symbol, state)]))
    currentDate = state.trading_date
    const prevOf = (parent: ParentOrder) => previousOf.get(parent.symbol) ?? previousFallback
    const nowOf = (parent: ParentOrder) => sessionOf(parent.symbol, state)
    const liveParents = parents.filter((parent) => !isTerminalStatus(parent.status))

    if (isNewDay) for (const parent of liveParents) checkCarriedPrices(parent)

    for (const parent of liveParents) {
      sendCreatedChildren(parent)
      if (parent.status === 'CANCEL_PENDING') reconcilePendingCancel(parent)
      settleParent(parent)
    }

    // Vừa hết phiên ATO, ATC của bảng giao dịch: bộ giả lập đã chốt giá khớp định kỳ ở nhịp này.
    for (const parent of liveParents) {
      const previous = prevOf(parent)
      // Hết phiên định kỳ: khóa lượt đổi. Mã thường: khóa là tên phiên. Mã hạn chế: khóa là mã lượt, nên chuyển từ
      // PERIODIC sang PERIODIC_LOCK (cùng lượt, 5 phút cuối) không phải lúc khớp.
      const sameCall = (previousKeysOf.get(parent.symbol) ?? previous) === callKeyOf(parent.symbol, state)
      if (previous === null || !isAuctionSession(previous) || sameCall) continue
      const quote = getQuote(parent.symbol)
      if (quote && isRunning(parent)) matchAuctionChildren(parent, quote)
    }

    for (const parent of liveParents) {
      if (nowOf(parent) === 'ATC' && prevOf(parent) !== 'ATC' && isRunning(parent)) cancelOpenMtlChildren(parent)
    }

    // Hết khớp lệnh trong ngày (HOSE 14:45): lệnh trong ngày hết hiệu lực, lệnh nhiều phiên mang sang phiên sau.
    // Mỗi bảng đóng một lần mỗi ngày, theo giờ của bảng đó.
    const open: ParentOrder[] = []
    const closingNow = new Set<string>()
    for (const parent of liveParents) {
      if (!isMatchingOver(nowOf(parent))) {
        open.push(parent)
        continue
      }
      const key = boardKey(parent.symbol, state)
      if (closedBoards.has(key) && !closingNow.has(key)) continue
      closingNow.add(key)
      if (!isTerminalStatus(parent.status)) closeDay(parent)
    }
    for (const key of closingNow) closedBoards.add(key)
    if (isMatchingOver(state.session)) closedDate = state.trading_date

    for (const parent of open) if (isRunning(parent)) checkOwnDeadline(parent)

    for (const parent of open) {
      // Nghỉ trưa và trước giờ mở cửa không gửi lệnh mới. ATO, ATC gửi lệnh được nhưng chỉ khớp lúc hết phiên.
      const session = nowOf(parent)
      if (session !== 'CONTINUOUS' && !isAuctionSession(session)) continue
      const quote = getQuote(parent.symbol)
      if (!quote) continue
      if (session === 'CONTINUOUS' && isRunning(parent)) fillChildren(parent, quote)
      if (isRunning(parent)) stepParent(parent, quote)
      settleParent(parent)
    }
  }

  /** Lệnh đang hủy mà còn Child SENDING, UNKNOWN: đối soát ngay ở nhịp sau để lệnh không bị kẹt mãi. */
  function reconcilePendingCancel(parent: ParentOrder) {
    for (const child of childrenOf(parent)) {
      if (isAwaitingCore(child)) setChildStatus(child, 'CANCELLED', 'RECOVERY', undefined, { reason_code: 'RECONCILED_CANCELLED' })
    }
  }

  // ===== Thao tác của người dùng =====

  function assertAllowed(parent: ParentOrder, action: OrderAction) {
    const availability = getAllowedActions(
      parent.status,
      sessionOf(parent.symbol),
      parent.reason_code,
      rulesOfSymbol(parent.symbol),
      getQuote(parent.symbol)?.phase,
    )[action]
    if (!availability.allowed) throw new EngineError(availability.reason ?? 'Không được phép thao tác')
  }

  function buildConditions(parent: ParentOrder): OrderCondition[] {
    const id = parent.parent_order_id
    const create = (index: number, type: string, code: string | null, group: string | null = null): OrderCondition => ({
      condition_id: `${id}-C${index}`,
      parent_order_id: id,
      condition_type: type,
      trigger_price: code ? getNumberParam(parent, code) : null,
      oco_group_id: group,
      status: 'ACTIVE',
      triggered_at: null,
    })

    switch (parent.strategy_type) {
      case 'STOP':
      case 'STOP_LIMIT':
        return [create(1, 'STOP', 'trigger_price')]
      case 'TAKE_PROFIT':
        return [create(1, 'TAKE_PROFIT', 'trigger_price')]
      case 'TRAILING_STOP':
        return [create(1, 'TRAILING_STOP', null)]
      case 'HUNT':
        return [create(1, 'HUNT', 'hunt_price')]
      case 'OCO':
      case 'BRACKET':
        return [
          create(1, 'TAKE_PROFIT', 'tp_price', `OCO-${id}`),
          create(2, 'STOP', 'sl_price', `OCO-${id}`),
        ]
      default:
        return []
    }
  }

  function createOrder(request: CreateOrderRequest, userId: string): ParentOrder {
    if (isKillSwitched(request.account_no)) {
      throw new EngineError('Tài khoản đang bị dừng bởi kill switch, chưa đặt được lệnh mới')
    }
    // Lệnh phát sinh: kiểm tra độ sâu trước khi tạo (Đợt 12.4).
    if (request.derived_from_id) {
      const originParent = parents.find((p) => p.parent_order_id === request.derived_from_id)
      if (originParent) {
        const depthError = checkDerivedDepth(originParent)
        if (depthError) throw new EngineError(depthError, 422)
      }
    }
    // Một đường kiểm tra duy nhất (như backend thật): luật giao dịch theo gói luật của mã + luật đặt lệnh
    // của cấu hình hệ thống (chỉ áp cho lệnh mới; lệnh đang chạy giữ tham số lúc đặt).
    // Chưa có giá của mã (engine chưa nhận nhịp nào) thì chỉ kiểm được luật cấu hình.
    // Test đơn vị của engine tắt enforceRules để đặt được lệnh giá ngoài biên (lệnh con không khớp).
    const values = fromCreateOrderRequest(request)
    const ruleErrors = enforceRules && getQuote(request.symbol)
      ? validateOrderValues(values, validationContext())
      : validateOrderRules(values, config.getOrderRules())
    if (ruleErrors.length > 0) throw new EngineError(ruleErrors[0].message, 422, ruleErrors)
    const today = getToday()
    const now = nowIso()
    orderSequence += 1
    const parentOrderId = `PO-${today.replaceAll('-', '')}-${String(orderSequence).padStart(4, '0')}`
    const parent: ParentOrder = {
      parent_order_id: parentOrderId,
      client_request_id: request.client_request_id,
      account_no: request.account_no,
      symbol: request.symbol,
      side: request.side,
      total_qty: request.total_qty,
      executed_qty: 0,
      limit_price: request.limit_price,
      strategy_type: request.strategy_type,
      status: 'ACTIVE',
      reason_code: null,
      valid_from: now,
      valid_to: request.valid_to ?? today,
      persistence_mode: request.persistence_mode,
      ...(request.template_id ? { template_id: request.template_id } : {}),
      ...(request.lot_type === 'ODD' ? { lot_type: 'ODD' as const } : {}),
      ...(request.derived_from_id ? { derived_from_id: request.derived_from_id } : {}),
      ...(request.basket_id ? { basket_id: request.basket_id } : {}),
      version: 1,
      created_at: now,
      updated_at: now,
    }
    parents.push(parent)
    // Lưu cấu hình lệnh phát sinh nếu có (Đợt 12.4).
    if (request.derived_config) {
      derivedConfigs.set(parentOrderId, { ...request.derived_config, parent_order_id: parentOrderId })
    }
    // Room ngoại bị trừ ngay khi đặt lệnh mua (KRX), không đợi khớp.
    if (needsRoom(parent)) {
      parent.foreign_room_held = true
      changeRoom(parent, -parent.total_qty)
    }
    runtimeOf(parent) // Ghi nhận giờ tạo ngay, vì hạn chờ của HUNT tính từ lúc này.
    parameters.set(parentOrderId, request.parameters)
    conditions.push(...buildConditions(parent))
    const quote = getQuote(request.symbol)
    if (quote) {
      snapshots.set(parentOrderId, {
        arrival_price: quote.last_price,
        arrival_bid: quote.bid_price,
        arrival_ask: quote.ask_price,
        arrival_timestamp: now,
      })
    }
    logEvent(parentOrderId, null, 'CREATE', null, 'ACTIVE', userId, request.template_id ? { template_id: request.template_id } : undefined)
    return parent
  }

  function pauseOrder(parentOrderId: string, userId: string) {
    const parent = requireParent(parentOrderId)
    assertAllowed(parent, 'pause')
    cancelOpenChildren(parent, userId)
    setParentStatus(parent, 'PAUSED_USER', 'PAUSE', userId, { reason_code: 'USER_PAUSE' })
    return parent
  }

  function resumeOrder(parentOrderId: string, userId: string) {
    const parent = requireParent(parentOrderId)
    assertAllowed(parent, 'resume')
    // Lúc tạm dừng thị trường vẫn chạy: bỏ phần KL đó để POV không tính bù một lần.
    const runtime = runtimeOf(parent)
    runtime.lastVolume = null
    runtime.povAccumulated = 0
    setParentStatus(parent, parent.executed_qty > 0 ? 'PARTIALLY_EXECUTED' : 'ACTIVE', 'RESUME', userId, { reason_code: 'USER_RESUME' })
    settleParent(parent)
    return parent
  }

  function cancelOrder(parentOrderId: string, userId: string) {
    const parent = requireParent(parentOrderId)
    assertAllowed(parent, 'cancel')
    setParentStatus(parent, 'CANCEL_PENDING', 'CANCEL', userId, { reason_code: 'USER_CANCEL' })
    cancelOpenChildren(parent, userId)
    cancelConditions(parent, null, userId)
    settleParent(parent)
    return parent
  }

  /**
   * Đổi tỷ lệ tham gia (và trần) của lệnh POV đang còn hiệu lực (Đợt 14.5, sửa hàng loạt). Có hiệu lực từ nhịp kế tiếp:
   * stepPov đọc tham số mỗi nhịp. Không đổi KL hay giá nên không đụng lệnh con đang chờ.
   */
  function updateAlgoParameters(parentOrderId: string, change: { participationPct: number; maxPct?: number }, userId: string) {
    const parent = requireParent(parentOrderId)
    if (parent.strategy_type !== 'POV') throw new EngineError('Chỉ lệnh POV đổi được tỷ lệ tham gia', 422)
    if (isTerminalStatus(parent.status) || parent.status === 'CANCEL_PENDING') {
      throw new EngineError('Lệnh đã kết thúc hoặc đang chờ hủy, không đổi được tham số')
    }
    const current = parameters.get(parentOrderId) ?? []
    const result = applyPovParameters(current, change)
    if (result.error) throw new EngineError(result.error, 422)
    const snapshotOf = (list: StrategyParameter[]) =>
      JSON.stringify({
        participation_pct: list.find((item) => item.parameter_code === 'participation_pct')?.parameter_value ?? null,
        max_pct: list.find((item) => item.parameter_code === 'max_pct')?.parameter_value ?? null,
      })
    parameters.set(parentOrderId, result.parameters)
    parent.version += 1
    parent.updated_at = nowIso()
    logEvent(parentOrderId, null, 'MODIFY', snapshotOf(current), snapshotOf(result.parameters), userId)
    return parent
  }

  function updateOrder(parentOrderId: string, request: UpdateOrderRequest, userId: string) {
    const parent = requireParent(parentOrderId)
    assertAllowed(parent, 'edit')
    if (isRepriceRequired(parent.status, parent.reason_code)) {
      throw new EngineError('Lệnh đang tạm dừng vì giá ngoài biên độ, chỉ được sửa giá')
    }
    if (request.version !== parent.version) {
      throw new EngineError('Lệnh vừa được thay đổi ở nơi khác, vui lòng mở lại để sửa')
    }

    const hasLimitPrice = STRATEGIES[parent.strategy_type].fields.some((field) => field.name === 'limit_price')
    const limitPrice = hasLimitPrice ? request.limit_price : null
    // KRX: mỗi lần sửa chỉ đổi giá HOẶC khối lượng (amendPolicy của pack).
    const rules = rulesOfSymbol(parent.symbol)
    const kind = classifyAmend({ price: parent.limit_price, qty: parent.total_qty }, { price: limitPrice, qty: request.total_qty })
    if ((kind === 'BOTH' && rules.amendPolicy.oneFieldPerAmend) || kind === 'NONE') {
      const code = kind === 'BOTH' ? 'AMEND_ONE_FIELD' : 'AMEND_NO_CHANGE'
      const message = ruleMessage({ code, params: {} })
      throw new EngineError(message, 422, [{ field: kind === 'BOTH' ? 'limit_price' : 'total_qty', message, code }])
    }
    const amendKind = kind === 'BOTH' ? undefined : kind
    const isBracket = parent.strategy_type === 'BRACKET'
    if (isBracket && parent.executed_qty >= parent.total_qty && workingOf(parent) === 0) {
      throw new EngineError('Lệnh Bracket đã vào đủ, không sửa được nữa')
    }

    // Dùng lại luật của ticket, nhưng chỉ xét các ô đang sửa và các ô phụ thuộc giá của Bracket.
    const checkedFields = new Set<string>(isBracket ? ['total_qty', 'limit_price', 'tp_price', 'sl_price'] : ['total_qty', 'limit_price'])
    const errors = validateOrderValues(
      fromCreateOrderRequest({
        client_request_id: parent.client_request_id,
        account_no: parent.account_no,
        symbol: parent.symbol,
        side: parent.side,
        total_qty: request.total_qty,
        limit_price: limitPrice,
        strategy_type: parent.strategy_type,
        persistence_mode: parent.persistence_mode,
        valid_to: parent.valid_to,
        parameters: parameters.get(parent.parent_order_id) ?? [],
      }),
      { getQuote, today: getToday() },
    ).filter((error) => checkedFields.has(error.field))
    if (errors.length > 0) throw new EngineError(errors[0].message, 422)

    const unknownQty = childrenOf(parent)
      .filter((child) => child.status === 'UNKNOWN')
      .reduce((sum, child) => sum + child.quantity - child.filled_qty, 0)
    const minimum = parent.executed_qty + unknownQty
    if (request.total_qty < minimum) {
      throw new EngineError(`Khối lượng mới không được nhỏ hơn ${minimum} (đã khớp cộng lệnh con chưa rõ)`, 422)
    }
    // Tăng KL lệnh mua của nhà đầu tư nước ngoài: phần tăng thêm phải còn room.
    const added = request.total_qty - parent.total_qty
    const room = roomQuote(parent.symbol)
    if (added > 0 && room && holdsRoom(parent)) {
      const violation = checkForeignRoom(parent.side, added, symbolInfoFromQuote(room), { isForeign: true })[0]
      if (violation) throw new EngineError(ruleMessage(violation), 422, [{ field: 'total_qty', message: ruleMessage(violation), code: violation.code }])
    }

    const oldValue = JSON.stringify({ total_qty: parent.total_qty, limit_price: parent.limit_price })
    const oldLimit = parent.limit_price
    changeRoom(parent, parent.total_qty - request.total_qty)
    parent.total_qty = request.total_qty
    parent.limit_price = limitPrice
    parent.version += 1
    parent.updated_at = nowIso()
    logEvent(
      parent.parent_order_id,
      null,
      'MODIFY',
      oldValue,
      JSON.stringify({ total_qty: parent.total_qty, limit_price: parent.limit_price }),
      userId,
      amendKind ? { amend_kind: amendKind } : undefined,
    )
    amendOpenChildren(parent, amendKind, oldLimit, losesPriority(amendKind ?? 'PRICE', rules), userId)
    settleParent(parent)
    return parent
  }

  /**
   * Sửa lệnh con LO đang chờ TẠI CHỖ thay vì hủy rồi sinh lại (KRX):
   * - đổi giá: lệnh con đặt ở giá giới hạn cũ đổi sang giá mới, mất ưu tiên thời gian;
   * - giảm KL: cắt bớt từ lệnh con mới nhất cho vừa phần còn lại, giữ ưu tiên;
   * - tăng KL: lệnh LO thường (LIMIT) tăng KL lệnh con và mất ưu tiên; lệnh thuật toán tự sinh thêm lệnh con.
   * Lệnh con không phải LO (MTL, ATO, ATC) vẫn hủy và sinh lại như trước. Lệnh con đang chờ Core giữ nguyên.
   */
  function amendOpenChildren(
    parent: ParentOrder,
    kind: AmendKind | undefined,
    oldLimit: number | null,
    losesQueue: boolean,
    userId: string,
  ) {
    const amendable = childrenOf(parent).filter(
      (child) =>
        !isExitChild(parent, child) &&
        (child.status === 'CREATED' || child.status === 'ACKNOWLEDGED' || child.status === 'PARTIAL_FILLED'),
    )
    const now = nowIso()
    const logChild = (child: ChildOrder, before: object, after: object, amend: AmendKind) =>
      logEvent(parent.parent_order_id, child.child_order_id, 'MODIFY', JSON.stringify(before), JSON.stringify(after), userId, {
        amend_kind: amend,
      })
    for (const child of amendable) {
      if (child.order_type !== 'LO') setChildStatus(child, 'CANCELLED', 'CANCEL', userId)
    }
    const lo = amendable.filter((child) => child.order_type === 'LO' && isChildLive(child.status))
    if (kind === 'PRICE' && parent.limit_price !== null) {
      for (const child of lo) {
        if (child.price !== oldLimit) continue
        logChild(child, { price: child.price }, { price: parent.limit_price }, 'PRICE')
        child.price = parent.limit_price
        if (losesQueue) child.priority_at = now
      }
    } else if (kind === 'QTY_DOWN') {
      let excess = workingOf(parent) - (parent.total_qty - parent.executed_qty)
      for (const child of [...lo].reverse()) {
        if (excess <= 0) break
        const cut = Math.min(excess, child.quantity - child.filled_qty)
        excess -= cut
        const quantity = child.quantity - cut
        logChild(child, { quantity: child.quantity }, { quantity }, 'QTY_DOWN')
        if (quantity <= child.filled_qty) setChildStatus(child, 'CANCELLED', 'CANCEL', userId)
        else child.quantity = quantity
      }
    } else if (kind === 'QTY_UP' && parent.strategy_type === 'LIMIT' && lo.length > 0) {
      const child = lo[lo.length - 1]
      const quantity = child.quantity + allowedOf(parent)
      logChild(child, { quantity: child.quantity }, { quantity }, 'QTY_UP')
      child.quantity = quantity
      if (losesQueue) child.priority_at = now
    }
  }

  /** Các giá cần sửa của lệnh đang tạm dừng vì giá ngoài biên độ. */
  function getRepriceFields(parentOrderId: string) {
    return getActivePriceFields(requireParent(parentOrderId))
  }

  /**
   * Sửa giá lệnh PAUSED_SYSTEM do giá ngoài biên độ. Mọi giá còn dùng tới phải hợp lệ trong biên độ
   * ngày hiện tại thì mới nhận, và lệnh tự chạy lại. KL không đổi. Giá không còn dùng tới bị bỏ qua.
   */
  function repriceOrder(parentOrderId: string, request: RepriceOrderRequest, userId: string) {
    const parent = requireParent(parentOrderId)
    assertAllowed(parent, 'edit')
    if (!isRepriceRequired(parent.status, parent.reason_code)) {
      throw new EngineError('Chỉ sửa giá được với lệnh tạm dừng vì giá ngoài biên độ')
    }
    if (request.version !== parent.version) {
      throw new EngineError('Lệnh vừa được thay đổi ở nơi khác, vui lòng mở lại để sửa')
    }
    const quote = getQuote(parent.symbol)
    if (!quote) throw new EngineError('Chưa có giá của mã này, vui lòng thử lại')

    const before = getActivePriceFields(parent)
    const after = before.map((field) => ({ ...field, value: request.prices[field.name] ?? field.value }))
    const newParameters = (parameters.get(parent.parent_order_id) ?? []).map((parameter) => {
      const changed = after.find((field) => field.name === parameter.parameter_code)
      return changed ? { ...parameter, parameter_value: String(changed.value) } : parameter
    })
    const newLimit = after.find((field) => field.name === 'limit_price')?.value ?? parent.limit_price

    // Đã kích hoạt hoặc đã vào đủ KL thì các giá gốc không còn so sánh được với nhau, chỉ xét biên độ.
    const checkBandOnly = getTriggeredCondition(parent) !== undefined || parent.executed_qty >= parent.total_qty
    const activeNames = new Set<string>(before.map((field) => field.name))
    const errors = checkBandOnly
      ? after
          .map((field) => {
            const rule = buildRuleContext(quote, getToday())
            const violation = checkPrice(field.value, rule.rules, rule.symbol)[0]
            return violation ? ruleMessage(violation) : null
          })
          .filter((message) => message !== null)
      : validateOrderValues(
          fromCreateOrderRequest({
            client_request_id: parent.client_request_id,
            account_no: parent.account_no,
            symbol: parent.symbol,
            side: parent.side,
            total_qty: parent.total_qty,
            limit_price: newLimit,
            strategy_type: parent.strategy_type,
            persistence_mode: parent.persistence_mode,
            valid_to: parent.valid_to,
            parameters: newParameters,
          }),
          { getQuote, today: getToday() },
        )
          .filter((error) => activeNames.has(error.field))
          .map((error) => error.message)
    if (errors.length > 0) throw new EngineError(errors[0], 422)

    const toText = (fields: OrderPriceField[]) =>
      JSON.stringify(Object.fromEntries(fields.map((field) => [field.name, field.value])))
    parameters.set(parent.parent_order_id, newParameters)
    parent.limit_price = newLimit
    for (const field of after) {
      const condition = conditions.find(
        (item) =>
          item.parent_order_id === parent.parent_order_id &&
          (field.name === 'trigger_price' ||
            (field.name === 'tp_price' && item.condition_type === 'TAKE_PROFIT') ||
            (field.name === 'sl_price' && item.condition_type === 'STOP') ||
            (field.name === 'hunt_price' && item.condition_type === 'HUNT')),
      )
      if (condition) condition.trigger_price = field.value
    }
    parent.version += 1
    parent.reason_code = null
    logEvent(parent.parent_order_id, null, 'MODIFY', toText(before), toText(after), userId)
    setParentStatus(parent, parent.executed_qty > 0 ? 'PARTIALLY_EXECUTED' : 'ACTIVE', 'RESUME', userId, { reason_code: 'USER_REPRICE' })
    settleParent(parent)
    return parent
  }

  // ===== Dành cho đối soát và nút bơm lỗi (Màn 4) =====

  /** Mất phản hồi từ Core: lệnh con chuyển UNKNOWN nhưng vẫn tính là working. */
  function markChildUnknown(childOrderId: string) {
    const child = children.find((item) => item.child_order_id === childOrderId)
    if (!child || !isChildLive(child.status)) throw new EngineError('Không tìm thấy lệnh con đang chờ', 404)
    setChildStatus(child, 'UNKNOWN', 'CHILD_UNKNOWN', undefined, { reason_code: 'ACK_TIMEOUT' })
  }
  /**
   * Core hủy phần chưa khớp của lệnh con (ví dụ hết hiệu lực trên sàn). Phần đã khớp giữ nguyên,
   * lệnh cha sinh lệnh con kế tiếp theo KL đã khớp thật ở nhịp sau (TC-E2E-051).
   */
  function cancelChildByCore(childOrderId: string) {
    const child = children.find((item) => item.child_order_id === childOrderId)
    if (!child || !isChildLive(child.status) || isAwaitingCore(child)) {
      throw new EngineError('Không tìm thấy lệnh con đang chờ khớp trên Core', 404)
    }
    setChildStatus(child, 'CANCELLED', 'CANCEL')
    settleParent(requireParent(child.parent_order_id))
    return child
  }

  /** Đối soát xong: phần chưa khớp của Child UNKNOWN được giải phóng để sinh lại. */
  function reconcileUnknownChild(childOrderId: string, userId?: string) {
    const child = children.find((item) => item.child_order_id === childOrderId)
    if (!child || child.status !== 'UNKNOWN') throw new EngineError('Không tìm thấy lệnh con UNKNOWN', 404)
    setChildStatus(child, 'CANCELLED', 'RECOVERY', userId, { reason_code: 'RECONCILED_CANCELLED' })
    settleParent(requireParent(child.parent_order_id))
  }

  /**
   * Vận hành đối soát ngay, không chờ hết thời gian. Child đang chờ đối soát tự động thì theo kết cục đã định;
   * Child khác (lệnh mẫu) coi là Core đã nhận khi có core_order_id.
   */
  function reconcileChildNow(childOrderId: string, userId: string) {
    const child = children.find((item) => item.child_order_id === childOrderId)
    if (child?.status !== 'UNKNOWN') throw new EngineError('Lệnh con này không còn ở trạng thái UNKNOWN', 404)
    const pending = pendingRecoveries.find((item) => item.child_order_id === childOrderId)
    pendingRecoveries = pendingRecoveries.filter((item) => item !== pending)
    recoverChild({ child_order_id: childOrderId, core_received: pending?.core_received ?? child.core_order_id !== null }, userId)
    return child
  }

  /** Vận hành mở lại lệnh PAUSED_SYSTEM: bắt buộc có lý do, ghi RESUME kèm người thao tác và lý do. */
  /**
   * Ghi quyết định xử lý một dòng chênh lệch đối soát vào nhật ký của lệnh: OrderEvent DECISION
   * với old_value `RECON:<mã dòng>`, new_value là bước xử lý, `reason` là ghi chú. Không đổi trạng thái lệnh.
   */
  function logReconDecision(input: {
    parent_order_id: string
    child_order_id: string | null
    row_id: string
    step: 'RESOLVE_REQUESTED' | 'RESOLVED' | 'RESOLVE_REJECTED'
    note: string
    user_id: string
  }) {
    requireParent(input.parent_order_id)
    logEvent(input.parent_order_id, input.child_order_id, 'DECISION', `RECON:${input.row_id}`, input.step, input.user_id, {
      reason: input.note,
    })
    return events[events.length - 1]
  }

  function reopenOrder(parentOrderId: string, reason: string, userId: string) {
    const parent = requireParent(parentOrderId)
    if (parent.status !== 'PAUSED_SYSTEM') throw new EngineError('Chỉ mở lại được lệnh đang bị hệ thống tạm dừng')
    const trimmed = reason.trim()
    if (trimmed === '') throw new EngineError('Phải nhập lý do mở lại', 422)
    const isStale = isQuoteStale(market?.quote_age_seconds ?? 0)
    const block = getReopenBlock(parent.reason_code, isKillSwitched(parent.account_no), isStale)
    if (block) throw new EngineError(block)

    const runtime = runtimeOf(parent)
    runtime.lastVolume = null // Không tính bù KL của POV trong lúc tạm dừng.
    runtime.povAccumulated = 0
    runtime.rejectStreak = 0
    parent.reason_code = null
    setParentStatus(parent, parent.executed_qty > 0 ? 'PARTIALLY_EXECUTED' : 'ACTIVE', 'RESUME', userId, {
      reason: trimmed,
      reason_code: 'OPS_REOPEN',
    })
    notify(parentOrderId, 'PARENT_RESUMED', `Lệnh ${parentOrderId} được ${userId} mở lại. Lý do: ${trimmed}`)
    settleParent(parent)
    return parent
  }

  function requireRunning(parentOrderId: string) {
    const parent = requireParent(parentOrderId)
    if (!isRunning(parent)) throw new EngineError('Chỉ bơm được lỗi này vào lệnh đang chạy', 422)
    return parent
  }

  function injectRejectNext(parentOrderId: string, rejectCode?: CoreRejectCode) {
    const parent = requireRunning(parentOrderId)
    pendingFaults.push({ parent_order_id: parentOrderId, type: 'REJECT', ...(rejectCode ? { reject_code: rejectCode } : {}) })
    return parent
  }

  /** TC-E2E-140: timeout trước khi Core tạo lệnh. TC-E2E-141: timeout nhưng Core đã tạo lệnh. */
  function injectTimeout(parentOrderId: string, type: 'TIMEOUT_BEFORE_CORE' | 'TIMEOUT_AFTER_CORE') {
    const parent = requireRunning(parentOrderId)
    pendingFaults.push({ parent_order_id: parentOrderId, type })
    return parent
  }

  /** Phát lại đúng báo khớp cuối cùng của lệnh. */
  function injectDuplicateFill(parentOrderId: string) {
    const parent = requireParent(parentOrderId)
    const last = executions.filter((item) => item.parent_order_id === parentOrderId).at(-1)
    if (!last) throw new EngineError('Lệnh này chưa có lần khớp nào để báo trùng', 422)
    applyExecution({
      child_order_id: last.child_order_id,
      exchange_match_id: last.exchange_match_id,
      price: last.price,
      qty: last.qty,
    })
    return parent
  }

  // ===== Kill switch =====

  function isKillSwitched(accountNo: string) {
    return killSwitch.global || killSwitch.accounts.includes(accountNo)
  }

  /**
   * Dừng khẩn cấp: mọi lệnh chưa kết thúc trong phạm vi chuyển PAUSED_SYSTEM và hủy lệnh con chưa khớp.
   * Cố ý không kiểm tra phiên: đây là thao tác khẩn cấp nên được hủy cả trong ATO, ATC.
   */
  function activateKillSwitch(request: KillSwitchRequest, userId: string) {
    const label = request.scope === 'ALL' ? 'ALL' : `ACCOUNT:${request.account_no}`
    if (request.scope === 'ALL') killSwitch.global = true
    else if (!killSwitch.accounts.includes(request.account_no)) killSwitch.accounts.push(request.account_no)

    for (const parent of parents) {
      if (isTerminalStatus(parent.status) || parent.status === 'CANCEL_PENDING') continue
      if (parent.reason_code === 'KILL_SWITCH' || !isKillSwitched(parent.account_no)) continue
      logEvent(parent.parent_order_id, null, 'DECISION', null, `KILL_SWITCH:${label}`, userId, { reason_code: 'KILL_SWITCH' })
      pauseBySystem(parent, 'KILL_SWITCH', 'vận hành đã kích hoạt kill switch.', userId)
    }
    return killSwitch
  }

  /** Chỉ cho đặt lệnh mới trở lại. Lệnh đã dừng giữ nguyên, để không có lệnh nào tự gửi lại ra sàn. */
  function releaseKillSwitch(request: KillSwitchRequest) {
    if (request.scope === 'ALL') killSwitch.global = false
    else killSwitch.accounts = killSwitch.accounts.filter((account) => account !== request.account_no)
    return killSwitch
  }

  // ===== Màn vận hành =====

  function getOpsAlerts(isStale: boolean): OpsAlert[] {
    const alerts: OpsAlert[] = []
    if (isStale) {
      alerts.push({
        alert_id: 'MARKET_DATA_STALE',
        type: 'MARKET_DATA_STALE',
        parent_order_id: null,
        child_order_id: null,
        message: `Dữ liệu giá trễ ${formatNumber(market?.quote_age_seconds ?? 0)} giây.`,
        time: nowIso(),
      })
    }
    for (const parent of parents) {
      if (parent.status === 'PAUSED_SYSTEM') {
        const reason = notifications
          .filter((item) => item.parent_order_id === parent.parent_order_id && item.notification_type === 'PARENT_PAUSED')
          .at(-1)?.message
        alerts.push({
          alert_id: `PAUSED-${parent.parent_order_id}`,
          type: 'PARENT_PAUSED_SYSTEM',
          parent_order_id: parent.parent_order_id,
          child_order_id: null,
          message: reason ?? `Lệnh ${parent.parent_order_id} đang bị hệ thống tạm dừng.`,
          time: parent.updated_at,
        })
      }
      if (isTerminalStatus(parent.status)) continue
      for (const child of childrenOf(parent)) {
        if (child.status !== 'UNKNOWN' && child.status !== 'REJECTED') continue
        const isUnknown = child.status === 'UNKNOWN'
        alerts.push({
          alert_id: child.child_order_id,
          type: isUnknown ? 'CHILD_UNKNOWN' : 'CHILD_REJECTED',
          parent_order_id: parent.parent_order_id,
          child_order_id: child.child_order_id,
          message: `${parent.symbol}: lệnh con chu kỳ ${child.cycle_no} ${isUnknown ? 'mất phản hồi từ Core' : 'bị Core từ chối'}.`,
          time: child.sent_at ?? child.created_at,
        })
      }
    }
    return alerts.sort((a, b) => b.time.localeCompare(a.time))
  }

  function getOpsOverview(): Omit<OpsOverview, 'feed_fault_active'> {
    const status_counts = Object.fromEntries(
      (Object.keys(PARENT_STATUS_STYLES) as ParentOrderStatus[]).map((status) => [
        status,
        parents.filter((parent) => parent.status === status).length,
      ]),
    ) as Record<ParentOrderStatus, number>
    const quoteAge = market?.quote_age_seconds ?? 0
    const isStale = isQuoteStale(quoteAge)
    return {
      status_counts,
      child_unknown: children.filter((child) => child.status === 'UNKNOWN').length,
      child_rejected: children.filter((child) => child.status === 'REJECTED').length,
      quote_age_seconds: quoteAge,
      is_feed_stale: isStale,
      alerts: getOpsAlerts(isStale),
      pending_faults: pendingFaults.filter((fault) => !isTerminalStatus(requireParent(fault.parent_order_id).status)),
      kill_switch: killSwitch,
      accounts: [...new Set(parents.map((parent) => parent.account_no))].sort(),
    }
  }

  // ===== Dữ liệu =====

  function load(seed: SeedData) {
    parents = seed.orders.map((order) => ({ ...order }))
    children = seed.children.map((child) => ({ ...child }))
    conditions = seed.conditions.map((condition) => ({ ...condition }))
    executions = seed.executions.map((execution) => ({ ...execution }))
    events = seed.events.map((event) => ({ ...event }))
    parameters.clear()
    seed.parameters.forEach((value, key) => parameters.set(key, value))
    snapshots.clear()
    seed.snapshots.forEach((value, key) => snapshots.set(key, value))
    runtimes.clear()
    seenMatchIds.clear()
    executions.forEach((execution) => seenMatchIds.add(execution.exchange_match_id))
    coreLedger.clear()
    buildCoreLedger(children, seed.coreOverrides).forEach((entry) => coreLedger.set(entry.child_order_id, entry))
    notifications = seed.notifications.map((notification) => ({ ...notification }))
    pendingFaults = []
    pendingAcks = []
    pendingRecoveries = []
    killSwitch = { global: false, accounts: [] }
    closedDate = null
    currentDate = null
    previousSession = null
    previousSessions = new Map()
    closedBoards.clear()
    orderSequence = seed.orders.length
    eventSequence = seed.events.length
    putThroughs = []
    putThroughEvents = []
    putThroughSequence = 0
  }

  function exportState(): EngineState {
    return {
      parents,
      children,
      conditions,
      executions,
      events,
      notifications,
      parameters: [...parameters],
      snapshots: [...snapshots],
      runtimes: [...runtimes],
      seenMatchIds: [...seenMatchIds],
      pendingFaults,
      pendingAcks,
      pendingRecoveries,
      killSwitch,
      closedDate,
      currentDate,
      previousSession,
      previousSessions: Object.fromEntries(previousSessions),
      closedBoards: [...closedBoards],
      orderSequence,
      eventSequence,
      matchSequence,
      coreSequence,
      coreLedger: [...coreLedger.values()],
      putThroughs,
      putThroughEvents,
      putThroughSequence,
      derivedConfigs: [...derivedConfigs.entries()],
    }
  }

  function importState(state: EngineState) {
    parents = state.parents
    children = state.children
    conditions = state.conditions
    executions = state.executions
    events = state.events
    notifications = state.notifications
    parameters.clear()
    state.parameters.forEach(([key, value]) => parameters.set(key, value))
    snapshots.clear()
    state.snapshots.forEach(([key, value]) => snapshots.set(key, value))
    runtimes.clear()
    state.runtimes.forEach(([key, value]) => runtimes.set(key, value))
    seenMatchIds.clear()
    state.seenMatchIds.forEach((id) => seenMatchIds.add(id))
    pendingFaults = state.pendingFaults
    pendingAcks = state.pendingAcks
    pendingRecoveries = state.pendingRecoveries
    killSwitch = state.killSwitch
    closedDate = state.closedDate
    currentDate = state.currentDate
    previousSession = state.previousSession
    previousSessions = new Map(Object.entries(state.previousSessions ?? {}))
    closedBoards.clear()
    ;(state.closedBoards ?? (state.closedDate ? [`${state.closedDate}|STO`] : [])).forEach((key) => closedBoards.add(key))
    orderSequence = state.orderSequence
    eventSequence = state.eventSequence
    matchSequence = state.matchSequence
    coreSequence = state.coreSequence
    putThroughs = state.putThroughs ?? []
    putThroughEvents = state.putThroughEvents ?? []
    putThroughSequence = state.putThroughSequence ?? 0
    derivedConfigs.clear()
    ;(state.derivedConfigs ?? []).forEach(([key, value]) => derivedConfigs.set(key, value))
    coreLedger.clear()
    ;(state.coreLedger ?? buildCoreLedger(children)).forEach((entry) => coreLedger.set(entry.child_order_id, entry))
  }

  return {
    onMarketTick,
    /** Lấy và xóa các lần lệnh của OMS lấy thanh khoản ở sổ lệnh từ sau lần gọi trước. */
    drainDepthTakes: () => {
      const taken = depthTakes
      depthTakes = []
      return taken
    },
    /** Lấy và xóa các thay đổi room ngoại (giữ khi đặt lệnh mua, trả khi hủy, hết hạn) để ghi vào bộ giả lập. */
    drainRoomChanges: () => {
      const changes = roomChanges
      roomChanges = []
      for (const change of changes) roomInFlight.set(change.symbol, (roomInFlight.get(change.symbol) ?? 0) + change.delta)
      return changes
    },
    /** Room ngoại còn lại của mã theo engine (gồm phần vừa giữ). */
    getForeignRoom: (symbol: string) => roomQuote(symbol)?.foreign_room,
    createPutThrough,
    confirmPutThrough: (dealId: string, userId: string) => decidePutThrough(dealId, 'MATCHED', userId),
    rejectPutThrough: (dealId: string, userId: string) => decidePutThrough(dealId, 'REJECTED', userId),
    cancelPutThrough,
    listPutThroughs: () => putThroughs,
    listPutThroughEvents: () => putThroughEvents,
    applyExecution,
    createOrder,
    pauseOrder,
    resumeOrder,
    cancelOrder,
    updateOrder,
    updateAlgoParameters,
    repriceOrder,
    getRepriceFields,
    markChildUnknown,
    reconcileUnknownChild,
    reconcileChildNow,
    reopenOrder,
    logReconDecision,
    injectRejectNext,
    injectTimeout,
    injectDuplicateFill,
    cancelChildByCore,
    /** Đổi hàm random (Chế độ Demo dùng seed cố định, thoát Demo thì trả lại Math.random). */
    setRandom: (next: () => number) => {
      random = next
    },
    activateKillSwitch,
    releaseKillSwitch,
    getOpsOverview,
    load,
    exportState,
    importState,
    listOrders: () => parents,
    getOrder: requireParent,
    getChildren: (parentOrderId: string) => children.filter((child) => child.parent_order_id === parentOrderId),
    getConditions: (parentOrderId: string) => conditions.filter((item) => item.parent_order_id === parentOrderId),
    getExecutions: (parentOrderId: string) => executions.filter((item) => item.parent_order_id === parentOrderId),
    getEvents: (parentOrderId: string) => events.filter((event) => event.parent_order_id === parentOrderId),
    getNotifications: (parentOrderId: string) =>
      notifications.filter((item) => item.parent_order_id === parentOrderId),
    getSnapshot: (parentOrderId: string) => snapshots.get(parentOrderId),
    /** Toàn bộ lệnh con, lần khớp, event (theo thứ tự xảy ra): cho Trung tâm lệnh. */
    listChildren: () => children,
    listExecutions: () => executions,
    listEvents: () => events,
    /** Sổ phía Core, để đối soát. */
    listCoreLedger: () => [...coreLedger.values()],
    getParameters: (parentOrderId: string) => parameters.get(parentOrderId) ?? [],
    getWorkingQty: (parentOrderId: string) => workingOf(requireParent(parentOrderId)),
    getAllowedQty: (parentOrderId: string) => allowedOf(requireParent(parentOrderId)),
  }
}

export type OrderEngine = ReturnType<typeof createOrderEngine>
