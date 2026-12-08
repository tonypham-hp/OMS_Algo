import { describe, expect, it } from 'vitest'
import { STO_KRX_2025 } from '@/rules/packs/sto-krx-2025'
import type { RulePack } from '@/rules/types'
import { evaluateGroup, evaluateSingle } from './evaluate'
import type { Condition, ConditionGroup, ConditionSnapshot } from './types'

// HOSE: CONTINUOUS 09:15–11:30 (33300–41400s) và 13:00–14:30 (46800–52200s)
const RULES: RulePack = STO_KRX_2025
const CONTINUOUS_SECONDS = 36_000  // 10:00
const LUNCH_SECONDS = 43_200       // 12:00 (LUNCH – không được xét)
const ATO_SECONDS = 32_700         // 09:05 (ATO – không được xét)

const baseSnap = (): ConditionSnapshot => ({
  symbol: 'VNM',
  lastPrice: 50_000,
  prevClose: 48_000,
  volume: 1_000_000,
  secondsOfDay: CONTINUOUS_SECONDS,
})

const makeGroup = (overrides: Partial<ConditionGroup>): ConditionGroup => ({
  id: 'G1',
  conditions: [],
  action: 'SEND_ORDER',
  fired: false,
  ...overrides,
})

const priceCondition = (id: string, operator: Condition['operator'], value: number): Condition => ({
  id,
  kind: 'PRICE',
  symbol: 'VNM',
  operator,
  value,
})

// ── evaluateSingle ──────────────────────────────────────────────────────────

describe('evaluateSingle – PRICE GTE', () => {
  it.each([
    ['bằng ngưỡng', 50_000, 50_000, true],
    ['trên ngưỡng', 50_100, 50_000, true],
    ['dưới ngưỡng', 49_900, 50_000, false],
  ] as const)('%s', (_label, lastPrice, value, expected) => {
    const cond: Condition = { id: 'c1', kind: 'PRICE', symbol: 'VNM', operator: 'GTE', value }
    expect(evaluateSingle(cond, { ...baseSnap(), lastPrice })).toBe(expected)
  })
})

describe('evaluateSingle – PRICE LTE', () => {
  it.each([
    ['bằng ngưỡng', 50_000, 50_000, true],
    ['dưới ngưỡng', 49_900, 50_000, true],
    ['trên ngưỡng', 50_100, 50_000, false],
  ] as const)('%s', (_label, lastPrice, value, expected) => {
    const cond: Condition = { id: 'c1', kind: 'PRICE', symbol: 'VNM', operator: 'LTE', value }
    expect(evaluateSingle(cond, { ...baseSnap(), lastPrice })).toBe(expected)
  })
})

describe('evaluateSingle – PRICE_CHANGE_PCT', () => {
  // prevClose=48000; (last-prev)/prev*100
  it.each([
    ['tăng đúng ngưỡng 4.17%', 50_000, 'GTE', 4.166, true],
    ['tăng trên ngưỡng', 50_000, 'GTE', 5, false],
    ['giảm, LTE -2%', 47_040, 'LTE', -2, true],
  ] as [string, number, Condition['operator'], number, boolean][])('%s', (_l, lastPrice, op, value, expected) => {
    const cond: Condition = { id: 'c1', kind: 'PRICE_CHANGE_PCT', symbol: 'VNM', operator: op, value }
    expect(evaluateSingle(cond, { ...baseSnap(), lastPrice })).toBe(expected)
  })
})

describe('evaluateSingle – VOLUME', () => {
  it.each([
    ['vượt ngưỡng', 2_000_000, 'GTE', 1_000_000, true],
    ['dưới ngưỡng', 500_000, 'GTE', 1_000_000, false],
  ] as [string, number, Condition['operator'], number, boolean][])('%s', (_l, volume, op, value, expected) => {
    const cond: Condition = { id: 'c1', kind: 'VOLUME', symbol: 'VNM', operator: op, value }
    expect(evaluateSingle(cond, { ...baseSnap(), volume })).toBe(expected)
  })
})

describe('evaluateSingle – TIME_WINDOW', () => {
  const cond: Condition = { id: 'c1', kind: 'TIME_WINDOW', symbol: 'VNM', operator: 'GTE', value: 0, validFrom: '10:00', validTo: '11:00' }
  it.each([
    ['trong cửa sổ', 36_000, true],   // 10:00 (gồm start)
    ['trước cửa sổ', 35_900, false],
    ['sau cửa sổ', 39_600, false],     // 11:00 (không gồm end)
  ])('%s', (_l, secondsOfDay, expected) => {
    expect(evaluateSingle(cond, { ...baseSnap(), secondsOfDay })).toBe(expected)
  })
})

// ── evaluateGroup ───────────────────────────────────────────────────────────

describe('evaluateGroup – one-shot (fired=true)', () => {
  it('trả met=false dù giá đã vượt', () => {
    const group = makeGroup({
      fired: true,
      conditions: [priceCondition('c1', 'GTE', 40_000)],
    })
    const result = evaluateGroup(group, { ...baseSnap(), lastPrice: 55_000 }, RULES)
    expect(result.met).toBe(false)
    expect(result.detail).toHaveLength(0)
  })
})

describe('evaluateGroup – session gate', () => {
  const group = makeGroup({ conditions: [priceCondition('c1', 'GTE', 40_000)] })

  it.each([
    ['LUNCH – không xét', LUNCH_SECONDS, false],
    ['ATO – không xét', ATO_SECONDS, false],
    ['CONTINUOUS – xét bình thường', CONTINUOUS_SECONDS, true],
  ])('%s', (_l, secondsOfDay, expectedMet) => {
    const result = evaluateGroup(group, { ...baseSnap(), lastPrice: 55_000, secondsOfDay }, RULES)
    expect(result.met).toBe(expectedMet)
  })
})

describe('evaluateGroup – AND logic', () => {
  const c1 = priceCondition('c1', 'GTE', 50_000)  // met khi lastPrice >= 50000
  const c2 = priceCondition('c2', 'LTE', 60_000)  // met khi lastPrice <= 60000

  it('cả hai điều kiện đạt → met', () => {
    const group = makeGroup({ conditions: [c1, c2] })
    const result = evaluateGroup(group, { ...baseSnap(), lastPrice: 55_000 }, RULES)
    expect(result.met).toBe(true)
    expect(result.detail).toEqual([
      { conditionId: 'c1', met: true },
      { conditionId: 'c2', met: true },
    ])
  })

  it('một điều kiện không đạt → không met', () => {
    const group = makeGroup({ conditions: [c1, c2] })
    const result = evaluateGroup(group, { ...baseSnap(), lastPrice: 65_000 }, RULES)
    expect(result.met).toBe(false)
    expect(result.detail.find((d) => d.conditionId === 'c2')?.met).toBe(false)
  })
})

describe('evaluateGroup – OCO (một bên fired)', () => {
  it('nhóm bên kia đã fired → met=false', () => {
    const groupB = makeGroup({
      id: 'G2',
      fired: true,
      conditions: [priceCondition('c1', 'LTE', 45_000)],
    })
    // Dù giá thỏa điều kiện LTE, fired=true chặn lại
    const result = evaluateGroup(groupB, { ...baseSnap(), lastPrice: 44_000 }, RULES)
    expect(result.met).toBe(false)
  })
})

describe('evaluateGroup – nhóm rỗng', () => {
  it('conditions=[] → met=false', () => {
    const group = makeGroup({ conditions: [] })
    const result = evaluateGroup(group, baseSnap(), RULES)
    expect(result.met).toBe(false)
  })
})
