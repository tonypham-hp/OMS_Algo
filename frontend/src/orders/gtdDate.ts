import { isTradingDay } from '@/rules/calendar'

/**
 * Kiểm tra ngày GTD/MULTI_SESSION (valid_to):
 * - Không được ở quá khứ so với `today`
 * - Phải là ngày giao dịch (không phải thứ Bảy, Chủ nhật, ngày lễ)
 * Trả về câu lỗi hoặc null nếu hợp lệ.
 */
export function validateGtdDate(date: string, today: string): string | null {
  if (!date) return 'Vui lòng chọn ngày hết hạn'
  if (date < today) return 'Ngày hết hạn không được ở quá khứ'
  if (!isTradingDay(date)) return 'Ngày hết hạn phải là ngày giao dịch (không phải cuối tuần hay ngày lễ)'
  return null
}

/**
 * Số ngày dương lịch còn lại từ `today` đến `validTo` (kể cả `validTo`).
 * Trả về 0 nếu `validTo` không được cung cấp hoặc không phải GTD.
 */
export function daysUntilExpiry(validTo: string | undefined | null, today: string): number {
  if (!validTo) return 0
  const msPerDay = 86_400_000
  const diff = new Date(validTo).getTime() - new Date(today).getTime()
  return Math.max(0, Math.ceil(diff / msPerDay))
}
