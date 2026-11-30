import { describe, expect, it } from 'vitest'
import { ALL_SYMBOLS } from '@/mocks/data'
import { getListing } from '@/rules/symbols'
import { exchangeOf, filterBoardSymbols, matchesQuery, type BoardFilter } from './boardFilter'

const rows = [...ALL_SYMBOLS.map((item) => ({ symbol: item.symbol, sec_type: getListing(item.symbol)?.secType })), { symbol: 'Z0001' }]
const pick = (filter: Partial<BoardFilter>) => filterBoardSymbols(rows, { tab: 'HOSE', date: '2026-11-30', ...filter })

describe('tab theo sàn đổi đúng qua mốc chuyển sàn 28/12/2026', () => {
  it('23/12 (phiên cuối trên HNX): XHA ở HNX', () => {
    expect(exchangeOf('XHA', '2026-12-23')).toBe('HNX')
    expect(pick({ tab: 'HNX', date: '2026-12-23' })).toEqual(['XHA', 'XHB', 'XHC'])
    expect(pick({ tab: 'HOSE', date: '2026-12-23' })).not.toContain('XHA')
  })

  it('24/12 (ngừng giao dịch để chuyển): vẫn hiện ở HNX (dòng mang trạng thái Ngừng GD)', () => {
    expect(exchangeOf('XHA', '2026-12-24')).toBe('HNX')
    expect(pick({ tab: 'HNX', date: '2026-12-24' })).toEqual(['XHA', 'XHB', 'XHC'])
  })

  it('28/12 trở đi: XHA, XHB, XHC sang HOSE; tab HNX rỗng', () => {
    expect(exchangeOf('XHA', '2026-12-28')).toBe('HOSE')
    expect(pick({ tab: 'HOSE', date: '2026-12-28' })).toEqual(expect.arrayContaining(['XHA', 'XHB', 'XHC']))
    expect(pick({ tab: 'HNX', date: '2026-12-28' })).toEqual([])
  })

  it('UPCoM không đổi; mã giả của benchmark ở HOSE', () => {
    expect(pick({ tab: 'UPCOM', date: '2026-12-28' })).toEqual(['XUA', 'XUB'])
    expect(pick({ tab: 'HOSE' })).toContain('Z0001')
  })
})

describe('tab VN30, ETF, Chứng quyền, danh mục', () => {
  it('VN30 (danh sách mô phỏng), ETF, chứng quyền tách khỏi tab sàn', () => {
    expect(pick({ tab: 'VN30' })).toEqual(['ACB', 'FPT', 'HPG', 'MBB', 'MWG', 'SSI', 'TCB', 'VCB', 'VHM', 'VNM'])
    expect(pick({ tab: 'ETF' })).toEqual(['XETF30'])
    expect(pick({ tab: 'CW' })).toEqual(['CFPT2699'])
    expect(pick({ tab: 'HOSE' })).toContain('XETF30')
    expect(pick({ tab: 'HOSE' })).not.toContain('CFPT2699')
  })

  it('danh mục: giữ đúng thứ tự người dùng xếp, bỏ mã không có dữ liệu', () => {
    expect(pick({ tab: 'WATCHLIST', watchlist: ['VNM', 'NOPE', 'ACB'] })).toEqual(['VNM', 'ACB'])
  })
})

describe('tìm mã không dấu và lọc ngành', () => {
  it('tìm theo mã hoặc tên, không dấu, không phân biệt hoa thường', () => {
    expect(matchesQuery('HPG', 'hoa phat')).toBe(true)
    expect(matchesQuery('HPG', 'Hòa Phát')).toBe(true)
    expect(matchesQuery('VNM', 'vnm')).toBe(true)
    expect(pick({ tab: 'HOSE', query: 'ngan hang' })).toEqual(['ACB', 'MBB'])
    expect(pick({ tab: 'HOSE', query: '' })).toHaveLength(pick({ tab: 'HOSE' }).length)
  })

  it('lọc theo ngành (tự làm, không dùng row grouping)', () => {
    expect(pick({ tab: 'VN30', sectors: ['Ngân hàng'] })).toEqual(['ACB', 'MBB', 'TCB', 'VCB'])
    expect(pick({ tab: 'VN30', sectors: ['Thép', 'Công nghệ'] })).toEqual(['FPT', 'HPG'])
  })
})
