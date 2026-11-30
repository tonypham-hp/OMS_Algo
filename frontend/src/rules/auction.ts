// Khớp lệnh định kỳ (ATO/ATC, lượt khớp của mã hạn chế): khối lượng khớp và dư mua/bán tại một mức giá (Đợt 11A).
// Hàm thuần. Ở mức giá p: bên mua gồm lệnh mua giá ≥ p, bên bán gồm lệnh bán giá ≤ p; KL khớp là phía nhỏ hơn,
// phần còn lại của phía lớn hơn là dư (dư mua hoặc dư bán). Giá dự kiến lấy từ nguồn giá (indicative_price),
// hàm này không tự dò giá.
import type { OrderBookDepth } from '@/types'

export interface AuctionImbalance {
  /** KL khớp dự kiến tại giá p. */
  matched: number
  /** Dư mua sau khớp dự kiến (KL mua giá ≥ p chưa khớp). */
  surplusBid: number
  /** Dư bán sau khớp dự kiến. */
  surplusAsk: number
}

export function auctionImbalance(depth: OrderBookDepth | undefined, price: number): AuctionImbalance {
  if (!depth) return { matched: 0, surplusBid: 0, surplusAsk: 0 }
  const buy = depth.bids.reduce((sum, level) => (level.price >= price ? sum + level.qty : sum), 0)
  const sell = depth.asks.reduce((sum, level) => (level.price <= price ? sum + level.qty : sum), 0)
  const matched = Math.min(buy, sell)
  return { matched, surplusBid: buy - matched, surplusAsk: sell - matched }
}
