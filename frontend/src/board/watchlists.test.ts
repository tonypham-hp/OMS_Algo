import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  addSymbol,
  createWatchlist,
  defaultWatchlists,
  deleteWatchlist,
  loadWatchlists,
  moveSymbol,
  parseWatchlists,
  removeSymbol,
  renameWatchlist,
  reorderSymbols,
  saveWatchlists,
  watchlistsKey,
} from './watchlists'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
    removeItem: (key: string) => {
      data.delete(key)
    },
    data,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('danh mục theo dõi: tạo / sửa / xóa / đổi thứ tự', () => {
  it('tạo danh mục mới thành danh mục đang xem; tên rỗng lấy tên mặc định', () => {
    const state = createWatchlist(defaultWatchlists(), '  ')
    expect(state.lists.map((list) => list.name)).toEqual(['Danh mục của tôi', 'Danh mục 2'])
    expect(state.activeId).toBe('wl-2')
    expect(renameWatchlist(state, 'wl-2', 'Ngân hàng').lists[1].name).toBe('Ngân hàng')
  })

  it('thêm mã (chữ hoa, không trùng), bớt mã', () => {
    let state = addSymbol(defaultWatchlists(), 'wl-1', ' acb ')
    state = addSymbol(state, 'wl-1', 'FPT')
    expect(state.lists[0].symbols).toEqual(['FPT', 'VNM', 'HPG', 'ACB'])
    expect(removeSymbol(state, 'wl-1', 'VNM').lists[0].symbols).toEqual(['FPT', 'HPG', 'ACB'])
  })

  it('đổi thứ tự bằng Lên/Xuống và bằng kéo dòng', () => {
    const state = defaultWatchlists()
    expect(moveSymbol(state, 'wl-1', 2, 0).lists[0].symbols).toEqual(['HPG', 'FPT', 'VNM'])
    expect(moveSymbol(state, 'wl-1', 0, 5).lists[0].symbols).toEqual(['FPT', 'VNM', 'HPG'])
    expect(reorderSymbols(state, 'wl-1', ['VNM', 'HPG', 'XYZ']).lists[0].symbols).toEqual(['VNM', 'HPG', 'FPT'])
  })

  it('xóa danh mục đang xem: chuyển sang danh mục còn lại; xóa hết vẫn còn một danh mục rỗng', () => {
    const two = createWatchlist(defaultWatchlists(), 'B')
    expect(deleteWatchlist(two, 'wl-2')).toMatchObject({ activeId: 'wl-1' })
    expect(deleteWatchlist(defaultWatchlists(), 'wl-1').lists).toEqual([{ id: 'wl-1', name: 'Danh mục của tôi', symbols: [] }])
  })
})

describe('lưu / khôi phục theo tài khoản', () => {
  it('lưu rồi đọc lại đúng của từng tài khoản', () => {
    const storage = memoryStorage()
    vi.stubGlobal('window', { localStorage: storage })
    const mine = addSymbol(createWatchlist(defaultWatchlists(), 'VN30 rút gọn'), 'wl-2', 'ACB')
    expect(saveWatchlists('dealer01', mine)).toBe(true)
    expect(storage.data.has(watchlistsKey('dealer01'))).toBe(true)
    expect(loadWatchlists('dealer01')).toEqual(mine)
    expect(loadWatchlists('khachhang')).toEqual(defaultWatchlists())
  })

  it('JSON hỏng hoặc localStorage bị chặn: về mặc định, không ném lỗi', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => '{oops',
        setItem: () => {
          throw new Error('quota')
        },
      },
    })
    expect(loadWatchlists('dealer01')).toEqual(defaultWatchlists())
    expect(saveWatchlists('dealer01', defaultWatchlists())).toBe(false)
  })

  it('dữ liệu sai kiểu: bỏ phần sai, activeId lạ thì về danh mục đầu', () => {
    expect(parseWatchlists({ lists: [{ id: 'a', name: 'A', symbols: ['acb', 1, 'ACB'] }, { id: 2 }], activeId: 'zzz' })).toEqual({
      lists: [{ id: 'a', name: 'A', symbols: ['ACB'] }],
      activeId: 'a',
    })
    expect(parseWatchlists(null)).toEqual(defaultWatchlists())
  })
})
