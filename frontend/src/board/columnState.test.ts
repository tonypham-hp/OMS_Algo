import { describe, expect, it } from 'vitest'
import { defaultColumnState, moveColumn, normalizeColumnState, setColumnHidden, setSymbolPinned } from './columnState'

describe('cài đặt cột bảng giá', () => {
  it('mặc định: mọi cột hiện, chỉ cột Mã ghim trái', () => {
    const state = defaultColumnState()
    expect(state[0]).toEqual({ colId: 'symbol', hide: false, width: 136, pinned: 'left' })
    expect(state.filter((column) => column.pinned === 'left')).toHaveLength(1)
    expect(state.every((column) => !column.hide)).toBe(true)
  })

  it('chuẩn hóa bản lưu: bỏ cột lạ/trùng, thêm cột mới vào cuối, cột Mã không ẩn, độ rộng ngoài khoảng về mặc định', () => {
    const state = normalizeColumnState([
      { colId: 'last', hide: true, width: 2000, pinned: null },
      { colId: 'symbol', hide: true, width: 90, pinned: 'left' },
      { colId: 'last', hide: false },
      { colId: 'nope', hide: true },
      'rác',
    ])
    expect(state.slice(0, 2)).toEqual([
      { colId: 'last', hide: true, width: 130, pinned: null },
      { colId: 'symbol', hide: false, width: 90, pinned: 'left' },
    ])
    expect(state).toHaveLength(defaultColumnState().length)
    expect(normalizeColumnState('hỏng')).toEqual(defaultColumnState())
  })

  it('ẩn/hiện, ghim, đổi thứ tự (cột Mã đứng yên ở đầu)', () => {
    let state = setColumnHidden(defaultColumnState(), 'room', true)
    expect(state.find((column) => column.colId === 'room')?.hide).toBe(true)
    expect(setColumnHidden(state, 'symbol', true)[0].hide).toBe(false)
    state = setSymbolPinned(state, false)
    expect(state[0].pinned).toBeNull()
    const ids = (list: typeof state) => list.map((column) => column.colId)
    expect(ids(moveColumn(state, 'ceiling', -1)).slice(0, 3)).toEqual(['symbol', 'ceiling', 'ref'])
    expect(ids(moveColumn(state, 'ref', -1)).slice(0, 2)).toEqual(['symbol', 'ref'])
    expect(ids(moveColumn(state, 'symbol', 1))[0]).toBe('symbol')
  })
})
