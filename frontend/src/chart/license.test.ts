import { describe, expect, it } from 'vitest'
import pkg from '../../package.json'

/**
 * Ghi công TradingView Lightweight Charts™ là bắt buộc (Apache-2.0 §4(d) + README của gói).
 * Ở đây kiểm phần thuộc frontend: phiên bản khóa đúng. Tệp NOTICE ở gốc kho mã và liên kết TradingView trên trang
 * Giới thiệu được kiểm trong `e2e/chart-trading.spec.ts` (có quyền đọc file và DOM).
 */
describe('lightweight-charts: giấy phép', () => {
  it('khóa đúng phiên bản (không dùng dải ^/~)', () => {
    const all: Record<string, string> = { ...pkg.dependencies, ...pkg.devDependencies }
    expect(all['lightweight-charts']).toMatch(/^\d+\.\d+\.\d+$/)
  })
})
