// Trợ lý nháp lệnh tiếng Việt (Đợt 15). Toàn bộ thư mục này là hàm thuần, chạy offline, không gọi mạng,
// không import UI, service hay hook. Kết quả luôn dừng ở BẢN NHÁP chờ người dùng xác nhận: không có đường nào
// từ câu chữ đi thẳng tới việc gửi lệnh.
import type { Condition } from '@/conditions/types'
import type { Side } from '@/types'

/** Loại giá của lệnh: LO có giá; ATO, ATC, MP (thị trường) không có giá. */
export type PriceType = 'LO' | 'ATO' | 'ATC' | 'MP'

/** Hiệu lực mà trợ lý hiểu được. Hiện chỉ có trong ngày. */
export type DraftPersistence = 'DAY'

/** Bản nháp đặt lệnh. `status` và `requiresConfirmation` cố định: bản nháp không bao giờ tự gửi. */
export interface OrderDraft {
  intent: 'PLACE'
  status: 'DRAFT'
  requiresConfirmation: true
  side: Side
  symbol: string
  qty: number
  /** Khối lượng suy ra từ vị thế ("bán hết"). */
  qtyFromHolding: boolean
  priceType: PriceType
  /** Giá limit, đồng. Null với ATO, ATC, MP. Với lệnh có điều kiện là giá đặt khi điều kiện đạt. */
  price: number | null
  /** Điều kiện kích hoạt (mô hình dùng chung của src/conditions). Null = đặt ngay. */
  condition: Condition | null
  persistence: DraftPersistence
  /** Những chỗ trợ lý đã mặc định, hiển thị cho người dùng thấy trước khi xác nhận. */
  assumptions: string[]
  sourceText: string
}

/** Một lệnh có thể hủy, do UI cung cấp. */
export interface CancelTarget {
  id: string
  symbol: string
  side: Side
  total_qty: number
  status: string
}

/** Bản nháp hủy lệnh vừa đặt. */
export interface CancelDraft {
  intent: 'CANCEL'
  status: 'DRAFT'
  requiresConfirmation: true
  target: CancelTarget
  sourceText: string
}

export type OrderQuestionField =
  | 'side'
  | 'symbol'
  | 'qty'
  | 'qtyLot'
  | 'price'
  | 'priceConflict'
  | 'extraNumber'
  | 'conditionValue'
  | 'conditionDirection'
  | 'conditionSymbol'
  | 'cancelTarget'

/** Câu hỏi làm rõ bằng tiếng Việt, kèm ô thông tin đang thiếu. */
export interface ClarifyQuestion {
  field: OrderQuestionField
  text: string
}

/** Những gì đã hiểu được từ câu nhập, có thể còn thiếu. */
export interface Extraction {
  intent: 'PLACE' | 'CANCEL' | null
  side: Side | null
  symbol: string | null
  /** Mọi mã tìm thấy trong câu (khác nhau từng đôi một). Nhiều hơn một thì phải hỏi lại. */
  symbolCandidates: string[]
  /** Mã trông giống mã chứng khoán nhưng không có trong danh mục. */
  unknownSymbol: string | null
  qty: number | null
  qtyAll: boolean
  priceType: PriceType | null
  price: number | null
  /** Số được nêu cùng ATO/ATC/MP (mâu thuẫn). */
  conflictingPrice: number | null
  condition: { operator: Condition['operator']; value: number } | null
  /** Mã mà điều kiện nhắc tới, nếu khác mã của lệnh. */
  conditionSymbol: string | null
  /** Có từ chỉ điều kiện ("nếu", "khi") nhưng chưa đọc được. */
  conditionUnreadable: boolean
  /** Điều kiện chưa rõ hướng (lên hay xuống). */
  conditionValueOnly: number | null
  /** Câu có cả "mua" lẫn "bán" mà không phân biệt được. */
  sideConflict: boolean
  /** Câu hủy có nói "vừa đặt", tức chỉ rõ lệnh nào. */
  cancelLast: boolean
  /** Số còn thừa sau khi đã nhận KL và giá. */
  extraNumbers: number[]
  /** Những chỗ trợ lý đã diễn giải (ví dụ giá 85.5 hiểu là 85.500đ), để hiển thị lại. */
  notes: string[]
}

export interface AssistantContext {
  /** Mã trong danh mục (đã viết hoa). */
  symbols: readonly string[]
  /** Tên gọi → mã, ví dụ "hoa phat" → HPG. Đã bỏ dấu, viết thường. */
  aliases?: Readonly<Record<string, string>>
  /** KL đang nắm giữ theo mã, để hiểu "bán hết". Không có = chưa biết. */
  holdings?: Readonly<Record<string, number>>
  /** Lệnh vừa đặt còn hủy được, để hiểu "hủy lệnh vừa đặt". */
  lastCancellable?: CancelTarget | null
}

/** Kết quả phân tích một câu. Luôn là một trong bốn dạng, không có dạng "đã gửi". */
export type ParseResult =
  | { kind: 'draft'; draft: OrderDraft }
  | { kind: 'cancel'; draft: CancelDraft }
  | { kind: 'clarify'; partial: Extraction; questions: ClarifyQuestion[]; sourceText: string; /** Câu trả lời vừa rồi không giúp được gì. */ notUnderstood?: boolean }
  | { kind: 'unknown'; message: string; examples: readonly string[] }
