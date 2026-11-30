import { describe, expect, it } from 'vitest'
import type { MarketState, MarketTrade, SymbolQuote } from '@/types'
import { applyUpdates, createPending, createTickBuffer, drain, indexBySymbol, mergeQuote, pushEvent, pushSnapshot, type TickBatch } from './tickBuffer'

const quote = (symbol: string, last_price: number): SymbolQuote => ({
  symbol,
  ref_price: 100_000,
  ceiling_price: 107_000,
  floor_price: 93_000,
  last_price,
  indicative_price: null,
  last_qty: 0,
  total_volume: 0,
  bid_price: last_price - 100,
  ask_price: last_price + 100,
  tick_direction: 0,
})

const state = (quotes: SymbolQuote[], sim_seconds = 0): MarketState => ({
  trading_date: '2026-11-30',
  sim_seconds,
  quote_age_seconds: 0,
  session: 'CONTINUOUS',
  speed: 1,
  quotes,
})

const trade = (index: number): MarketTrade => ({ symbol: 'FPT', time: `2026-11-30T10:00:${String(index % 60).padStart(2, '0')}`, price: 100_000 + index, qty: 100 })

describe('gộp tick: giữ giá mới nhất của mỗi mã', () => {
  it('100 cập nhật cùng một mã trong một khung hình: chỉ còn bản cuối', () => {
    const pending = createPending()
    for (let index = 1; index <= 100; index += 1) mergeQuote(pending.updates, { symbol: 'FPT', last_price: 100_000 + index * 100 })
    const batch = drain(pending)
    expect(batch.updates).toEqual([{ symbol: 'FPT', last_price: 110_000 }])
  })

  it('trường đến sau không xóa trường đến trước của cùng mã', () => {
    const pending = createPending()
    mergeQuote(pending.updates, { symbol: 'FPT', last_price: 101_000, total_volume: 500 })
    mergeQuote(pending.updates, { symbol: 'FPT', bid_price: 100_900 })
    mergeQuote(pending.updates, { symbol: 'FPT', last_price: 101_500 })
    expect(drain(pending).updates).toEqual([{ symbol: 'FPT', last_price: 101_500, total_volume: 500, bid_price: 100_900 }])
  })

  it('ảnh chụp: giữ bản mới nhất; cập nhật từng phần cũ hơn của mã trong ảnh chụp bị bỏ, mã khác giữ', () => {
    const pending = createPending()
    mergeQuote(pending.updates, { symbol: 'FPT', last_price: 1 })
    mergeQuote(pending.updates, { symbol: 'Z0001', last_price: 2 })
    pushSnapshot(pending, state([quote('FPT', 100_000)], 1))
    pushSnapshot(pending, state([quote('FPT', 100_500)], 2))
    const batch = drain(pending)
    expect(batch.snapshot?.sim_seconds).toBe(2)
    expect(batch.updates).toEqual([{ symbol: 'Z0001', last_price: 2 }])
  })
})

describe('gộp tick: KHÔNG mất sự kiện khớp/lệnh', () => {
  it('50 tick khớp của cùng mã trong một khung hình: đủ 50, đúng thứ tự', () => {
    const pending = createPending()
    for (let index = 0; index < 50; index += 1) pushEvent(pending, { kind: 'trade', trade: trade(index) })
    pushEvent(pending, { kind: 'order', order_id: 'O-1', status: 'FILLED' })
    const batch = drain(pending)
    expect(batch.events).toHaveLength(51)
    expect(batch.events.slice(0, 50).map((event) => (event.kind === 'trade' ? event.trade.price : 0))).toEqual(
      Array.from({ length: 50 }, (_, index) => 100_000 + index),
    )
    expect(batch.events[50]).toEqual({ kind: 'order', order_id: 'O-1', status: 'FILLED' })
    expect(drain(pending).events).toEqual([])
  })
})

describe('áp cập nhật: giữ tham chiếu quote không đổi', () => {
  it('chỉ dòng đổi là object mới; mã lạ trả về riêng', () => {
    const quotes = [quote('ACB', 25_000), quote('FPT', 100_000), quote('HPG', 27_000)]
    const result = applyUpdates(quotes, indexBySymbol(quotes), [{ symbol: 'FPT', last_price: 100_100 }, { symbol: 'Z0001', last_price: 5 }])
    expect(result.changed).toBe(1)
    expect(result.quotes[0]).toBe(quotes[0])
    expect(result.quotes[2]).toBe(quotes[2])
    expect(result.quotes[1]).toEqual({ ...quotes[1], last_price: 100_100 })
    expect(result.unknown).toEqual([{ symbol: 'Z0001', last_price: 5 }])
    expect(applyUpdates(quotes, indexBySymbol(quotes), []).quotes).toBe(quotes)
  })
})

describe('lập lịch: xả một lần mỗi khung hình', () => {
  function setup() {
    const frames: Array<() => void> = []
    const fallbacks: Array<() => void> = []
    const flushed: TickBatch[] = []
    const buffer = createTickBuffer({
      onFlush: (batch) => flushed.push(batch),
      schedule: (run) => frames.push(run),
      fallback: (run) => fallbacks.push(run),
    })
    return { buffer, frames, fallbacks, flushed }
  }

  it('nhiều lần đẩy trong một khung hình: một lịch, một lần xả', () => {
    const { buffer, frames, flushed } = setup()
    buffer.pushSnapshot(state([quote('FPT', 100_000)]))
    buffer.pushUpdates([{ symbol: 'Z0001', last_price: 1 }])
    buffer.pushTrades([trade(1), trade(2)])
    expect(frames).toHaveLength(1)
    frames.shift()?.()
    expect(flushed).toHaveLength(1)
    expect(flushed[0].events).toHaveLength(2)
    expect(buffer.flushCount()).toBe(1)
  })

  it('không có dữ liệu: không xếp lịch; dự phòng chạy sau rAF thì không xả lần hai', () => {
    const { buffer, frames, fallbacks, flushed } = setup()
    buffer.pushUpdates([])
    buffer.pushTrades([])
    expect(frames).toHaveLength(0)
    buffer.pushUpdates([{ symbol: 'FPT', last_price: 1 }])
    frames.shift()?.()
    fallbacks.shift()?.()
    expect(flushed).toHaveLength(1)
  })

  it('tab ẩn (rAF không chạy): dự phòng vẫn xả', () => {
    const { buffer, fallbacks, flushed } = setup()
    buffer.pushUpdates([{ symbol: 'FPT', last_price: 1 }])
    fallbacks.shift()?.()
    expect(flushed).toHaveLength(1)
  })
})
