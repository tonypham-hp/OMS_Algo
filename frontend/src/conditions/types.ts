/** Loại điều kiện kích hoạt. */
export type ConditionKind = 'PRICE' | 'PRICE_CHANGE_PCT' | 'VOLUME' | 'TIME_WINDOW' | 'TRAILING'

/** Toán tử so sánh. */
export type ConditionOperator = 'GTE' | 'LTE' | 'GT' | 'LT' | 'EQ'

/** Hành động thực hiện khi nhóm điều kiện đạt. */
export type ConditionAction = 'NOTIFY' | 'START_ALGO' | 'SEND_ORDER' | 'SEND_BASKET'

/** Một điều kiện đơn trong nhóm. */
export interface Condition {
  id: string
  kind: ConditionKind
  symbol: string
  operator: ConditionOperator
  /** Ngưỡng so sánh: giá (đồng), % thay đổi, khối lượng. TIME_WINDOW không dùng trường này. */
  value: number
  /** Giờ bắt đầu cửa sổ thời gian "HH:MM"; chỉ dùng với kind=TIME_WINDOW. */
  validFrom?: string
  /** Giờ kết thúc cửa sổ thời gian "HH:MM"; chỉ dùng với kind=TIME_WINDOW. */
  validTo?: string
}

/**
 * Nhóm tối đa 5 điều kiện nối bằng AND. Hành động kích hoạt một lần rồi khóa (fired=true).
 * OCO: hai nhóm; một bên fired thì bên kia không được xét nữa.
 */
export interface ConditionGroup {
  id: string
  /** Tối đa 5 điều kiện, tất cả phải đạt (AND). */
  conditions: Condition[]
  action: ConditionAction
  /** Đã kích hoạt: không xét thêm. One-shot lock. */
  fired: boolean
}

/** Thông tin thị trường tối giản để evaluate điều kiện (hàm thuần, không phụ thuộc state). */
export interface ConditionSnapshot {
  symbol: string
  lastPrice: number
  /** Giá đóng cửa hôm trước, để tính % thay đổi. */
  prevClose: number
  /** Khối lượng khớp lũy kế trong ngày (cổ phiếu). */
  volume: number
  /** Giây trong ngày (0–86399), để kiểm phiên và TIME_WINDOW. */
  secondsOfDay: number
}

export interface ConditionDetail {
  conditionId: string
  met: boolean
}

export interface EvalResult {
  met: boolean
  detail: ConditionDetail[]
}
