// Bước 2: từ những gì đã hiểu, quyết định trả bản nháp, câu hỏi làm rõ hay "chưa hiểu".
// Không có nhánh nào gửi lệnh: kết quả tốt nhất cũng chỉ là bản nháp chờ xác nhận.
import { EXAMPLE_SENTENCES } from './lexicon'
import type { AssistantContext, ClarifyQuestion, Extraction, OrderDraft, ParseResult } from './types'

const fmt = (value: number) => value.toLocaleString('vi-VN')

export function unknownResult(message?: string): ParseResult {
  return {
    kind: 'unknown',
    message: message ?? 'Chưa hiểu câu này. Vui lòng thử theo mẫu:',
    examples: EXAMPLE_SENTENCES,
  }
}

const verb = (side: Extraction['side']) => (side === 'SELL' ? 'bán' : 'mua')

/** Các câu hỏi còn thiếu của một bản nháp đặt lệnh. Rỗng nghĩa là đủ thông tin. */
export function placeQuestions(ex: Extraction, ctx: AssistantContext): ClarifyQuestion[] {
  const questions: ClarifyQuestion[] = []
  const ask = (field: ClarifyQuestion['field'], text: string) => questions.push({ field, text })

  if (ex.side === null) ask('side', ex.sideConflict ? 'Câu có cả "mua" lẫn "bán". Bạn muốn mua hay bán?' : 'Bạn muốn mua hay bán?')

  if (ex.symbolCandidates.length > 1) ask('symbol', `Câu nhắc tới nhiều mã (${ex.symbolCandidates.join(', ')}). Bạn muốn giao dịch mã nào?`)
  else if (ex.symbol === null && ex.unknownSymbol !== null) ask('symbol', `Mã ${ex.unknownSymbol} không có trong danh mục. Bạn muốn giao dịch mã nào?`)
  else if (ex.symbol === null) ask('symbol', 'Bạn muốn giao dịch mã chứng khoán nào?')

  if (ex.qtyAll) {
    if (ex.side !== 'SELL') ask('qty', 'Chỉ có thể "hết" khi bán. Bạn muốn mua bao nhiêu cổ phiếu?')
    else if (ex.symbol !== null) {
      const held = ctx.holdings?.[ex.symbol]
      if (held === undefined) ask('qty', `Mình chưa biết bạn đang giữ bao nhiêu ${ex.symbol}. Bạn muốn bán bao nhiêu cổ phiếu?`)
      else if (held <= 0) ask('qty', `Bạn không có ${ex.symbol} để bán. Bạn muốn bán mã khác hay nhập khối lượng khác?`)
      else if (held >= 100 && held % 100 !== 0) {
        ask('qtyLot', `Bạn đang giữ ${fmt(held)} ${ex.symbol}, không chia hết lô 100. Bạn muốn bán bao nhiêu (ví dụ ${fmt(Math.floor(held / 100) * 100)})?`)
      }
    }
  } else if (ex.qty === null) {
    ask('qty', `Bạn muốn ${verb(ex.side)} bao nhiêu cổ phiếu?`)
  } else if (!Number.isInteger(ex.qty) || ex.qty <= 0) {
    ask('qty', `Khối lượng ${fmt(ex.qty)} chưa hợp lệ. Bạn muốn ${verb(ex.side)} bao nhiêu cổ phiếu (số nguyên)?`)
  }

  const conditional = ex.condition !== null || ex.conditionValueOnly !== null
  if (ex.priceType === null && ex.price === null && !conditional) {
    ask('price', `Bạn muốn ${verb(ex.side)} ở giá nào (nhập giá, hoặc chọn ATO, ATC, MP)?`)
  }
  if (ex.conflictingPrice !== null && ex.priceType !== null) {
    ask('priceConflict', `${ex.priceType} là lệnh không kèm giá, nhưng câu có giá ${fmt(ex.conflictingPrice)}. Bạn muốn đặt ${ex.priceType} hay lệnh LO giá ${fmt(ex.conflictingPrice)}?`)
  }

  if (ex.conditionUnreadable) ask('conditionValue', 'Mình chưa đọc được điều kiện giá. Ví dụ: "nếu giá xuống dưới 80" hoặc "nếu giá lên trên 90".')
  else if (ex.conditionValueOnly !== null) ask('conditionDirection', `Điều kiện giá ${fmt(ex.conditionValueOnly)}: khi giá xuống dưới hay lên trên mức đó?`)
  else if (conditional && ex.conditionSymbol !== null && ex.symbol !== null && ex.conditionSymbol !== ex.symbol) {
    ask('conditionSymbol', `Điều kiện đang theo giá ${ex.conditionSymbol}, khác mã đặt lệnh ${ex.symbol}. Hiện chỉ hỗ trợ điều kiện theo giá chính mã đó.`)
  }

  if (ex.extraNumbers.length > 0) {
    ask('extraNumber', `Còn số ${ex.extraNumbers.map(fmt).join(', ')} mình chưa dùng. Nếu là giá, hãy viết "giá ${ex.extraNumbers[0]}"; nếu không, hãy viết lại câu cho rõ.`)
  }
  return questions
}

export function resolve(ex: Extraction, sourceText: string, ctx: AssistantContext): ParseResult {
  if (ex.intent === null) return unknownResult()

  if (ex.intent === 'CANCEL') {
    if (!ex.cancelLast) {
      return { kind: 'clarify', partial: ex, sourceText, questions: [{ field: 'cancelTarget', text: 'Bạn muốn hủy lệnh nào? Hiện hỗ trợ câu "hủy lệnh vừa đặt".' }] }
    }
    if (!ctx.lastCancellable) return unknownResult('Chưa có lệnh nào đang chờ để hủy. Hãy đặt lệnh trước, hoặc hủy trong Sổ lệnh.')
    return { kind: 'cancel', draft: { intent: 'CANCEL', status: 'DRAFT', requiresConfirmation: true, target: ctx.lastCancellable, sourceText } }
  }

  const questions = placeQuestions(ex, ctx)
  if (questions.length > 0) return { kind: 'clarify', partial: ex, questions, sourceText }

  const side = ex.side as 'BUY' | 'SELL'
  const symbol = ex.symbol as string
  const assumptions = [...ex.notes]
  let qty = ex.qty as number
  let qtyFromHolding = false
  if (ex.qtyAll) {
    qty = ctx.holdings?.[symbol] as number
    qtyFromHolding = true
    assumptions.push(`"Hết" nghĩa là toàn bộ ${fmt(qty)} ${symbol} đang giữ`)
  }
  let price = ex.price
  if (ex.condition !== null && price === null && (ex.priceType ?? 'LO') === 'LO') {
    price = ex.condition.value
    assumptions.push(`Câu không nêu giá đặt: lấy bằng giá kích hoạt ${fmt(price)}đ`)
  }
  const draft: OrderDraft = {
    intent: 'PLACE',
    status: 'DRAFT',
    requiresConfirmation: true,
    side,
    symbol,
    qty,
    qtyFromHolding,
    priceType: ex.priceType ?? 'LO',
    price,
    condition: ex.condition ? { id: 'assistant-condition', kind: 'PRICE', symbol, operator: ex.condition.operator, value: ex.condition.value } : null,
    persistence: 'DAY',
    assumptions,
    sourceText,
  }
  return { kind: 'draft', draft }
}
