/**
 * Lệnh phát sinh (Đợt 12.4): pure functions, không phụ thuộc state hay engine.
 *
 * Quy tắc độ sâu tối đa 1 cấp: lệnh phát sinh (derived_from_id != null) không được có cấu hình
 * phát sinh tiếp — tránh vòng lặp lệnh vô hạn.
 */
import type { CreateOrderRequest, DerivedOrderConfig, ParentOrder } from '@/types/order'

/** Lệnh này có phải lệnh phát sinh từ lệnh khác không? */
export function isDerivedOrder(order: ParentOrder): boolean {
  return order.derived_from_id !== undefined && order.derived_from_id !== null
}

/**
 * Lệnh này có thể cấu hình lệnh phát sinh không?
 * Chặn khi bản thân đã là lệnh phát sinh (giới hạn 1 cấp).
 * Trả về câu lỗi nếu bị chặn, null nếu hợp lệ.
 */
export function checkDerivedDepth(order: ParentOrder): string | null {
  if (isDerivedOrder(order)) {
    return 'Lệnh phát sinh không được tiếp tục có cấu hình phát sinh (tối đa 1 cấp)'
  }
  return null
}

/**
 * Xây dựng CreateOrderRequest cho lệnh phát sinh.
 * @param config   - cấu hình lệnh phát sinh
 * @param parent   - lệnh gốc đã hoàn tất
 * @param avgPrice - giá khớp trung bình của lệnh gốc (đồng)
 * @param tickSize - bước giá (đồng) để làm tròn
 * @returns CreateOrderRequest chưa có client_request_id (do caller điền)
 */
export function buildDerivedOrderRequest(
  config: DerivedOrderConfig,
  parent: Pick<ParentOrder, 'account_no' | 'symbol' | 'executed_qty'>,
  avgPrice: number,
  tickSize: number,
): CreateOrderRequest | null {
  const qty = Math.floor((parent.executed_qty * config.qty_pct) / 100)
  if (qty <= 0) return null

  const rawPrice = avgPrice * (1 + config.limit_price_offset_pct / 100)
  // Làm tròn xuống bội số bước giá gần nhất (tickSize > 0 để tránh chia cho 0).
  const limit_price = tickSize > 0 ? Math.round(rawPrice / tickSize) * tickSize : Math.round(rawPrice)

  return {
    client_request_id: '',
    account_no: parent.account_no,
    symbol: parent.symbol,
    side: config.side,
    total_qty: qty,
    limit_price,
    strategy_type: config.strategy_type,
    persistence_mode: 'DAY',
    valid_to: null,
    parameters: [],
  }
}
