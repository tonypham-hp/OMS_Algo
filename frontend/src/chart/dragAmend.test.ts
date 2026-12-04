import { describe, expect, it } from 'vitest'
import { defaultRules } from '@/rules/registry'
import { makeOrder } from '@/test/fixtures'
import {
  bandBlockReason,
  bracketDrag,
  canAmendByDrag,
  isWithinBand,
  nudgePrice,
  roundDraftPrice,
  tickDistance,
} from './dragAmend'

const rules = defaultRules()
const band = { ref: 100_000, ceiling: 107_000, floor: 93_000 }

describe('quy đổi tọa độ → giá bám bước giá', () => {
  it('làm tròn về bước giá gần nhất (HOSE: ≥50k bước 100)', () => {
    expect(roundDraftPrice(100_040, 'STOCK', rules)).toBe(100_000)
    expect(roundDraftPrice(100_060, 'STOCK', rules)).toBe(100_100)
    expect(roundDraftPrice(100_050, 'STOCK', rules)).toBe(100_000) // hòa → mức dưới
  })

  it('mũi tên lên/xuống dịch đúng 1 bước giá, kể cả qua ngưỡng bước', () => {
    expect(nudgePrice(50_000, 1, 'STOCK', rules)).toBe(50_100)
    expect(nudgePrice(50_000, -1, 'STOCK', rules)).toBe(49_950)
  })

  it('đếm số bước giữa hai giá', () => {
    expect(tickDistance(100_000, 100_200, 'STOCK', rules)).toBe(2)
    expect(tickDistance(100_000, 99_900, 'STOCK', rules)).toBe(-1)
  })
})

describe('biên độ trần/sàn', () => {
  it('trong biên là hợp lệ, ngoài biên có lý do', () => {
    expect(isWithinBand(100_000, band)).toBe(true)
    expect(isWithinBand(108_000, band)).toBe(false)
    expect(bandBlockReason(108_000, band)).toMatch(/vượt trần/)
    expect(bandBlockReason(92_000, band)).toMatch(/dưới sàn/)
    expect(bandBlockReason(100_000, band)).toBeNull()
  })
})

describe('luật có cho kéo sửa', () => {
  it('lệnh ACTIVE còn phần chưa khớp, phiên liên tục: cho kéo', () => {
    const order = makeOrder('PO-1', { status: 'ACTIVE', limit_price: 100_000, total_qty: 1_000, executed_qty: 300 })
    expect(canAmendByDrag(order, 'CONTINUOUS', rules).allowed).toBe(true)
  })

  it('đã khớp hết thì chặn', () => {
    const order = makeOrder('PO-2', { status: 'COMPLETED', total_qty: 1_000, executed_qty: 1_000 })
    expect(canAmendByDrag(order, 'CONTINUOUS', rules).allowed).toBe(false)
  })

  it('phiên ATO khóa sửa thì chặn kèm lý do', () => {
    const order = makeOrder('PO-3', { status: 'ACTIVE', limit_price: 100_000, executed_qty: 0 })
    const result = canAmendByDrag(order, 'ATO', rules)
    expect(result.allowed).toBe(false)
    expect(result.reason).toBeTruthy()
  })
})

describe('kéo Bracket/OCO', () => {
  it('kéo chân gốc dời cả TP và SL theo cùng khoảng', () => {
    expect(bracketDrag({ entry: 100_000, tp: 110_000, sl: 95_000 }, 'entry', 100_500)).toEqual({
      entry: 100_500,
      tp: 110_500,
      sl: 95_500,
    })
  })

  it('kéo riêng TP chỉ đổi TP', () => {
    expect(bracketDrag({ entry: 100_000, tp: 110_000, sl: 95_000 }, 'tp', 112_000)).toEqual({
      entry: 100_000,
      tp: 112_000,
      sl: 95_000,
    })
  })
})
