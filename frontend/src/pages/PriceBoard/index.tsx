import { useCallback, useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { filterBoardSymbols, type BoardTab } from '@/board/boardFilter'
import { BoardSearch, BoardTabs, BoardUnitMenu, SectorFilter } from '@/board/BoardToolbar'
import { ColumnSettingsDialog } from '@/board/ColumnSettingsDialog'
import { defaultColumnState, loadColumnState, saveColumnState, type SavedColumn } from '@/board/columnState'
import { unitLabel } from '@/board/format'
import { PriceBoardGrid } from '@/board/PriceBoardGrid'
import { WatchlistDialog } from '@/board/WatchlistDialog'
import { reorderSymbols, useWatchlistStore } from '@/board/watchlists'
import type { Sector } from '@/rules/sectors'
import { useAppearanceStore } from '@/store/appearance.store'
import { useAuthStore } from '@/store/auth.store'
import { useMarketStore } from '@/store/market.store'
import { useUiStore } from '@/store/ui.store'

/**
 * Màn Bảng giá (Đợt 11A): bảng giá chứng khoán VN đầy đủ cột (giá tham chiếu, 3 mức mua/bán, khớp lệnh, NN, room),
 * dựng trên AG Grid Community. Tab theo sàn (theo ngày mô phỏng), VN30, ETF, Chứng quyền, danh mục của tôi;
 * tìm mã không dấu, lọc ngành, chọn cột. Mã đang chọn dùng chung với màn Đặt lệnh (ui.store).
 */
export default function PriceBoardPage() {
  const username = useAuthStore((state) => state.user?.username ?? null)
  const rows = useMarketStore(
    useShallow((state) => [...state.quotes, ...state.extra_quotes].map((quote) => `${quote.symbol}|${quote.sec_type ?? ''}`)),
  )
  const date = useMarketStore((state) => state.trading_date)
  const selected = useUiStore((state) => state.selectedSymbol)
  const setSymbol = useUiStore((state) => state.setSelectedSymbol)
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

  return (
    <div className="flex flex-col gap-3" data-testid="price-board-page">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Bảng giá</h1>
          <p className="text-muted-foreground text-xs" data-testid="board-unit-label">
            {unitLabel(unit, scale)} · Màu so với tham chiếu, kèm ký hiệu ▲ ▼ T S
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BoardUnitMenu />
          <ColumnSettingsDialog state={columns ?? defaultColumnState()} onChange={changeColumns} onReset={() => changeColumns(null)} />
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
      <PriceBoardGrid
        className="h-[calc(100vh-13.5rem)] min-h-80"
        symbols={symbols}
        label={`Bảng giá ${tab === 'WATCHLIST' ? (activeList?.name ?? '') : tab}`}
        selectedSymbol={selected}
        onSelect={setSymbol}
        columnState={columns}
        onColumnStateChange={changeColumns}
        onReorder={tab === 'WATCHLIST' && !filtering ? reorder : undefined}
      />
      <p className="text-muted-foreground text-xs">
        {symbols.length} mã · Dữ liệu mô phỏng. Phiên ATO/ATC: cột Khớp là giá dự kiến (nhãn "Dự kiến"), KL 1 mua/bán là dư sau khớp dự kiến.
      </p>
    </div>
  )
}
