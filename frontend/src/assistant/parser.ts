// Điểm vào của bộ phân tích tất định: câu tiếng Việt → bản nháp, câu hỏi làm rõ, hoặc "chưa hiểu".
// Hàm thuần, chạy offline, không có tác dụng phụ. Không bao giờ gửi lệnh.
import { extract } from './extract'
import { resolve } from './resolve'
import type { AssistantContext, ParseResult } from './types'

export function parseOrderText(text: string, ctx: AssistantContext): ParseResult {
  const sourceText = text.trim()
  if (sourceText === '') return resolve({ ...extract('', ctx) }, sourceText, ctx)
  return resolve(extract(sourceText, ctx), sourceText, ctx)
}
