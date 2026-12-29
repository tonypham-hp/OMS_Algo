import { describe, expect, it } from 'vitest'
import { buildAliases, buildAssistantContext } from './context'
import { parseOrderText } from './parser'

const order = (id: string, createdAt: string, status: string, account = 'A1') =>
  ({ parent_order_id: id, account_no: account, symbol: 'FPT', side: 'BUY' as const, total_qty: 100, status: status as never, created_at: createdAt })

describe('buildAssistantContext', () => {
  it('tên gọi lấy từ danh mục, bỏ "(mô phỏng)" và tên trùng mã', () => {
    const aliases = buildAliases([
      { symbol: 'HPG', name: 'Hòa Phát' },
      { symbol: 'FPT', name: 'FPT' },
      { symbol: 'XHA', name: 'Cổ phiếu HNX A (mô phỏng)' },
    ])
    expect(aliases).toMatchObject({ 'hoa phat': 'HPG', 'co phieu hnx a': 'XHA' })
    expect(aliases).not.toHaveProperty('fpt')
  })

  it('vị thế cộng theo mã và chỉ lấy đúng tài khoản', () => {
    const ctx = buildAssistantContext({
      symbols: ['mwg'],
      positions: [
        { account_no: 'A1', symbol: 'MWG', qty: 100 },
        { account_no: 'A1', symbol: 'MWG', qty: 200 },
        { account_no: 'A2', symbol: 'MWG', qty: 999 },
      ],
      accountNo: 'A1',
    })
    expect(ctx.holdings).toEqual({ MWG: 300 })
    expect(ctx.symbols).toEqual(['MWG'])
  })

  it('lệnh vừa đặt = lệnh mới nhất còn hủy được của đúng tài khoản', () => {
    const ctx = buildAssistantContext({
      symbols: ['FPT'],
      orders: [
        order('PO-1', '2026-11-16T09:00:00Z', 'ACTIVE'),
        order('PO-2', '2026-11-16T09:05:00Z', 'COMPLETED'),
        order('PO-3', '2026-11-16T09:04:00Z', 'PARTIALLY_EXECUTED'),
        order('PO-4', '2026-11-16T09:09:00Z', 'ACTIVE', 'A2'),
      ],
      accountNo: 'A1',
    })
    expect(ctx.lastCancellable?.id).toBe('PO-3')
  })

  it('không có lệnh nào hủy được thì lastCancellable là null và câu "hủy lệnh vừa đặt" báo chưa có lệnh', () => {
    const ctx = buildAssistantContext({ symbols: ['FPT'], orders: [order('PO-2', '2026-11-16T09:05:00Z', 'COMPLETED')], accountNo: 'A1' })
    expect(ctx.lastCancellable).toBeNull()
    expect(parseOrderText('hủy lệnh vừa đặt', ctx).kind).toBe('unknown')
  })

  it('tên gọi từ danh mục dùng được trong câu lệnh', () => {
    const ctx = buildAssistantContext({ symbols: ['HPG'], listings: [{ symbol: 'HPG', name: 'Hòa Phát' }], accountNo: 'A1' })
    const result = parseOrderText('mua 100 hòa phát giá 26', ctx)
    expect(result.kind === 'draft' && result.draft.symbol).toBe('HPG')
  })
})
