import { describe, expect, it } from 'vitest'
import { DEFAULT_RISK_LIMITS } from './defaultLimits'
import { RISK_RULES, measureRiskUsage, runBasketRiskChecks, runRiskChecks } from './runRiskChecks'
import type { RiskContext, RiskOpenOrder, RiskOrder } from './types'

const ACCOUNT = '058C000001'

const LIMITS = {
  maxOrderValue: 1_000_000,
  maxQtyPerSymbol: 1_000,
  maxConcentrationPct: 40,
  maxOpenOrdersPerSymbol: 3,
  maxOpenOrdersPerAccount: 5,
  warnRatio: 0.8,
}

const ctx = (overrides: Partial<RiskContext> = {}): RiskContext => ({
  limits: LIMITS,
  openOrders: [],
  positions: [],
  prices: { FPT: 100, HPG: 50 },
  availableCash: 10_000_000,
  ...overrides,
})
const order = (overrides: Partial<RiskOrder> = {}): RiskOrder => ({ account_no: ACCOUNT, symbol: 'FPT', side: 'BUY', qty: 100, price: 100, ...overrides })
const open = (overrides: Partial<RiskOpenOrder> = {}): RiskOpenOrder => ({
  account_no: ACCOUNT,
  symbol: 'FPT',
  side: 'BUY',
  total_qty: 100,
  executed_qty: 0,
  limit_price: 100,
  status: 'ACTIVE',
  ...overrides,
})

const codes = (violations: { code: string }[]) => violations.map((violation) => violation.code)

describe('runRiskChecks: gom kết quả của mọi luật', () => {
  // `fails` và `warns` là mã lý do mong đợi, đúng thứ tự chạy của các luật.
  const cases: Array<{ name: string; order?: Partial<RiskOrder>; ctx?: Partial<RiskContext>; blocked: boolean; fails: string[]; warns: string[] }> = [
    { name: 'lệnh nhỏ, mọi luật đạt', blocked: false, fails: [], warns: [] },
    {
      name: 'chỉ vượt giá trị lệnh',
      order: { qty: 500, price: 2_500 },
      ctx: { availableCash: 100_000_000 },
      blocked: true,
      fails: ['RISK_MAX_ORDER_VALUE'],
      warns: [],
    },
    {
      name: 'vượt cùng lúc giá trị, khối lượng, tập trung và sức mua: báo đủ cả bốn',
      order: { qty: 20_000, price: 100 },
      ctx: { availableCash: 500_000 },
      blocked: true,
      fails: ['RISK_MAX_ORDER_VALUE', 'RISK_MAX_SYMBOL_QTY', 'RISK_POSITION_CONCENTRATION', 'RISK_BUYING_POWER'],
      warns: [],
    },
    {
      name: 'chỉ vượt số lệnh đang mở của mã',
      ctx: { openOrders: [open(), open(), open()] },
      blocked: true,
      fails: ['RISK_MAX_OPEN_ORDERS_SYMBOL'],
      warns: [],
    },
    {
      name: 'chỉ vượt số lệnh của tài khoản (nhiều mã)',
      ctx: { openOrders: [open({ symbol: 'HPG' }), open({ symbol: 'HPG' }), open({ symbol: 'HPG' }), open({ symbol: 'VNM' }), open({ symbol: 'VNM' })] },
      blocked: true,
      fails: ['RISK_MAX_OPEN_ORDERS_ACCOUNT'],
      warns: [],
    },
    {
      name: 'chỉ cảnh báo mềm (giá trị lệnh 90% hạn mức): không chặn',
      order: { qty: 900, price: 1_000 },
      ctx: { availableCash: 100_000_000, positions: [{ account_no: ACCOUNT, symbol: 'HPG', qty: 1_000_000, avg_cost: 50 }] },
      blocked: false,
      fails: [],
      warns: ['RISK_MAX_ORDER_VALUE', 'RISK_MAX_SYMBOL_QTY'],
    },
    {
      name: 'vượt khối lượng mã đúng 1 CP: chặn',
      order: { qty: 1_001, price: 100 },
      blocked: true,
      fails: ['RISK_MAX_SYMBOL_QTY'],
      warns: [],
    },
    {
      name: 'lệnh bán không dính sức mua và tập trung',
      order: { side: 'SELL', qty: 100 },
      ctx: { availableCash: 0 },
      blocked: false,
      fails: [],
      warns: [],
    },
  ]

  it.each(cases)('$name', ({ order: orderOverrides, ctx: ctxOverrides, blocked, fails, warns }) => {
    const report = runRiskChecks(order(orderOverrides), ctx(ctxOverrides))
    expect(report.blocked).toBe(blocked)
    expect(codes(report.failures)).toEqual(fails)
    expect(codes(report.warnings)).toEqual(warns)
    expect(report.failures.every((violation) => violation.severity === 'error')).toBe(true)
    expect(report.warnings.every((violation) => violation.severity === 'warn')).toBe(true)
  })

  it('luôn chạy đủ mọi luật theo thứ tự cố định, kể cả khi luật đầu không đạt', () => {
    const report = runRiskChecks(order({ qty: 50_000 }), ctx())
    expect(report.results.map((result) => result.rule)).toEqual([
      'MAX_ORDER_VALUE',
      'MAX_SYMBOL_QTY',
      'POSITION_CONCENTRATION',
      'MAX_OPEN_ORDERS_SYMBOL',
      'MAX_OPEN_ORDERS_ACCOUNT',
      'BUYING_POWER',
    ])
    expect(report.results).toHaveLength(RISK_RULES.length)
    expect(report.results[0].status).toBe('fail')
    expect(report.results[1].status).toBe('fail')
  })

  it('là hàm thuần: gọi hai lần cho cùng kết quả và không đổi dữ liệu đầu vào', () => {
    const input = ctx({ openOrders: [open()] })
    const snapshot = JSON.stringify(input)
    const first = runRiskChecks(order(), input)
    const second = runRiskChecks(order(), input)
    expect(second).toEqual(first)
    expect(JSON.stringify(input)).toBe(snapshot)
  })

  it('chạy được với hạn mức mặc định của ứng dụng', () => {
    const report = runRiskChecks(order(), ctx({ limits: DEFAULT_RISK_LIMITS }))
    expect(report.blocked).toBe(false)
  })
})

describe('runBasketRiskChecks: các chân cộng dồn vào nhau', () => {
  it('mỗi chân đạt riêng nhưng chân thứ ba làm vượt hạn mức khối lượng của mã', () => {
    const legs = [order({ qty: 400 }), order({ qty: 400 }), order({ qty: 400 })]
    const report = runBasketRiskChecks(legs, ctx())
    expect(report.legs.map((leg) => leg.blocked)).toEqual([false, false, true])
    expect(codes(report.legs[2].failures)).toEqual(['RISK_MAX_SYMBOL_QTY'])
    expect(report.blocked).toBe(true)
    expect(report.totalValue).toBe(120_000)
  })

  it('chân không đạt không cộng dồn: các chân sau vẫn được xét đúng', () => {
    // Chân 2 (1.500 CP) vượt hạn mức mã; nếu nó được cộng dồn thì chân 3 cũng sẽ vượt.
    const report = runBasketRiskChecks([order({ qty: 400 }), order({ qty: 1_500 }), order({ qty: 400 })], ctx())
    expect(report.legs.map((leg) => leg.blocked)).toEqual([false, true, false])
  })

  it('sức mua tính cho cả rổ', () => {
    const legs = [order({ symbol: 'HPG', qty: 600, price: 50 }), order({ symbol: 'FPT', qty: 300, price: 100 })]
    // Nới hạn mức tập trung để chỉ còn sức mua quyết định.
    const wide = { ...LIMITS, maxConcentrationPct: 100 }
    const ok = runBasketRiskChecks(legs, ctx({ limits: wide, availableCash: 60_000 }))
    expect(ok.blocked).toBe(false)
    const short = runBasketRiskChecks(legs, ctx({ limits: wide, availableCash: 59_999 }))
    expect(codes(short.legs[1].failures)).toContain('RISK_BUYING_POWER')
  })

  it('rổ rỗng không bị chặn', () => {
    expect(runBasketRiskChecks([], ctx())).toEqual({ blocked: false, legs: [], totalValue: 0 })
  })

  it('không đổi danh sách lệnh đang mở của ngữ cảnh', () => {
    const input = ctx({ openOrders: [open()] })
    runBasketRiskChecks([order(), order()], input)
    expect(input.openOrders).toHaveLength(1)
  })
})

describe('measureRiskUsage: mức đang dùng không có lệnh mới', () => {
  it('trả đủ các luật; lệnh thăm dò không tính thêm một lệnh vào số lệnh đang mở', () => {
    const results = measureRiskUsage(ACCOUNT, 'FPT', ctx({ openOrders: [open(), open()] }))
    expect(results).toHaveLength(RISK_RULES.length)
    const bySymbol = results.find((result) => result.rule === 'MAX_OPEN_ORDERS_SYMBOL')!
    expect(bySymbol.used).toBe(2)
    expect(bySymbol.limit).toBe(3)
  })

  it('đo cả khối lượng đang treo và tiền đang giữ', () => {
    const results = measureRiskUsage(ACCOUNT, 'FPT', ctx({ openOrders: [open({ total_qty: 500 })], availableCash: 1_000_000 }))
    expect(results.find((result) => result.rule === 'MAX_SYMBOL_QTY')!.used).toBe(500)
    expect(results.find((result) => result.rule === 'BUYING_POWER')!.used).toBe(50_000)
  })
})
