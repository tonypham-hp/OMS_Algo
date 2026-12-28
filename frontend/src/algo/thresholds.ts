// Ngưỡng giám sát lệnh thuật toán (Đợt 14). TẠM THỜI cứng trong một file để dễ tìm; hàm trong src/algo nhận ngưỡng
// qua tham số, không import file này. Khi có màn cấu hình thì chỉ đổi nguồn của đối tượng này.

export interface AlgoThresholds {
  /** Lệch lịch trong khoảng ±này (điểm phần trăm của tổng KL) vẫn tính là "đúng lịch". */
  onTrackTolerancePct: number
  /** Chậm lịch từ mức này trở lên (điểm phần trăm) thì vào hàng đợi ngoại lệ. */
  behindExceptionPct: number
}

export const DEFAULT_ALGO_THRESHOLDS: AlgoThresholds = {
  onTrackTolerancePct: 5,
  behindExceptionPct: 15,
}
