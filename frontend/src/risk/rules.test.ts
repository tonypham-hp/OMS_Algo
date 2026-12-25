import { describe, expect, it } from 'vitest'
import { ruleMessage } from '@/explain/reasons'
import {
  checkBuyingPower,
  checkMaxOpenOrdersPerAccount,
  checkMaxOpenOrdersPerSymbol,
  checkMaxOrderValue,
  checkMaxSymbolQty,
  checkPositionConcentration,
} from './rules'
import type { RiskContext, RiskOpenOrder, RiskOrder, RiskPosition, RiskStatus } from './types'

const ACCOUNT = '058C000001'
const OTHER_ACCOUNT = '058C000002'

const LIMITS = {
  maxOrderValue: 1_000_000,
  maxQtyPerSymbol: 1_000,
  maxConcentrationPct: 40,
  maxOpenOrdersPerSymbol: 3,
  maxOpenOrdersPerAccount: 5,
  warnRatio: 0.8,
}

function context(overrides: Partial<RiskContext> = {}): RiskContext {
  return { limits: LIMITS, openOrders: [], positions: [], prices: { FPT: 100, HPG: 50 }, availableCash: 1_000_000, ...overrides }
}

const order = (overrides: Partial<RiskOrder> = {}): RiskOrder => ({ account_no: ACCOUNT, symbol: 'FPT', side: 'BUY', qty: 100, price: 100, ...overrides })

function open(overrides: Partial<RiskOpenOrder> = {}): RiskOpenOrder {
  return { account_no: ACCOUNT, symbol: 'FPT', side: 'BUY', total_qty: 100, executed_qty: 0, limit_price: 100, status: 'ACTIVE', ...overrides }
}

const position = (overrides: Partial<RiskPosition> = {}): RiskPosition => ({ account_no: ACCOUNT, symbol: 'FPT', qty: 1_000, avg_cost: 90, ...overrides })

interface Case {
  name: string
  status: RiskStatus
  order?: Partial<RiskOrder>
  ctx?: Partial<RiskContext>
}

function runTable(check: (order: RiskOrder, ctx: RiskContext) => ReturnType<typeof checkMaxOrderValue>, code: string, cases: Case[]) {
  it.each(cases)('$name → $status', ({ status, order: orderOverrides, ctx }) => {
    const result = check(order(orderOverrides), context(ctx))
    expect(result.status).toBe(status)
    if (status === 'pass') {
      expect(result.violation).toBeNull()
    } else {
      expect(result.violation?.code).toBe(code)
      expect(result.violation?.severity).toBe(status === 'fail' ? 'error' : 'warn')
      // Mọi mã đều có câu tiếng Việt (dùng chung RULE_REASONS của src/explain).
      expect(ruleMessage(result.violation!)).toMatch(/\S/)
    }
  })
}

describe('luật 1: hạn mức giá trị lệnh', () => {
  // Giá 100, hạn mức 1.000.000, cảnh báo khi dùng quá 80%.
  runTable(checkMaxOrderValue, 'RISK_MAX_ORDER_VALUE', [
    { name: 'dùng 70%', status: 'pass', order: { qty: 7_000 } },
    { name: 'đúng 80% chưa quá ngưỡng cảnh báo', status: 'pass', order: { qty: 8_000 } },
    { name: 'vừa quá 80%', status: 'warn', order: { qty: 8_100 } },
    { name: 'đúng hạn mức vẫn đạt (hạn mức là mức tối đa)', status: 'warn', order: { qty: 10_000 } },
    { name: 'vượt hạn mức 1 đơn vị KL', status: 'fail', order: { qty: 10_001 } },
    { name: 'vượt rõ', status: 'fail', order: { qty: 50_000 } },
    { name: 'lệnh bán cũng bị giới hạn giá trị', status: 'fail', order: { side: 'SELL', qty: 20_000 } },
    { name: 'KL hoặc giá không hợp lệ coi là 0', status: 'pass', order: { qty: Number.NaN } },
  ])

  it('câu lý do có số cụ thể của lệnh và hạn mức', () => {
    const { violation } = checkMaxOrderValue(order({ qty: 20_000 }), context())
    expect(ruleMessage(violation!)).toBe('Giá trị lệnh 2.000.000 đ vượt hạn mức tối đa 1.000.000 đ/lệnh.')
  })

  it('hạn mức là tham số: đổi hạn mức thì kết quả đổi theo', () => {
    const big = { ...LIMITS, maxOrderValue: 100_000_000 }
    expect(checkMaxOrderValue(order({ qty: 20_000 }), context({ limits: big })).status).toBe('pass')
  })
})

describe('luật 2: hạn mức khối lượng theo mã, cộng dồn lệnh đang mở', () => {
  // Lệnh đang mở cùng mã, cùng chiều: còn 300 CP (400 - đã khớp 100). Các lệnh dưới đây KHÔNG được cộng dồn.
  const ignored: RiskOpenOrder[] = [
    open({ side: 'SELL', total_qty: 500 }),
    open({ account_no: OTHER_ACCOUNT, total_qty: 900 }),
    open({ status: 'CANCELLED', total_qty: 900 }),
    open({ status: 'COMPLETED', total_qty: 900, executed_qty: 900 }),
    open({ symbol: 'HPG', total_qty: 900 }),
  ]
  const openOrders = [open({ total_qty: 400, executed_qty: 100 }), ...ignored]
  runTable(checkMaxSymbolQty, 'RISK_MAX_SYMBOL_QTY', [
    { name: 'không có lệnh đang mở, 500 CP', status: 'pass', order: { qty: 500 }, ctx: { openOrders: [] } },
    { name: 'cộng dồn 300 + 500 = 800 (đúng 80%)', status: 'pass', order: { qty: 500 }, ctx: { openOrders } },
    { name: 'cộng dồn 801 (quá 80%)', status: 'warn', order: { qty: 501 }, ctx: { openOrders } },
    { name: 'cộng dồn đúng hạn mức 1.000', status: 'warn', order: { qty: 700 }, ctx: { openOrders } },
    { name: 'cộng dồn 1.001 (vượt 1 CP)', status: 'fail', order: { qty: 701 }, ctx: { openOrders } },
    { name: 'riêng lệnh mới đã vượt', status: 'fail', order: { qty: 2_000 }, ctx: { openOrders: [] } },
    { name: 'chiều bán chỉ cộng dồn lệnh bán (500 treo + 300 = 800)', status: 'pass', order: { side: 'SELL', qty: 300 }, ctx: { openOrders } },
  ])

  it('câu lý do nêu phần cộng dồn từ lệnh đang mở', () => {
    const { violation } = checkMaxSymbolQty(order({ qty: 701 }), context({ openOrders }))
    expect(ruleMessage(violation!)).toContain('cộng dồn 1.001 CP (lệnh này 701 CP, lệnh đang mở 300 CP)')
  })
})

describe('luật 3: tập trung vị thế theo % danh mục', () => {
  // Danh mục: FPT 1.000 CP × giá 100 = 100.000 + tiền 900.000 = 1.000.000. Hạn mức tập trung 40%.
  const base: Partial<RiskContext> = { positions: [position()], availableCash: 900_000 }
  runTable(checkPositionConcentration, 'RISK_POSITION_CONCENTRATION', [
    { name: 'sau lệnh 30%', status: 'pass', order: { qty: 2_000 }, ctx: base },
    { name: 'sau lệnh 32% (đúng 80% hạn mức)', status: 'pass', order: { qty: 2_200 }, ctx: base },
    { name: 'sau lệnh 35% (quá 80% hạn mức)', status: 'warn', order: { qty: 2_500 }, ctx: base },
    { name: 'đúng 40% vẫn đạt', status: 'warn', order: { qty: 3_000 }, ctx: base },
    { name: 'vượt 40% một chút', status: 'fail', order: { qty: 3_001 }, ctx: base },
    { name: 'vượt rõ', status: 'fail', order: { qty: 9_000 }, ctx: base },
    {
      name: 'tính cả phần mua đang treo (1.000 + 1.000 treo + 1.000 mới = 30%)',
      status: 'pass',
      order: { qty: 1_000 },
      ctx: { ...base, openOrders: [open({ total_qty: 1_000 })] },
    },
    {
      name: 'phần mua đang treo làm vượt',
      status: 'fail',
      order: { qty: 2_000 },
      ctx: { ...base, openOrders: [open({ total_qty: 1_001 })] },
    },
    { name: 'lệnh bán không bao giờ vi phạm', status: 'pass', order: { side: 'SELL', qty: 1_000 }, ctx: base },
    {
      name: 'vị thế của tài khoản khác không tính',
      status: 'pass',
      order: { qty: 2_000 },
      ctx: { positions: [position({ account_no: OTHER_ACCOUNT, qty: 100_000 })], availableCash: 1_000_000 },
    },
    { name: 'danh mục trống: mua là 100% một mã', status: 'fail', order: { qty: 10 }, ctx: { positions: [], availableCash: 0 } },
  ])

  it('báo tỷ trọng đã tính trong kết quả', () => {
    const result = checkPositionConcentration(order({ qty: 3_000 }), context(base))
    expect(result.used).toBe(40)
    expect(result.limit).toBe(40)
  })

  it('không có giá khớp thì định giá vị thế theo giá vốn', () => {
    const result = checkPositionConcentration(order({ qty: 0, price: 0 }), context({ ...base, prices: {} }))
    // Không có giá nào: vị thế đang giữ được định giá theo giá vốn 90 (9,09% của 90.000 + 900.000 tiền).
    expect(result.used).toBeCloseTo((1_000 * 90 * 100) / (1_000 * 90 + 900_000), 1)
    const sell = checkPositionConcentration(order({ side: 'SELL', qty: 100, price: 0 }), context({ ...base, prices: {} }))
    expect(sell.used).toBeCloseTo((1_000 * 90 * 100) / (1_000 * 90 + 900_000), 1)
  })
})

describe('luật 4a: số lệnh đang mở theo mã', () => {
  // Hạn mức 3 lệnh/mã. Lệnh mới tính thêm 1.
  const two = [open(), open()]
  const noise = [
    open({ symbol: 'HPG' }),
    open({ account_no: OTHER_ACCOUNT }),
    open({ status: 'COMPLETED' }),
    open({ status: 'EXPIRED' }),
    open({ status: 'CANCELLED' }),
  ]
  runTable(checkMaxOpenOrdersPerSymbol, 'RISK_MAX_OPEN_ORDERS_SYMBOL', [
    { name: 'chưa có lệnh nào → 1/3', status: 'pass', ctx: { openOrders: [] } },
    { name: 'đang có 1 → 2/3', status: 'pass', ctx: { openOrders: [open()] } },
    { name: 'đang có 2 → 3/3 đúng hạn mức vẫn đạt', status: 'warn', ctx: { openOrders: two } },
    { name: 'đang có 3 → 4/3 vượt', status: 'fail', ctx: { openOrders: [...two, open()] } },
    { name: 'lệnh mã khác, tài khoản khác, đã kết thúc không tính', status: 'pass', ctx: { openOrders: [...two.slice(0, 1), ...noise] } },
    { name: 'lệnh tạm dừng và chờ hủy vẫn tính', status: 'fail', ctx: { openOrders: [open({ status: 'PAUSED_USER' }), open({ status: 'PAUSED_SYSTEM' }), open({ status: 'CANCEL_PENDING' })] } },
    { name: 'lệnh thăm dò KL 0 không tính thêm lệnh', status: 'warn', order: { qty: 0 }, ctx: { openOrders: [...two, open()] } },
  ])
})

describe('luật 4b: số lệnh đang mở theo tài khoản', () => {
  // Hạn mức 5 lệnh/tài khoản, tính mọi mã của tài khoản đặt lệnh.
  const mixed = (count: number) => Array.from({ length: count }, (_, index) => open({ symbol: index % 2 === 0 ? 'FPT' : 'HPG' }))
  runTable(checkMaxOpenOrdersPerAccount, 'RISK_MAX_OPEN_ORDERS_ACCOUNT', [
    { name: 'đang có 2 → 3/5', status: 'pass', ctx: { openOrders: mixed(2) } },
    { name: 'đang có 3 → 4/5 (đúng 80%)', status: 'pass', ctx: { openOrders: mixed(3) } },
    { name: 'đang có 4 → 5/5 đúng hạn mức vẫn đạt', status: 'warn', ctx: { openOrders: mixed(4) } },
    { name: 'đang có 5 → 6/5 vượt', status: 'fail', ctx: { openOrders: mixed(5) } },
    { name: 'lệnh của tài khoản khác không tính', status: 'pass', ctx: { openOrders: Array.from({ length: 9 }, () => open({ account_no: OTHER_ACCOUNT })) } },
  ])
})

describe('luật 5: sức mua', () => {
  // Tiền khả dụng 1.000.000, giá 100. Lệnh mua đang treo giữ tiền; lệnh bán thì không.
  runTable(checkBuyingPower, 'RISK_BUYING_POWER', [
    { name: 'dùng 50%', status: 'pass', order: { qty: 5_000 } },
    { name: 'đúng 80%', status: 'pass', order: { qty: 8_000 } },
    { name: 'quá 80%', status: 'warn', order: { qty: 8_100 } },
    { name: 'đúng bằng tiền khả dụng vẫn đạt', status: 'warn', order: { qty: 10_000 } },
    { name: 'thiếu 100 đồng', status: 'fail', order: { qty: 10_001 } },
    { name: 'lệnh bán không cần sức mua', status: 'pass', order: { side: 'SELL', qty: 999_999 } },
    {
      name: 'trừ lệnh mua treo: 200.000 treo + 800.000 mới = đúng khả dụng',
      status: 'warn',
      order: { qty: 8_000 },
      ctx: { openOrders: [open({ total_qty: 2_000 })] },
    },
    {
      name: 'trừ lệnh mua treo: thiếu 100 đồng',
      status: 'fail',
      order: { qty: 8_001 },
      ctx: { openOrders: [open({ total_qty: 2_000 })] },
    },
    {
      name: 'chỉ trừ phần còn lại chưa khớp (500 CP treo = 50.000 đ)',
      status: 'pass',
      order: { qty: 7_000 },
      ctx: { openOrders: [open({ total_qty: 2_000, executed_qty: 1_500 })] },
    },
    {
      name: 'lệnh bán đang treo không giữ tiền',
      status: 'pass',
      order: { qty: 8_000 },
      ctx: { openOrders: [open({ side: 'SELL', total_qty: 5_000 })] },
    },
    {
      name: 'lệnh mua treo không có giá giới hạn: lấy giá khớp gần nhất',
      status: 'fail',
      order: { qty: 8_001 },
      ctx: { openOrders: [open({ limit_price: null, total_qty: 2_000 })] },
    },
    { name: 'hết tiền', status: 'fail', order: { qty: 1 }, ctx: { availableCash: 0 } },
  ])

  it('câu lý do nêu số tiền đang treo', () => {
    const { violation } = checkBuyingPower(order({ qty: 8_001 }), context({ openOrders: [open({ total_qty: 2_000 })] }))
    expect(ruleMessage(violation!)).toBe(
      'Không đủ sức mua: lệnh này 800.100 đ cộng 200.000 đ đang treo ở lệnh mua khác, cần 1.000.100 đ, khả dụng 1.000.000 đ.',
    )
  })
})
