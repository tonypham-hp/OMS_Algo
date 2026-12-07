// Sinh nến lịch sử có seed cố định cho các phiên gần nhất (Đợt 11B). Hàm thuần: cùng seed luôn ra cùng nến,
// nên ảnh chụp và test lặp lại được. Giá đi bộ ngẫu nhiên theo đúng bước giá và kẹp trong trần/sàn, chỉ trong
// khung khớp liên tục (bỏ nghỉ trưa, phiên định kỳ và ngoài giờ).
import { roundToTick, stepPrice } from '@/rules/price'
import { sessionSpans } from '@/rules/session'
import type { RulePack, SecType } from '@/rules/types'
import type { MarketTrade } from '@/types'
import { aggregateCandles, type Candle, type Timeframe } from './candles'

/** Khoảng cách hai tick lịch sử, giây (thưa hơn tick thật để dữ liệu mẫu gọn). */
const HISTORY_TICK_SECONDS = 20

export interface HistoryBand {
  ref: number
  ceiling: number
  floor: number
}

export interface HistoryOptions {
  symbol: string
  /** 'YYYY-MM-DD'. */
  date: string
  rules: RulePack
  secType: SecType
  band: HistoryBand
  /** Khối lượng danh nghĩa cả ngày (chia đều cho các tick). Mặc định 500.000. */
  dayVolume?: number
  /** Ghi đè seed; mặc định suy từ mã + ngày. */
  seed?: number
}

/** LCG có seed: cùng seed luôn ra cùng dãy (cùng kiểu với các bộ sinh mẫu khác trong repo). */
function createLcg(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    return state / 2 ** 32
  }
}

/** Seed ổn định từ mã + ngày (FNV-1a). */
export function seedFor(symbol: string, date: string): number {
  let hash = 2_166_136_261
  const key = `${symbol}|${date}`
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index)
    hash = Math.imul(hash, 16_777_619)
  }
  return hash >>> 0
}

const toClock = (seconds: number) =>
  [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')

/** Các khung khớp liên tục trong ngày (bỏ nghỉ trưa, ATO/ATC và ngoài giờ). */
export function continuousSpans(rules: RulePack): Array<{ start: number; end: number }> {
  return sessionSpans(rules)
    .filter((span) => span.code === 'CONTINUOUS')
    .map((span) => ({ start: span.start, end: span.end }))
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high)

/** Sinh tick khớp mẫu cho một phiên. */
export function generateHistoryTrades(options: HistoryOptions): MarketTrade[] {
  const { symbol, date, rules, secType, band } = options
  const random = createLcg(options.seed ?? seedFor(symbol, date))
  const floor = Math.max(1, band.floor)
  const ceiling = Math.max(floor, band.ceiling)
  const spans = continuousSpans(rules)
  const totalSeconds = spans.reduce((sum, span) => sum + (span.end - span.start), 0)
  const tickCount = Math.max(1, Math.floor(totalSeconds / HISTORY_TICK_SECONDS))
  const baseQty = (options.dayVolume ?? 500_000) / tickCount

  const trades: MarketTrade[] = []
  let price = clamp(roundToTick(band.ref, 'down', secType, rules), floor, ceiling)
  for (const span of spans) {
    for (let second = span.start; second < span.end; second += HISTORY_TICK_SECONDS) {
      const roll = random()
      const steps = roll < 0.34 ? -1 : roll > 0.66 ? 1 : 0
      price = clamp(stepPrice(price, steps, secType, rules), floor, ceiling)
      const qty = Math.max(1, Math.round((baseQty * (0.5 + random())) / 100) * 100)
      trades.push({ symbol, time: `${date}T${toClock(second + 10)}`, price, qty })
    }
  }
  return trades
}

/** Nến lịch sử một phiên, theo khung. */
export function generateHistoryCandles(options: HistoryOptions, timeframe: Timeframe): Candle[] {
  return aggregateCandles(generateHistoryTrades(options), timeframe)
}
