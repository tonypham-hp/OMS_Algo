// Lớp gộp tick theo khung hình (Đợt 11A). Dữ liệu giá đến (simulator, sau này WebSocket) được giữ trong bộ đệm NGOÀI React
// và xả vào store tối đa MỘT lần mỗi khung hình (requestAnimationFrame):
// - ảnh chụp toàn thị trường (MarketState): giữ bản mới nhất;
// - cập nhật từng phần theo mã: gộp theo trường, giữ giá trị mới nhất của mỗi mã;
// - sự kiện (khớp lệnh, lệnh): xếp hàng đủ và đúng thứ tự, KHÔNG gộp.
// Phần lõi là hàm thuần (test ở tickBuffer.test.ts); phần lập lịch nhận `schedule` để test không cần trình duyệt.
import type { MarketState, MarketTrade, SymbolQuote } from '@/types'

/** Cập nhật một phần của một mã: luôn có `symbol`, các trường khác tùy chọn. */
export type QuoteUpdate = Partial<SymbolQuote> & { symbol: string }

/** Sự kiện không được gộp: mỗi lần khớp trên thị trường, mỗi thay đổi lệnh. */
export type MarketEvent = { kind: 'trade'; trade: MarketTrade } | { kind: 'order'; order_id: string; status: string }

export interface PendingTicks {
  snapshot: MarketState | null
  updates: Map<string, QuoteUpdate>
  events: MarketEvent[]
}

export interface TickBatch {
  snapshot: MarketState | null
  updates: QuoteUpdate[]
  events: MarketEvent[]
}

export const createPending = (): PendingTicks => ({ snapshot: null, updates: new Map(), events: [] })

/**
 * Gộp một cập nhật vào bộ đệm: cùng mã thì trường đến sau đè trường đến trước, trường không gửi giữ nguyên.
 * Ảnh chụp đến sau một cập nhật từng phần của mã có trong ảnh chụp thì cập nhật đó đã cũ: bỏ đi (ảnh chụp mới hơn).
 */
export function mergeQuote(pending: Map<string, QuoteUpdate>, update: QuoteUpdate): void {
  const previous = pending.get(update.symbol)
  pending.set(update.symbol, previous ? { ...previous, ...update } : { ...update })
}

export function pushSnapshot(pending: PendingTicks, snapshot: MarketState): void {
  pending.snapshot = snapshot
  for (const quote of snapshot.quotes) pending.updates.delete(quote.symbol)
}

export function pushEvent(pending: PendingTicks, event: MarketEvent): void {
  pending.events.push(event)
}

export const hasPending = (pending: PendingTicks) => pending.snapshot !== null || pending.updates.size > 0 || pending.events.length > 0

/** Lấy hết dữ liệu đang chờ và làm rỗng bộ đệm. */
export function drain(pending: PendingTicks): TickBatch {
  const batch: TickBatch = { snapshot: pending.snapshot, updates: [...pending.updates.values()], events: pending.events }
  pending.snapshot = null
  pending.updates = new Map()
  pending.events = []
  return batch
}

/**
 * Áp các cập nhật từng phần vào một danh sách quote, GIỮ NGUYÊN tham chiếu của quote không đổi (để React memo và
 * bảng giá chỉ vẽ lại dòng đổi). Mã chưa có trong danh sách: trả về trong `unknown` (người gọi quyết định thêm hay bỏ).
 */
export function applyUpdates(
  quotes: readonly SymbolQuote[],
  index: ReadonlyMap<string, number>,
  updates: readonly QuoteUpdate[],
): { quotes: SymbolQuote[]; changed: number; unknown: QuoteUpdate[] } {
  let next: SymbolQuote[] | null = null
  let changed = 0
  const unknown: QuoteUpdate[] = []
  for (const update of updates) {
    const position = index.get(update.symbol)
    if (position === undefined) {
      unknown.push(update)
      continue
    }
    next ??= quotes.slice()
    next[position] = { ...next[position], ...update }
    changed += 1
  }
  return { quotes: next ?? (quotes as SymbolQuote[]), changed, unknown }
}

export const indexBySymbol = (quotes: readonly SymbolQuote[]) => new Map(quotes.map((quote, position) => [quote.symbol, position]))

type Schedule = (run: () => void) => unknown

export interface TickBufferOptions {
  onFlush: (batch: TickBatch) => void
  /** Mặc định requestAnimationFrame (không có thì setTimeout 16 ms). */
  schedule?: Schedule
  /**
   * Dự phòng khi rAF không chạy (tab ẩn, cửa sổ thu nhỏ): vẫn xả sau ngần này mili giây. 0: tắt.
   * Mặc định 250 ms: đủ thưa để không giành việc của rAF, đủ dày để Demo và lệnh không "kẹt" khi tab ẩn.
   */
  fallbackMs?: number
  fallback?: Schedule
}

const defaultSchedule: Schedule = (run) =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => run()) : setTimeout(run, 16)

/** Bộ đệm có lập lịch: mỗi lần đẩy dữ liệu chỉ xếp lịch xả nếu chưa có lịch nào đang chờ (một lần mỗi khung hình). */
export function createTickBuffer(options: TickBufferOptions) {
  const schedule = options.schedule ?? defaultSchedule
  const fallbackMs = options.fallbackMs ?? 250
  const fallback: Schedule = options.fallback ?? ((run) => setTimeout(run, fallbackMs))
  const pending = createPending()
  let scheduled = false
  let flushes = 0

  function flush() {
    if (!scheduled) return
    scheduled = false
    if (!hasPending(pending)) return
    flushes += 1
    options.onFlush(drain(pending))
  }

  function request() {
    if (scheduled) return
    scheduled = true
    schedule(flush)
    if (fallbackMs > 0) fallback(flush)
  }

  return {
    pushSnapshot(snapshot: MarketState) {
      pushSnapshot(pending, snapshot)
      request()
    },
    pushUpdates(updates: readonly QuoteUpdate[]) {
      for (const update of updates) mergeQuote(pending.updates, update)
      if (updates.length > 0) request()
    },
    pushTrades(trades: readonly MarketTrade[]) {
      for (const trade of trades) pushEvent(pending, { kind: 'trade', trade })
      if (trades.length > 0) request()
    },
    pushEvent(event: MarketEvent) {
      pushEvent(pending, event)
      request()
    },
    /** Xả ngay (ví dụ trước khi đọc store trong test, hoặc khi gỡ). */
    flushNow() {
      scheduled = true
      flush()
    },
    /** Số lần đã xả (đo hiệu năng). */
    flushCount: () => flushes,
  }
}

export type TickBuffer = ReturnType<typeof createTickBuffer>
