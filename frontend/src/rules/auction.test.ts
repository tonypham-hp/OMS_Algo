import { describe, expect, it } from 'vitest'
import { auctionImbalance } from './auction'

const depth = {
  bids: [
    { price: 25_000, qty: 3_000 },
    { price: 24_950, qty: 2_000 },
    { price: 24_900, qty: 1_000 },
  ],
  asks: [
    { price: 24_900, qty: 1_500 },
    { price: 24_950, qty: 1_000 },
    { price: 25_050, qty: 4_000 },
  ],
}

describe('khớp định kỳ: KL khớp và dư mua/bán tại giá dự kiến', () => {
  it('mua giá ≥ p, bán giá ≤ p; khớp phía nhỏ hơn, phía lớn hơn còn dư', () => {
    // p = 24.950: mua 3.000 + 2.000 = 5.000; bán 1.500 + 1.000 = 2.500 → khớp 2.500, dư mua 2.500.
    expect(auctionImbalance(depth, 24_950)).toEqual({ matched: 2_500, surplusBid: 2_500, surplusAsk: 0 })
    // p = 25.050: mua 0 → khớp 0, dư bán 6.500.
    expect(auctionImbalance(depth, 25_050)).toEqual({ matched: 0, surplusBid: 0, surplusAsk: 6_500 })
  })

  it('không có sổ lệnh: không khớp, không dư', () => {
    expect(auctionImbalance(undefined, 25_000)).toEqual({ matched: 0, surplusBid: 0, surplusAsk: 0 })
  })
})
