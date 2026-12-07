import { describe, expect, it } from 'vitest'
import type { MarketTrade } from '@/types'
import { aggregateCandles, bucketStart, foldTrade, tradeTimeToUnix } from './candles'

const DATE = '2026-12-01'
const t = (clock: string, price: number, qty: number): MarketTrade => ({ symbol: 'FPT', time: `${DATE}T${clock}`, price, qty })

const TRADES: MarketTrade[] = [
  t('09:15:05', 100, 10),
  t('09:15:40', 102, 5),
  t('09:15:55', 99, 7),
  t('09:16:10', 101, 3),
]

describe('tradeTimeToUnix / bucketStart', () => {
  it('đọc giờ phiên như UTC, không lệ thuộc múi giờ máy', () => {
    expect(tradeTimeToUnix('2026-12-01T09:15:00')).toBe(Date.UTC(2026, 11, 1, 9, 15, 0) / 1000)
  })

  it('mốc đầu khung chia hết cho độ dài khung', () => {
    const unix = tradeTimeToUnix('2026-12-01T09:16:10')
    expect(bucketStart(unix, '1m') % 60).toBe(0)
    expect(bucketStart(unix, '5m')).toBe(tradeTimeToUnix('2026-12-01T09:15:00'))
    expect(bucketStart(unix, '15m')).toBe(tradeTimeToUnix('2026-12-01T09:15:00'))
  })
})

describe('aggregateCandles', () => {
  it('khung 1 phút: OHLCV đúng và tách đúng phút', () => {
    const candles = aggregateCandles(TRADES, '1m')
    expect(candles).toHaveLength(2)
    expect(candles[0]).toMatchObject({ open: 100, high: 102, low: 99, close: 99, volume: 22 })
    expect(candles[1]).toMatchObject({ open: 101, high: 101, low: 101, close: 101, volume: 3 })
  })

  it('khung 5 phút: gộp cả 4 tick thành một nến', () => {
    const candles = aggregateCandles(TRADES, '5m')
    expect(candles).toHaveLength(1)
    expect(candles[0]).toMatchObject({ open: 100, high: 102, low: 99, close: 101, volume: 25 })
  })

  it('khung 15 phút và 1 ngày: một nến', () => {
    expect(aggregateCandles(TRADES, '15m')).toHaveLength(1)
    expect(aggregateCandles(TRADES, '1D')).toHaveLength(1)
    expect(aggregateCandles(TRADES, '1D')[0]).toMatchObject({ open: 100, close: 101, volume: 25 })
  })

  it('sắp lại tick đến không theo thứ tự và bỏ tick khối lượng ≤ 0', () => {
    const shuffled = [t('09:16:10', 101, 3), t('09:15:05', 100, 10), t('09:15:40', 102, 0)]
    const candles = aggregateCandles(shuffled, '1m')
    expect(candles.map((c) => c.time)).toEqual([...candles.map((c) => c.time)].sort((a, b) => a - b))
    expect(candles[0]).toMatchObject({ open: 100, high: 100, volume: 10 })
  })
})

describe('foldTrade', () => {
  it('tick cùng khung gộp vào nến cuối (isNew=false)', () => {
    const last = aggregateCandles(TRADES.slice(0, 3), '1m')[0]
    const result = foldTrade(last, t('09:15:58', 103, 4), '1m')
    expect(result.isNew).toBe(false)
    expect(result.candle).toMatchObject({ time: last.time, open: 100, high: 103, low: 99, close: 103, volume: 26 })
  })

  it('tick sang khung mới mở nến mới (isNew=true)', () => {
    const last = aggregateCandles(TRADES.slice(0, 3), '1m')[0]
    const result = foldTrade(last, t('09:16:10', 101, 3), '1m')
    expect(result.isNew).toBe(true)
    expect(result.candle).toMatchObject({ open: 101, high: 101, low: 101, close: 101, volume: 3 })
  })

  it('không có nến trước thì mở nến mới', () => {
    expect(foldTrade(undefined, t('09:15:05', 100, 10), '1m').isNew).toBe(true)
  })
})
