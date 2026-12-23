import { describe, expect, it } from 'vitest'
import { ruleMessage } from '@/explain/reasons'
import type { SessionCode, Side } from '@/types'
import { priorityPrice, validateProOrder } from './pro'
import { priceLimits, roundToTick } from './price'
import { rulesFor } from './registry'
import type { LotKind, RuleCode, RulePack, SymbolInfo } from './types'

const DATE = '2026-11-16'
const sto = rulesFor('STO', DATE)!
const stx = rulesFor('STX', DATE)!

function symbolOf(rules: RulePack): SymbolInfo {
  const ref = roundToTick(25_050, 'down', 'STOCK', rules)
  const limits = priceLimits(ref, 'STOCK', rules)
  return { symbol: 'TEST', secType: 'STOCK', ref, ceiling: limits.ceiling, floor: limits.floor, halted: false }
}
const symbol = symbolOf(sto)

const codes = (side: Side, price: number | null, lot: LotKind, session: SessionCode, rules: RulePack = sto) =>
  validateProOrder({ side, price, lot }, rules, session, symbolOf(rules)).map((item) => item.code)

describe('priorityPrice', () => {
  it('mua tại giá trần, bán tại giá sàn', () => {
    expect(priorityPrice('BUY', symbol)).toBe(symbol.ceiling)
    expect(priorityPrice('SELL', symbol)).toBe(symbol.floor)
  })
})

describe('validateProOrder: phiên', () => {
  const cases: Array<[SessionCode, RuleCode[]]> = [
    ['ATO', []],
    ['ATC', []],
    ['CONTINUOUS', ['PRO_SESSION_NOT_ALLOWED']],
    ['LUNCH', ['PRO_SESSION_NOT_ALLOWED']],
    ['PRE_OPEN', ['PRO_SESSION_NOT_ALLOWED']],
    ['PUT_THROUGH', ['PRO_SESSION_NOT_ALLOWED']],
    ['CLOSED', ['PRO_SESSION_NOT_ALLOWED']],
  ]
  it.each(cases)('mua giá trần lô chẵn trong %s → %j', (session, expected) => {
    expect(codes('BUY', symbol.ceiling, 'ROUND', session)).toEqual(expected)
  })

  it('bảng không khai proOrder (STX) từ chối mọi phiên, câu lỗi nói bảng không nhận PRO', () => {
    expect(codes('BUY', symbolOf(stx).ceiling, 'ROUND', 'ATO', stx)).toEqual(['PRO_SESSION_NOT_ALLOWED'])
    const [violation] = validateProOrder({ side: 'BUY', price: symbolOf(stx).ceiling, lot: 'ROUND' }, stx, 'ATO', symbolOf(stx))
    expect(ruleMessage(violation)).toBe('Bảng HNX không nhận lệnh PRO.')
  })

  it('câu lỗi sai phiên nêu phiên được phép và phiên hiện tại', () => {
    const [violation] = validateProOrder({ side: 'BUY', price: symbol.ceiling, lot: 'ROUND' }, sto, 'CONTINUOUS', symbol)
    expect(ruleMessage(violation)).toMatch(/ATO, ATC.*khớp lệnh liên tục/)
  })
})

describe('validateProOrder: lô và giá ưu tiên', () => {
  const cases: Array<[string, Side, 'ceiling' | 'floor' | number, LotKind, RuleCode[]]> = [
    ['mua đúng giá trần', 'BUY', 'ceiling', 'ROUND', []],
    ['bán đúng giá sàn', 'SELL', 'floor', 'ROUND', []],
    ['mua dưới giá trần', 'BUY', 24_950, 'ROUND', ['PRO_PRICE_NOT_PRIORITY']],
    ['mua tại giá sàn (sai chiều)', 'BUY', 'floor', 'ROUND', ['PRO_PRICE_NOT_PRIORITY']],
    ['bán tại giá trần (sai chiều)', 'SELL', 'ceiling', 'ROUND', ['PRO_PRICE_NOT_PRIORITY']],
    ['bán trên giá sàn', 'SELL', 25_000, 'ROUND', ['PRO_PRICE_NOT_PRIORITY']],
    ['lô lẻ tại giá đúng', 'BUY', 'ceiling', 'ODD', ['PRO_ROUND_LOT_ONLY']],
    ['lô lẻ và giá sai cùng lúc', 'SELL', 25_000, 'ODD', ['PRO_ROUND_LOT_ONLY', 'PRO_PRICE_NOT_PRIORITY']],
  ]
  it.each(cases)('%s trong ATO', (_name, side, price, lot, expected) => {
    const value = price === 'ceiling' ? symbol.ceiling : price === 'floor' ? symbol.floor : price
    expect(codes(side, value, lot, 'ATO')).toEqual(expected)
  })

  it('chưa có giá thì không báo lỗi giá (ô giá báo thiếu riêng)', () => {
    expect(codes('BUY', null, 'ROUND', 'ATO')).toEqual([])
  })

  it('sai cả phiên lẫn giá: báo đủ cả hai, phiên trước', () => {
    expect(codes('BUY', 24_950, 'ROUND', 'CONTINUOUS')).toEqual(['PRO_SESSION_NOT_ALLOWED', 'PRO_PRICE_NOT_PRIORITY'])
  })

  it('câu lỗi giá nêu giá trần và giá đang nhập', () => {
    const [violation] = validateProOrder({ side: 'BUY', price: 24_950, lot: 'ROUND' }, sto, 'ATO', symbol)
    expect(ruleMessage(violation)).toBe(`Lệnh PRO mua phải đặt tại giá trần ${symbol.ceiling.toLocaleString('vi-VN')} (đang nhập 24.950).`)
  })
})

describe('validateProOrder: cờ PRO_ORDER', () => {
  it('cờ tắt thì từ chối bằng ORDER_TYPE_DISABLED, không xét tiếp', () => {
    const off: RulePack = {
      ...sto,
      flags: { ...sto.flags, PRO_ORDER: { ...sto.flags.PRO_ORDER!, enabled: false } },
    }
    expect(codes('BUY', symbol.ceiling, 'ROUND', 'ATO', off)).toEqual(['ORDER_TYPE_DISABLED'])
  })
})
