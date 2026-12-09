// Vòng đời biểu đồ nến (lightweight-charts v5), tách khỏi React: tạo chart + series, dựng nến ban đầu, cập nhật nến
// cuối từ tick trực tiếp bằng series.update() (không qua props), vẽ đường tham chiếu/trần/sàn, đổi màu theo theme
// không tải lại, tự co giãn. Trả ref để các lớp phủ (lệnh, thuật toán, kéo sửa) ở commit sau dùng chung chart.
import {
  CandlestickSeries,
  HistogramSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts'
import { useEffect, useRef, useState } from 'react'
import { marketService } from '@/services/market.service'
import type { MarketTrade } from '@/types'
import type { AlgoOverlay } from './algoOverlay'
import { foldTrade, type Candle, type Timeframe } from './candles'
import type { OrderLineSpec } from './orderLines'
import {
  alertLineColor,
  algoLineColors,
  bandLineColors,
  candleColors,
  chartOptionsFromTokens,
  execMarkerColors,
  orderLineColors,
} from './theme'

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
  /** Đường lệnh (giới hạn/điều kiện) của lệnh đang xem; nên memo hóa để không dựng lại mỗi render. */
  orderLines?: OrderLineSpec[]
  /** Lớp phủ thuật toán (arrival, VWAP, chấm khớp); nên memo hóa. */
  algo?: AlgoOverlay | null
  /** Đường nháp đồng bộ từ phiếu lệnh (giá + chiều) — nét đứt, đổi khi sửa giá trong phiếu. */
  draftLine?: { price: number; side: 'BUY' | 'SELL' } | null
  /** Đường cảnh báo giá: nét đứt màu amber, không gắn chiều. */
  alertLines?: { id: string; price: number; label: string }[]
}

const volumeColor = (candle: Candle, colors: { volumeUp: string; volumeDown: string }) =>
  candle.close >= candle.open ? colors.volumeUp : colors.volumeDown

export function usePriceChart({ symbol, timeframe, buildInitial, band, reloadKey, orderLines, algo, draftLine, alertLines }: UsePriceChartOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const candlesRef = useRef<Candle[]>([])
  const bandLinesRef = useRef<IPriceLine[]>([])
  const orderLinesRef = useRef<IPriceLine[]>([])
  const algoLinesRef = useRef<IPriceLine[]>([])
  const draftLineRef = useRef<IPriceLine | null>(null)
  const alertLinesRef = useRef<IPriceLine[]>([])
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null)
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
    // Apache-2.0 §4(d): logo link has no text — add aria-label so console.spec passes accessible-name check.
    container.querySelector<HTMLAnchorElement>('a[href*="tradingview.com"]')
      ?.setAttribute('aria-label', 'TradingView Lightweight Charts')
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
      orderLinesRef.current = []
      algoLinesRef.current = []
      alertLinesRef.current = []
      draftLineRef.current = null
      markersRef.current = null // plugin bị gỡ cùng chart; dựng lại ở lần tạo mới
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

  // Đường lệnh (giới hạn liền / điều kiện nét đứt), màu theo chiều.
  useEffect(() => {
    const series = candleSeriesRef.current
    const container = containerRef.current
    if (!series || !container) return
    for (const line of orderLinesRef.current) series.removePriceLine(line)
    orderLinesRef.current = (orderLines ?? []).map((spec) => {
      const colors = orderLineColors(container)
      return series.createPriceLine({
        price: spec.price,
        color: spec.side === 'BUY' ? colors.buy : colors.sell,
        lineStyle: spec.kind === 'limit' ? LineStyle.Solid : LineStyle.Dashed,
        lineWidth: 2,
        title: spec.label,
        axisLabelVisible: true,
      })
    })
    return () => {
      for (const line of orderLinesRef.current) series.removePriceLine(line)
      orderLinesRef.current = []
    }
  }, [orderLines, symbol, timeframe, reloadKey])

  // Lớp phủ thuật toán: đường arrival + VWAP và chấm khớp của lệnh con.
  useEffect(() => {
    const series = candleSeriesRef.current
    const container = containerRef.current
    if (!series || !container) return
    for (const line of algoLinesRef.current) series.removePriceLine(line)
    algoLinesRef.current = []
    markersRef.current?.setMarkers([])
    if (!algo) return

    const lineColors = algoLineColors(container)
    if (algo.arrivalPrice !== null) {
      algoLinesRef.current.push(
        series.createPriceLine({ price: algo.arrivalPrice, color: lineColors.arrival, lineStyle: LineStyle.Dashed, lineWidth: 1, title: 'Arrival', axisLabelVisible: true }),
      )
    }
    if (algo.vwap !== null) {
      algoLinesRef.current.push(
        series.createPriceLine({ price: algo.vwap, color: lineColors.vwap, lineStyle: LineStyle.Solid, lineWidth: 1, title: 'VWAP TT', axisLabelVisible: true }),
      )
    }
    const markerColors = execMarkerColors(container)
    const markers: SeriesMarker<Time>[] = algo.markers.map((marker) => ({
      time: marker.unix as Time,
      position: marker.side === 'BUY' ? 'belowBar' : 'aboveBar',
      color: marker.side === 'BUY' ? markerColors.buy : markerColors.sell,
      shape: marker.side === 'BUY' ? 'arrowUp' : 'arrowDown',
    }))
    if (!markersRef.current) markersRef.current = createSeriesMarkers(series, markers)
    else markersRef.current.setMarkers(markers)

    return () => {
      for (const line of algoLinesRef.current) series.removePriceLine(line)
      algoLinesRef.current = []
      markersRef.current?.setMarkers([])
    }
  }, [algo, symbol, timeframe, reloadKey])

  // Đường nháp đồng bộ từ phiếu lệnh (nét đứt).
  useEffect(() => {
    const series = candleSeriesRef.current
    const container = containerRef.current
    if (!series || !container) return
    if (draftLineRef.current) {
      series.removePriceLine(draftLineRef.current)
      draftLineRef.current = null
    }
    if (draftLine) {
      const colors = orderLineColors(container)
      draftLineRef.current = series.createPriceLine({
        price: draftLine.price,
        color: draftLine.side === 'BUY' ? colors.buy : colors.sell,
        lineStyle: LineStyle.LargeDashed,
        lineWidth: 1,
        title: 'Nháp',
        axisLabelVisible: true,
      })
    }
    return () => {
      if (draftLineRef.current) {
        series.removePriceLine(draftLineRef.current)
        draftLineRef.current = null
      }
    }
  }, [draftLine, symbol, timeframe, reloadKey])

  // Đường cảnh báo giá: nét đứt màu amber, không gắn chiều mua/bán.
  useEffect(() => {
    const series = candleSeriesRef.current
    const container = containerRef.current
    if (!series || !container) return
    for (const line of alertLinesRef.current) series.removePriceLine(line)
    alertLinesRef.current = (alertLines ?? []).map((spec) =>
      series.createPriceLine({
        price: spec.price,
        color: alertLineColor(container),
        lineStyle: LineStyle.Dashed,
        lineWidth: 1,
        title: `⚠ ${spec.label}`,
        axisLabelVisible: true,
      })
    )
    return () => {
      for (const line of alertLinesRef.current) series.removePriceLine(line)
      alertLinesRef.current = []
    }
  }, [alertLines, symbol, timeframe, reloadKey])

  return { containerRef, chartRef, candleSeriesRef, volumeSeriesRef, candlesRef, crosshair, lastCandle }
}
