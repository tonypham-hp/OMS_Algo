// Lớp phủ DOM cho kéo/chỉnh đường lệnh trên biểu đồ. lightweight-charts không kéo đường sẵn, nên mỗi đường sửa được
// có một "tay nắm" là phần tử focus được (role="slider"): kéo chuột hoặc mũi tên lên/xuống (mỗi lần 1 bước giá) để đổi
// giá, Enter/thả để mở hộp Sửa lệnh (vẫn phải xác nhận), Esc hủy. Ngoài biên thì đổi màu cảnh báo và chặn.
import type { ISeriesApi } from 'lightweight-charts'
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { EditOrderDialog } from '@/pages/OrderBook/EditOrderDialog'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { RulePack, SecType } from '@/rules/types'
import type { ParentOrder, SessionCode, SymbolPhase } from '@/types'
import { bandBlockReason, canAmendByDrag, nudgePrice, roundDraftPrice, tickDistance } from './dragAmend'
import type { OrderLineSpec } from './orderLines'
import type { PriceBand } from './useChart'

interface OrderLineHandlesProps {
  order: ParentOrder
  lines: OrderLineSpec[]
  band: PriceBand | null
  rules: RulePack
  session: SessionCode
  phase?: SymbolPhase
  secType: SecType
  candleSeriesRef: RefObject<ISeriesApi<'Candlestick'> | null>
  containerRef: RefObject<HTMLDivElement | null>
}

interface Draft {
  id: string
  price: number
}

export function OrderLineHandles({
  order,
  lines,
  band,
  rules,
  session,
  phase,
  secType,
  candleSeriesRef,
  containerRef,
}: OrderLineHandlesProps) {
  const editable = lines.filter((line) => line.editable)
  const amend = canAmendByDrag(order, session, rules, phase)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [pending, setPending] = useState<number | null>(null)
  const handleEls = useRef<Map<string, HTMLDivElement>>(new Map())
  const draftRef = useRef<Draft | null>(null)
  useEffect(() => {
    draftRef.current = draft
  }, [draft])

  const priceOf = useCallback((line: OrderLineSpec) => (draft?.id === line.id ? draft.price : line.price), [draft])

  // Giữ tay nắm bám đúng mức giá khi biểu đồ cuộn/thu phóng/tự co trục: cập nhật vị trí mỗi khung hình.
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const series = candleSeriesRef.current
      if (series) {
        for (const line of editable) {
          const el = handleEls.current.get(line.id)
          if (!el) continue
          const price = draftRef.current?.id === line.id ? draftRef.current.price : line.price
          const y = series.priceToCoordinate(price)
          if (y === null) {
            el.style.display = 'none'
          } else {
            el.style.display = ''
            el.style.top = `${y}px`
          }
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [editable, candleSeriesRef])

  if (editable.length === 0) return null

  const commit = (price: number) => {
    if (bandBlockReason(price, band)) return // ngoài biên: chặn, giữ cảnh báo
    setPending(price)
    setDraft(null)
  }

  const onPointerMove = (event: PointerEvent, line: OrderLineSpec) => {
    const series = candleSeriesRef.current
    const container = containerRef.current
    if (!series || !container) return
    const rect = container.getBoundingClientRect()
    const raw = series.coordinateToPrice(event.clientY - rect.top)
    if (raw === null) return
    setDraft({ id: line.id, price: roundDraftPrice(raw, secType, rules) })
  }

  const startDrag = (event: React.PointerEvent<HTMLDivElement>, line: OrderLineSpec) => {
    if (!amend.allowed) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const move = (moveEvent: PointerEvent) => onPointerMove(moveEvent, line)
    const up = (upEvent: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      const raw = candleSeriesRef.current?.coordinateToPrice((upEvent.clientY) - (containerRef.current?.getBoundingClientRect().top ?? 0))
      const price = raw === null || raw === undefined ? draftRef.current?.price : roundDraftPrice(raw, secType, rules)
      if (price !== undefined) commit(price)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>, line: OrderLineSpec) => {
    if (!amend.allowed) return
    const current = priceOf(line)
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setDraft({ id: line.id, price: nudgePrice(current, 1, secType, rules) })
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      setDraft({ id: line.id, price: nudgePrice(current, -1, secType, rules) })
    } else if (event.key === 'Enter') {
      event.preventDefault()
      commit(current)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setDraft(null)
    }
  }

  return (
    <>
      {editable.map((line) => {
        const price = priceOf(line)
        const moved = draft?.id === line.id ? tickDistance(line.price, price, secType, rules) : 0
        const warning = bandBlockReason(price, band)
        return (
          <div
            key={line.id}
            ref={(el) => {
              if (el) handleEls.current.set(line.id, el)
              else handleEls.current.delete(line.id)
            }}
            role="slider"
            tabIndex={0}
            aria-label={`Kéo sửa giá ${line.side === 'BUY' ? 'mua' : 'bán'} ${order.symbol}`}
            aria-orientation="vertical"
            aria-valuemin={band?.floor ?? 0}
            aria-valuemax={band?.ceiling ?? price * 2}
            aria-valuenow={price}
            aria-valuetext={`${formatNumber(price)} đồng`}
            aria-disabled={!amend.allowed}
            title={amend.allowed ? 'Kéo hoặc dùng mũi tên lên/xuống để sửa giá' : amend.reason}
            data-testid={`order-line-handle-${line.kind}`}
            data-amend-allowed={amend.allowed}
            className={cn(
              'absolute left-0 right-14 z-10 flex -translate-y-1/2 items-center',
              amend.allowed ? 'cursor-ns-resize' : 'cursor-not-allowed opacity-70',
            )}
            style={{ touchAction: 'none' }}
            onPointerDown={(event) => startDrag(event, line)}
            onKeyDown={(event) => onKeyDown(event, line)}
          >
            <span
              className={cn(
                'pointer-events-none rounded px-1 py-0.5 text-[0.7rem] font-medium tabular-nums shadow-sm',
                warning ? 'bg-destructive text-destructive-foreground' : 'bg-accent text-accent-foreground',
              )}
            >
              {formatNumber(price)}
              {moved !== 0 && ` (${moved > 0 ? '+' : ''}${moved} bước)`}
              {warning && ` · ${warning}`}
            </span>
          </div>
        )
      })}
      {pending !== null && (
        <EditOrderDialog order={order} initialLimitPrice={pending} onClose={() => setPending(null)} />
      )}
    </>
  )
}
