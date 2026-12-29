import { describe, expect, it } from 'vitest'
import type { SymbolQuote } from '@/types'
import type { OrderValidationContext } from '@/pages/PlaceOrder/orderSchema'
import { toCreateOrderRequest } from '@/pages/PlaceOrder/orderSchema'
import { parseOrderText } from './parser'
import { TEST_CTX } from './testing'
import { checkDraft, conditionalStrategy, draftToFormValues } from './toOrder'
import type { OrderDraft } from './types'

// Tham chiếu 100.000: trần 107.000, sàn 93.000, bước giá 100.
const QUOTE: SymbolQuote = {
  symbol: 'FPT',
  ref_price: 100_000,
  ceiling_price: 107_000,
  floor_price: 93_000,
  last_price: 100_000,
  indicative_price: null,
  last_qty: 0,
  total_volume: 0,
  bid_price: 99_900,
  ask_price: 100_100,
  tick_direction: 0,
}
const CONTEXT: OrderValidationContext = { getQuote: (s) => (s === 'FPT' ? QUOTE : undefined), today: '2026-11-16' }

function draftOf(text: string): OrderDraft {
  const result = parseOrderText(text, { ...TEST_CTX, symbols: [...TEST_CTX.symbols] })
  if (result.kind !== 'draft') throw new Error(`không ra bản nháp: ${result.kind}`)
  return result.draft
}

describe('draftToFormValues: bản nháp → phiếu lệnh', () => {
  it('LO thường → LIMIT', () => {
    expect(draftToFormValues(draftOf('mua 1000 FPT giá 99.9'), 'ACC')).toMatchObject({
      strategy_type: 'LIMIT', side: 'BUY', total_qty: 1000, limit_price: 99_900, persistence_mode: 'DAY', account_no: 'ACC',
    })
  })
  it.each([
    ['mua nếu giá xuống dưới: Take Profit', 'mua 1000 FPT giá 97 nếu giá xuống dưới 98', 'TAKE_PROFIT'],
    ['mua nếu giá lên trên: Stop Limit', 'mua 1000 FPT giá 103 nếu giá lên trên 102', 'STOP_LIMIT'],
    ['bán nếu giá xuống dưới: Stop Limit', 'bán 1000 FPT giá 97 nếu giá xuống dưới 98', 'STOP_LIMIT'],
    ['bán nếu giá lên trên: Take Profit', 'bán 1000 FPT giá 103 nếu giá lên trên 102', 'TAKE_PROFIT'],
  ])('%s', (_n, text, strategy) => {
    const draft = draftOf(text)
    expect(conditionalStrategy(draft)).toBe(strategy)
    expect(draftToFormValues(draft, 'ACC')).toMatchObject({ strategy_type: strategy, trigger_price: draft.condition?.value })
  })
  it('ATO, ATC, MP không có dạng phiếu lệnh', () => {
    expect(draftToFormValues(draftOf('mua 500 HPG ATO'), 'ACC')).toBeNull()
  })
  it('khối lượng dưới 100 là lô lẻ', () => {
    expect(draftToFormValues(draftOf('mua 50 FPT giá 100'), 'ACC')).toMatchObject({ lot_type: 'ODD' })
  })
  it('đi qua toCreateOrderRequest như phiếu thường (không thêm trường lạ)', () => {
    const values = draftToFormValues(draftOf('mua 1000 FPT giá 100'), 'ACC')
    expect(values && toCreateOrderRequest(values, 'req-1')).toMatchObject({ strategy_type: 'LIMIT', limit_price: 100_000, total_qty: 1000 })
  })
})

describe('checkDraft: dùng đúng luật của form đặt lệnh', () => {
  it('lệnh hợp lệ: không lỗi, có dữ liệu để gửi', () => {
    const check = checkDraft(draftOf('mua 1000 FPT giá 100'), 'ACC', CONTEXT)
    expect(check).toMatchObject({ errors: [], blocker: null })
    expect(check.values).not.toBeNull()
  })
  it.each([
    ['sai bước giá', 'mua 1000 FPT giá 100.05', 'Giá phải theo bước 100đ'],
    ['sai lô', 'mua 1050 FPT giá 100', 'bội số của 100'],
    ['vượt trần', 'mua 1000 FPT giá 110', 'giá trần'],
    ['dưới sàn', 'mua 1000 FPT giá 90', 'giá sàn'],
  ])('báo lỗi tiếng Việt: %s', (_n, text, fragment) => {
    const check = checkDraft(draftOf(text), 'ACC', CONTEXT)
    expect(check.errors.join(' ')).toContain(fragment)
  })
  it('điều kiện đã đạt sẵn (mua khi giá lên trên mức thấp hơn giá hiện tại) bị luật Stop chặn', () => {
    const check = checkDraft(draftOf('mua 1000 FPT giá 101 nếu giá lên trên 99'), 'ACC', CONTEXT)
    expect(check.errors.join(' ')).toContain('giá kích hoạt phải cao hơn giá khớp')
  })
  it('ATO/ATC/MP: hiểu đúng nhưng nói rõ hệ thống chưa gửi được, không giả vờ gửi', () => {
    const check = checkDraft(draftOf('mua 500 FPT ATO'), 'ACC', { ...CONTEXT, getSession: () => 'ATO' })
    expect(check.values).toBeNull()
    expect(check.blocker).toContain('chưa nhận ATO')
  })
  it('ATO ngoài phiên ATO: báo thêm lỗi phiên', () => {
    const check = checkDraft(draftOf('mua 500 FPT ATO'), 'ACC', { ...CONTEXT, getSession: () => 'CONTINUOUS' })
    expect(check.errors.length).toBeGreaterThan(0)
  })
})
