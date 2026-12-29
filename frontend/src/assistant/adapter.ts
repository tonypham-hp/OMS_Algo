// Điểm cắm cho bộ hiểu ngôn ngữ ngoài (LLM). Đợt 15 chỉ có NullAdapter: không làm gì, không gọi mạng.
import type { AssistantContext, Extraction } from './types'

/**
 * Giao diện bộ hiểu ngôn ngữ nâng cao. Chỉ được gọi khi bộ phân tích tất định không hiểu câu VÀ cờ
 * ENABLE_LLM_ASSISTANT bật. Adapter chỉ GỢI Ý các trường của lệnh; nó không có quyền gửi lệnh: gợi ý được
 * làm sạch rồi đi qua cùng bước phân tích với câu gõ tay, kết quả vẫn là bản nháp chờ xác nhận.
 */
export interface IOrderAssistantAdapter {
  /** Tên hiển thị, ví dụ "offline". */
  readonly name: string
  /** Adapter có gọi ra ngoài máy (mạng, API) không. NullAdapter: false. */
  readonly usesNetwork: boolean
  /** Trả về các trường hiểu được, hoặc null nếu không hiểu. Có thể ném lỗi: nơi gọi sẽ bắt và coi như không hiểu. */
  interpret(text: string, ctx: AssistantContext): Promise<Partial<Extraction> | null>
}

/** Adapter mặc định: offline, không bao giờ hiểu thêm gì. */
export class NullAdapter implements IOrderAssistantAdapter {
  readonly name = 'offline'
  readonly usesNetwork = false
  interpret(): Promise<null> {
    return Promise.resolve(null)
  }
}
