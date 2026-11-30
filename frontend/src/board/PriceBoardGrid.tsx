import '@/styles/board.css'
import { AgGridReact } from 'ag-grid-react'
import type { GridApi, GridReadyEvent } from 'ag-grid-community'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { useAppearanceStore } from '@/store/appearance.store'
import { selectQuote, useMarketStore } from '@/store/market.store'
import type { SymbolQuote } from '@/types'
import { boardRowHeight, boardTheme, registerBoardModules } from './agGrid'
import { createBoardContext, updateBoardContext } from './cells'
import { buildColumnDefs, getRowId } from './columnDefs'

registerBoardModules()

export interface PriceBoardGridProps {
  /** Mã theo đúng thứ tự hiển thị (tab, danh mục, bộ lọc đã áp). */
  symbols: readonly string[]
  /** Nhãn của bảng cho trình đọc màn hình, ví dụ "Bảng giá HOSE". */
  label: string
  /** Chế độ thu gọn: ít cột, không nhóm cột, cao theo số dòng (màn Đặt lệnh, panel Danh mục theo dõi). */
  compact?: boolean
  className?: string
  selectedSymbol?: string | null
  onSelect?: (symbol: string) => void
}

/**
 * Bảng giá (AG Grid Community). Dữ liệu KHÔNG đi qua state React: bảng đăng ký store ngoài React và chỉ gửi các dòng
 * có quote đổi tham chiếu (applyTransactionAsync), nên 2.000 mã × 10 lần/giây chỉ vẽ lại ô đang nhìn thấy và đã đổi.
 */
export function PriceBoardGrid({ symbols, label, compact = false, className, selectedSymbol = null, onSelect }: PriceBoardGridProps) {
  const apiRef = useRef<GridApi<SymbolQuote> | null>(null)
  const sentRef = useRef(new Map<string, SymbolQuote>())
  const symbolsRef = useRef(symbols)
  const density = useAppearanceStore((state) => state.resolved.density)
  const [context] = useState(() => createBoardContext(useMarketStore.getState().sim_seconds))
  const columnDefs = useMemo(() => buildColumnDefs(compact), [compact])

  /** Dòng của các mã đang hiển thị, theo thứ tự; ghi nhớ bản đã gửi để lần sau chỉ gửi phần đổi. */
  const collectRows = useCallback(() => {
    const state = useMarketStore.getState()
    const sent = new Map<string, SymbolQuote>()
    const rows: SymbolQuote[] = []
    for (const symbol of symbolsRef.current) {
      const quote = selectQuote(state, symbol)
      if (!quote) continue
      rows.push(quote)
      sent.set(symbol, quote)
    }
    sentRef.current = sent
    return rows
  }, [])

  // Đổi danh sách mã (tab, bộ lọc, danh mục): thay toàn bộ dòng; AG Grid giữ dòng cũ theo getRowId.
  useEffect(() => {
    symbolsRef.current = symbols
    apiRef.current?.setGridOption('rowData', collectRows())
  }, [symbols, collectRows])

  // Giá đổi: chỉ gửi dòng có quote mới.
  useEffect(
    () =>
      useMarketStore.subscribe((state, previous) => {
        const api = apiRef.current
        if (!api || (state.quotes === previous.quotes && state.extra_quotes === previous.extra_quotes)) return
        updateBoardContext(context, { simSeconds: state.sim_seconds })
        // Mã chưa có dữ liệu lúc dựng bảng (luồng giá đến sau): dựng lại toàn bộ dòng.
        if (sentRef.current.size < symbolsRef.current.length && symbolsRef.current.some((symbol) => !sentRef.current.has(symbol) && selectQuote(state, symbol))) {
          api.setGridOption('rowData', collectRows())
          return
        }
        const update: SymbolQuote[] = []
        for (const [symbol, sentQuote] of sentRef.current) {
          const quote = selectQuote(state, symbol)
          if (quote && quote !== sentQuote) {
            update.push(quote)
            sentRef.current.set(symbol, quote)
          }
        }
        if (update.length > 0) api.applyTransactionAsync({ update })
      }),
    [collectRows, context],
  )

  const onGridReady = useCallback(
    (event: GridReadyEvent<SymbolQuote>) => {
      apiRef.current = event.api
      event.api.setGridOption('rowData', collectRows())
    },
    [collectRows],
  )

  useEffect(
    () => () => {
      apiRef.current = null
    },
    [],
  )

  const rowHeight = boardRowHeight(density)
  return (
    <div className={cn('bp-grid', className)} data-testid="price-board" data-compact={compact || undefined} role="region" aria-label={label}>
      <AgGridReact<SymbolQuote>
        theme={boardTheme}
        columnDefs={columnDefs}
        context={context}
        getRowId={getRowId}
        rowHeight={rowHeight}
        headerHeight={rowHeight}
        groupHeaderHeight={rowHeight}
        domLayout={compact ? 'autoHeight' : 'normal'}
        suppressDragLeaveHidesColumns
        animateRows={false}
        asyncTransactionWaitMillis={16}
        rowClassRules={{ 'bp-row-selected': (params) => params.data?.symbol === selectedSymbol }}
        onCellClicked={(event) => event.data && onSelect?.(event.data.symbol)}
        onGridReady={onGridReady}
      />
    </div>
  )
}
