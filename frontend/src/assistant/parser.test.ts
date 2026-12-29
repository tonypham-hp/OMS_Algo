import { describe, expect, it } from 'vitest'
import { parseOrderText } from './parser'
import { TEST_CTX } from './testing'
import type { OrderDraft, ParseResult } from './types'

type DraftExpect = Partial<Pick<OrderDraft, 'side' | 'symbol' | 'qty' | 'priceType' | 'price' | 'qtyFromHolding'>> & {
  condition?: { operator: string; value: number } | null
}

/** Hình dạng rút gọn của kết quả, để so bảng cho gọn. */
function shape(result: ParseResult) {
  if (result.kind === 'draft') {
    const { side, symbol, qty, priceType, price, qtyFromHolding, condition } = result.draft
    return { kind: 'draft', side, symbol, qty, priceType, price, qtyFromHolding, condition: condition && { operator: condition.operator, value: condition.value } }
  }
  if (result.kind === 'clarify') return { kind: 'clarify', fields: result.questions.map((q) => q.field) }
  if (result.kind === 'cancel') return { kind: 'cancel', id: result.draft.target.id }
  return { kind: 'unknown' }
}

const draft = (expected: DraftExpect) => ({ kind: 'draft', qtyFromHolding: false, condition: null, ...expected })

describe('parseOrderText: bảng câu mẫu tiếng Việt', () => {
  const cases: Array<[string, string, object]> = [
    ['mua có giá (nghìn đồng)', 'mua 1000 FPT giá 85.5', draft({ side: 'BUY', symbol: 'FPT', qty: 1000, priceType: 'LO', price: 85_500 })],
    ['bán có giá', 'bán 500 HPG giá 26', draft({ side: 'SELL', symbol: 'HPG', qty: 500, priceType: 'LO', price: 26_000 })],
    ['giá viết đủ đồng, dấu chấm nhóm', 'mua 1.000 FPT giá 118.000', draft({ side: 'BUY', symbol: 'FPT', qty: 1000, priceType: 'LO', price: 118_000 })],
    ['không dấu, giá đuôi k', 'ban 1000 fpt gia 85k', draft({ side: 'SELL', symbol: 'FPT', qty: 1000, priceType: 'LO', price: 85_000 })],
    ['ATO', 'đặt lệnh mua 500 HPG ATO', draft({ side: 'BUY', symbol: 'HPG', qty: 500, priceType: 'ATO', price: null })],
    ['ATC viết thường', 'mua 300 vnm atc', draft({ side: 'BUY', symbol: 'VNM', qty: 300, priceType: 'ATC', price: null })],
    ['MP (giá thị trường)', 'bán 200 MWG giá thị trường', draft({ side: 'SELL', symbol: 'MWG', qty: 200, priceType: 'MP', price: null })],
    ['tên gọi quen thuộc', 'bán 100 hòa phát giá 26', draft({ side: 'SELL', symbol: 'HPG', qty: 100, priceType: 'LO', price: 26_000 })],
    ['bán hết theo vị thế', 'bán hết MWG giá 62', draft({ side: 'SELL', symbol: 'MWG', qty: 300, priceType: 'LO', price: 62_000, qtyFromHolding: true })],
    [
      'có điều kiện, hiệu lực trong ngày',
      'mua 2000 VNM nếu giá xuống dưới 80 trong phiên hôm nay',
      draft({ side: 'BUY', symbol: 'VNM', qty: 2000, priceType: 'LO', price: 80_000, condition: { operator: 'LT', value: 80_000 } }),
    ],
    [
      'điều kiện đứng trước, có giá đặt riêng',
      'nếu giá HPG lên trên 30 thì bán 1000 HPG giá 30.5',
      draft({ side: 'SELL', symbol: 'HPG', qty: 1000, priceType: 'LO', price: 30_500, condition: { operator: 'GT', value: 30_000 } }),
    ],
    ['thiếu khối lượng', 'mua FPT giá 118', { kind: 'clarify', fields: ['qty'] }],
    ['thiếu giá', 'mua 1000 FPT', { kind: 'clarify', fields: ['price'] }],
    ['thiếu khối lượng và giá', 'mua FPT', { kind: 'clarify', fields: ['qty', 'price'] }],
    ['bán hết nhưng thiếu giá', 'bán hết MWG', { kind: 'clarify', fields: ['price'] }],
    ['bán hết mà vị thế không chia hết lô', 'bán hết HPG giá 26', { kind: 'clarify', fields: ['qtyLot'] }],
    ['bán hết mà không có vị thế', 'bán hết VNM giá 80', { kind: 'clarify', fields: ['qty'] }],
    ['"hết" khi mua', 'mua hết FPT giá 100', { kind: 'clarify', fields: ['qty'] }],
    ['mã không có trong danh mục', 'mua 1000 XYZ giá 50', { kind: 'clarify', fields: ['symbol'] }],
    ['ATO kèm giá: mâu thuẫn', 'mua 500 HPG ATO giá 26', { kind: 'clarify', fields: ['priceConflict'] }],
    ['điều kiện chưa rõ hướng', 'mua 100 FPT nếu giá chạm 120', { kind: 'clarify', fields: ['conditionDirection'] }],
    ['điều kiện không đọc được', 'mua 100 FPT giá 118 nếu thích', { kind: 'clarify', fields: ['conditionValue'] }],
    ['số thừa', 'mua 1000 FPT 85.5', { kind: 'clarify', fields: ['price', 'extraNumber'] }],
    ['nhiều mã, nhiều chiều', 'mua 1000 FPT giá 118 và bán 500 HPG giá 26', { kind: 'clarify', fields: ['side', 'symbol', 'extraNumber'] }],
    ['hủy lệnh vừa đặt', 'hủy lệnh vừa đặt', { kind: 'cancel', id: 'PO-1' }],
    ['hủy mà không nói lệnh nào', 'hủy lệnh', { kind: 'clarify', fields: ['cancelTarget'] }],
    ['không liên quan', 'hôm nay trời đẹp quá', { kind: 'unknown' }],
    ['"bạn" không bị hiểu thành "bán"', 'bạn ơi giúp tôi với', { kind: 'unknown' }],
    ['chuỗi rỗng', '   ', { kind: 'unknown' }],
    ['có "mua" mà không có gì để đặt', 'tôi muốn đi mua rau', { kind: 'unknown' }],
  ]

  it.each(cases)('%s: "%s"', (_name, text, expected) => {
    expect(shape(parseOrderText(text, TEST_CTX))).toMatchObject(expected)
  })

  it('có tối thiểu 15 câu mẫu, đủ cả bốn dạng kết quả', () => {
    expect(cases.length).toBeGreaterThanOrEqual(15)
    const kinds = new Set(cases.map(([, text]) => parseOrderText(text, TEST_CTX).kind))
    expect(kinds).toEqual(new Set(['draft', 'clarify', 'cancel', 'unknown']))
  })

  it('hủy lệnh vừa đặt khi chưa có lệnh nào: báo rõ, không tự chọn lệnh khác', () => {
    const result = parseOrderText('hủy lệnh vừa đặt', { ...TEST_CTX, lastCancellable: null })
    expect(result.kind).toBe('unknown')
    if (result.kind === 'unknown') expect(result.message).toContain('Chưa có lệnh nào')
  })

  it('giá dưới 1.000 được ghi chú là đơn vị nghìn đồng để người dùng kiểm tra', () => {
    const result = parseOrderText('mua 1000 FPT giá 85.5', TEST_CTX)
    expect(result.kind === 'draft' && result.draft.assumptions.join(' ')).toContain('85.500')
  })

  it('lệnh điều kiện không nêu giá: giá đặt lấy bằng giá kích hoạt và được ghi chú', () => {
    const result = parseOrderText('mua 2000 VNM nếu giá xuống dưới 80', TEST_CTX)
    expect(result.kind === 'draft' && result.draft.assumptions.join(' ')).toContain('giá kích hoạt')
  })

  it('câu hỏi làm rõ viết bằng tiếng Việt, có dấu hỏi', () => {
    const result = parseOrderText('mua FPT', TEST_CTX)
    expect(result.kind).toBe('clarify')
    if (result.kind === 'clarify') for (const question of result.questions) expect(question.text).toMatch(/\?$/)
  })
})
