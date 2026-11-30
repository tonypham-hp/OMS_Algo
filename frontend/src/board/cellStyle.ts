// Màu ô của Bảng giá (Đợt 11A): theo VỊ TRÍ của giá so với tham chiếu / trần / sàn (không theo chiều tick),
// quy ước VN: trần tím, tăng xanh lá, tham chiếu vàng, giảm đỏ, sàn xanh lam (token --price-*, có bảng màu mù màu).
// Hàm thuần, test ở cellStyle.test.ts.
import { getPriceLevel, type PriceLevel } from '@/config/priceColors'
import type { SymbolQuote } from '@/types'
import { bookPrice, shownMatchPrice, type BoardColumn } from './columns'

export { shownMatchPrice }

/** Mức giá của một ô; null: ô trung tính (Tổng KL, NN, room) hoặc ô trống. */
export function boardCellLevel(column: BoardColumn, quote: SymbolQuote): PriceLevel | null {
  if (column.id === 'ref') return 'ref'
  if (column.id === 'ceiling') return 'ceiling'
  if (column.id === 'floor') return 'floor'
  let price: number | null
  if (column.book) price = bookPrice(quote, column.book.side, column.book.level)
  else if (column.group === 'match' || column.kind === 'symbol') price = shownMatchPrice(quote)
  else if (column.kind === 'price') price = column.value(quote)
  else return null
  return price === null ? null : getPriceLevel(price, quote)
}

/** Ô có ký hiệu ▲ ▼ T S kèm màu (để không chỉ dựa vào màu): ô giá thay đổi được, trừ TC/Trần/Sàn (tiêu đề đã nói rõ). */
export const hasPriceMark = (column: BoardColumn) => column.kind === 'price' && column.group !== 'reference'

/** Hướng nhấp nháy khi giá trị ô đổi: so giá trị mới với cũ. */
export function flashDirection(previous: number | null, next: number | null): 'up' | 'down' | 'same' {
  if (previous === null || next === null || previous === next) return 'same'
  return next > previous ? 'up' : 'down'
}
