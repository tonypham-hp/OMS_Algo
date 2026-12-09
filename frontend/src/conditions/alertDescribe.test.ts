import { describe, expect, it } from 'vitest'
import { describeCondition, describeGroup } from './alertDescribe'
import type { Condition, ConditionGroup } from './types'

function mkCond(overrides: Partial<Condition>): Condition {
  return { id: 'c1', kind: 'PRICE', symbol: 'FPT', operator: 'GTE', value: 100000, ...overrides }
}

function mkGroup(conditions: Condition[]): ConditionGroup {
  return { id: 'g1', conditions, action: 'NOTIFY', fired: false }
}

describe('describeCondition', () => {
  it.each([
    // PRICE
    [mkCond({ kind: 'PRICE', operator: 'GTE', value: 118000 }), 'Giá FPT ≥ 118.000đ trở lên'],
    [mkCond({ kind: 'PRICE', operator: 'LTE', value: 100000 }), 'Giá FPT ≤ 100.000đ'],
    [mkCond({ kind: 'PRICE', operator: 'EQ', value: 115000 }), 'Giá FPT = 115.000đ'],
    // PRICE_CHANGE_PCT
    [mkCond({ kind: 'PRICE_CHANGE_PCT', operator: 'GTE', value: 5 }), 'FPT tăng ≥ 5%'],
    [mkCond({ kind: 'PRICE_CHANGE_PCT', operator: 'LTE', value: -3 }), 'FPT giảm ≥ 3%'],
    [mkCond({ kind: 'PRICE_CHANGE_PCT', operator: 'EQ', value: 2 }), 'FPT thay đổi = 2%'],
    // VOLUME
    [mkCond({ kind: 'VOLUME', operator: 'GTE', value: 1000000 }), 'FPT khối lượng ≥ 1.000.000'],
    [mkCond({ kind: 'VOLUME', operator: 'LTE', value: 500000 }), 'FPT khối lượng ≤ 500.000'],
    // TIME_WINDOW
    [mkCond({ kind: 'TIME_WINDOW', operator: 'GTE', value: 0, validFrom: '09:15', validTo: '11:30' }), 'Trong khung giờ 09:15–11:30'],
    // TRAILING
    [mkCond({ kind: 'TRAILING', operator: 'LTE', value: 2000 }), 'Trailing stop FPT cách 2.000đ'],
  ])('%o → %s', (cond, expected) => {
    expect(describeCondition(cond)).toBe(expected)
  })
})

describe('describeGroup', () => {
  it('AND-joins multiple conditions', () => {
    const group = mkGroup([
      mkCond({ kind: 'PRICE', operator: 'GTE', value: 118000 }),
      mkCond({ kind: 'VOLUME', operator: 'GTE', value: 500000 }),
    ])
    expect(describeGroup(group)).toBe('Giá FPT ≥ 118.000đ trở lên và FPT khối lượng ≥ 500.000')
  })

  it('empty group returns default message', () => {
    expect(describeGroup(mkGroup([]))).toBe('Không có điều kiện')
  })

  it('single condition group', () => {
    const group = mkGroup([mkCond({ kind: 'PRICE', operator: 'LTE', value: 90000 })])
    expect(describeGroup(group)).toBe('Giá FPT ≤ 90.000đ')
  })
})
