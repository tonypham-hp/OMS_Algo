import { useCallback, useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAuthStore } from '@/store/auth.store'
import { useMarketStore } from '@/store/market.store'
import { filterBoardSymbols, type BoardTab } from './boardFilter'
import { BoardSearch, BoardTabs } from './BoardToolbar'
import { loadColumnState, saveColumnState, type SavedColumn } from './columnState'
import { PriceBoardGrid } from './PriceBoardGrid'
import { useBoardActions } from './useBoardActions'
import { WatchAnnouncer } from './WatchAnnouncer'
import { useWatchlistStore } from './watchlists'

/**
 * Panel "Bảng giá" của Bàn làm việc (Đợt 11A): bảng đầy đủ cột, tab sàn/VN30/ETF/CW/danh mục, tìm mã.
 * Mã đi theo nhóm liên kết màu: chọn dòng là cả nhóm đổi mã; bấm giá điền Phiếu lệnh cùng nhóm; B/S theo phím tắt
 * của bàn làm việc; Enter mở Sổ lệnh 3 mức cùng nhóm. Cài đặt cột dùng chung với màn Bảng giá (theo tài khoản).
 */
export function BoardPanel() {
  const username = useAuthStore((state) => state.user?.username ?? null)
  const rows = useMarketStore(
    useShallow((state) => [...state.quotes, ...state.extra_quotes].map((quote) => `${quote.symbol}|${quote.sec_type ?? ''}`)),
  )
  const date = useMarketStore((state) => state.trading_date)
  const loadWatchlistsFor = useWatchlistStore((state) => state.loadFor)
  const watchlist = useWatchlistStore((state) => state.lists.find((list) => list.id === state.activeId)?.symbols)
  useEffect(() => loadWatchlistsFor(username), [loadWatchlistsFor, username])

  const [tab, setTab] = useState<BoardTab>('VN30')
  const [query, setQuery] = useState('')
  const [watching, setWatching] = useState<string | null>(null)
  const [columns, setColumns] = useState<SavedColumn[] | null>(() => loadColumnState(username))
  const actions = useBoardActions()

  const symbols = useMemo(() => {
    const info = rows.map((row) => {
      const [symbol, secType] = row.split('|')
      return { symbol, sec_type: (secType || undefined) as never }
    })
    return filterBoardSymbols(info, { tab, date, query, watchlist })
  }, [rows, tab, date, query, watchlist])

  const changeColumns = useCallback(
    (next: SavedColumn[]) => {
      setColumns(next)
      saveColumnState(username, next)
    },
    [username],
  )
  const toggleWatch = useCallback((symbol: string) => setWatching((current) => (current === symbol ? null : symbol)), [])

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <BoardTabs value={tab} onChange={setTab} />
        <BoardSearch value={query} onChange={setQuery} />
        <WatchAnnouncer symbol={actions.selectedSymbol} watching={watching} onToggle={() => toggleWatch(actions.selectedSymbol)} />
      </div>
      <PriceBoardGrid
        className="min-h-60 flex-1"
        symbols={symbols}
        label={`Bảng giá ${tab}`}
        selectedSymbol={actions.selectedSymbol}
        onSelect={actions.onSelect}
        columnState={columns}
        onColumnStateChange={changeColumns}
        onPickPrice={actions.onPickPrice}
        onOpenTicket={actions.onOpenTicket}
        onOpenBook={actions.onOpenBook}
        onToggleWatch={toggleWatch}
        tradeKeys={actions.tradeKeys}
      />
    </div>
  )
}
