// Gộp tick khớp thành nến OHLCV (hàm thuần, Đợt 11B). Dùng cho cả nến lịch sử (gộp sẵn) và nến đang hình thành
// (cập nhật nến cuối từ tick trực tiếp, ngoài React, để gọi series.update()).
import type { UTCTimestamp } from 'lightweight-charts'
import type { MarketTrade } from '@/types'

export type Timeframe = '1m' | '5m' | '15m' | '1D'

export const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1D']

export const TIMEFRAME_LABELS: Record<Timeframe, string> = {
  '1m': '1 phút',
  '5m': '5 phút',
  '15m': '15 phút',
  '1D': '1 ngày',
}

/** Độ dài mỗi khung, giây. 1D gộp theo ngày (nửa đêm UTC). */
const TIMEFRAME_SECONDS: Record<Timeframe, number> = { '1m': 60, '5m': 300, '15m': 900, '1D': 86_400 }

export interface Candle {
  /** Mốc đầu khung, giây epoch (đọc giờ phiên như UTC để trục khớp đồng hồ). */
  time: UTCTimestamp
  open: number
  high: number
  low: number
  close: number
  /** Tổng khối lượng khớp trong khung (cho cột khối lượng). */
  volume: number
}

/** 'YYYY-MM-DDTHH:mm:ss' → giây epoch, đọc như giờ UTC (không lệ thuộc múi giờ máy). */
export function tradeTimeToUnix(time: string): UTCTimestamp {
  const [datePart, clock = '00:00:00'] = time.split('T')
  const [year, month, day] = datePart.split('-').map(Number)
  const [hour, minute, second] = clock.split(':').map(Number)
  return (Date.UTC(year, (month ?? 1) - 1, day ?? 1, hour || 0, minute || 0, second || 0) / 1000) as UTCTimestamp
}

/** Mốc đầu khung chứa `unix`. */
export function bucketStart(unix: number, timeframe: Timeframe): UTCTimestamp {
  const size = TIMEFRAME_SECONDS[timeframe]
  return (Math.floor(unix / size) * size) as UTCTimestamp
}

/**
 * Gộp danh sách tick thành nến theo khung. Tick được sắp theo thời gian trước; tick có KL ≤ 0 bị bỏ.
 * Open = giá tick đầu khung, Close = giá tick cuối khung, High/Low = max/min, Volume = tổng KL.
 */
export function aggregateCandles(trades: readonly MarketTrade[], timeframe: Timeframe): Candle[] {
  const sorted = [...trades].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
  const candles: Candle[] = []
  let current: Candle | null = null
  for (const trade of sorted) {
    if (trade.qty <= 0) continue
    const start = bucketStart(tradeTimeToUnix(trade.time), timeframe)
    if (!current || current.time !== start) {
      current = { time: start, open: trade.price, high: trade.price, low: trade.price, close: trade.price, volume: trade.qty }
      candles.push(current)
    } else {
      current.high = Math.max(current.high, trade.price)
      current.low = Math.min(current.low, trade.price)
      current.close = trade.price
      current.volume += trade.qty
    }
  }
  return candles
}

/**
 * Cập nhật nến cuối bằng một tick mới. Trả nến cần vẽ (cho series.update()) và cờ `isNew`:
 * - `isNew` true: tick mở nến mới (người gọi thêm vào danh sách);
 * - `isNew` false: gộp vào nến cuối (người gọi thay nến cuối).
 * Tick đến muộn trong khung cuối vẫn gộp vào nến cuối để thời gian không lùi (yêu cầu của series.update()).
 */
export function foldTrade(
  last: Candle | undefined,
  trade: MarketTrade,
  timeframe: Timeframe,
): { candle: Candle; isNew: boolean } {
  const qty = Math.max(0, trade.qty)
  const start = bucketStart(tradeTimeToUnix(trade.time), timeframe)
  if (!last || start > last.time) {
    return {
      candle: { time: start, open: trade.price, high: trade.price, low: trade.price, close: trade.price, volume: qty },
      isNew: true,
    }
  }
  return {
    candle: {
      time: last.time,
      open: last.open,
      high: Math.max(last.high, trade.price),
      low: Math.min(last.low, trade.price),
      close: trade.price,
      volume: last.volume + qty,
    },
    isNew: false,
  }
}
