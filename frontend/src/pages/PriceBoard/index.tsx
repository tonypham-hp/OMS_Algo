import { Bell, PanelRightClose, PanelRightOpen } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { filterBoardSymbols, type BoardTab } from '@/board/boardFilter'
import { BoardSearch, BoardTabs, BoardUnitMenu, SectorFilter } from '@/board/BoardToolbar'
import { ColumnSettingsDialog } from '@/board/ColumnSettingsDialog'
import { defaultColumnState, loadColumnState, saveColumnState, type SavedColumn } from '@/board/columnState'
import { unitLabel } from '@/board/format'
import { PriceBoardGrid } from '@/board/PriceBoardGrid'
import { useBoardActions } from '@/board/useBoardActions'
import { WatchAnnouncer } from '@/board/WatchAnnouncer'
import { WatchlistDialog } from '@/board/WatchlistDialog'
import { reorderSymbols, useWatchlistStore } from '@/board/watchlists'
import { OrderBook3 } from '@/components/OrderBook3'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { OrderTicket } from '@/pages/PlaceOrder/OrderTicket'
import type { Sector } from '@/rules/sectors'
import { useAppearanceStore } from '@/store/appearance.store'
import { useAuthStore } from '@/store/auth.store'
import { selectQuote, useMarketStore } from '@/store/market.store'
import { getDisplayPrice } from '@/utils/hose'
import { CreateAlertDialog } from '@/conditions/ui/CreateAlertDialog'

/** Sổ lệnh 3 mức trong hộp (Enter trên dòng): bấm một mức thì điền phiếu, cùng quy tắc bấm giá của bảng. */
function BookDialog({
  symbol,
  returnFocus,
  onClose,
  onPick,
}: {
  symbol: string | null
  /** Ô bảng giá đang focus lúc mở hộp: đóng hộp thì focus về đúng ô đó (hộp mở bằng phím, không có nút kích hoạt). */
  returnFocus: (() => boolean) | null
  onClose: () => void
  onPick: (price: number) => void
}) {
  const quote = useMarketStore((state) => selectQuote(state, symbol))
  const session = useMarketStore((state) => (quote?.phase?.session ?? state.session))
  return (
    <Dialog open={symbol !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-w-md"
        data-testid="board-book-dialog"
        onCloseAutoFocus={(event) => {
          if (returnFocus?.()) event.preventDefault()
        }}
      >
        <DialogHeader>
          <DialogTitle>Sổ lệnh 3 mức · {symbol}</DialogTitle>
          <DialogDescription>Bấm một mức giá để điền vào phiếu lệnh. Esc để đóng.</DialogDescription>
        </DialogHeader>
        <OrderBook3 quote={quote} session={session} loading={false} onPickPrice={onPick} />
      </DialogContent>
    </Dialog>
  )
}

/**
 * Màn Bảng giá (Đợt 11A): bảng giá chứng khoán VN đầy đủ cột (giá tham chiếu, 3 mức mua/bán, khớp lệnh, NN, room),
 * dựng trên AG Grid Community. Tab theo sàn (theo ngày mô phỏng), VN30, ETF, Chứng quyền, danh mục của tôi;
 * tìm mã không dấu, lọc ngành, chọn cột. Bấm giá điền phiếu lệnh ở cột phải (mã đang chọn dùng chung với Đặt lệnh).
 */
export default function PriceBoardPage() {
  const username = useAuthStore((state) => state.user?.username ?? null)
  const rows = useMarketStore(
    useShallow((state) => [...state.quotes, ...state.extra_quotes].map((quote) => `${quote.symbol}|${quote.sec_type ?? ''}`)),
  )
  const date = useMarketStore((state) => state.trading_date)
  const unit = useAppearanceStore((state) => state.settings.boardPriceUnit)
  const scale = useAppearanceStore((state) => state.settings.boardVolumeScale)

  const loadWatchlistsFor = useWatchlistStore((state) => state.loadFor)
  const lists = useWatchlistStore((state) => state.lists)
  const activeId = useWatchlistStore((state) => state.activeId)
  const setActiveList = useWatchlistStore((state) => state.setActive)
  const applyWatchlists = useWatchlistStore((state) => state.apply)
  const activeList = lists.find((list) => list.id === activeId) ?? lists[0]
  useEffect(() => loadWatchlistsFor(username), [loadWatchlistsFor, username])

  const [tab, setTab] = useState<BoardTab>('HOSE')
  const [query, setQuery] = useState('')
  const [sectors, setSectors] = useState<Sector[]>([])
  const [columns, setColumns] = useState<SavedColumn[] | null>(() => loadColumnState(username))
  const [columnsOwner, setColumnsOwner] = useState(username)
  if (columnsOwner !== username) {
    // Đổi tài khoản: nạp cài đặt cột của tài khoản mới.
    setColumnsOwner(username)
    setColumns(loadColumnState(username))
  }

  // Cột Phiếu lệnh: luôn dựng sẵn (ẩn khi gập) để lần bấm giá đầu tiên điền ngay vào phiếu.
  const [ticketOpen, setTicketOpen] = useState(false)
  const [bookSymbol, setBookSymbol] = useState<string | null>(null)
  const [bookReturn, setBookReturn] = useState<(() => boolean) | null>(null)
  const [watching, setWatching] = useState<string | null>(null)
  const showTicket = useCallback(() => {
    setTicketOpen(true)
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="board-ticket"] #total_qty')?.focus()))
  }, [])
  const showBook = useCallback((symbol: string) => {
    // Nhớ ô đang focus theo mã dòng + cột (AG Grid có thể vẽ lại ô trong lúc hộp mở), đóng hộp thì focus lại ô đó.
    const cell = document.activeElement instanceof HTMLElement ? document.activeElement.closest<HTMLElement>('.ag-cell') : null
    const rowId = cell?.closest('[row-id]')?.getAttribute('row-id')
    const colId = cell?.getAttribute('col-id')
    setBookReturn(() =>
      rowId && colId
        ? () => {
            const find = () =>
              document.querySelector<HTMLElement>(`[data-testid="price-board"] [row-id="${CSS.escape(rowId)}"] .ag-cell[col-id="${CSS.escape(colId)}"]`)
            if (!find()) return false
            // Sau khi hộp gỡ xong (Radix trả focus mặc định ngay lúc gỡ): đặt lại vào ô.
            requestAnimationFrame(() => find()?.focus())
            return true
          }
        : null,
    )
    setBookSymbol(symbol)
  }, [])
  const actions = useBoardActions({ showTicket, showBook })
  const toggleWatch = useCallback((symbol: string) => setWatching((current) => (current === symbol ? null : symbol)), [])
  const [alertSymbol, setAlertSymbol] = useState<string | null>(null)

  const rowInfo = useMemo(
    () =>
      rows.map((row) => {
        const [symbol, secType] = row.split('|')
        return { symbol, sec_type: (secType || undefined) as never }
      }),
    [rows],
  )
  const knownSymbols = useMemo(() => new Set(rowInfo.map((row) => row.symbol)), [rowInfo])
  const symbols = useMemo(
    () => filterBoardSymbols(rowInfo, { tab, date, query, sectors, watchlist: activeList?.symbols }),
    [rowInfo, tab, date, query, sectors, activeList],
  )
  const filtering = query.trim() !== '' || sectors.length > 0
  const reorder = useCallback(
    (order: string[]) => applyWatchlists((state) => reorderSymbols(state, state.activeId, order)),
    [applyWatchlists],
  )
  const changeColumns = useCallback(
    (next: SavedColumn[] | null) => {
      setColumns(next)
      saveColumnState(username, next)
    },
    [username],
  )

  /** Bấm một mức trong hộp Sổ lệnh: mức bán (giá ≥ giá bán tốt nhất) → Mua, mức mua → Bán. */
  const pickFromBook = (price: number) => {
    const symbol = bookSymbol
    setBookSymbol(null)
    if (!symbol) return
    const quote = selectQuote(useMarketStore.getState(), symbol)
    const side = quote && price >= (quote.ask_price || getDisplayPrice(quote)) ? 'BUY' : 'SELL'
    actions.onPickPrice(symbol, price, side)
  }

  return (
    <div className="flex flex-col gap-3" data-testid="price-board-page">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Bảng giá</h1>
          <p className="text-muted-foreground text-xs" data-testid="board-unit-label">
            {unitLabel(unit, scale)} · Màu so với tham chiếu, kèm ký hiệu ▲ ▼ T S · Bấm giá bán điền phiếu Mua, giá mua điền phiếu Bán
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <WatchAnnouncer symbol={actions.selectedSymbol} watching={watching} onToggle={() => toggleWatch(actions.selectedSymbol)} />
          <BoardUnitMenu />
          <ColumnSettingsDialog state={columns ?? defaultColumnState()} onChange={changeColumns} onReset={() => changeColumns(null)} />
          {actions.selectedSymbol && (
            <Button variant="outline" size="sm" onClick={() => setAlertSymbol(actions.selectedSymbol)}>
              <Bell aria-hidden className="mr-1 h-4 w-4" />
              Cảnh báo
            </Button>
          )}
          <Button variant="outline" size="sm" aria-expanded={ticketOpen} aria-controls="board-ticket" onClick={() => setTicketOpen((open) => !open)}>
            {ticketOpen ? <PanelRightClose aria-hidden /> : <PanelRightOpen aria-hidden />}
            Phiếu lệnh
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <BoardTabs value={tab} onChange={setTab} />
        <BoardSearch value={query} onChange={setQuery} />
        <SectorFilter value={sectors} onChange={setSectors} />
        {tab === 'WATCHLIST' && (
          <>
            <label className="flex items-center gap-1 text-sm">
              <span className="text-muted-foreground">Danh mục</span>
              <select
                className="border-input bg-surface h-7 rounded-md border px-2 text-sm"
                value={activeList?.id}
                onChange={(event) => setActiveList(event.target.value)}
                data-testid="watchlist-select"
              >
                {lists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                  </option>
                ))}
              </select>
            </label>
            <WatchlistDialog knownSymbols={knownSymbols} />
          </>
        )}
      </div>
      {tab === 'WATCHLIST' && symbols.length === 0 && (
        <p className="text-muted-foreground text-sm">Danh mục chưa có mã. Bấm "Sửa danh mục" để thêm.</p>
      )}
      <div className="flex items-start gap-3">
        <PriceBoardGrid
          className="h-[calc(100vh-14rem)] min-h-80 min-w-0 flex-1"
          symbols={symbols}
          label={`Bảng giá ${tab === 'WATCHLIST' ? (activeList?.name ?? '') : tab}`}
          selectedSymbol={actions.selectedSymbol}
          onSelect={actions.onSelect}
          columnState={columns}
          onColumnStateChange={changeColumns}
          onReorder={tab === 'WATCHLIST' && !filtering ? reorder : undefined}
          onPickPrice={actions.onPickPrice}
          onOpenTicket={actions.onOpenTicket}
          onOpenBook={actions.onOpenBook}
          onToggleWatch={toggleWatch}
          tradeKeys={actions.tradeKeys}
        />
        <aside id="board-ticket" hidden={!ticketOpen} aria-label="Phiếu lệnh" className="w-[400px] shrink-0" data-testid="board-ticket">
          <OrderTicket />
        </aside>
      </div>
      <p className="text-muted-foreground text-xs">
        {symbols.length} mã · Dữ liệu mô phỏng · Phiên ATO/ATC: cột Khớp là giá dự kiến (nhãn "Dự kiến"), KL 1 mua/bán là dư sau khớp dự kiến ·
        Phím: mũi tên, Home/End, PageUp/PageDown; B/S mở phiếu Mua/Bán; Enter mở Sổ lệnh 3 mức; W theo dõi mã.
      </p>
      <BookDialog symbol={bookSymbol} returnFocus={bookReturn} onClose={() => setBookSymbol(null)} onPick={pickFromBook} />
      <CreateAlertDialog
        open={alertSymbol !== null}
        onOpenChange={(open) => { if (!open) setAlertSymbol(null) }}
        symbol={alertSymbol ?? ''}
        refPrice={alertSymbol ? selectQuote(useMarketStore.getState(), alertSymbol)?.ref_price : undefined}
      />
    </div>
  )
}
