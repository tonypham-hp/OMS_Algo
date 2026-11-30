// Cài đặt cột của Bảng giá (Đợt 11A, mục 6): ẩn/hiện, thứ tự, độ rộng, ghim cột Mã. Lưu THEO TÀI KHOẢN dạng
// rút gọn của ColumnState (AG Grid): chỉ trường cần, chỉ cột đã biết. Hàm thuần + localStorage bọc try/catch.
import { BOARD_COLUMN_IDS, columnById } from './columns'

export interface SavedColumn {
  colId: string
  hide: boolean
  width?: number
  pinned: 'left' | null
}

export const boardColumnsKey = (username: string) => `oms-board-columns:${username}`

/** Mặc định: mọi cột theo thứ tự chuẩn, chỉ cột Mã ghim trái. */
export const defaultColumnState = (): SavedColumn[] =>
  BOARD_COLUMN_IDS.map((colId) => ({
    colId,
    hide: Boolean(columnById(colId)?.hiddenByDefault),
    width: columnById(colId)?.width,
    pinned: colId === 'symbol' ? 'left' : null,
  }))

/** Chuẩn hóa: bỏ cột lạ / trùng, thêm cột mới (bản lưu cũ) vào cuối, cột Mã không bao giờ ẩn. */
export function normalizeColumnState(raw: unknown): SavedColumn[] {
  const items = Array.isArray(raw) ? raw : []
  const seen = new Set<string>()
  const result: SavedColumn[] = []
  for (const item of items) {
    if (typeof item !== 'object' || item === null) continue
    const value = item as Record<string, unknown>
    const colId = typeof value.colId === 'string' ? value.colId : ''
    if (!columnById(colId) || seen.has(colId)) continue
    seen.add(colId)
    result.push({
      colId,
      hide: colId === 'symbol' ? false : value.hide === true,
      width: typeof value.width === 'number' && value.width >= 40 && value.width <= 400 ? Math.round(value.width) : columnById(colId)?.width,
      pinned: value.pinned === 'left' ? 'left' : null,
    })
  }
  for (const column of defaultColumnState()) if (!seen.has(column.colId)) result.push(column)
  return result
}

const storage = (): Storage | undefined => (typeof window === 'undefined' ? undefined : window.localStorage)

export function loadColumnState(username: string | null): SavedColumn[] | null {
  if (!username) return null
  try {
    const raw = storage()?.getItem(boardColumnsKey(username))
    return raw ? normalizeColumnState(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

/** null: xóa bản lưu (Về mặc định). */
export function saveColumnState(username: string | null, state: readonly SavedColumn[] | null): void {
  if (!username) return
  try {
    if (state === null) storage()?.removeItem(boardColumnsKey(username))
    else storage()?.setItem(boardColumnsKey(username), JSON.stringify(state))
  } catch {
    // Không lưu được (chế độ riêng tư, hết chỗ): vẫn áp trong phiên này.
  }
}

/** Đưa cột lên/xuống một bậc (hộp chọn cột, dùng được bằng bàn phím). Cột Mã đứng yên ở đầu. */
export function moveColumn(state: readonly SavedColumn[], colId: string, delta: -1 | 1): SavedColumn[] {
  const from = state.findIndex((column) => column.colId === colId)
  const to = from + delta
  if (from < 0 || colId === 'symbol' || to < 0 || to >= state.length || state[to].colId === 'symbol') return [...state]
  const next = [...state]
  ;[next[from], next[to]] = [next[to], next[from]]
  return next
}

export const setColumnHidden = (state: readonly SavedColumn[], colId: string, hide: boolean): SavedColumn[] =>
  state.map((column) => (column.colId === colId && colId !== 'symbol' ? { ...column, hide } : column))

export const setSymbolPinned = (state: readonly SavedColumn[], pinned: boolean): SavedColumn[] =>
  state.map((column) => (column.colId === 'symbol' ? { ...column, pinned: pinned ? 'left' : null } : column))
