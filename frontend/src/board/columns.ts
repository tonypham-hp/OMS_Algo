// Cột của Bảng giá (Đợt 11A): nhóm cột như bảng giá chứng khoán VN. Mỗi cột có id ỔN ĐỊNH (lưu ẩn/hiện, thứ tự,
// độ rộng theo tài khoản), lấy giá trị từ SymbolQuote bằng hàm thuần (test được, không phụ thuộc AG Grid).
import { auctionImbalance } from '@/rules/auction'
import type { SymbolQuote } from '@/types'

export type BoardGroupId = 'code' | 'reference' | 'bid' | 'match' | 'ask' | 'other'
export type BoardColumnKind = 'symbol' | 'price' | 'volume' | 'change' | 'percent'
/** Phía sổ lệnh của ô giá (bấm để điền phiếu): giá bên bán → phiếu Mua, giá bên mua → phiếu Bán. */
export type BookSide = 'bid' | 'ask'

export interface BoardColumn {
  id: string
  /** Tiêu đề ngắn trong bảng. */
  header: string
  /** Tên đầy đủ: chú thích tiêu đề, hộp chọn cột, nhãn đọc. */
  label: string
  group: BoardGroupId
  kind: BoardColumnKind
  width: number
  /** Giá trị số của ô (giá theo đồng, KL theo cổ phiếu); null: ô trống. */
  value: (quote: SymbolQuote) => number | null
  /** Ô giá/KL của sổ lệnh: phía và mức (1 = tốt nhất). */
  book?: { side: BookSide; level: 1 | 2 | 3 }
  /** Có trong chế độ thu gọn (màn Đặt lệnh, panel Danh mục theo dõi). */
  compact?: boolean
  /** Ẩn mặc định (bật trong hộp chọn cột). */
  hiddenByDefault?: boolean
}

export const BOARD_GROUPS: ReadonlyArray<{ id: BoardGroupId; label: string }> = [
  { id: 'code', label: 'Mã' },
  { id: 'reference', label: 'Giá tham chiếu' },
  { id: 'bid', label: 'Bên mua' },
  { id: 'match', label: 'Khớp lệnh' },
  { id: 'ask', label: 'Bên bán' },
  { id: 'other', label: 'Khác' },
]

const level = (quote: SymbolQuote, side: BookSide, depth: 1 | 2 | 3) => {
  const levels = side === 'bid' ? quote.depth?.bids : quote.depth?.asks
  return levels?.[depth - 1]
}

/** Giá ở mức `depth` của sổ lệnh; không có sổ lệnh thì mức 1 lấy giá mua/bán tốt nhất. */
export function bookPrice(quote: SymbolQuote, side: BookSide, depth: 1 | 2 | 3): number | null {
  const hit = level(quote, side, depth)
  if (hit) return hit.price
  if (quote.depth || depth !== 1) return null
  return side === 'bid' ? quote.bid_price : quote.ask_price
}

export function bookQty(quote: SymbolQuote, side: BookSide, depth: 1 | 2 | 3): number | null {
  return level(quote, side, depth)?.qty ?? null
}

/** Giá khớp: chưa khớp lần nào trong ngày thì trống (bảng giá VN không hiện giá tham chiếu ở cột khớp). */
export const matchedPrice = (quote: SymbolQuote): number | null => (quote.total_volume > 0 ? quote.last_price : null)

/**
 * Phiên khớp định kỳ (ATO, ATC, lượt khớp của mã hạn chế, mở lại sau tạm ngừng): nguồn giá gửi giá dự kiến.
 * Khi đó cột Khớp lệnh hiện giá DỰ KIẾN (nhãn "Dự kiến"), KL khớp dự kiến, và KL 1 mua/bán là dư mua/dư bán.
 */
export const isIndicative = (quote: SymbolQuote) => quote.indicative_price !== null

/** Giá đang hiện ở cột khớp: giá dự kiến trong phiên định kỳ, không thì giá khớp. */
export const shownMatchPrice = (quote: SymbolQuote): number | null => quote.indicative_price ?? matchedPrice(quote)

export const auctionOf = (quote: SymbolQuote) => auctionImbalance(quote.depth, quote.indicative_price ?? quote.last_price)

export function changeOf(quote: SymbolQuote): number | null {
  const price = shownMatchPrice(quote)
  return price === null ? null : price - quote.ref_price
}

export function percentOf(quote: SymbolQuote): number | null {
  const change = changeOf(quote)
  return change === null || quote.ref_price === 0 ? null : (change * 100) / quote.ref_price
}

const bookColumns = (side: BookSide): BoardColumn[] => {
  const order: Array<1 | 2 | 3> = side === 'bid' ? [3, 2, 1] : [1, 2, 3]
  const sideLabel = side === 'bid' ? 'mua' : 'bán'
  return order.flatMap((depth) => {
    const price: BoardColumn = {
      id: `${side}${depth}`,
      header: `Giá ${depth}`,
      label: `Giá ${sideLabel} ${depth}`,
      group: side,
      kind: 'price',
      width: 78,
      value: (quote) => bookPrice(quote, side, depth),
      book: { side, level: depth },
      compact: depth === 1,
    }
    const qty: BoardColumn = {
      id: `${side}${depth}q`,
      header: `KL ${depth}`,
      label: `KL ${sideLabel} ${depth}`,
      group: side,
      kind: 'volume',
      width: 72,
      // Phiên định kỳ: KL 1 là dư mua / dư bán sau khớp dự kiến.
      value: (quote) =>
        depth === 1 && isIndicative(quote) ? auctionOf(quote)[side === 'bid' ? 'surplusBid' : 'surplusAsk'] : bookQty(quote, side, depth),
      book: { side, level: depth },
    }
    // Bên mua: Giá 3, KL 3 … Giá 1, KL 1; bên bán: Giá 1, KL 1 … Giá 3, KL 3.
    return [price, qty]
  })
}

export const BOARD_COLUMNS: readonly BoardColumn[] = [
  { id: 'symbol', header: 'Mã', label: 'Mã chứng khoán', group: 'code', kind: 'symbol', width: 156, value: () => null, compact: true },
  { id: 'ref', header: 'TC', label: 'Giá tham chiếu', group: 'reference', kind: 'price', width: 70, value: (q) => q.ref_price, compact: true },
  { id: 'ceiling', header: 'Trần', label: 'Giá trần', group: 'reference', kind: 'price', width: 70, value: (q) => q.ceiling_price, compact: true },
  { id: 'floor', header: 'Sàn', label: 'Giá sàn', group: 'reference', kind: 'price', width: 70, value: (q) => q.floor_price, compact: true },
  ...bookColumns('bid'),
  { id: 'last', header: 'Giá', label: 'Giá khớp', group: 'match', kind: 'price', width: 130, value: shownMatchPrice, compact: true },
  { id: 'lastq', header: 'KL', label: 'KL khớp gần nhất', group: 'match', kind: 'volume', width: 70, value: (q) => (isIndicative(q) ? auctionOf(q).matched : q.total_volume > 0 ? q.last_qty : null) },
  { id: 'change', header: '+/−', label: 'Thay đổi so tham chiếu', group: 'match', kind: 'change', width: 62, value: changeOf, compact: true },
  { id: 'pct', header: '%', label: 'Thay đổi phần trăm', group: 'match', kind: 'percent', width: 66, value: percentOf, compact: true },
  ...bookColumns('ask'),
  { id: 'total', header: 'Tổng KL', label: 'Tổng khối lượng khớp', group: 'other', kind: 'volume', width: 92, value: (q) => q.total_volume, compact: true },
  { id: 'high', header: 'Cao', label: 'Giá cao nhất', group: 'other', kind: 'price', width: 78, value: (q) => q.high_price ?? null },
  { id: 'low', header: 'Thấp', label: 'Giá thấp nhất', group: 'other', kind: 'price', width: 78, value: (q) => q.low_price ?? null },
  { id: 'avg', header: 'TB', label: 'Giá bình quân', group: 'other', kind: 'price', width: 78, value: (q) => q.avg_price ?? null },
  { id: 'fbuy', header: 'NN mua', label: 'Nước ngoài mua', group: 'other', kind: 'volume', width: 80, value: (q) => q.foreign_buy_qty ?? null },
  { id: 'fsell', header: 'NN bán', label: 'Nước ngoài bán', group: 'other', kind: 'volume', width: 80, value: (q) => q.foreign_sell_qty ?? null },
  { id: 'room', header: 'Room NN', label: 'Room nước ngoài còn lại', group: 'other', kind: 'volume', width: 96, value: (q) => q.foreign_room ?? null },
]

export const BOARD_COLUMN_IDS = BOARD_COLUMNS.map((column) => column.id)
export const COMPACT_COLUMN_IDS = BOARD_COLUMNS.filter((column) => column.compact).map((column) => column.id)

export const columnById = (id: string) => BOARD_COLUMNS.find((column) => column.id === id)
