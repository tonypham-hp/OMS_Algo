// Điểm vào dùng cho UI: bộ phân tích tất định trước, adapter (nếu bật) sau. Mọi nhánh đều kết thúc ở bản nháp,
// câu hỏi làm rõ hoặc "chưa hiểu"; không nhánh nào gửi lệnh.
import { ENABLE_LLM_ASSISTANT } from './config'
import { emptyExtraction } from './extract'
import { NullAdapter, type IOrderAssistantAdapter } from './adapter'
import { parseOrderText } from './parser'
import { resolve, unknownResult } from './resolve'
import type { AssistantContext, Extraction, ParseResult } from './types'

export interface InterpretOptions {
  /** Bật bộ hiểu nâng cao. Mặc định lấy từ ENABLE_LLM_ASSISTANT (false). */
  llmEnabled?: boolean
  adapter?: IOrderAssistantAdapter
}

const PRICE_TYPES = new Set(['LO', 'ATO', 'ATC', 'MP'])
const OPERATORS = new Set(['GTE', 'LTE', 'GT', 'LT', 'EQ'])
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

/** Chỉ nhận những trường đúng kiểu và đúng danh mục: gợi ý lạ bị bỏ, không bao giờ đoán thay. */
export function sanitizeSuggestion(suggestion: Partial<Extraction>, ctx: AssistantContext): Extraction | null {
  const out = emptyExtraction()
  if (suggestion.side === 'BUY' || suggestion.side === 'SELL') out.side = suggestion.side
  const symbol = typeof suggestion.symbol === 'string' ? suggestion.symbol.toUpperCase() : null
  if (symbol && ctx.symbols.some((item) => item.toUpperCase() === symbol)) {
    out.symbol = symbol
    out.symbolCandidates = [symbol]
  }
  if (positive(suggestion.qty)) out.qty = suggestion.qty
  if (typeof suggestion.priceType === 'string' && PRICE_TYPES.has(suggestion.priceType)) out.priceType = suggestion.priceType
  if (positive(suggestion.price)) {
    out.price = Math.round(suggestion.price)
    if (out.priceType === null) out.priceType = 'LO'
  }
  const condition = suggestion.condition
  if (condition && OPERATORS.has(condition.operator) && positive(condition.value)) out.condition = { operator: condition.operator, value: Math.round(condition.value) }
  if (out.side === null && out.symbol === null) return null
  out.intent = 'PLACE'
  out.notes.push('Do bộ hiểu nâng cao gợi ý, hãy kiểm tra kỹ')
  return out
}

export async function interpret(text: string, ctx: AssistantContext, options: InterpretOptions = {}): Promise<ParseResult> {
  const deterministic = parseOrderText(text, ctx)
  if (deterministic.kind !== 'unknown') return deterministic
  const enabled = options.llmEnabled ?? ENABLE_LLM_ASSISTANT
  if (!enabled) return deterministic
  const adapter = options.adapter ?? new NullAdapter()
  try {
    const suggestion = await adapter.interpret(text, ctx)
    const extraction = suggestion ? sanitizeSuggestion(suggestion, ctx) : null
    return extraction ? resolve(extraction, text.trim(), ctx) : deterministic
  } catch {
    return unknownResult('Bộ hiểu nâng cao đang lỗi, chưa hiểu câu này. Vui lòng thử theo mẫu:')
  }
}
