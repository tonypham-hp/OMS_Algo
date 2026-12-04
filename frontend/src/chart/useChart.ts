// Vòng đời biểu đồ nến (lightweight-charts v5), tách khỏi React: tạo chart + series, dựng nến ban đầu, cập nhật nến
// cuối từ tick trực tiếp bằng series.update() (không qua props), vẽ đường tham chiếu/trần/sàn, đổi màu theo theme
// không tải lại, tự co giãn. Trả ref để các lớp phủ (lệnh, thuật toán, kéo sửa) ở commit sau dùng chung chart.
import {
  CandlestickSeries,
  HistogramSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
} from 'lightweight-charts'
import { useEffect, useRef, useState } from 'react'
import { marketService } from '@/services/market.service'
import type { MarketTrade } from '@/types'
import { foldTrade, type Candle, type Timeframe } from './candles'
import { bandLineColors, candleColors, chartOptionsFromTokens } from './theme'

export interface PriceBand {
  ref: number
  ceiling: number
  floor: number
}

export interface CrosshairOHLC {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number | null
}

export interface UsePriceChartOptions {
  symbol: string | null
  timeframe: Timeframe
  /** Dựng nến ban đầu (lịch sử phiên trước + phần phiên nay đã trôi). Gọi lại khi symbol/timeframe đổi. */
  buildInitial: (symbol: string, timeframe: Timeframe) => Candle[]
  band?: PriceBand | null
  /** Đổi giá trị này để dựng lại dữ liệu nến (ví dụ khi quote/dải giá vừa có, hoặc sang ngày mới). */
  reloadKey?: unknown
}

const volumeColor = (candle: Candle, colors: { volumeUp: string; volumeDown: string }) =>
  candle.close >= candle.open ? colors.volumeUp : colors.volumeDown

export function usePriceChart({ symbol, timeframe, buildInitial, band, reloadKey }: UsePriceChartOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const candlesRef = useRef<Candle[]>([])
  const bandLinesRef = useRef<IPriceLine[]>([])
  const [crosshair, setCrosshair] = useState<CrosshairOHLC | null>(null)
  const [lastCandle, setLastCandle] = useState<Candle | null>(null)

  // buildInitial qua ref để effect tạo chart không dựng lại mỗi render (rules/band có thể đổi tham chiếu mỗi render).
  const buildRef = useRef(buildInitial)
  useEffect(() => {
    buildRef.current = buildInitial
  }, [buildInitial])

  useEffect(() => {
    const container = containerRef.current
    if (!container || !symbol) return

    const chart = createChart(container, chartOptionsFromTokens(container, timeframe))
    const colors = candleColors(container)
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: colors.up,
      downColor: colors.down,
      borderUpColor: colors.up,
      borderDownColor: colors.down,
      wickUpColor: colors.up,
      wickDownColor: colors.down,
    })
    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceScaleId: 'volume',
      priceFormat: { type: 'volume' },
      lastValueVisible: false,
      priceLineVisible: false,
    })
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })

    const candles = buildRef.current(symbol, timeframe)
    candlesRef.current = candles
    candleSeries.setData(candles)
    volumeSeries.setData(candles.map((c) => ({ time: c.time, value: c.volume, color: volumeColor(c, colors) })))
    chart.timeScale().fitContent()
    setLastCandle(candles.at(-1) ?? null)

    chartRef.current = chart
    candleSeriesRef.current = candleSeries
    volumeSeriesRef.current = volumeSeries

    // Crosshair: hiện OHLCV của nến đang trỏ.
    chart.subscribeCrosshairMove((param) => {
      const candle = param.seriesData.get(candleSeries) as
        | { open: number; high: number; low: number; close: number }
        | undefined
      if (!candle || param.time === undefined) {
        setCrosshair(null)
        return
      }
      const vol = param.seriesData.get(volumeSeries) as { value: number } | undefined
      setCrosshair({ time: Number(param.time), ...candle, volume: vol?.value ?? null })
    })

    // Tick trực tiếp của mã này → cập nhật nến cuối (không qua props React).
    const onTrades = (trades: MarketTrade[]) => {
      let touched = false
      for (const trade of trades) {
        if (trade.symbol !== symbol || trade.qty <= 0) continue
        const { candle, isNew } = foldTrade(candlesRef.current.at(-1), trade, timeframe)
        if (isNew) candlesRef.current.push(candle)
        else candlesRef.current[candlesRef.current.length - 1] = candle
        candleSeries.update(candle)
        volumeSeries.update({ time: candle.time, value: candle.volume, color: volumeColor(candle, colors) })
        touched = true
      }
      if (touched) setLastCandle(candlesRef.current.at(-1) ?? null)
    }
    const stopTrades = marketService.subscribeTrades(onTrades)

    // Đổi theme (data-theme/data-palette trên <html> của đúng tài liệu, kể cả cửa sổ tách rời): đổi màu, không tải lại.
    const root = container.ownerDocument.documentElement
    const observer = new MutationObserver(() => {
      const next = candleColors(container)
      chart.applyOptions(chartOptionsFromTokens(container, timeframe))
      candleSeries.applyOptions({
        upColor: next.up,
        downColor: next.down,
        borderUpColor: next.up,
        borderDownColor: next.down,
        wickUpColor: next.up,
        wickDownColor: next.down,
      })
      volumeSeries.setData(
        candlesRef.current.map((c) => ({ time: c.time, value: c.volume, color: volumeColor(c, next) })),
      )
      const lineColors = bandLineColors(container)
      const [refLine, ceilingLine, floorLine] = bandLinesRef.current
      refLine?.applyOptions({ color: lineColors.ref })
      ceilingLine?.applyOptions({ color: lineColors.ceiling })
      floorLine?.applyOptions({ color: lineColors.floor })
    })
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-palette'] })

    return () => {
      stopTrades()
      observer.disconnect()
      bandLinesRef.current = []
      chart.remove()
      chartRef.current = null
      candleSeriesRef.current = null
      volumeSeriesRef.current = null
    }
  }, [symbol, timeframe, reloadKey])

  // Đường tham chiếu/trần/sàn: dựng lại khi dải giá đổi (sang ngày mới).
  useEffect(() => {
    const series = candleSeriesRef.current
    const container = containerRef.current
    if (!series || !container) return
    for (const line of bandLinesRef.current) series.removePriceLine(line)
    bandLinesRef.current = []
    if (!band) return
    const colors = bandLineColors(container)
    bandLinesRef.current = [
      series.createPriceLine({ price: band.ref, color: colors.ref, lineStyle: LineStyle.Dotted, lineWidth: 1, title: 'TC', axisLabelVisible: true }),
      series.createPriceLine({ price: band.ceiling, color: colors.ceiling, lineStyle: LineStyle.Dashed, lineWidth: 1, title: 'Trần', axisLabelVisible: true }),
      series.createPriceLine({ price: band.floor, color: colors.floor, lineStyle: LineStyle.Dashed, lineWidth: 1, title: 'Sàn', axisLabelVisible: true }),
    ]
    return () => {
      for (const line of bandLinesRef.current) series.removePriceLine(line)
      bandLinesRef.current = []
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ dựng lại khi giá trị dải đổi, không theo tham chiếu object.
  }, [band?.ref, band?.ceiling, band?.floor])

  return { containerRef, chartRef, candleSeriesRef, volumeSeriesRef, candlesRef, crosshair, lastCandle }
}
