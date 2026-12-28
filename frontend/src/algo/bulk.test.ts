import { describe, expect, it } from 'vitest'
import { createOrderEngine, type OrderEngine } from '@/mocks/engine'
import type { CreateOrderRequest, MarketState, StrategyParameter, StrategyType, SymbolQuote } from '@/types'
import { getSessionAt } from '@/utils/hose'
import { applyPovParameters, executeBulkPlan, planBulkEdit, validatePovChange, type BulkChange, type BulkTarget } from './bulk'

const target = (id: string, status: BulkTarget['status'], strategy_type: StrategyType = 'TWAP', maxPct: number | null = null): BulkTarget => ({
  id,
  status,
  strategy_type,
  maxPct,
})

// 6 lệnh: A, B đang chạy; C tạm dừng; D hệ thống tạm dừng; E đã hủy; F là POV.
const ORDERS: BulkTarget[] = [
  target('A', 'ACTIVE'),
  target('B', 'PARTIALLY_EXECUTED'),
  target('C', 'PAUSED_USER'),
  target('D', 'PAUSED_SYSTEM'),
  target('E', 'CANCELLED'),
  target('F', 'ACTIVE', 'POV', 20),
]

const idsOf = (plan: ReturnType<typeof planBulkEdit>) => plan.ops.map((op) => op.id)
const skippedIds = (plan: ReturnType<typeof planBulkEdit>) => plan.skipped.map((item) => item.id)

describe('planBulkEdit: thao tác chung cho nhóm lệnh được chọn', () => {
  it.each<[string, BulkChange, string[], string[], string[]]>([
    // [tên, thay đổi, id được chọn, id có thao tác, id bị bỏ qua]
    ['tạm dừng: chỉ lệnh đang chạy', { kind: 'PAUSE' }, ['A', 'B', 'C', 'E'], ['A', 'B'], ['C', 'E']],
    ['tiếp tục: chỉ lệnh người dùng đã tạm dừng', { kind: 'RESUME' }, ['A', 'C', 'D'], ['C'], ['A', 'D']],
    ['kết thúc sớm: mọi lệnh còn hiệu lực', { kind: 'TERMINATE' }, ['A', 'C', 'D', 'E'], ['A', 'C', 'D'], ['E']],
  ])('%s', (_label, change, selected, ops, skipped) => {
    const plan = planBulkEdit(ORDERS, selected, change)
    expect(idsOf(plan)).toEqual(ops)
    expect(skippedIds(plan)).toEqual(skipped)
    expect(plan.error).toBeNull()
  })

  it('KHÔNG đụng lệnh không được chọn dù cùng trạng thái', () => {
    // A, B, F đều đang chạy nhưng chỉ chọn A.
    const plan = planBulkEdit(ORDERS, ['A'], { kind: 'PAUSE' })
    expect(idsOf(plan)).toEqual(['A'])
    expect(skippedIds(plan)).toEqual([])
  })

  it('chọn rỗng thì không có thao tác nào; id chọn trùng chỉ tính một lần; id lạ bị bỏ qua có lý do', () => {
    expect(planBulkEdit(ORDERS, [], { kind: 'PAUSE' })).toEqual({ ops: [], skipped: [], error: null })
    expect(idsOf(planBulkEdit(ORDERS, ['A', 'A', 'B'], { kind: 'PAUSE' }))).toEqual(['A', 'B'])
    expect(planBulkEdit(ORDERS, ['ZZ'], { kind: 'PAUSE' }).skipped).toEqual([{ id: 'ZZ', reason: 'Không tìm thấy lệnh' }])
  })

  it('mỗi thao tác mang đúng thay đổi chung; lệnh bị bỏ qua có lý do cụ thể', () => {
    const plan = planBulkEdit(ORDERS, ['A', 'E'], { kind: 'PAUSE' })
    expect(plan.ops).toEqual([{ id: 'A', change: { kind: 'PAUSE' } }])
    expect(plan.skipped[0].id).toBe('E')
    expect(plan.skipped[0].reason).toBeTruthy()
  })
})

describe('planBulkEdit: đổi tỷ lệ POV', () => {
  const setPov = (participationPct: number, maxPct?: number): BulkChange => ({ kind: 'SET_POV', participationPct, maxPct })
  const povs = [target('P1', 'ACTIVE', 'POV', 20), target('P2', 'PAUSED_USER', 'POV', 10), target('P3', 'COMPLETED', 'POV', 20), target('T1', 'ACTIVE', 'TWAP')]

  it('áp cho các lệnh POV còn hiệu lực được chọn; TWAP và lệnh đã xong bị bỏ qua', () => {
    const plan = planBulkEdit(povs, ['P1', 'P2', 'P3', 'T1'], setPov(8))
    expect(idsOf(plan)).toEqual(['P1', 'P2'])
    expect(skippedIds(plan)).toEqual(['P3', 'T1'])
    expect(plan.skipped.find((item) => item.id === 'T1')?.reason).toContain('POV')
  })

  it('tỷ lệ tham gia vượt trần hiện tại của lệnh nào thì lệnh đó bị bỏ qua, lệnh khác vẫn áp', () => {
    // P1 trần 20 nhận 15; P2 trần 10 không nhận 15.
    const plan = planBulkEdit(povs, ['P1', 'P2'], setPov(15))
    expect(idsOf(plan)).toEqual(['P1'])
    expect(plan.skipped).toEqual([{ id: 'P2', reason: 'Tỷ lệ tham gia vượt trần hiện tại 10%' }])
  })

  it('đổi cả trần cùng lúc thì kiểm theo trần mới', () => {
    expect(idsOf(planBulkEdit(povs, ['P1', 'P2'], setPov(15, 30)))).toEqual(['P1', 'P2'])
  })

  it.each<[string, number, number | undefined, string]>([
    ['0%', 0, undefined, 'từ 1 đến 100'],
    ['101%', 101, undefined, 'từ 1 đến 100'],
    ['số lẻ', 7.5, undefined, 'số nguyên'],
    ['trần ngoài khoảng', 10, 150, 'Tỷ lệ tối đa'],
    ['trần nhỏ hơn tỷ lệ tham gia', 30, 20, 'không được nhỏ hơn'],
  ])('thay đổi không hợp lệ (%s) thì không có thao tác nào', (_label, participation, max, message) => {
    const plan = planBulkEdit(povs, ['P1', 'P2'], setPov(participation, max))
    expect(plan.ops).toEqual([])
    expect(plan.error).toContain(message)
  })

  it('biên: 1% và 100% (đúng trần 100) hợp lệ', () => {
    expect(validatePovChange({ participationPct: 1 })).toBeNull()
    expect(validatePovChange({ participationPct: 100, maxPct: 100 })).toBeNull()
  })
})

describe('executeBulkPlan', () => {
  it('chạy đúng các lệnh trong kế hoạch, theo thứ tự, và không gọi lệnh bị bỏ qua', async () => {
    const plan = planBulkEdit(ORDERS, ['A', 'C', 'B'], { kind: 'PAUSE' })
    const called: string[] = []
    const result = await executeBulkPlan(plan, async (op) => void called.push(op.id))
    expect(called).toEqual(['A', 'B'])
    expect(result).toEqual({ done: ['A', 'B'], failed: [] })
  })

  it('một lệnh bị engine từ chối không dừng các lệnh còn lại', async () => {
    const plan = planBulkEdit(ORDERS, ['A', 'B', 'F'], { kind: 'PAUSE' })
    const result = await executeBulkPlan(plan, async (op) => {
      if (op.id === 'B') throw new Error('Đang trong phiên khóa')
    })
    expect(result.done).toEqual(['A', 'F'])
    expect(result.failed).toEqual([{ id: 'B', message: 'Đang trong phiên khóa' }])
  })
})

describe('applyPovParameters', () => {
  const params = (participation: string, max?: string): StrategyParameter[] => [
    { parameter_code: 'participation_pct', parameter_value: participation, data_type: 'INTEGER' },
    ...(max ? [{ parameter_code: 'max_pct', parameter_value: max, data_type: 'INTEGER' as const }] : []),
  ]

  it('đổi tỷ lệ tham gia, giữ nguyên trần; không sửa mảng đầu vào', () => {
    const input = params('10', '20')
    const result = applyPovParameters(input, { participationPct: 15 })
    expect(result.error).toBeNull()
    expect(result.parameters.map((item) => [item.parameter_code, item.parameter_value])).toEqual([
      ['participation_pct', '15'],
      ['max_pct', '20'],
    ])
    expect(input[0].parameter_value).toBe('10')
  })

  it('đổi cả trần; thêm tham số nếu lệnh chưa có', () => {
    const result = applyPovParameters(params('10'), { participationPct: 12, maxPct: 25 })
    expect(result.parameters.find((item) => item.parameter_code === 'max_pct')?.parameter_value).toBe('25')
  })

  it('từ chối khi tham gia vượt trần hiện tại', () => {
    expect(applyPovParameters(params('10', '20'), { participationPct: 21 }).error).toContain('vượt trần hiện tại 20%')
  })
})

// ===== Tích hợp với engine =====
const TODAY = '2026-11-06'
const quote: SymbolQuote = {
  symbol: 'FPT',
  ref_price: 100_000,
  ceiling_price: 107_000,
  floor_price: 93_000,
  last_price: 100_000,
  indicative_price: null,
  last_qty: 100,
  total_volume: 0,
  bid_price: 99_900,
  ask_price: 100_100,
  tick_direction: 0,
}
const market = (seconds: number, totalVolume = 0): MarketState => ({
  trading_date: TODAY,
  sim_seconds: seconds,
  quote_age_seconds: 0,
  session: getSessionAt(seconds),
  speed: 1,
  quotes: [{ ...quote, total_volume: totalVolume }],
})
const povRequest = (id: string, pct: number, max: number): CreateOrderRequest => ({
  client_request_id: id,
  account_no: '058C123456',
  symbol: 'FPT',
  side: 'BUY',
  total_qty: 50_000,
  limit_price: 99_000,
  strategy_type: 'POV',
  persistence_mode: 'DAY',
  valid_to: null,
  parameters: [
    { parameter_code: 'participation_pct', parameter_value: String(pct), data_type: 'INTEGER' },
    { parameter_code: 'max_pct', parameter_value: String(max), data_type: 'INTEGER' },
  ],
})
const pctOf = (engine: OrderEngine, id: string, code: string) => engine.getParameters(id).find((item) => item.parameter_code === code)?.parameter_value

describe('sửa hàng loạt trên engine (POV)', () => {
  it('đổi tỷ lệ cho đúng các lệnh được chọn, lệnh không chọn giữ nguyên', async () => {
    const engine = createOrderEngine({ random: () => 0.5 })
    engine.onMarketTick(market(36_000))
    const [a, b, c] = ['a', 'b', 'c'].map((key) => engine.createOrder(povRequest(key, 10, 20), 'tester').parent_order_id)
    const orders: BulkTarget[] = [a, b, c].map((id) => target(id, engine.getOrder(id).status, 'POV', 20))

    const plan = planBulkEdit(orders, [a, c], { kind: 'SET_POV', participationPct: 15, maxPct: 30 })
    const result = await executeBulkPlan(plan, async (op) => {
      if (op.change.kind === 'SET_POV') engine.updateAlgoParameters(op.id, { participationPct: op.change.participationPct, maxPct: op.change.maxPct }, 'tester')
    })

    expect(result.done).toEqual([a, c])
    expect([a, c].map((id) => [pctOf(engine, id, 'participation_pct'), pctOf(engine, id, 'max_pct')])).toEqual([['15', '30'], ['15', '30']])
    expect([pctOf(engine, b, 'participation_pct'), pctOf(engine, b, 'max_pct')]).toEqual(['10', '20'])
    expect(engine.getOrder(b).version).toBe(1)
    expect(engine.getOrder(a).version).toBe(2)
    expect(engine.getEvents(a).some((event) => event.action === 'MODIFY' && event.new_value?.includes('"participation_pct":"15"'))).toBe(true)
  })

  it('tỷ lệ mới có hiệu lực ở nhịp kế tiếp: thị trường khớp 100.000 CP thì lệnh 10% gửi 10.000, lệnh đã đổi 20% gửi 20.000', () => {
    const engine = createOrderEngine({ random: () => 0.5 })
    engine.onMarketTick(market(36_000))
    const low = engine.createOrder(povRequest('low', 10, 30), 'tester').parent_order_id
    const high = engine.createOrder(povRequest('high', 10, 30), 'tester').parent_order_id
    engine.onMarketTick(market(36_001, 0)) // mốc KL thị trường ban đầu
    engine.updateAlgoParameters(high, { participationPct: 20 }, 'tester')
    engine.onMarketTick(market(36_002, 100_000))

    const sent = (id: string) => engine.getChildren(id).reduce((sum, child) => sum + child.quantity, 0)
    expect(sent(low)).toBe(10_000)
    expect(sent(high)).toBe(20_000)
  })

  it('engine từ chối: lệnh không phải POV, lệnh đã kết thúc, tỷ lệ vượt trần', () => {
    const engine = createOrderEngine({ random: () => 0.5 })
    engine.onMarketTick(market(36_000))
    const pov = engine.createOrder(povRequest('p', 10, 20), 'tester').parent_order_id
    const iceberg = engine.createOrder(
      { ...povRequest('i', 10, 20), strategy_type: 'ICEBERG', parameters: [{ parameter_code: 'slice_qty', parameter_value: '300', data_type: 'INTEGER' }] },
      'tester',
    ).parent_order_id

    expect(() => engine.updateAlgoParameters(iceberg, { participationPct: 5 }, 'tester')).toThrow('Chỉ lệnh POV')
    expect(() => engine.updateAlgoParameters(pov, { participationPct: 25 }, 'tester')).toThrow('vượt trần')
    expect(() => engine.updateAlgoParameters(pov, { participationPct: 0 }, 'tester')).toThrow('từ 1 đến 100')
    engine.cancelOrder(pov, 'tester')
    expect(() => engine.updateAlgoParameters(pov, { participationPct: 5 }, 'tester')).toThrow('đã kết thúc')
  })
})
