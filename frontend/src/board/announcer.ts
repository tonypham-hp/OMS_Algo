// "Theo dõi mã này" (Đợt 11A, mục 8): đọc thay đổi giá của MỘT mã bằng aria-live polite, có giới hạn tần suất.
// Bảng giá không gắn aria-live (hàng nghìn ô đổi mỗi giây sẽ làm trình đọc màn hình không dùng được).
// Hàm thuần: nhận quote và giờ hiện tại, trả câu cần đọc hoặc null (chưa đổi giá, hoặc chưa đủ khoảng cách).
import type { SymbolQuote } from '@/types'
import { shownMatchPrice, isIndicative } from './columns'
import { formatBoardPercent, formatBoardPrice, type BoardPriceUnit } from './format'

export const ANNOUNCE_MIN_INTERVAL_MS = 5_000

/** Câu đọc: "FPT 118,50 nghìn đồng, tăng 0,42 phần trăm" / "… dự kiến …". */
export function announcement(quote: SymbolQuote, unit: BoardPriceUnit = 'thousand'): string | null {
  const price = shownMatchPrice(quote)
  if (price === null) return null
  const change = price - quote.ref_price
  const percent = quote.ref_price ? (change * 100) / quote.ref_price : 0
  const trend = change > 0 ? 'tăng' : change < 0 ? 'giảm' : 'đứng giá tham chiếu'
  const amount = change === 0 ? '' : ` ${formatBoardPercent(Math.abs(percent)).replace(/[+%]/g, '')} phần trăm`
  const label = price >= quote.ceiling_price ? ', giá trần' : price <= quote.floor_price ? ', giá sàn' : ''
  const kind = isIndicative(quote) ? ' dự kiến' : ''
  return `${quote.symbol}${kind} ${formatBoardPrice(price, unit)} ${unit === 'thousand' ? 'nghìn đồng' : 'đồng'}, ${trend}${amount}${label}`
}

/**
 * Bộ đọc có giới hạn: chỉ trả câu khi giá hiển thị đổi so với lần đọc trước VÀ đã qua ít nhất `minIntervalMs`.
 * Giá đổi trong khoảng chờ thì lần sau (khi đủ khoảng cách) đọc giá mới nhất, không đọc dồn từng lần.
 */
export function createAnnouncer({ minIntervalMs = ANNOUNCE_MIN_INTERVAL_MS }: { minIntervalMs?: number } = {}) {
  let lastPrice: number | null | undefined
  let lastAt = Number.NEGATIVE_INFINITY
  return (quote: SymbolQuote | undefined, now: number, unit: BoardPriceUnit = 'thousand'): string | null => {
    if (!quote) return null
    const price = shownMatchPrice(quote)
    if (lastPrice === undefined) {
      // Lần đầu (vừa bật theo dõi): đọc ngay giá hiện tại.
      lastPrice = price
      lastAt = now
      return announcement(quote, unit)
    }
    if (price === lastPrice || now - lastAt < minIntervalMs) return null
    lastPrice = price
    lastAt = now
    return announcement(quote, unit)
  }
}
