// Bước 1 của bộ phân tích: đọc câu tiếng Việt, rút ra những gì hiểu được (rule-based, không đoán).
// Hàm thuần, không phụ thuộc mạng, không phụ thuộc UI.
import {
  ALL_WORDS,
  AMBIGUOUS_COMPARATORS,
  BUY_WORDS,
  CANCEL_WORDS,
  COMPARATORS,
  CONDITION_STARTERS,
  DAY_SCOPE_PHRASES,
  LAST_ORDER_PHRASES,
  NON_SYMBOL_WORDS,
  PRICE_TYPE_WORDS,
  QTY_UNITS,
  SELL_WORDS,
} from './lexicon'
import { hasPhrase, isNumberToken, normalize, parseViNumber, phraseIndex, removePhrase, toDong } from './text'
import type { AssistantContext, Extraction } from './types'

export function emptyExtraction(): Extraction {
  return {
    intent: null,
    side: null,
    symbol: null,
    symbolCandidates: [],
    unknownSymbol: null,
    qty: null,
    qtyAll: false,
    priceType: null,
    price: null,
    conflictingPrice: null,
    condition: null,
    conditionSymbol: null,
    conditionUnreadable: false,
    conditionValueOnly: null,
    sideConflict: false,
    cancelLast: false,
    extraNumbers: [],
    notes: [],
  }
}

const PRICE_MARKER = /(?:^| )(?:gia|tai|o muc|muc|@)(?: la)? (\d[\d.,]*k?)(?= |$)/

function priceNote(raw: number, dong: number): string {
  return `Giá ${raw.toLocaleString('vi-VN')} hiểu là ${dong.toLocaleString('vi-VN')}đ (gõ dưới 1.000 là đơn vị nghìn đồng)`
}

/** Mã trong câu: mã đúng danh mục, hoặc tên gọi quen thuộc ("hòa phát" → HPG). */
function findSymbols(normalized: string, ctx: AssistantContext): string[] {
  const known = new Set(ctx.symbols.map((symbol) => symbol.toUpperCase()))
  const found: Array<{ at: number; symbol: string }> = []
  const tokens = normalized.split(' ')
  let offset = 0
  for (const token of tokens) {
    const upper = token.toUpperCase()
    if (known.has(upper)) found.push({ at: offset, symbol: upper })
    offset += token.length + 1
  }
  for (const [alias, symbol] of Object.entries(ctx.aliases ?? {})) {
    const at = phraseIndex(normalized, alias)
    if (at >= 0 && known.has(symbol.toUpperCase())) found.push({ at, symbol: symbol.toUpperCase() })
  }
  found.sort((a, b) => a.at - b.at)
  return [...new Set(found.map((item) => item.symbol))]
}

/** Từ chỉ chiều ở đầu một cụm ngay trước số, mã hoặc "hết": phân biệt "bán" (sell) với "bạn" (you). */
function findSide(tokens: string[], isSymbolToken: (token: string) => boolean): { side: 'BUY' | 'SELL' | null; conflict: boolean } {
  const joined = tokens.join(' ')
  const seen = new Map<'BUY' | 'SELL', number>()
  for (const [words, side] of [[BUY_WORDS, 'BUY'], [SELL_WORDS, 'SELL']] as const) {
    for (const word of words) {
      const at = phraseIndex(joined, word)
      if (at >= 0 && (!seen.has(side) || at < (seen.get(side) as number))) seen.set(side, at)
    }
  }
  if (seen.size === 0) return { side: null, conflict: false }
  if (seen.size === 1) return { side: [...seen.keys()][0], conflict: false }
  // Cả hai: chiều thật là từ đứng ngay trước số, mã hoặc "hết" (bỏ qua chữ "lệnh").
  const qualifies = (side: 'BUY' | 'SELL') => {
    const before = joined.slice(0, seen.get(side) as number).split(' ').filter(Boolean).length
    let i = before + 1
    while (tokens[i] === 'lenh' || tokens[i] === 'dat') i += 1
    const next = tokens[i] ?? ''
    return isNumberToken(next) || isSymbolToken(next) || (ALL_WORDS as readonly string[]).includes(next)
  }
  const buy = qualifies('BUY')
  const sell = qualifies('SELL')
  if (buy && !sell) return { side: 'BUY', conflict: false }
  if (sell && !buy) return { side: 'SELL', conflict: false }
  return { side: null, conflict: true }
}

interface Clauses {
  main: string[]
  condition: string[]
  hasCondition: boolean
}

/** Tách câu thành phần lệnh và phần điều kiện ("nếu ..." ở cuối, hoặc "nếu ... thì ..." ở đầu). */
function splitClauses(tokens: string[]): Clauses {
  const starter = tokens.findIndex((token) => (CONDITION_STARTERS as readonly string[]).includes(token))
  if (starter < 0) return { main: tokens, condition: [], hasCondition: false }
  const after = tokens.slice(starter + 1)
  const sideWords = [...BUY_WORDS, ...SELL_WORDS] as readonly string[]
  const firstSide = tokens.findIndex((token) => sideWords.includes(token))
  const leading = firstSide < 0 ? false : starter < firstSide
  if (!leading) return { main: tokens.slice(0, starter), condition: after, hasCondition: true }
  const thi = after.indexOf('thi')
  if (thi >= 0) return { main: [...tokens.slice(0, starter), ...after.slice(thi + 1)], condition: after.slice(0, thi), hasCondition: true }
  const sideAfter = after.findIndex((token) => sideWords.includes(token))
  if (sideAfter < 0) return { main: tokens.slice(0, starter), condition: after, hasCondition: true }
  return { main: [...tokens.slice(0, starter), ...after.slice(sideAfter)], condition: after.slice(0, sideAfter), hasCondition: true }
}

const CONDITION_FILLER = new Set(['gia', 'la', 'cua', 'co', 'phieu', 'cp', 'ma', 'thi'])

function readCondition(tokens: string[], ctx: AssistantContext, out: Extraction): void {
  const known = new Set(ctx.symbols.map((symbol) => symbol.toUpperCase()))
  const symbolInCondition = tokens.map((token) => token.toUpperCase()).find((token) => known.has(token)) ?? null
  out.conditionSymbol = symbolInCondition
  const body = tokens.filter((token) => !CONDITION_FILLER.has(token) && !known.has(token.toUpperCase())).join(' ')
  const comparator = COMPARATORS.find(([phrase]) => hasPhrase(body, phrase))
  const numbers = body.split(' ').filter(isNumberToken)
  const comparatorAt = comparator ? phraseIndex(body, comparator[0]) : -1
  // Số đứng sau cụm so sánh; nếu không có thì số duy nhất trong phần điều kiện.
  const afterComparator = comparator ? body.slice(comparatorAt + comparator[0].length).split(' ').filter(isNumberToken) : []
  const valueToken = afterComparator[0] ?? (comparator ? undefined : numbers[0])
  const raw = valueToken === undefined ? null : parseViNumber(valueToken)
  if (raw === null) {
    out.conditionUnreadable = true
    return
  }
  const { dong, scaled } = toDong(raw)
  if (scaled) out.notes.push(priceNote(raw, dong))
  if (comparator) {
    out.condition = { operator: comparator[1], value: dong }
    return
  }
  // Có mức giá mà chưa rõ lên hay xuống ("nếu giá chạm 80").
  const ambiguous = (AMBIGUOUS_COMPARATORS as readonly string[]).some((word) => hasPhrase(body, word)) || numbers.length > 0
  if (ambiguous) out.conditionValueOnly = dong
  else out.conditionUnreadable = true
}

/** Mã lạ: ngay sau chiều/KL, hoặc viết hoa toàn bộ trong câu gốc. */
function findUnknownSymbol(source: string, main: string[]): string | null {
  const reserved = new Set(['ATO', 'ATC', 'MP', 'LO', 'MTL', 'CP', 'MUA', 'BAN'])
  const upperToken = source
    .split(/[^A-Za-z0-9]+/)
    .find((token) => /^[A-Z][A-Z0-9]{2,7}$/.test(token) && !reserved.has(token) && !/^\d+$/.test(token))
  if (upperToken) return upperToken
  const sideWords = [...BUY_WORDS, ...SELL_WORDS] as readonly string[]
  const sideAt = main.findIndex((token) => sideWords.includes(token))
  if (sideAt < 0) return null
  // Chỉ coi là mã lạ khi có khối lượng đi kèm ("mua 100 abc"), để câu thường như "mua rau" không bị hiểu nhầm.
  if (!main.some(isNumberToken)) return null
  let i = sideAt + 1
  while (i < main.length && (main[i] === 'lenh' || main[i] === 'dat' || isNumberToken(main[i]) || (QTY_UNITS as readonly string[]).includes(main[i]))) i += 1
  const candidate = main[i]
  if (!candidate || !/^[a-z][a-z0-9]{2,5}$/.test(candidate) || NON_SYMBOL_WORDS.has(candidate)) return null
  return candidate.toUpperCase()
}

/** Rút các thông tin hiểu được từ một câu. Không đoán: ô nào không rõ thì để null. */
export function extract(sourceText: string, ctx: AssistantContext): Extraction {
  const out = emptyExtraction()
  let normalized = normalize(sourceText)
  for (const phrase of DAY_SCOPE_PHRASES) normalized = removePhrase(normalized, phrase)
  const tokens = normalized.split(' ').filter(Boolean)
  if (tokens.length === 0) return out

  // Hủy lệnh: ưu tiên hơn mua/bán ("hủy lệnh mua FPT vừa đặt").
  if (CANCEL_WORDS.some((word) => hasPhrase(normalized, word))) {
    out.intent = 'CANCEL'
    out.cancelLast = LAST_ORDER_PHRASES.some((phrase) => hasPhrase(normalized, phrase))
    return out
  }

  const clauses = splitClauses(tokens)
  const main = clauses.main
  let mainText = main.join(' ')
  out.symbolCandidates = findSymbols(mainText, ctx)
  if (out.symbolCandidates.length === 1) out.symbol = out.symbolCandidates[0]
  const known = new Set(ctx.symbols.map((symbol) => symbol.toUpperCase()))
  const aliasHeads = new Set(Object.keys(ctx.aliases ?? {}).map((alias) => alias.split(' ')[0]))
  const side = findSide(main, (token) => known.has(token.toUpperCase()) || aliasHeads.has(token))
  out.side = side.side
  out.sideConflict = side.conflict

  if (clauses.hasCondition) readCondition(clauses.condition, ctx, out)

  // Loại giá đặc biệt (ATO, ATC, MP). "LO" viết hoa trong câu gốc mới tính, vì "lo" không dấu còn là "lô".
  for (const [phrase, type] of PRICE_TYPE_WORDS) {
    if (hasPhrase(mainText, phrase)) {
      out.priceType = type
      mainText = removePhrase(mainText, phrase)
      break
    }
  }
  if (out.priceType === null && /(^|[^A-Za-z])LO([^A-Za-z]|$)/.test(sourceText)) out.priceType = 'LO'

  // Giá: số đứng sau "giá", "tại", "@".
  const marker = PRICE_MARKER.exec(mainText)
  if (marker) {
    const raw = parseViNumber(marker[1])
    if (raw !== null) {
      const { dong, scaled } = toDong(raw)
      out.price = dong
      if (scaled) out.notes.push(priceNote(raw, dong))
      mainText = `${mainText.slice(0, marker.index)} ${mainText.slice(marker.index + marker[0].length)}`.replace(/\s+/g, ' ').trim()
    }
  }
  if (out.priceType === null && out.price !== null) out.priceType = 'LO'
  if (out.priceType !== null && out.priceType !== 'LO' && out.price !== null) {
    out.conflictingPrice = out.price
    out.price = null
  }

  // Khối lượng: số đầu tiên còn lại; "hết" là bán toàn bộ vị thế.
  const remaining = mainText.split(' ').filter(isNumberToken)
  if (remaining.length > 0) {
    out.qty = parseViNumber(remaining[0])
    out.extraNumbers = remaining.slice(1).map((token) => parseViNumber(token)).filter((value): value is number => value !== null)
  } else if (ALL_WORDS.some((word) => hasPhrase(mainText, word))) {
    out.qtyAll = true
  }

  if (out.symbol === null && out.symbolCandidates.length === 0) out.unknownSymbol = findUnknownSymbol(sourceText, main)

  const hasOrderSignal =
    out.symbol !== null || out.unknownSymbol !== null || out.qty !== null || out.price !== null || out.priceType !== null || out.qtyAll || clauses.hasCondition
  const mentionsSymbol = out.symbolCandidates.length > 0 || out.unknownSymbol !== null
  if (out.side !== null || out.sideConflict) out.intent = hasOrderSignal ? 'PLACE' : null
  else if (mentionsSymbol && (out.qty !== null || out.price !== null || out.priceType !== null)) out.intent = 'PLACE'
  return out
}
