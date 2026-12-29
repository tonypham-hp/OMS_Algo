/**
 * ĐIỂM MỞ RỘNG (chưa implement thật trong Đợt 15): bộ hiểu ngôn ngữ nâng cao bằng LLM.
 *
 * Mặc định TẮT. Khi tắt, trợ lý chỉ dùng bộ phân tích tất định ở src/assistant, chạy hoàn toàn offline,
 * không gọi mạng, không gọi API ngoài. Muốn bật sau này cần đủ ba việc, và phải được duyệt riêng về bảo mật:
 *   1. đặt cờ này thành true (hoặc nối vào cấu hình hệ thống),
 *   2. viết một lớp implements IOrderAssistantAdapter (xem adapter.ts) gọi LLM thật,
 *   3. truyền lớp đó vào interpret() ở nơi khởi tạo trợ lý.
 * Dù bật, đầu ra của LLM vẫn đi qua cùng bước kiểm tra và vẫn chỉ ra bản nháp chờ người dùng xác nhận.
 */
export const ENABLE_LLM_ASSISTANT = false
