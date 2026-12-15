import { describe, expect, it } from 'vitest'
import { daysUntilExpiry, validateGtdDate } from './gtdDate'

const TODAY = '2026-11-16' // Thứ Hai

describe('validateGtdDate', () => {
  it.each([
    // date, today, expectError
    // Ngày hợp lệ
    ['2026-11-17', TODAY, null],       // Thứ Ba kế tiếp
    ['2026-11-16', TODAY, null],       // Hôm nay (cùng ngày cho phép)
    ['2026-12-15', TODAY, null],       // Ngày làm việc trong tương lai
    // Quá khứ
    ['2026-11-15', TODAY, 'quá khứ'],  // Hôm qua
    ['2026-01-01', TODAY, 'quá khứ'],  // Xa quá khứ
    // Cuối tuần
    ['2026-11-21', TODAY, 'ngày giao dịch'], // Thứ Bảy
    ['2026-11-22', TODAY, 'ngày giao dịch'], // Chủ nhật
    // Ngày lễ từ HOLIDAYS (dùng today trước ngày lễ để không bị lỗi "quá khứ")
    ['2026-04-30', '2026-04-20', 'ngày giao dịch'], // 30/4 (ngày lễ)
    ['2026-05-01', '2026-04-20', 'ngày giao dịch'], // 1/5 (ngày lễ)
    ['2026-09-02', '2026-08-31', 'ngày giao dịch'], // 2/9 (ngày lễ)
    // Trống
    ['', TODAY, 'Vui lòng'],
  ])('validateGtdDate(%s, %s) → %s', (date, today, errorFragment) => {
    const result = validateGtdDate(date, today)
    if (errorFragment === null) {
      expect(result).toBeNull()
    } else {
      expect(result).toContain(errorFragment)
    }
  })
})

describe('daysUntilExpiry', () => {
  it.each([
    ['2026-11-16', '2026-11-16', 0],   // Cùng ngày: 0
    ['2026-11-17', '2026-11-16', 1],   // 1 ngày
    ['2026-11-23', '2026-11-16', 7],   // 7 ngày
    [null, '2026-11-16', 0],
    [undefined, '2026-11-16', 0],
  ])('daysUntilExpiry(%s, %s) = %i', (validTo, today, expected) => {
    expect(daysUntilExpiry(validTo, today)).toBe(expected)
  })
})
