import { describe, expect, it } from 'vitest'
import { makeOrder } from '@/test/fixtures'
import type { StrategyParameter } from '@/types'
import { orderPriceLines } from './orderLines'

const param = (code: string, value: string): StrategyParameter => ({ parameter_code: code, parameter_value: value, data_type: 'INTEGER' })

describe('orderPriceLines', () => {
  it('lệnh LO còn phần chưa khớp: một đường giới hạn sửa được, nhãn chiều + KL còn lại', () => {
    const order = makeOrder('PO-1', { strategy_type: 'LIMIT', side: 'BUY', limit_price: 100_000, total_qty: 1_000, executed_qty: 300 })
    const lines = orderPriceLines(order)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ kind: 'limit', editable: true, price: 100_000, side: 'BUY' })
    expect(lines[0].label).toBe('Mua 700 @ 100.000')
  })

  it('lệnh đã khớp hết: đường giới hạn không sửa được, nhãn dùng tổng KL', () => {
    const order = makeOrder('PO-2', { strategy_type: 'LIMIT', side: 'SELL', limit_price: 50_000, total_qty: 1_000, executed_qty: 1_000 })
    const lines = orderPriceLines(order)
    expect(lines[0]).toMatchObject({ kind: 'limit', editable: false, side: 'SELL' })
    expect(lines[0].label).toBe('Bán 1.000 @ 50.000')
  })

  it('không có giá giới hạn thì không vẽ đường giới hạn', () => {
    const order = makeOrder('PO-3', { strategy_type: 'STOP', limit_price: null })
    expect(orderPriceLines(order).some((line) => line.kind === 'limit')).toBe(false)
  })

  it('Bracket: giá vào lệnh (liền) + TP, SL (nét đứt) từ tham số chuỗi', () => {
    const order = makeOrder('PO-4', { strategy_type: 'BRACKET', side: 'BUY', limit_price: 100_000, total_qty: 1_000, executed_qty: 0 })
    const params = [param('tp_price', '110000'), param('sl_price', '95000')]
    const lines = orderPriceLines(order, params)
    expect(lines.filter((line) => line.kind === 'trigger')).toHaveLength(2)
    expect(lines.find((line) => line.price === 110_000)?.kind).toBe('trigger')
    expect(lines.find((line) => line.price === 100_000)?.kind).toBe('limit')
  })
})
