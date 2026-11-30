// Tab và bộ lọc của Bảng giá (Đợt 11A, mục 5). Hàm thuần, test ở boardFilter.test.ts.
// Sàn của mã tính THEO NGÀY MÔ PHỎNG (luật Đợt 8): cổ phiếu niêm yết HNX ngừng 24–25/12/2026 và sang HOSE từ 28/12/2026.
import { isVn30 } from '@/rules/indexes'
import { sectorOf, type Sector } from '@/rules/sectors'
import { getListing, symbolBoardStatus } from '@/rules/symbols'
import type { Listing, SecType } from '@/rules/types'
import { normalizeVi } from '@/utils/text'

export type ExchangeTab = 'HOSE' | 'HNX' | 'UPCOM'
export type BoardTab = ExchangeTab | 'VN30' | 'ETF' | 'CW' | 'WATCHLIST'

export const BOARD_TABS: ReadonlyArray<{ id: BoardTab; label: string }> = [
  { id: 'HOSE', label: 'HOSE' },
  { id: 'HNX', label: 'HNX' },
  { id: 'UPCOM', label: 'UPCoM' },
  { id: 'VN30', label: 'VN30' },
  { id: 'ETF', label: 'ETF' },
  { id: 'CW', label: 'Chứng quyền' },
  { id: 'WATCHLIST', label: 'Danh mục của tôi' },
]

export const isBoardTab = (value: unknown): value is BoardTab => BOARD_TABS.some((tab) => tab.id === value)

const BOARD_TO_EXCHANGE = { STO: 'HOSE', STX: 'HNX', UPX: 'UPCOM' } as const
const LISTING_TO_EXCHANGE: Record<Listing, ExchangeTab> = { HOSE: 'HOSE', HNX: 'HNX', UPCOM: 'UPCOM' }

/**
 * Sàn hiển thị của mã vào ngày `date`. Ngày ngừng giao dịch vì chuyển sàn (board null): vẫn ở sàn cũ, kèm trạng thái
 * "Ngừng GD" trên dòng. Mã không có trong danh mục (mã giả của benchmark): HOSE.
 */
export function exchangeOf(symbol: string, date: string): ExchangeTab {
  const status = symbolBoardStatus(symbol, date)
  if (status.board) return BOARD_TO_EXCHANGE[status.board]
  return LISTING_TO_EXCHANGE[getListing(symbol)?.listing ?? 'HOSE']
}

export interface BoardRowInfo {
  symbol: string
  sec_type?: SecType
}

export interface BoardFilter {
  tab: BoardTab
  /** Ngày giao dịch mô phỏng (YYYY-MM-DD). */
  date: string
  /** Tìm theo mã hoặc tên, không dấu. */
  query?: string
  /** Ngành được chọn; rỗng: mọi ngành. */
  sectors?: readonly Sector[]
  /** Mã của danh mục đang xem (tab "Danh mục của tôi"), theo thứ tự người dùng xếp. */
  watchlist?: readonly string[]
}

/** Tìm không dấu theo mã hoặc tên: "vinamilk", "VNM", "hoa phat". */
export function matchesQuery(symbol: string, query: string): boolean {
  const needle = normalizeVi(query)
  if (!needle) return true
  return normalizeVi(symbol).includes(needle) || normalizeVi(getListing(symbol)?.name ?? '').includes(needle)
}

/** Danh sách mã theo tab và bộ lọc. Tab sàn gồm cổ phiếu và ETF; chứng quyền ở tab riêng. */
export function filterBoardSymbols(rows: readonly BoardRowInfo[], filter: BoardFilter): string[] {
  const secOf = (row: BoardRowInfo) => row.sec_type ?? getListing(row.symbol)?.secType ?? 'STOCK'
  let picked: string[]
  if (filter.tab === 'WATCHLIST') {
    const available = new Set(rows.map((row) => row.symbol))
    picked = (filter.watchlist ?? []).filter((symbol) => available.has(symbol))
  } else {
    picked = rows
      .filter((row) => {
        const secType = secOf(row)
        switch (filter.tab) {
          case 'VN30':
            return isVn30(row.symbol)
          case 'ETF':
            return secType === 'ETF'
          case 'CW':
            return secType === 'CW'
          default:
            return secType !== 'CW' && exchangeOf(row.symbol, filter.date) === filter.tab
        }
      })
      .map((row) => row.symbol)
  }
  const query = filter.query?.trim() ?? ''
  const sectors = filter.sectors ?? []
  return picked.filter(
    (symbol) => (query === '' || matchesQuery(symbol, query)) && (sectors.length === 0 || sectors.includes(sectorOf(symbol))),
  )
}
