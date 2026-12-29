// Chuẩn hóa câu và đọc số kiểu Việt Nam. Hàm thuần.

/** Bỏ dấu, viết thường, tách ký hiệu so sánh, gộp khoảng trắng. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/([<>=@]+)/g, ' $1 ')
    .replace(/[^a-z0-9.,<>=@\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Cụm có đứng riêng như một từ trong câu (đã chuẩn hóa) hay không. */
export function hasPhrase(normalized: string, phrase: string): boolean {
  return phraseIndex(normalized, phrase) >= 0
}

/** Vị trí bắt đầu của cụm đứng riêng, -1 nếu không có. */
export function phraseIndex(normalized: string, phrase: string): number {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\<>=@]/g, '\\$&')
  const match = new RegExp(`(^|\\s)${escaped}(?=\\s|$)`).exec(normalized)
  return match ? match.index + match[1].length : -1
}

/** Xóa một cụm đứng riêng khỏi câu. */
export function removePhrase(normalized: string, phrase: string): string {
  const index = phraseIndex(normalized, phrase)
  if (index < 0) return normalized
  return `${normalized.slice(0, index)} ${normalized.slice(index + phrase.length)}`.replace(/\s+/g, ' ').trim()
}

const NUMBER_TOKEN = /^\d+(?:[.,]\d+)*k?$/

export function isNumberToken(token: string): boolean {
  return NUMBER_TOKEN.test(token)
}

/**
 * Đọc một số: "1.000" và "1,000" là một nghìn (dấu phân cách nhóm 3 chữ số); "85.5", "85,5" là 85,5; "85k" là 85 nghìn.
 * Trả null nếu không đọc được.
 */
export function parseViNumber(token: string): number | null {
  if (!isNumberToken(token)) return null
  const thousand = token.endsWith('k')
  const body = thousand ? token.slice(0, -1) : token
  let value: number
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(body)) value = Number(body.replace(/[.,]/g, ''))
  else if (/^\d+$/.test(body)) value = Number(body)
  else if (/^\d+[.,]\d+$/.test(body)) value = Number(body.replace(',', '.'))
  else return null
  if (!Number.isFinite(value)) return null
  return thousand ? value * 1000 : value
}

/**
 * Giá người dùng gõ → đồng. Dưới 1.000 hiểu là đơn vị nghìn đồng ("85.5" = 85.500đ), như cách gọi giá ở sàn.
 * `scaled` cho biết có nhân lên không, để hiển thị lại cho người dùng kiểm tra.
 */
export function toDong(value: number): { dong: number; scaled: boolean } {
  if (value >= 1000) return { dong: Math.round(value), scaled: false }
  return { dong: Math.round(value * 1000), scaled: true }
}
