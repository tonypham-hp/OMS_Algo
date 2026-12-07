// Biểu đồ nến + khối lượng cho một mã. Chọn khung thời gian, crosshair hiện OHLCV tiếng Việt, đường tham chiếu/trần/sàn,
// đổi màu theo theme không tải lại, aria-label tóm tắt. Lệnh/thuật toán/kéo sửa là các lớp phủ thêm ở commit sau.
import { useCallback, useMemo, useState } from 'react'
import { useBoardActions } from '@/board/useBoardActions'
import { EmptyState } from '@/components/states'
import { Button } from '@/components/ui/button'
import { formatClock, formatNumber, formatPercent } from '@/lib/format'
import { defaultRules } from '@/rules/registry'
import type { SecType } from '@/rules/types'
import { marketService } from '@/services/market.service'
import { sessionDates } from '@/rules/calendar'
import { useSymbolSession } from '@/hooks/useSymbolSession'
import { useMarketStore, useQuote } from '@/store/market.store'
import { useSymbolScope } from '@/workspace/symbolScope'
import type { ParentOrder } from '@/types'
import type { AlgoOverlay } from './algoOverlay'
import { aggregateCandles, bucketStart, type Candle, type Timeframe, TIMEFRAME_LABELS, TIMEFRAMES } from './candles'
import { roundDraftPrice } from './dragAmend'
import { generateHistoryCandles } from './history'
import { OrderLineHandles } from './OrderLineHandles'
import type { OrderLineSpec } from './orderLines'
import { usePriceChart, type PriceBand } from './useChart'

interface PriceChartProps {
  /** Mã cần vẽ; bỏ trống thì lấy theo nhóm liên kết (panel Bàn làm việc). */
  symbol?: string
  timeframe: Timeframe
  onTimeframeChange: (timeframe: Timeframe) => void
  /** Thu gọn: ẩn thanh chọn khung (dùng trong thẻ nhỏ). */
  compact?: boolean
  /** Đường lệnh của lệnh đang xem (Chi tiết lệnh). */
  orderLines?: OrderLineSpec[]
  /** Lớp phủ thuật toán (arrival/VWAP/chấm khớp). */
  algo?: AlgoOverlay | null
  /** Lệnh cho phép kéo sửa giá trên biểu đồ (Chi tiết lệnh). */
  amendOrder?: ParentOrder
  /** Cho phép chuột phải để đặt lệnh tại giá (điền phiếu, không gửi). */
  enableTrade?: boolean
}

export function PriceChart({ symbol: symbolProp, timeframe, onTimeframeChange, compact, orderLines, algo, amendOrder, enableTrade }: PriceChartProps) {
  const scope = useSymbolScope()
  const symbol = symbolProp ?? scope.symbol ?? null
  const boardActions = useBoardActions()
  const quote = useQuote(symbol)
  const { rules, session, phase } = useSymbolSession(symbol ?? '')
  const tradingDate = useMarketStore((state) => state.trading_date)

  const band: PriceBand | null = useMemo(
    () => (quote ? { ref: quote.ref_price, ceiling: quote.ceiling_price, floor: quote.floor_price } : null),
    [quote],
  )
  const secType: SecType = (quote?.sec_type as SecType) ?? 'STOCK'
  const pack = rules ?? defaultRules()

  const buildInitial = useCallback(
    (sym: string, tf: Timeframe): Candle[] => {
      if (!tradingDate) return []
      const history: Candle[] = []
      if (band) {
        // 5 phiên trước: nến mẫu seed cố định; phiên nay: tick đã ghi (nếu có).
        const prior = sessionDates(tradingDate, 6).filter((date) => date < tradingDate)
        for (const date of [...prior].reverse()) {
          history.push(...generateHistoryCandles({ symbol: sym, date, rules: pack, secType, band }, tf))
        }
      }
      const simNow = `${tradingDate}T${formatClock(useMarketStore.getState().sim_seconds)}`
      const today = aggregateCandles(marketService.listTicks(sym, `${tradingDate}T00:00:00`, simNow), tf)
      return history.concat(today)
    },
    [tradingDate, band, secType, pack],
  )

  // Dựng lại dữ liệu khi dải giá vừa có hoặc sang ngày mới.
  const reloadKey = `${tradingDate}|${band ? `${band.ref}:${band.ceiling}:${band.floor}` : 'noband'}`
  const { containerRef, candleSeriesRef, crosshair, lastCandle } = usePriceChart({
    symbol,
    timeframe,
    buildInitial,
    band,
    reloadKey,
    orderLines,
    algo,
    draftLine: scope.draft ?? null,
  })

  // Đặt lệnh từ biểu đồ: chuột phải tại một mức giá → menu Mua/Bán LO tại giá đó (điền phiếu, không gửi).
  const [tradeMenu, setTradeMenu] = useState<{ x: number; y: number; price: number } | null>(null)
  const openTradeMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!enableTrade || !symbol) return
    const series = candleSeriesRef.current
    const container = containerRef.current
    if (!series || !container) return
    event.preventDefault()
    const rect = container.getBoundingClientRect()
    const raw = series.coordinateToPrice(event.clientY - rect.top)
    if (raw === null) return
    setTradeMenu({ x: event.clientX - rect.left, y: event.clientY - rect.top, price: roundDraftPrice(raw, secType, pack) })
  }
  const placeAt = (side: 'BUY' | 'SELL') => {
    if (tradeMenu && symbol) boardActions.onPickPrice(symbol, tradeMenu.price, side)
    setTradeMenu(null)
  }

  // Chấm khớp của lệnh con gom theo nến; rê chuột vào nến nào thì xem các lần khớp trong nến đó.
  const execByBucket = useMemo(() => {
    const map = new Map<number, AlgoOverlay['markers']>()
    for (const marker of algo?.markers ?? []) {
      const key = bucketStart(marker.unix, timeframe)
      const list = map.get(key) ?? []
      list.push(marker)
      map.set(key, list)
    }
    return map
  }, [algo, timeframe])
  const hoveredExecs = crosshair ? (execByBucket.get(crosshair.time) ?? []) : []

  const summary = useMemo(() => {
    if (!symbol) return 'Chưa chọn mã'
    if (!lastCandle) return `Biểu đồ nến ${symbol}, khung ${TIMEFRAME_LABELS[timeframe]}, chưa có dữ liệu`
    const change = band?.ref ? ((lastCandle.close - band.ref) / band.ref) * 100 : null
    const changeText = change === null ? '' : `, thay đổi ${formatPercent(change)} so với tham chiếu`
    return `Biểu đồ nến ${symbol}, khung ${TIMEFRAME_LABELS[timeframe]}, giá đóng gần nhất ${formatNumber(lastCandle.close)}${changeText}`
  }, [symbol, lastCandle, band?.ref, timeframe])

  if (!symbol) {
    return <EmptyState title="Chưa chọn mã" description="Chọn một mã để xem biểu đồ nến." />
  }

  const shown = crosshair ?? lastCandle
  return (
    <div
      className="flex h-full min-h-0 flex-col gap-2"
      data-demo-id="price-chart"
      data-testid="price-chart"
      data-exec-marker-count={algo?.markers.length ?? 0}
    >
      {!compact && (
        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-1" role="group" aria-label="Khung thời gian">
            {TIMEFRAMES.map((tf) => (
              <Button
                key={tf}
                type="button"
                size="sm"
                variant={tf === timeframe ? 'default' : 'outline'}
                aria-pressed={tf === timeframe}
                onClick={() => onTimeframeChange(tf)}
              >
                {TIMEFRAME_LABELS[tf]}
              </Button>
            ))}
          </div>
          {shown && (
            <div className="text-muted-foreground flex flex-wrap gap-x-3 text-xs tabular-nums" data-testid="chart-ohlc">
              <span><span className="mr-1">Mở</span><span className="text-foreground">{formatNumber(shown.open)}</span></span>
              <span><span className="mr-1">Cao</span><span className="text-foreground">{formatNumber(shown.high)}</span></span>
              <span><span className="mr-1">Thấp</span><span className="text-foreground">{formatNumber(shown.low)}</span></span>
              <span><span className="mr-1">Đóng</span><span className="text-foreground">{formatNumber(shown.close)}</span></span>
              {'volume' in shown && shown.volume !== null && (
                <span><span className="mr-1">KL</span><span className="text-foreground">{formatNumber(shown.volume ?? 0)}</span></span>
              )}
            </div>
          )}
        </div>
      )}
      <figure className="relative m-0 min-h-0 flex-1" onContextMenu={openTradeMenu}>
        {/* Tóm tắt cho trình đọc màn hình: tên biểu đồ (figure có figcaption là mẫu a11y chuẩn, không xung đột với
            liên kết ghi công mà lightweight-charts chèn vào vùng vẽ như role="img" sẽ gây). */}
        <figcaption className="sr-only">{summary}</figcaption>
        <div
          ref={containerRef}
          className="h-full w-full"
          style={{ minHeight: compact ? 180 : 288 }}
          data-testid="price-chart-canvas"
        />
        {tradeMenu && symbol && (
          <>
            <button
              type="button"
              aria-label="Đóng menu đặt lệnh"
              className="fixed inset-0 z-20 cursor-default"
              onClick={() => setTradeMenu(null)}
            />
            <div
              role="menu"
              data-testid="chart-trade-menu"
              className="bg-popover text-popover-foreground absolute z-30 flex flex-col rounded-md border p-1 text-sm shadow-md"
              style={{ left: Math.min(tradeMenu.x, 220), top: tradeMenu.y }}
            >
              <button
                type="button"
                role="menuitem"
                className="hover:bg-accent rounded px-2 py-1 text-left"
                style={{ color: 'var(--buy)' }}
                onClick={() => placeAt('BUY')}
              >
                Mua LO tại {formatNumber(tradeMenu.price)}
              </button>
              <button
                type="button"
                role="menuitem"
                className="hover:bg-accent rounded px-2 py-1 text-left"
                style={{ color: 'var(--sell)' }}
                onClick={() => placeAt('SELL')}
              >
                Bán LO tại {formatNumber(tradeMenu.price)}
              </button>
            </div>
          </>
        )}
        {amendOrder && orderLines && (
          <OrderLineHandles
            order={amendOrder}
            lines={orderLines}
            band={band}
            rules={pack}
            session={session}
            phase={phase}
            secType={secType}
            candleSeriesRef={candleSeriesRef}
            containerRef={containerRef}
          />
        )}
        {hoveredExecs.length > 0 && (
          <div
            className="bg-popover text-popover-foreground pointer-events-none absolute left-2 top-2 z-10 rounded-md border p-2 text-xs tabular-nums shadow-md"
            data-testid="chart-exec-tooltip"
          >
            <div className="text-muted-foreground mb-1">Khớp của lệnh con</div>
            <ul className="flex flex-col gap-0.5">
              {hoveredExecs.map((exec) => (
                <li key={exec.childId + exec.time}>
                  {exec.childId}: {exec.side === 'BUY' ? 'Mua' : 'Bán'} {formatNumber(exec.qty)} @ {formatNumber(exec.price)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </figure>
    </div>
  )
}
