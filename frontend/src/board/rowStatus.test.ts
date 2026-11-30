import { describe, expect, it } from 'vitest'
import type { SymbolQuote } from '@/types'
import { boardRowStatus } from './rowStatus'

const base: SymbolQuote = {
  symbol: 'XRS',
  ref_price: 14_250,
  ceiling_price: 15_200,
  floor_price: 13_300,
  last_price: 14_250,
  indicative_price: null,
  last_qty: 0,
  total_volume: 0,
  bid_price: 14_200,
  ask_price: 14_300,
  tick_direction: 0,
}

describe('trạng thái dòng bảng giá', () => {
  it('mã hạn chế: nhãn và đếm ngược tới lượt khớp kế tiếp', () => {
    const quote = { ...base, trading_status: 'RESTRICTED' as const, phase: { session: 'PERIODIC' as const, call_end: 36_000, call_id: 'C1' } }
    expect(boardRowStatus(quote, 36_000 - 432)).toMatchObject({ tag: 'Hạn chế 07:12', inactive: false, tone: 'warning' })
    expect(boardRowStatus({ ...quote, phase: { ...quote.phase, session: 'PERIODIC_LOCK' } }, 35_900).title).toContain('khóa sửa/hủy')
  })

  it('tạm ngừng, ngừng giao dịch do chuyển sàn: dòng không giao dịch', () => {
    expect(boardRowStatus({ ...base, halt: { status: 'HALTED', since: 1, reopen_end: null } }, 2)).toMatchObject({ tag: 'Tạm ngừng', inactive: true })
    expect(boardRowStatus({ ...base, board: null }, 2)).toMatchObject({ tag: 'Ngừng GD', inactive: true })
  })

  it('mở lại sau tạm ngừng: đếm ngược phiên khớp định kỳ', () => {
    expect(boardRowStatus({ ...base, halt: { status: 'REOPEN', since: 1, reopen_end: 900 } }, 300).tag).toBe('Mở lại 10:00')
  })

  it('mã bình thường: không nhãn', () => {
    expect(boardRowStatus(base, 0)).toEqual({ tag: null, title: '', inactive: false, tone: null })
  })
})
