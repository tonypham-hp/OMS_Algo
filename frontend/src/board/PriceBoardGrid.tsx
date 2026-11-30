import '@/styles/board.css'
import { AgGridReact } from 'ag-grid-react'
import type { ColumnMovedEvent, ColumnPinnedEvent, ColumnResizedEvent, GridApi, GridReadyEvent, RowClassRules, RowDragEndEvent } from 'ag-grid-community'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { useAppearanceStore } from '@/store/appearance.store'
import { selectQuote, useMarketStore } from '@/store/market.store'
import type { SymbolQuote } from '@/types'
import { boardRowHeight, boardTheme, registerBoardModules } from './agGrid'
import { createBoardContext, updateBoardContext, type BoardContext } from './cells'
import { buildColumnDefs, getRowId } from './columnDefs'
import { normalizeColumnState, type SavedColumn } from './columnState'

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
  /** Cài đặt cột đã lưu (ẩn/hiện, thứ tự, độ rộng, ghim); null: mặc định. Chỉ chế độ đầy đủ. */
  columnState?: readonly SavedColumn[] | null
  /** Người dùng kéo cột, đổi độ rộng trong bảng. */
  onColumnStateChange?: (state: SavedColumn[]) => void
  /** Cho kéo dòng để đổi thứ tự (đang xem danh mục, không lọc/tìm). */
  onReorder?: (symbols: string[]) => void
}

/** Lớp dòng đọc từ ngữ cảnh (không đổi tham chiếu): đổi mã chọn chỉ vẽ lại hai dòng liên quan. */
const ROW_CLASS_RULES: RowClassRules<SymbolQuote, BoardContext> = {
  'bp-row-selected': (params) => params.data?.symbol === params.context.selectedSymbol,
}

const toSaved = (api: GridApi<SymbolQuote>): SavedColumn[] =>
  normalizeColumnState(api.getColumnState().map((column) => ({ colId: column.colId, hide: column.hide, width: column.width, pinned: column.pinned })))

/**
 * Bảng giá (AG Grid Community). Dữ liệu KHÔNG đi qua state React: bảng đăng ký store ngoài React và chỉ gửi các dòng
 * có quote đổi tham chiếu (applyTransactionAsync), nên 2.000 mã × 10 lần/giây chỉ vẽ lại ô đang nhìn thấy và đã đổi.
 */
export function PriceBoardGrid({
  symbols,
  label,
  compact = false,
  className,
  selectedSymbol = null,
  onSelect,
  columnState = null,
  onColumnStateChange,
  onReorder,
}: PriceBoardGridProps) {
  const apiRef = useRef<GridApi<SymbolQuote> | null>(null)
  const sentRef = useRef(new Map<string, SymbolQuote>())
  const symbolsRef = useRef(symbols)
  const density = useAppearanceStore((state) => state.resolved.density)
  const unit = useAppearanceStore((state) => state.settings.boardPriceUnit)
  const scale = useAppearanceStore((state) => state.settings.boardVolumeScale)
  const [context] = useState(() => createBoardContext(useMarketStore.getState().sim_seconds))
  const columnDefs = useMemo(() => buildColumnDefs(compact), [compact])
  const reorderable = Boolean(onReorder)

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
        if (
          sentRef.current.size < symbolsRef.current.length &&
          symbolsRef.current.some((symbol) => !sentRef.current.has(symbol) && selectQuote(state, symbol))
        ) {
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

  // Đơn vị giá / KL (Cài đặt): vẽ lại mọi ô đang hiện.
  useEffect(() => {
    if (updateBoardContext(context, { unit, scale })) apiRef.current?.refreshCells({ force: true })
  }, [context, unit, scale])

  // Kéo dòng chỉ khi đang xem danh mục và không lọc.
  useEffect(() => {
    if (updateBoardContext(context, { reorderable })) apiRef.current?.refreshCells({ columns: ['symbol'], force: true })
  }, [context, reorderable])

  // Mã đang chọn: tô dòng.
  useEffect(() => {
    const previous = context.selectedSymbol
    if (!updateBoardContext(context, { selectedSymbol })) return
    const api = apiRef.current
    const rowNodes = [previous, selectedSymbol].flatMap((symbol) => (symbol ? [api?.getRowNode(symbol)].filter((node) => node !== undefined) : []))
    if (api && rowNodes.length > 0) api.redrawRows({ rowNodes })
  }, [context, selectedSymbol])

  // Cài đặt cột đã lưu → bảng (đổi từ hộp chọn cột hoặc nạp theo tài khoản).
  const appliedRef = useRef<string>('')
  const applyColumns = useCallback(
    (api: GridApi<SymbolQuote>) => {
      if (compact || !columnState) return
      const key = JSON.stringify(columnState)
      if (key === appliedRef.current) return
      appliedRef.current = key
      api.applyColumnState({ state: columnState.map((column) => ({ ...column })), applyOrder: true })
    },
    [compact, columnState],
  )
  useEffect(() => {
    if (apiRef.current) applyColumns(apiRef.current)
  }, [applyColumns])
  useEffect(() => {
    // "Về mặc định" (columnState = null) sau khi đã áp: dựng lại theo định nghĩa cột gốc.
    if (columnState === null && appliedRef.current !== '' && apiRef.current) {
      appliedRef.current = ''
      apiRef.current.resetColumnState()
    }
  }, [columnState])

  /** Người dùng kéo cột / đổi độ rộng / ghim: báo lên để lưu theo tài khoản. Bỏ qua thay đổi do chính API gây ra. */
  const onColumnChanged = useCallback(
    (event: ColumnMovedEvent<SymbolQuote> | ColumnResizedEvent<SymbolQuote> | ColumnPinnedEvent<SymbolQuote>) => {
      if (compact || !onColumnStateChange || event.source === 'api') return
      if ('finished' in event && event.finished === false) return
      const next = toSaved(event.api)
      appliedRef.current = JSON.stringify(next)
      onColumnStateChange(next)
    },
    [compact, onColumnStateChange],
  )

  const onRowDragEnd = useCallback(
    (event: RowDragEndEvent<SymbolQuote>) => {
      const order: string[] = []
      event.api.forEachNode((node) => {
        if (node.data) order.push(node.data.symbol)
      })
      onReorder?.(order)
    },
    [onReorder],
  )

  const onGridReady = useCallback(
    (event: GridReadyEvent<SymbolQuote>) => {
      apiRef.current = event.api
      applyColumns(event.api)
      event.api.setGridOption('rowData', collectRows())
    },
    [applyColumns, collectRows],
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
        rowDragManaged={reorderable}
        rowClassRules={ROW_CLASS_RULES}
        onRowDragEnd={onRowDragEnd}
        onColumnMoved={onColumnChanged}
        onColumnResized={onColumnChanged}
        onColumnPinned={onColumnChanged}
        onCellClicked={(event) => event.data && onSelect?.(event.data.symbol)}
        onGridReady={onGridReady}
      />
    </div>
  )
}
