// Kiểu dữ liệu theo ERD (mục 6 của docs/frontend-spec.md). Giữ đúng tên trường, kể cả snake_case,
// để khi nối backend FastAPI không phải đổi tên.
import type { OrderEvent } from './event'
import type { MarketWindowStats } from './market'
import type { LotKind } from '@/rules/types'

export type Side = 'BUY' | 'SELL'

export type StrategyType =
  | 'STOP'
  | 'STOP_LIMIT'
  | 'TAKE_PROFIT'
  | 'TRAILING_STOP'
  | 'OCO'
  | 'BRACKET'
  | 'ICEBERG'
  | 'TWAP'
  | 'VWAP'
  | 'POV'
  | 'HUNT'
  /** Đợt 8A: lệnh giới hạn LO thường (một lệnh con đủ KL), dùng cho lô lẻ. */
  | 'LIMIT'
  /** Đợt 12.5: lệnh ưu tiên (PRO), LO tại giá trần (mua) / giá sàn (bán), chỉ trong ATO, ATC. */
  | 'PRO'

export type ParentOrderStatus =
  | 'DRAFT'
  | 'ACTIVE'
  | 'PARTIALLY_EXECUTED'
  | 'PAUSED_USER'
  | 'PAUSED_SYSTEM'
  | 'CANCEL_PENDING'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'

export type PersistenceMode = 'DAY' | 'GTD' | 'MULTI_SESSION'

/** Lý do hệ thống tạm dừng lệnh. */
export type OrderReasonCode = 'PRICE_OUT_OF_BAND' | 'CHILD_REJECTED_REPEAT' | 'MARKET_DATA_STALE' | 'KILL_SWITCH' | 'SYMBOL_HALTED'

/** Các loại giá của lệnh, phải nằm trong biên độ ngày hiện tại. */
export type PriceFieldName = 'limit_price' | 'trigger_price' | 'tp_price' | 'sl_price' | 'hunt_price'

export interface ParentOrder {
  parent_order_id: string
  client_request_id: string
  account_no: string
  symbol: string
  side: Side
  total_qty: number
  executed_qty: number
  /** null khi lệnh không có giá giới hạn (Stop, Trailing Stop, OCO). */
  limit_price: number | null
  strategy_type: StrategyType
  status: ParentOrderStatus
  /** Ngoài ERD: lý do của PAUSED_SYSTEM, quyết định lệnh có được sửa giá hay không. */
  reason_code: OrderReasonCode | null
  valid_from: string
  valid_to: string
  persistence_mode: PersistenceMode
  /** Ngoài ERD: mẫu chiến lược đã dùng khi đặt lệnh (tùy chọn). */
  template_id?: string
  /** Ngoài ERD (Đợt 8A): lô chẵn hay lô lẻ (1–99 CP, chỉ LO). Không có là lô chẵn. */
  lot_type?: LotKind
  /** Ngoài ERD (Đợt 8A): lệnh mua của nhà đầu tư nước ngoài đang giữ room ngoại (trả lại phần chưa khớp khi kết thúc). */
  foreign_room_held?: boolean
  /** Ngoài ERD (Đợt 8A): lý do hết hạn khi status = EXPIRED (DAY_END: hết hiệu lực lúc hết khớp lệnh trong ngày). */
  expire_reason?: 'DAY_END' | 'VALID_TO_REACHED' | 'WINDOW_END' | 'HUNT_MAX_WAIT' | 'HUNT_NO_LEVEL'
  /** Ngoài ERD (Đợt 12.4): ID lệnh gốc đã kích hoạt lệnh phát sinh này. Không có = lệnh thường. */
  derived_from_id?: string | null
  /** Ngoài ERD (Đợt 12.6): mã rổ lệnh chứa lệnh này. Không có = lệnh đơn lẻ. */
  basket_id?: string
  version: number
  created_at: string
  updated_at: string
}

export type StrategyParameterDataType = 'INTEGER' | 'TIME'

export interface StrategyParameter {
  parameter_code: string
  parameter_value: string
  data_type: StrategyParameterDataType
}

export type ConditionStatus = 'ACTIVE' | 'TRIGGERED' | 'CANCELLED'

export interface OrderCondition {
  condition_id: string
  parent_order_id: string
  condition_type: string
  /** null với Trailing Stop: giá kích hoạt chỉ tính được khi engine theo dõi giá. */
  trigger_price: number | null
  oco_group_id: string | null
  status: ConditionStatus
  triggered_at: string | null
}

export type ChildOrderType = 'LO' | 'MTL' | 'ATO' | 'ATC'

export type ChildOrderStatus =
  | 'CREATED'
  | 'SENDING'
  | 'ACKNOWLEDGED'
  | 'PARTIAL_FILLED'
  | 'FILLED'
  | 'CANCEL_PENDING'
  | 'CANCELLED'
  | 'REJECTED'
  | 'UNKNOWN'
  | 'EXPIRED'

export interface ChildOrder {
  child_order_id: string
  parent_order_id: string
  cycle_no: number
  side: Side
  order_type: ChildOrderType
  price: number | null
  quantity: number
  filled_qty: number
  status: ChildOrderStatus
  client_order_id: string
  idempotency_key: string
  core_order_id: string | null
  created_at: string
  sent_at: string | null
  /**
   * Ngoài ERD (Đợt 8A): mốc ưu tiên thời gian của lệnh con trên sổ lệnh của sàn. Sửa giá hoặc tăng KL thì đặt lại
   * (mất ưu tiên), giảm KL thì giữ. Không có: bằng created_at.
   */
  priority_at?: string
}

export interface Execution {
  execution_id: string
  child_order_id: string
  parent_order_id: string
  exchange_match_id: string
  price: number
  qty: number
  match_time: string
}

export interface MarketSnapshot {
  arrival_price: number
  arrival_bid: number
  arrival_ask: number
  arrival_timestamp: string
}

/** Phần chi tiết của một lệnh cha ở Màn 3, ngoài thông tin lệnh cha. */
export interface OrderDetailData {
  parameters: StrategyParameter[]
  children: ChildOrder[]
  executions: Execution[]
  /** null khi lúc đặt lệnh chưa có giá của mã. */
  snapshot: MarketSnapshot | null
  events: OrderEvent[]
  /** KL và giá trị khớp toàn thị trường trong khoảng [kích hoạt, hoàn tất / hiện tại]. null khi không có arrival. */
  market: MarketWindowStats | null
}

/** Dữ liệu gửi lên khi đặt lệnh. Tham số riêng của từng loại lệnh nằm trong `parameters`. */
export interface CreateOrderRequest {
  client_request_id: string
  account_no: string
  symbol: string
  side: Side
  total_qty: number
  limit_price: number | null
  strategy_type: StrategyType
  persistence_mode: PersistenceMode
  valid_to: string | null
  parameters: StrategyParameter[]
  /** Ngoài ERD: mẫu chiến lược đã dùng để điền sẵn form (tùy chọn). */
  template_id?: string
  /** Ngoài ERD (Đợt 8A): lô lẻ (1–99 CP, chỉ LO). Không có là lô chẵn. */
  lot_type?: LotKind
  /** Ngoài ERD (Đợt 12.4): lệnh phát sinh được tạo bởi engine khi lệnh cha hoàn tất. */
  derived_from_id?: string
  /** Ngoài ERD (Đợt 12.6): mã rổ lệnh mà lệnh này thuộc về. */
  basket_id?: string
  /** Ngoài ERD (Đợt 12.4): cấu hình lệnh phát sinh sẽ được tạo khi lệnh này hoàn tất. */
  derived_config?: DerivedOrderConfig
}

export interface CreateOrderResponse {
  parent_order: ParentOrder
}

/** Dữ liệu gửi lên khi sửa lệnh. `version` để phát hiện lệnh đã bị đổi ở nơi khác. */
export interface UpdateOrderRequest {
  version: number
  total_qty: number
  limit_price: number | null
}

/** Một loại giá mà lệnh đang tạm dừng cần có giá hợp lệ. */
export interface OrderPriceField {
  name: PriceFieldName
  value: number
}

/** Dữ liệu gửi lên khi sửa giá lệnh PAUSED_SYSTEM do giá ngoài biên độ. */
export interface RepriceOrderRequest {
  version: number
  prices: Partial<Record<PriceFieldName, number>>
}

/**
 * Cấu hình lệnh phát sinh (Đợt 12.4): khi lệnh gốc hoàn tất, hệ thống tự đặt lệnh mới.
 * Tối đa 1 cấp: lệnh phát sinh không được có cấu hình phát sinh tiếp.
 */
export interface DerivedOrderConfig {
  /** ID lệnh cha sẽ kích hoạt. */
  parent_order_id: string
  side: Side
  strategy_type: StrategyType
  /**
   * Điều chỉnh giá giới hạn so với giá khớp trung bình của lệnh gốc (%).
   * Dương = cao hơn, âm = thấp hơn, 0 = bằng giá khớp.
   */
  limit_price_offset_pct: number
  /** Khối lượng theo % KL đã khớp của lệnh gốc (1–100). */
  qty_pct: number
}
