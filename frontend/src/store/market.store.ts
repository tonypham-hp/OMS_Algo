import { create } from 'zustand'
import { applyUpdates, indexBySymbol, type MarketEvent, type QuoteUpdate, type TickBatch } from '@/market/tickBuffer'
import type { MarketState, MarketTrade, SymbolQuote } from '@/types'

/** Số tick khớp gần nhất giữ trong store (đủ cho hiển thị; sổ khớp đầy đủ nằm ở marketTape). */
const TRADE_LOG_SIZE = 500

interface MarketStore extends MarketState {
  /** Giờ thật (ms) lần cuối nhận dữ liệu giá; 0 khi chưa nhận lần nào. Chỉ phục vụ hiển thị. */
  received_at: number
  /**
   * Mã chỉ có trong luồng cập nhật từng phần, không có trong ảnh chụp của simulator (chế độ tải 2.000 mã của
   * benchmark; sau này: mã backend đẩy thêm). Giữ riêng để ảnh chụp mới không xóa mất.
   */
  extra_quotes: SymbolQuote[]
  /** Vị trí của mã trong `quotes` / `extra_quotes` (tra O(1) thay cho quotes.find). */
  index: Map<string, number>
  extra_index: Map<string, number>
  /** Tick khớp gần nhất, đủ từng lần (không gộp), kèm số thứ tự tăng dần. */
  trade_log: MarketTrade[]
  trade_seq: number
  /** Số lần đã xả bộ đệm vào store (đo hiệu năng). */
  batches: number
  setMarket: (state: MarketState) => void
  applyMarketBatch: (batch: TickBatch) => void
}

function appendTrades(log: MarketTrade[], events: readonly MarketEvent[]): MarketTrade[] {
  const trades = events.flatMap((event) => (event.kind === 'trade' ? [event.trade] : []))
  if (trades.length === 0) return log
  const next = log.concat(trades)
  return next.length > TRADE_LOG_SIZE ? next.slice(next.length - TRADE_LOG_SIZE) : next
}

/** Mã mới chỉ thêm được khi bản cập nhật đủ trường tối thiểu của một dòng bảng giá. */
const isFullQuote = (update: QuoteUpdate): update is SymbolQuote =>
  typeof update.ref_price === 'number' && typeof update.ceiling_price === 'number' && typeof update.floor_price === 'number'

export const useMarketStore = create<MarketStore>()((set) => ({
  trading_date: '',
  sim_seconds: 0,
  quote_age_seconds: 0,
  session: 'PRE_OPEN',
  speed: 1,
  quotes: [],
  extra_quotes: [],
  index: new Map(),
  extra_index: new Map(),
  trade_log: [],
  trade_seq: 0,
  batches: 0,
  received_at: 0,
  setMarket: (state) => set({ ...state, index: indexBySymbol(state.quotes), received_at: Date.now() }),
  applyMarketBatch: (batch) =>
    set((current) => {
      let base: Partial<MarketStore> = {}
      let quotes = current.quotes
      let index = current.index
      if (batch.snapshot) {
        base = { ...batch.snapshot }
        quotes = batch.snapshot.quotes
        index = indexBySymbol(quotes)
      }
      let extraQuotes = current.extra_quotes
      let extraIndex = current.extra_index
      if (batch.updates.length > 0) {
        const main = applyUpdates(quotes, index, batch.updates)
        quotes = main.quotes
        if (main.unknown.length > 0) {
          const extra = applyUpdates(extraQuotes, extraIndex, main.unknown)
          extraQuotes = extra.quotes
          const added = extra.unknown.filter(isFullQuote)
          if (added.length > 0) {
            extraQuotes = extraQuotes.concat(added)
            extraIndex = indexBySymbol(extraQuotes)
          }
        }
      }
      const tradeLog = appendTrades(current.trade_log, batch.events)
      return {
        ...base,
        quotes,
        index,
        extra_quotes: extraQuotes,
        extra_index: extraIndex,
        trade_log: tradeLog,
        trade_seq: current.trade_seq + (tradeLog === current.trade_log ? 0 : batch.events.filter((event) => event.kind === 'trade').length),
        batches: current.batches + 1,
        received_at: Date.now(),
      }
    }),
}))

type QuoteLookup = Pick<MarketStore, 'quotes' | 'index' | 'extra_quotes' | 'extra_index'>

/** Quote của một mã, tra theo chỉ mục O(1); chỉ mục lệch (store bị đặt thẳng trong test) thì tìm tuần tự. */
export function selectQuote(state: QuoteLookup, symbol: string | null | undefined): SymbolQuote | undefined {
  if (!symbol) return undefined
  const position = state.index.get(symbol)
  const hit = position === undefined ? undefined : state.quotes[position]
  if (hit?.symbol === symbol) return hit
  const extraPosition = state.extra_index.get(symbol)
  const extraHit = extraPosition === undefined ? undefined : state.extra_quotes[extraPosition]
  if (extraHit?.symbol === symbol) return extraHit
  return state.quotes.find((quote) => quote.symbol === symbol) ?? state.extra_quotes.find((quote) => quote.symbol === symbol)
}

/** Hook: quote của một mã; chỉ vẽ lại khi CHÍNH quote đó đổi tham chiếu. */
export function useQuote(symbol: string | null | undefined): SymbolQuote | undefined {
  return useMarketStore((state) => selectQuote(state, symbol))
}
