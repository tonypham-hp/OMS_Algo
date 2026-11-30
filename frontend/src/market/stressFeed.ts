// Nguồn tải giả cho benchmark Bảng giá (Đợt 11A): N mã giả `Z0001…`, mỗi nhịp đổi giá MỌI mã (giống backend đẩy delta
// qua WebSocket). Hàm thuần, seed cố định, không phụ thuộc engine hay DOM: chạy được trong Web Worker (stressFeed.worker.ts)
// và trong test. Không dùng cho dữ liệu thật: mã giả không có trong luật, không đặt lệnh được.
import type { BookLevel, SymbolQuote } from '@/types'
import type { QuoteUpdate } from './tickBuffer'

export const STRESS_PREFIX = 'Z'
export const stressSymbol = (index: number) => `${STRESS_PREFIX}${String(index + 1).padStart(4, '0')}`
export const isStressSymbol = (symbol: string) => /^Z\d{4}$/.test(symbol)

function createLcg(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    return state / 2 ** 32
  }
}

/** Bước giá cổ phiếu HOSE (đủ cho dữ liệu giả; mã thật dùng rules/price). */
export const stressTick = (price: number) => (price < 10_000 ? 10 : price < 50_000 ? 50 : 100)
const roundTo = (price: number, mode: 'floor' | 'ceil' | 'round') => {
  const tick = stressTick(price)
  return Math[mode](price / tick) * tick
}

interface Row {
  quote: SymbolQuote
  value: number
}

export function createStressFeed({ count, seed = 11_2026 }: { count: number; seed?: number }) {
  const random = createLcg(seed)
  const rows: Row[] = []
  const levels = (best: number, direction: 1 | -1, floor: number, ceiling: number): BookLevel[] =>
    [0, 1, 2].map((offset) => ({
      price: Math.min(ceiling, Math.max(floor, best + direction * offset * stressTick(best))),
      qty: (1 + Math.floor(random() * 99)) * 100,
    }))

  for (let index = 0; index < count; index += 1) {
    const ref = roundTo(5_000 + random() * 145_000, 'round')
    const ceiling = roundTo(ref * 1.07, 'floor')
    const floor = roundTo(ref * 0.93, 'ceil')
    const bid = ref - stressTick(ref)
    const ask = ref + stressTick(ref)
    rows.push({
      value: 0,
      quote: {
        symbol: stressSymbol(index),
        ref_price: ref,
        ceiling_price: ceiling,
        floor_price: floor,
        last_price: ref,
        indicative_price: null,
        last_qty: 0,
        total_volume: 0,
        bid_price: bid,
        ask_price: ask,
        tick_direction: 0,
        board: 'STO',
        sec_type: 'STOCK',
        high_price: ref,
        low_price: ref,
        avg_price: ref,
        foreign_buy_qty: 0,
        foreign_sell_qty: 0,
        foreign_room: 1_000_000 + Math.floor(random() * 50_000_000),
        depth: { bids: levels(bid, -1, floor, ceiling), asks: levels(ask, 1, floor, ceiling) },
      },
    })
  }

  return {
    /** Dòng đầy đủ ban đầu của mọi mã (gửi một lần). */
    initial: (): SymbolQuote[] => rows.map((row) => row.quote),
    /** Một nhịp: mọi mã khớp một lần, giá đi ±1–2 bước, sổ lệnh 3 mức neo lại. Trả về delta (chỉ trường đổi). */
    next(): QuoteUpdate[] {
      return rows.map((row) => {
        const quote = row.quote
        const steps = (random() < 0.75 ? 1 : 2) * (random() < 0.5 ? -1 : 1)
        const price = Math.min(quote.ceiling_price, Math.max(quote.floor_price, quote.last_price + steps * stressTick(quote.last_price)))
        const qty = (1 + Math.floor(random() * 50)) * 100
        const foreign = random() < 0.2 ? Math.floor(qty * random()) : 0
        const foreignBuy = random() < 0.5
        row.value += price * qty
        const total = quote.total_volume + qty
        const bid = Math.max(quote.floor_price, price - stressTick(price))
        const ask = Math.min(quote.ceiling_price, price + stressTick(price))
        const room = Math.max(0, (quote.foreign_room ?? 0) - (foreignBuy ? foreign : -foreign))
        const update: QuoteUpdate = {
          symbol: quote.symbol,
          last_price: price,
          last_qty: qty,
          total_volume: total,
          bid_price: bid,
          ask_price: ask,
          tick_direction: Math.sign(price - quote.last_price) as SymbolQuote['tick_direction'],
          high_price: Math.max(quote.high_price ?? price, price),
          low_price: Math.min(quote.low_price ?? price, price),
          avg_price: roundTo(row.value / total, 'round'),
          foreign_buy_qty: (quote.foreign_buy_qty ?? 0) + (foreignBuy ? foreign : 0),
          foreign_sell_qty: (quote.foreign_sell_qty ?? 0) + (foreignBuy ? 0 : foreign),
          foreign_room: room,
          depth: {
            bids: levels(bid, -1, quote.floor_price, quote.ceiling_price),
            asks: levels(ask, 1, quote.floor_price, quote.ceiling_price),
          },
        }
        row.quote = { ...quote, ...update }
        return update
      })
    },
  }
}
