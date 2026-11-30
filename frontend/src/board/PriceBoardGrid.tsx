import '@/styles/board.css'
import { AgGridReact } from 'ag-grid-react'
import type { CellClickedEvent, CellFocusedEvent, ColumnMovedEvent, ColumnPinnedEvent, ColumnResizedEvent, GridApi, GridReadyEvent, RowClassRules, RowDragEndEvent } from 'ag-grid-community'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { useAppearanceStore } from '@/store/appearance.store'
import { selectQuote, useMarketStore } from '@/store/market.store'
import type { SymbolQuote } from '@/types'
import { boardRowHeight, boardTheme, registerBoardModules } from './agGrid'
import { createBoardContext, updateBoardContext, type BoardContext } from './cells'
import { buildColumnDefs, getRowId } from './columnDefs'
import { columnById } from './columns'
import { normalizeColumnState, type SavedColumn } from './columnState'

registerBoardModules()

/**
 * Test e2e dừng đồng hồ (page.clock) thì giao dịch async của AG Grid cũng dừng: cho test áp nốt (chỉ bản dev),
 * gọi sau __omsFlushMarket.
 */
const liveGrids = new Set<GridApi<SymbolQuote>>()

/** Số dòng đệm trên/dưới khung nhìn vẫn được cập nhật liên tục (cuộn ngắn không thấy giá cũ). */
const VIEW_MARGIN = 10
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __omsFlushBoards?: () => void }).__omsFlushBoards = () => liveGrids.forEach((api) => api.flushAsyncTransactions())
}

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
  /**
   * Bấm giá ở 3 mức: điền giá vào phiếu lệnh. Giá bên BÁN → phiếu MUA, giá bên MUA → phiếu BÁN (mua khớp với người bán).
   * Chỉ điền phiếu: người dùng vẫn phải bấm Đặt lệnh rồi Xác nhận.
   */
  onPickPrice?: (symbol: string, price: number, side: 'BUY' | 'SELL') => void
  /** Bấm đúp dòng, hoặc B/S trên dòng đang chọn: mở phiếu (B/S kèm chiều). */
  onOpenTicket?: (symbol: string, side?: 'BUY' | 'SELL') => void
  /** Enter trên dòng: mở Sổ lệnh 3 mức của mã. */
  onOpenBook?: (symbol: string) => void
  /** Phím W: bật/tắt "Theo dõi mã này". */
  onToggleWatch?: (symbol: string) => void
  /** Bảng tự xử lý phím B/S (tắt trong Bàn làm việc: phím tắt của bàn làm việc đã làm việc này theo nhóm liên kết). */
  tradeKeys?: boolean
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
  onPickPrice,
  onOpenTicket,
  onOpenBook,
  onToggleWatch,
  tradeKeys = true,
}: PriceBoardGridProps) {
  const apiRef = useRef<GridApi<SymbolQuote> | null>(null)
  const sentRef = useRef(new Map<string, SymbolQuote>())
  /** Vị trí dòng của từng mã (theo thứ tự hiển thị) và các mã có giá mới nhưng đang ngoài khung nhìn. */
  const rowIndexRef = useRef(new Map<string, number>())
  const staleRef = useRef(new Set<string>())
  const symbolsRef = useRef(symbols)
  const density = useAppearanceStore((state) => state.resolved.density)
  const unit = useAppearanceStore((state) => state.settings.boardPriceUnit)
  const scale = useAppearanceStore((state) => state.settings.boardVolumeScale)
  const [context] = useState(() => createBoardContext(useMarketStore.getState().sim_seconds))
  const [rendered, setRendered] = useState(false)
  const columnDefs = useMemo(() => buildColumnDefs(compact), [compact])
  const reorderable = Boolean(onReorder)

  /** Dòng của các mã đang hiển thị, theo thứ tự; ghi nhớ bản đã gửi để lần sau chỉ gửi phần đổi. */
  const collectRows = useCallback(() => {
    const state = useMarketStore.getState()
    const sent = new Map<string, SymbolQuote>()
    const index = new Map<string, number>()
    const rows: SymbolQuote[] = []
    for (const symbol of symbolsRef.current) {
      const quote = selectQuote(state, symbol)
      if (!quote) continue
      index.set(symbol, rows.length)
      rows.push(quote)
      sent.set(symbol, quote)
    }
    sentRef.current = sent
    rowIndexRef.current = index
    staleRef.current = new Set()
    return rows
  }, [])

  /** Thay toàn bộ dòng. Áp hết giao dịch async đang chờ trước (nếu không, giao dịch cũ nhắm vào dòng đã bị bỏ: lỗi #4). */
  const replaceRows = useCallback(
    (api: GridApi<SymbolQuote>) => {
      api.flushAsyncTransactions()
      api.setGridOption('rowData', collectRows())
    },
    [collectRows],
  )

  // Đổi danh sách mã (tab, bộ lọc, danh mục): thay toàn bộ dòng; AG Grid giữ dòng cũ theo getRowId.
  useEffect(() => {
    symbolsRef.current = symbols
    if (apiRef.current) replaceRows(apiRef.current)
  }, [symbols, replaceRows])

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
          replaceRows(api)
          return
        }
        // Chỉ gửi dòng đang trong khung nhìn (± đệm); dòng ngoài khung ghi "cũ" và bù khi cuộn tới (catchUp).
        // 2.000 mã × 10 lần/giây mà chỉ ~30 dòng hiện: tránh bắt AG Grid xử lý 2.000 dòng mỗi khung hình.
        const first = api.getFirstDisplayedRowIndex() - VIEW_MARGIN
        const last = api.getLastDisplayedRowIndex() + VIEW_MARGIN
        const update: SymbolQuote[] = []
        for (const [symbol, sentQuote] of sentRef.current) {
          const quote = selectQuote(state, symbol)
          if (!quote || quote === sentQuote) continue
          sentRef.current.set(symbol, quote)
          const index = rowIndexRef.current.get(symbol) ?? -1
          if (index >= first && index <= last) update.push(quote)
          else staleRef.current.add(symbol)
        }
        if (update.length > 0) api.applyTransactionAsync({ update })
      }),
    [collectRows, context, replaceRows],
  )

  /** Cuộn / đổi kích thước: áp giá mới nhất cho dòng vừa vào khung (ô mới dựng không nhấp nháy, xem cells.ts). */
  const catchUp = useCallback(() => {
    const api = apiRef.current
    if (!api || staleRef.current.size === 0) return
    const first = api.getFirstDisplayedRowIndex() - VIEW_MARGIN
    const last = api.getLastDisplayedRowIndex() + VIEW_MARGIN
    const update: SymbolQuote[] = []
    for (const symbol of staleRef.current) {
      const index = rowIndexRef.current.get(symbol) ?? -1
      const quote = sentRef.current.get(symbol)
      if (index < first || index > last || !quote) continue
      update.push(quote)
      staleRef.current.delete(symbol)
    }
    // Áp ở tác vụ riêng (không cộng vào tác vụ dựng dòng mới khi cuộn).
    if (update.length > 0) api.applyTransactionAsync({ update })
  }, [])

  // Đơn vị giá / KL (Cài đặt): vẽ lại mọi ô đang hiện.
  useEffect(() => {
    if (updateBoardContext(context, { unit, scale })) apiRef.current?.refreshCells({ force: true })
  }, [context, unit, scale])

  // Kéo dòng chỉ khi đang xem danh mục và không lọc.
  useEffect(() => {
    if (updateBoardContext(context, { reorderable })) apiRef.current?.refreshCells({ columns: ['symbol'], force: true })
  }, [context, reorderable])

  // Mã đang chọn: tô dòng. Đặt lại rowClassRules (object mới) để AG Grid áp lại lớp cho dòng đang hiện mà KHÔNG dựng lại
  // dòng (redrawRows dựng lại và trả focus về ô, giành focus của panel/hộp vừa mở bằng Enter).
  useEffect(() => {
    if (!updateBoardContext(context, { selectedSymbol })) return
    apiRef.current?.setGridOption('rowClassRules', { ...ROW_CLASS_RULES })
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

  // Bấm giá 3 mức: điền phiếu (giá bán → Mua, giá mua → Bán). Bấm ô khác: chọn mã.
  const onCellClicked = useCallback(
    (event: CellClickedEvent<SymbolQuote>) => {
      const quote = event.data
      if (!quote) return
      onSelect?.(quote.symbol)
      const column = columnById(event.column.getColId())
      if (!column?.book || column.kind !== 'price' || !onPickPrice) return
      const price = column.value(quote)
      if (price !== null && !(quote.board === null || quote.halt?.status === 'HALTED')) {
        onPickPrice(quote.symbol, price, column.book.side === 'ask' ? 'BUY' : 'SELL')
      }
    },
    [onSelect, onPickPrice],
  )

  // Dòng đang chọn đi theo ô đang focus (mũi tên, Home/End, PageUp/PageDown).
  const onCellFocused = useCallback(
    (event: CellFocusedEvent<SymbolQuote>) => {
      if (event.rowIndex === null || event.rowPinned) return
      const symbol = event.api.getDisplayedRowAtIndex(event.rowIndex)?.data?.symbol
      if (symbol) onSelect?.(symbol)
    },
    [onSelect],
  )

  // Phím của bảng giá trên ô đang focus: Enter (Sổ lệnh 3 mức), B/S (phiếu), W (theo dõi). Bắt ở pha capture trên khung
  // bảng và chặn lại, để AG Grid không xử lý tiếp (Enter của AG Grid kéo focus về ô, giành focus của panel vừa mở).
  const wrapperRef = useRef<HTMLDivElement>(null)
  const keysRef = useRef({ onOpenBook, onOpenTicket, onToggleWatch, tradeKeys })
  useEffect(() => {
    keysRef.current = { onOpenBook, onOpenTicket, onToggleWatch, tradeKeys }
  })
  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (!target?.closest('.ag-cell')) return
      const symbol = target.closest('[row-id]')?.getAttribute('row-id')
      if (!symbol) return
      const keys = keysRef.current
      const key = event.key.toLowerCase()
      let handled = true
      if (key === 'enter' && keys.onOpenBook) keys.onOpenBook(symbol)
      else if (keys.tradeKeys && (key === 'b' || key === 's') && keys.onOpenTicket) keys.onOpenTicket(symbol, key === 'b' ? 'BUY' : 'SELL')
      else if (key === 'w' && keys.onToggleWatch) keys.onToggleWatch(symbol)
      else handled = false
      if (!handled) return
      event.preventDefault()
      event.stopPropagation()
    }
    wrapper.addEventListener('keydown', onKeyDown, true)
    return () => wrapper.removeEventListener('keydown', onKeyDown, true)
  }, [])

  const onGridReady = useCallback(
    (event: GridReadyEvent<SymbolQuote>) => {
      apiRef.current = event.api
      liveGrids.add(event.api)
      applyColumns(event.api)
      replaceRows(event.api)
    },
    [applyColumns, replaceRows],
  )

  useEffect(
    () => () => {
      if (apiRef.current) liveGrids.delete(apiRef.current)
      apiRef.current = null
    },
    [],
  )

  const rowHeight = boardRowHeight(density)
  return (
    <div ref={wrapperRef} className={cn('bp-grid', className)} data-testid="price-board" data-compact={compact || undefined}
      data-demo-id={rendered ? (compact ? 'price-board-compact-ready' : 'price-board-ready') : undefined}
      role="region" aria-label={label}>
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
        // Ít dòng dựng sẵn ngoài khung (mặc định 10): cuộn xa chỉ dựng ~khung nhìn + 2 dòng mỗi phía (benchmark 2.000 mã).
        rowBuffer={2}
        asyncTransactionWaitMillis={16}
        rowDragManaged={reorderable}
        rowClassRules={ROW_CLASS_RULES}
        onRowDragEnd={onRowDragEnd}
        onColumnMoved={onColumnChanged}
        onColumnResized={onColumnChanged}
        onColumnPinned={onColumnChanged}
        onCellClicked={onCellClicked}
        onCellDoubleClicked={(event) => event.data && onOpenTicket?.(event.data.symbol)}
        onCellFocused={onCellFocused}
        // Một điểm dừng Tab: Tab / Shift+Tab rời bảng, đi trong bảng bằng mũi tên (mẫu Grid WAI-ARIA).
        tabToNextCell={() => false}
        tabToNextHeader={() => false}
        onGridReady={onGridReady}
        onFirstDataRendered={() => setRendered(true)}
        onViewportChanged={catchUp}
        onBodyScroll={catchUp}
      />
    </div>
  )
}
