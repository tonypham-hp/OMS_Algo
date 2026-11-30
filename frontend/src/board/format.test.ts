import { describe, expect, it } from 'vitest'
import { formatBoardChange, formatBoardPercent, formatBoardPrice, formatBoardVolume, unitLabel } from './format'

// Intl vi-VN dùng khoảng trắng hẹp/khác nhau tùy phiên bản ICU ở chỗ khác; ở đây chỉ có dấu phẩy, dấu chấm.
describe('định dạng giá bảng giá', () => {
  it('mặc định nghìn đồng, 2 số lẻ', () => {
    expect(formatBoardPrice(25_150)).toBe('25,15')
    expect(formatBoardPrice(118_000)).toBe('118,00')
    expect(formatBoardPrice(1_230)).toBe('1,23')
    expect(formatBoardPrice(1_234_500)).toBe('1.234,50')
  })

  it('đơn vị đồng: số nguyên có phân cách nghìn', () => {
    expect(formatBoardPrice(25_150, 'dong')).toBe('25.150')
  })

  it('giá trống: ô trống, không phải "0"', () => {
    expect(formatBoardPrice(null)).toBe('')
    expect(formatBoardPrice(undefined)).toBe('')
    expect(formatBoardPrice(Number.NaN)).toBe('')
  })

  it('+/− và %: có dấu, dấu trừ Unicode', () => {
    expect(formatBoardChange(350)).toBe('+0,35')
    expect(formatBoardChange(-1_200)).toBe('−1,20')
    expect(formatBoardChange(0)).toBe('0,00')
    expect(formatBoardChange(-1_200, 'dong')).toBe('−1.200')
    expect(formatBoardPercent(1.256)).toBe('+1,26%')
    expect(formatBoardPercent(-6.9)).toBe('−6,90%')
    expect(formatBoardPercent(null)).toBe('')
  })
})

describe('định dạng khối lượng', () => {
  it('theo cổ phiếu, tùy chọn ×10 (chia 10, làm tròn xuống)', () => {
    expect(formatBoardVolume(12_340)).toBe('12.340')
    expect(formatBoardVolume(12_345, 10)).toBe('1.234')
    expect(formatBoardVolume(0)).toBe('0')
    expect(formatBoardVolume(null)).toBe('')
  })

  it('chú thích đơn vị', () => {
    expect(unitLabel('thousand', 1)).toBe('Giá: nghìn đồng · KL: cổ phiếu')
    expect(unitLabel('dong', 10)).toBe('Giá: đồng · KL: ×10 cổ phiếu')
  })
})
