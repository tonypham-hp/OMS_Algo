import { describe, expect, it } from 'vitest'
import { buildDerivedOrderRequest, checkDerivedDepth, isDerivedOrder } from './derivedOrder'
import type { DerivedOrderConfig, ParentOrder } from '@/types/order'

function makeOrder(overrides: Partial<ParentOrder> = {}): ParentOrder {
  return {
    parent_order_id: 'PO-TEST-001',
    client_request_id: 'CRQ-001',
    account_no: '0123456',
    symbol: 'FPT',
    side: 'BUY',
    total_qty: 1000,
    executed_qty: 1000,
    limit_price: 100000,
    strategy_type: 'STOP_LIMIT',
    status: 'COMPLETED',
    reason_code: null,
    valid_from: '2026-11-16T09:00:00Z',
    valid_to: '2026-11-16T14:30:00Z',
    persistence_mode: 'DAY',
    version: 1,
    created_at: '2026-11-16T09:00:00Z',
    updated_at: '2026-11-16T10:00:00Z',
    ...overrides,
  }
}

const config: DerivedOrderConfig = {
  parent_order_id: 'PO-TEST-001',
  side: 'SELL',
  strategy_type: 'LIMIT',
  limit_price_offset_pct: 5,
  qty_pct: 100,
}

const parent = makeOrder()

describe('isDerivedOrder', () => {
  it('false khi không có derived_from_id', () => {
    expect(isDerivedOrder(makeOrder())).toBe(false)
  })
  it('false khi derived_from_id là null', () => {
    expect(isDerivedOrder(makeOrder({ derived_from_id: null }))).toBe(false)
  })
  it('true khi derived_from_id là chuỗi', () => {
    expect(isDerivedOrder(makeOrder({ derived_from_id: 'PO-PARENT-001' }))).toBe(true)
  })
})

describe('checkDerivedDepth', () => {
  it('cho phép lệnh thường', () => {
    expect(checkDerivedDepth(makeOrder())).toBeNull()
  })
  it('chặn lệnh đã là phát sinh', () => {
    const derived = makeOrder({ derived_from_id: 'PO-PARENT-001' })
    expect(checkDerivedDepth(derived)).toContain('tối đa 1 cấp')
  })
})

describe('buildDerivedOrderRequest', () => {
  it('tạo lệnh bán đúng thông số', () => {
    const req = buildDerivedOrderRequest(config, parent, 100_000, 100)
    expect(req).not.toBeNull()
    expect(req!.side).toBe('SELL')
    expect(req!.symbol).toBe('FPT')
    expect(req!.total_qty).toBe(1000) // 100% of 1000
    expect(req!.strategy_type).toBe('LIMIT')
    // giá: 100000 * 1.05 = 105000, bước 100 → 105000
    expect(req!.limit_price).toBe(105_000)
  })

  it('qty_pct 50 → KL = 500', () => {
    const req = buildDerivedOrderRequest({ ...config, qty_pct: 50 }, parent, 100_000, 100)
    expect(req!.total_qty).toBe(500)
  })

  it('giá âm pct → thấp hơn giá khớp', () => {
    const req = buildDerivedOrderRequest({ ...config, limit_price_offset_pct: -5 }, parent, 100_000, 100)
    expect(req!.limit_price).toBe(95_000)
  })

  it('làm tròn theo bước giá', () => {
    const req = buildDerivedOrderRequest({ ...config, limit_price_offset_pct: 3 }, parent, 100_000, 500)
    // 103000 → làm tròn bội 500 → 103000 (đúng bội)
    expect(req!.limit_price! % 500).toBe(0)
  })

  it('trả null khi KL = 0', () => {
    const zeroQty = makeOrder({ executed_qty: 0 })
    expect(buildDerivedOrderRequest(config, zeroQty, 100_000, 100)).toBeNull()
  })

  it('trả null khi qty_pct cho ra KL < 1 do làm tròn', () => {
    const tiny = makeOrder({ executed_qty: 1 })
    // 1 * 50% = 0.5 → Math.floor → 0
    expect(buildDerivedOrderRequest({ ...config, qty_pct: 50 }, tiny, 100_000, 100)).toBeNull()
  })
})
