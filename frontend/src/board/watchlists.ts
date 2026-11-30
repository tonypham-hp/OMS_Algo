// Danh mục theo dõi của tôi (Đợt 11A): tạo / đổi tên / xóa danh mục, thêm / bớt / đổi thứ tự mã; lưu THEO TÀI KHOẢN
// trong localStorage (bọc try/catch, dữ liệu hỏng thì về mặc định). Phần thuần test ở watchlists.test.ts.
import { create } from 'zustand'

export interface Watchlist {
  id: string
  name: string
  symbols: string[]
}

export interface WatchlistsState {
  lists: Watchlist[]
  activeId: string
}

export const watchlistsKey = (username: string) => `oms-watchlists:${username}`
const MAX_NAME = 40
const MAX_SYMBOLS = 200

export const defaultWatchlists = (): WatchlistsState => ({
  lists: [{ id: 'wl-1', name: 'Danh mục của tôi', symbols: ['FPT', 'VNM', 'HPG'] }],
  activeId: 'wl-1',
})

const cleanName = (name: string, fallback: string) => name.trim().slice(0, MAX_NAME) || fallback
const cleanSymbol = (symbol: string) => symbol.trim().toUpperCase()

/** Đọc dữ liệu đã lưu, bỏ phần sai kiểu; không còn danh mục nào thì về mặc định. */
export function parseWatchlists(raw: unknown): WatchlistsState {
  const value = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const lists = (Array.isArray(value.lists) ? value.lists : [])
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .filter((item) => typeof item.id === 'string' && typeof item.name === 'string' && Array.isArray(item.symbols))
    .map((item) => ({
      id: item.id as string,
      name: cleanName(item.name as string, 'Danh mục'),
      symbols: [
        ...new Set((item.symbols as unknown[]).filter((symbol): symbol is string => typeof symbol === 'string').map(cleanSymbol)),
      ].slice(0, MAX_SYMBOLS),
    }))
  if (lists.length === 0) return defaultWatchlists()
  const activeId = typeof value.activeId === 'string' && lists.some((list) => list.id === value.activeId) ? value.activeId : lists[0].id
  return { lists, activeId }
}

const nextId = (lists: readonly Watchlist[]) => {
  const taken = new Set(lists.map((list) => list.id))
  for (let index = 1; ; index += 1) if (!taken.has(`wl-${index}`)) return `wl-${index}`
}

const mapList = (state: WatchlistsState, id: string, change: (list: Watchlist) => Watchlist): WatchlistsState => ({
  ...state,
  lists: state.lists.map((list) => (list.id === id ? change(list) : list)),
})

export function createWatchlist(state: WatchlistsState, name: string): WatchlistsState {
  const id = nextId(state.lists)
  return { lists: [...state.lists, { id, name: cleanName(name, `Danh mục ${state.lists.length + 1}`), symbols: [] }], activeId: id }
}

export const renameWatchlist = (state: WatchlistsState, id: string, name: string) =>
  mapList(state, id, (list) => ({ ...list, name: cleanName(name, list.name) }))

/** Xóa danh mục; xóa danh mục cuối cùng thì còn một danh mục rỗng (tab luôn có danh mục để thêm mã). */
export function deleteWatchlist(state: WatchlistsState, id: string): WatchlistsState {
  const lists = state.lists.filter((list) => list.id !== id)
  if (lists.length === 0) return { lists: [{ id: 'wl-1', name: 'Danh mục của tôi', symbols: [] }], activeId: 'wl-1' }
  return { lists, activeId: state.activeId === id ? lists[0].id : state.activeId }
}

export function addSymbol(state: WatchlistsState, id: string, symbol: string): WatchlistsState {
  const code = cleanSymbol(symbol)
  if (!code) return state
  return mapList(state, id, (list) =>
    list.symbols.includes(code) || list.symbols.length >= MAX_SYMBOLS ? list : { ...list, symbols: [...list.symbols, code] },
  )
}

export const removeSymbol = (state: WatchlistsState, id: string, symbol: string) =>
  mapList(state, id, (list) => ({ ...list, symbols: list.symbols.filter((item) => item !== symbol) }))

/** Đưa mã ở vị trí `from` tới vị trí `to` (nút Lên/Xuống). Vị trí ngoài khoảng thì giữ nguyên. */
export function moveSymbol(state: WatchlistsState, id: string, from: number, to: number): WatchlistsState {
  return mapList(state, id, (list) => {
    if (from < 0 || from >= list.symbols.length || to < 0 || to >= list.symbols.length || from === to) return list
    const symbols = [...list.symbols]
    const [moved] = symbols.splice(from, 1)
    symbols.splice(to, 0, moved)
    return { ...list, symbols }
  })
}

/** Đặt lại thứ tự theo danh sách mới (sau khi kéo dòng trong bảng); mã lạ bị bỏ, mã thiếu giữ ở cuối. */
export function reorderSymbols(state: WatchlistsState, id: string, order: readonly string[]): WatchlistsState {
  return mapList(state, id, (list) => {
    const known = order.filter((symbol) => list.symbols.includes(symbol))
    return { ...list, symbols: [...new Set([...known, ...list.symbols])] }
  })
}

const storage = (): Storage | undefined => (typeof window === 'undefined' ? undefined : window.localStorage)

export function loadWatchlists(username: string | null): WatchlistsState {
  if (!username) return defaultWatchlists()
  try {
    const raw = storage()?.getItem(watchlistsKey(username))
    return raw ? parseWatchlists(JSON.parse(raw)) : defaultWatchlists()
  } catch {
    return defaultWatchlists()
  }
}

export function saveWatchlists(username: string | null, state: WatchlistsState): boolean {
  if (!username) return false
  try {
    storage()?.setItem(watchlistsKey(username), JSON.stringify(state))
    return true
  } catch {
    return false
  }
}

interface WatchlistStore extends WatchlistsState {
  owner: string | null
  loadFor: (username: string | null) => void
  /** Áp một phép biến đổi thuần rồi lưu cho tài khoản đang đăng nhập. */
  apply: (change: (state: WatchlistsState) => WatchlistsState) => void
  setActive: (id: string) => void
}

export const useWatchlistStore = create<WatchlistStore>()((set, get) => ({
  ...defaultWatchlists(),
  owner: null,
  loadFor: (username) => {
    if (username === get().owner) return
    set({ owner: username, ...loadWatchlists(username) })
  },
  apply: (change) => {
    const { lists, activeId, owner } = get()
    const next = change({ lists, activeId })
    saveWatchlists(owner, next)
    set(next)
  },
  setActive: (id) => get().apply((state) => (state.lists.some((list) => list.id === id) ? { ...state, activeId: id } : state)),
}))
