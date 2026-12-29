// Luồng làm rõ: người dùng trả lời từng câu hỏi bằng câu ngắn ("1000", "giá 85.5", "ATO", "mua"),
// trợ lý ghép vào phần đã hiểu rồi phân tích lại. Vẫn là hàm thuần và vẫn chỉ dừng ở bản nháp.
import { extract } from './extract'
import { COMPARATORS, LAST_ORDER_PHRASES } from './lexicon'
import { placeQuestions, resolve } from './resolve'
import { hasPhrase, isNumberToken, normalize, parseViNumber, toDong } from './text'
import type { AssistantContext, Extraction, OrderQuestionField, ParseResult } from './types'

/** Ghép câu trả lời vào phần đã hiểu. Trả về phần mới và cho biết câu trả lời có thay đổi gì không. */
export function mergeAnswer(partial: Extraction, reply: string, ctx: AssistantContext): { merged: Extraction; changed: boolean } {
  const pending = new Set<OrderQuestionField>(partial.intent === 'CANCEL' ? ['cancelTarget'] : placeQuestions(partial, ctx).map((question) => question.field))
  const merged: Extraction = { ...partial, notes: [...partial.notes], extraNumbers: [...partial.extraNumbers] }
  const normalized = normalize(reply)
  const tokens = normalized.split(' ').filter(Boolean)
  const bareNumber = tokens.length > 0 && tokens.every((token) => isNumberToken(token) || ['cp', 'co', 'phieu', 'c'].includes(token))
  let changed = false
  const set = <K extends keyof Extraction>(key: K, value: Extraction[K]) => {
    merged[key] = value
    changed = true
  }

  if (partial.intent === 'CANCEL') {
    if (LAST_ORDER_PHRASES.some((phrase) => hasPhrase(normalized, phrase))) set('cancelLast', true)
    return { merged, changed }
  }

  // Câu trả lời chỉ là một con số: gán theo câu hỏi đang chờ (KL trước, rồi giá).
  if (bareNumber) {
    const raw = parseViNumber(tokens.find(isNumberToken) as string)
    if (raw !== null) {
      if (pending.has('qty') || pending.has('qtyLot')) {
        set('qty', raw)
        set('qtyAll', false)
        merged.extraNumbers = []
      } else if (pending.has('price')) {
        const { dong, scaled } = toDong(raw)
        set('price', dong)
        set('priceType', 'LO')
        if (scaled) merged.notes.push(`Giá ${raw.toLocaleString('vi-VN')} hiểu là ${dong.toLocaleString('vi-VN')}đ (gõ dưới 1.000 là đơn vị nghìn đồng)`)
        merged.extraNumbers = []
      }
    }
    return { merged, changed }
  }

  // Điều kiện: chỉ trả lời hướng ("dưới", "lên trên") thì dùng mức giá đã nêu trước đó.
  if (pending.has('conditionDirection') && partial.conditionValueOnly !== null) {
    const comparator = COMPARATORS.find(([phrase]) => hasPhrase(normalized, phrase))
    if (comparator) {
      set('condition', { operator: comparator[1], value: partial.conditionValueOnly })
      set('conditionValueOnly', null)
    }
  }
  if (pending.has('conditionValue')) {
    const fragment = extract(`nếu giá ${reply}`, ctx)
    if (fragment.condition) {
      set('condition', fragment.condition)
      set('conditionUnreadable', false)
      merged.notes.push(...fragment.notes)
    }
  }

  const fragment = extract(reply, ctx)
  if (fragment.side !== null) {
    set('side', fragment.side)
    set('sideConflict', false)
  }
  if (fragment.symbolCandidates.length === 1) {
    set('symbol', fragment.symbolCandidates[0])
    set('symbolCandidates', [fragment.symbolCandidates[0]])
    set('unknownSymbol', null)
  }
  if (fragment.qty !== null) {
    set('qty', fragment.qty)
    set('qtyAll', false)
  } else if (fragment.qtyAll) set('qtyAll', true)
  if (fragment.priceType !== null && fragment.priceType !== 'LO') {
    set('priceType', fragment.priceType)
    set('price', null)
    set('conflictingPrice', null)
  }
  if (fragment.price !== null && fragment.priceType === 'LO') {
    set('priceType', 'LO')
    set('price', fragment.price)
    set('conflictingPrice', null)
    merged.notes.push(...fragment.notes)
  } else if (pending.has('priceConflict') && partial.conflictingPrice !== null && (fragment.priceType === 'LO' || tokens.includes('lo'))) {
    set('priceType', 'LO')
    set('price', partial.conflictingPrice)
    set('conflictingPrice', null)
  }
  if (pending.has('extraNumber') && changed) merged.extraNumbers = []
  merged.notes = [...new Set(merged.notes)]
  return { merged, changed }
}

/** Xử lý câu trả lời cho các câu hỏi làm rõ. Kết quả là bản nháp mới, hoặc các câu hỏi còn lại. */
export function answerClarification(previous: Extract<ParseResult, { kind: 'clarify' }>, reply: string, ctx: AssistantContext): ParseResult {
  const { merged, changed } = mergeAnswer(previous.partial, reply, ctx)
  const sourceText = `${previous.sourceText} → ${reply.trim()}`
  const result = resolve(merged, sourceText, ctx)
  if (!changed && result.kind === 'clarify') return { ...result, notUnderstood: true }
  return result
}
