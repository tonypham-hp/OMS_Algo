import { describe, expect, it } from 'vitest'
import { answerClarification } from './clarify'
import { parseOrderText } from './parser'
import { TEST_CTX } from './testing'
import type { ParseResult } from './types'

type Clarify = Extract<ParseResult, { kind: 'clarify' }>

function start(text: string): Clarify {
  const result = parseOrderText(text, TEST_CTX)
  if (result.kind !== 'clarify') throw new Error(`mong đợi câu hỏi làm rõ, nhận ${result.kind}`)
  return result
}

/** Trả lời lần lượt các câu hỏi và trả về kết quả cuối. */
function converse(first: string, replies: string[]): ParseResult {
  let current: ParseResult = start(first)
  for (const reply of replies) {
    if (current.kind !== 'clarify') throw new Error('hội thoại đã kết thúc sớm')
    current = answerClarification(current, reply, TEST_CTX)
  }
  return current
}

describe('luồng làm rõ', () => {
  it.each([
    ['thiếu KL, trả lời bằng số trần', 'mua FPT giá 118', ['1000'], { symbol: 'FPT', qty: 1000, price: 118_000 }],
    ['thiếu giá, trả lời bằng "giá ..."', 'mua 1000 FPT', ['giá 85.5'], { symbol: 'FPT', qty: 1000, price: 85_500 }],
    ['thiếu giá, trả lời bằng số trần', 'mua 1000 FPT', ['118'], { price: 118_000, priceType: 'LO' }],
    ['thiếu giá, trả lời ATO', 'mua 1000 FPT', ['ATO'], { priceType: 'ATO', price: null }],
    ['thiếu KL và giá, hai lượt trả lời', 'mua FPT', ['500', '118.000'], { qty: 500, price: 118_000 }],
    ['thiếu mã', 'mua 500 giá 118', ['hpg'], { symbol: 'HPG', qty: 500 }],
    ['mã lạ, sửa lại mã đúng', 'mua 1000 XYZ giá 50', ['FPT'], { symbol: 'FPT', qty: 1000, price: 50_000 }],
    ['câu có cả mua lẫn bán, chọn chiều', 'mua FPT bán 100 giá 118', ['bán'], { side: 'SELL' }],
    ['ATO kèm giá, chọn giữ ATO', 'mua 500 HPG ATO giá 26', ['ATO'], { priceType: 'ATO', price: null }],
    ['ATO kèm giá, chọn LO', 'mua 500 HPG ATO giá 26', ['lo'], { priceType: 'LO', price: 26_000 }],
    ['điều kiện chưa rõ hướng, trả lời "dưới"', 'mua 100 FPT nếu giá chạm 120', ['dưới'], { price: 120_000, condition: { operator: 'LT', value: 120_000 } }],
    ['bán hết mà thiếu giá', 'bán hết MWG', ['62'], { qty: 300, price: 62_000, qtyFromHolding: true }],
  ])('%s', (_name, first, replies, expected) => {
    const result = converse(first, replies)
    expect(result.kind).toBe('draft')
    if (result.kind === 'draft') expect(result.draft).toMatchObject(expected)
  })

  it('trả lời chưa đủ thì hỏi tiếp phần còn thiếu', () => {
    const result = converse('mua FPT', ['500'])
    expect(result.kind).toBe('clarify')
    if (result.kind === 'clarify') expect(result.questions.map((q) => q.field)).toEqual(['price'])
  })

  it('trả lời không liên quan: giữ nguyên câu hỏi và báo chưa hiểu, không đoán', () => {
    const first = start('mua 1000 FPT')
    const next = answerClarification(first, 'cho mình xem thời tiết', TEST_CTX)
    expect(next.kind).toBe('clarify')
    if (next.kind === 'clarify') {
      expect(next.notUnderstood).toBe(true)
      expect(next.questions.map((q) => q.field)).toEqual(['price'])
    }
  })

  it('hủy lệnh: trả lời "vừa đặt" thì ra bản nháp hủy', () => {
    const result = converse('hủy lệnh', ['lệnh vừa đặt'])
    expect(result.kind).toBe('cancel')
  })

  it('kết quả sau khi làm rõ vẫn chỉ là bản nháp chờ xác nhận', () => {
    const result = converse('mua FPT', ['500', '118'])
    expect(result.kind === 'draft' && [result.draft.status, result.draft.requiresConfirmation]).toEqual(['DRAFT', true])
  })

  it('nguồn câu của bản nháp ghi lại cả các lượt trả lời', () => {
    const result = converse('mua FPT', ['500', '118'])
    expect(result.kind === 'draft' && result.draft.sourceText).toBe('mua FPT → 500 → 118')
  })
})
