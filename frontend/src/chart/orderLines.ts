// Mô tả đường giá của lệnh cha đang xem trên biểu đồ (hàm thuần). Đường giá giới hạn (LO) vẽ liền và sửa được bằng
// kéo; đường giá điều kiện (kích hoạt/TP/SL) vẽ nét đứt. Luật có cho sửa hay không kiểm ở commit kéo-sửa.
import { STRATEGIES } from '@/config/strategies'
import { formatNumber } from '@/lib/format'
import type { ParentOrder, Side, StrategyParameter } from '@/types'

export type OrderLineKind = 'limit' | 'trigger'

export interface OrderLineSpec {
  id: string
  price: number
  side: Side
  label: string
  kind: OrderLineKind
  /** Đường này có thể kéo để sửa giá (chỉ giá giới hạn còn phần chưa khớp; luật kiểm thêm sau). */
  editable: boolean
}

const sideWord = (side: Side) => (side === 'BUY' ? 'Mua' : 'Bán')

/**
 * Đường giá của một lệnh cha: giá giới hạn (nếu có) cộng các giá điều kiện (kích hoạt/TP/SL) theo đúng khai báo của
 * loại lệnh. `parameters` là tham số lệnh (StrategyParameter) để lấy giá điều kiện.
 */
export function orderPriceLines(order: ParentOrder, parameters: StrategyParameter[] = []): OrderLineSpec[] {
  const remaining = order.total_qty - order.executed_qty
  const byCode = new Map(parameters.map((parameter) => [parameter.parameter_code, parameter.parameter_value]))
  const lines: OrderLineSpec[] = []

  for (const field of STRATEGIES[order.strategy_type].fields) {
    if (field.kind !== 'price') continue
    // Giá giới hạn nằm trên lệnh cha (số); giá điều kiện nằm trong tham số (chuỗi), phải chuyển sang số.
    const raw = field.name === 'limit_price' ? order.limit_price : byCode.get(field.name)
    const value = typeof raw === 'number' ? raw : raw != null && raw !== '' ? Number(raw) : null
    if (value === null || !Number.isFinite(value)) continue
    const isLimit = field.name === 'limit_price'
    lines.push({
      id: `${order.parent_order_id}:${field.name}`,
      price: value,
      side: order.side,
      kind: isLimit ? 'limit' : 'trigger',
      editable: isLimit && remaining > 0,
      label: isLimit
        ? `${sideWord(order.side)} ${formatNumber(remaining > 0 ? remaining : order.total_qty)} @ ${formatNumber(value)}`
        : `${field.label} ${formatNumber(value)}`,
    })
  }
  return lines
}
