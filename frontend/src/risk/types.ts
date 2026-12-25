// Bộ kiểm tra rủi ro trước khi gửi lệnh (Đợt 13.1): kiểu dữ liệu. Toàn bộ logic của src/risk/ là hàm thuần,
// không đọc store, không gọi API; mọi hạn mức đi vào qua `RiskLimits`. Mã lý do dùng chung hệ `RuleCode` của
// src/rules/types.ts, câu tiếng Việt ở RULE_REASONS (src/explain/reasons.ts), nên không có hệ mã riêng.
import type { RuleViolation } from '@/rules/types'
import type { ParentOrder, Position, Side } from '@/types'

/**
 * Hạn mức rủi ro. Tiền là đồng, `maxConcentrationPct` là % (0–100). Không có giá trị viết cứng trong logic:
 * giá trị mặc định tạm thời nằm ở src/risk/defaultLimits.ts, màn cấu hình sẽ thay ở Đợt 13.4.
 */
export interface RiskLimits {
  /** Giá trị tối đa của MỘT lệnh (KL × giá). */
  maxOrderValue: number
  /** KL tối đa của một mã, cộng dồn lệnh mới với phần còn lại của các lệnh đang mở cùng mã, cùng chiều. */
  maxQtyPerSymbol: number
  /** Tỷ trọng tối đa của một mã trên tổng danh mục (vị thế + tiền khả dụng), %. */
  maxConcentrationPct: number
  /** Số lệnh đang mở tối đa trên một mã, cùng tài khoản. */
  maxOpenOrdersPerSymbol: number
  /** Số lệnh đang mở tối đa trên cả tài khoản. */
  maxOpenOrdersPerAccount: number
  /** Dùng quá tỷ lệ này của hạn mức (0–1) mà chưa vượt thì cảnh báo mềm, ví dụ 0,8. */
  warnRatio: number
}

/** Lệnh mới cần kiểm tra. `price` là giá dùng để tính giá trị: giá giới hạn, hoặc giá khớp gần nhất với lệnh thị trường. */
export interface RiskOrder {
  account_no: string
  symbol: string
  side: Side
  /** KL của lệnh. 0 là lệnh "thăm dò" để đo mức đang dùng: không tính thêm lệnh nào vào số lệnh đang mở. */
  qty: number
  price: number
}

/** Phần của lệnh đang chờ mà bộ kiểm tra cần. */
export type RiskOpenOrder = Pick<
  ParentOrder,
  'account_no' | 'symbol' | 'side' | 'total_qty' | 'executed_qty' | 'limit_price' | 'status'
>

export type RiskPosition = Pick<Position, 'account_no' | 'symbol' | 'qty' | 'avg_cost'>

/** Mọi dữ liệu ngoài lệnh mới mà các luật cần. */
export interface RiskContext {
  limits: RiskLimits
  /** Lệnh đang mở của mọi tài khoản đang xét (luật tự lọc theo tài khoản). */
  openOrders: readonly RiskOpenOrder[]
  positions: readonly RiskPosition[]
  /** Giá khớp gần nhất theo mã, để định giá vị thế và lệnh đang mở không có giá giới hạn. */
  prices: Readonly<Record<string, number>>
  /** Tiền khả dụng của tài khoản đặt lệnh, chưa trừ lệnh mua đang treo. */
  availableCash: number
}

export type RiskRuleId =
  | 'MAX_ORDER_VALUE'
  | 'MAX_SYMBOL_QTY'
  | 'POSITION_CONCENTRATION'
  | 'MAX_OPEN_ORDERS_SYMBOL'
  | 'MAX_OPEN_ORDERS_ACCOUNT'
  | 'BUYING_POWER'

export type RiskStatus = 'pass' | 'warn' | 'fail'

/** Kết quả một luật: đạt/cảnh báo/không đạt, mức đã dùng so với hạn mức, và mã lý do (null khi đạt). */
export interface RiskCheckResult {
  rule: RiskRuleId
  status: RiskStatus
  /** Mức đã dùng sau lệnh mới, cùng đơn vị với `limit`. */
  used: number
  limit: number
  /** used / limit; 0 khi không có hạn mức và chưa dùng. */
  ratio: number
  /** `severity: 'error'` khi không đạt, `'warn'` khi sắp chạm hạn mức. */
  violation: RuleViolation | null
}

export interface RiskReport {
  /** Có ít nhất một luật không đạt: không được gửi lệnh. */
  blocked: boolean
  results: RiskCheckResult[]
  failures: RuleViolation[]
  warnings: RuleViolation[]
}
