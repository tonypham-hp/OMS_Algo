// Chuyển dữ liệu form hoặc chân rổ thành `RiskOrder` cho bộ kiểm tra rủi ro. Hàm thuần: UI chỉ gọi và hiển thị.
import type { Side } from '@/types'
import type { RiskOrder } from './types'

/** Các ô của form đặt lệnh mà việc định giá cần. */
export interface RiskFormValues {
  account_no?: string
  symbol?: string
  side?: Side
  total_qty?: number
  limit_price?: number
  trigger_price?: number
  hunt_price?: number
}

const positive = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

/**
 * Giá dùng để tính giá trị lệnh: giá giới hạn, rồi giá kích hoạt, rồi giá săn; lệnh không có giá nào (Stop,
 * Trailing, lệnh thị trường) lấy giá khớp gần nhất. Null khi chưa đủ dữ liệu (chưa chọn tài khoản/mã, chưa nhập KL
 * hoặc chưa có giá nào): form chưa đủ để kiểm tra, không báo rủi ro.
 */
export function riskOrderFromForm(values: RiskFormValues, lastPrice: number | null | undefined): RiskOrder | null {
  if (!values.account_no || !values.symbol || !values.side || !positive(values.total_qty)) return null
  const price = [values.limit_price, values.trigger_price, values.hunt_price, lastPrice ?? undefined].find(positive)
  if (price === undefined) return null
  return { account_no: values.account_no, symbol: values.symbol, side: values.side, qty: values.total_qty, price }
}

/** Chân của rổ lệnh (src/baskets/basket.ts): cùng cách định giá với form. */
export function riskOrderFromLeg(
  accountNo: string,
  leg: { symbol: string; side: Side; total_qty: number; limit_price: number | null; trigger_price: number | null },
  lastPrice: number | null | undefined,
): RiskOrder | null {
  return riskOrderFromForm(
    {
      account_no: accountNo,
      symbol: leg.symbol,
      side: leg.side,
      total_qty: leg.total_qty,
      limit_price: leg.limit_price ?? undefined,
      trigger_price: leg.trigger_price ?? undefined,
    },
    lastPrice,
  )
}
