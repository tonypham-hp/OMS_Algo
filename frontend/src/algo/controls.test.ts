import { describe, expect, it } from 'vitest'
import type { CreateOrderRequest, MarketState, ParentOrderStatus, StrategyParameter, SymbolQuote } from '@/types'
import { getSessionAt } from '@/utils/hose'
import { createOrderEngine, isChildLive, type OrderEngine } from '@/mocks/engine'
import { algoActionAvailability, generatesChildren, statusAfter, type AlgoAction } from './controls'

// ===== Luật thuần: thao tác nào được phép ở trạng thái nào =====
describe('algoActionAvailability / statusAfter', () => {
  const STATUSES: ParentOrderStatus[] = ['DRAFT', 'ACTIVE', 'PARTIALLY_EXECUTED', 'PAUSED_USER', 'PAUSED_SYSTEM', 'CANCEL_PENDING', 'COMPLETED', 'CANCELLED', 'EXPIRED']

  // [trạng thái, được tạm dừng, được tiếp tục, được kết thúc]
  it.each<[ParentOrderStatus, boolean, boolean, boolean]>([
    ['ACTIVE', true, false, true],
    ['PARTIALLY_EXECUTED', true, false, true],
    ['PAUSED_USER', false, true, true],
    ['PAUSED_SYSTEM', false, false, true],
    ['CANCEL_PENDING', false, false, false],
    ['COMPLETED', false, false, false],
    ['CANCELLED', false, false, false],
    ['EXPIRED', false, false, false],
  ])('%s: tạm dừng=%s, tiếp tục=%s, kết thúc=%s', (status, pause, resume, terminate) => {
    expect(algoActionAvailability({ status }, 'PAUSE').allowed).toBe(pause)
    expect(algoActionAvailability({ status }, 'RESUME').allowed).toBe(resume)
    expect(algoActionAvailability({ status }, 'TERMINATE').allowed).toBe(terminate)
  })

  it('thao tác bị khóa luôn có lý do để hiện cho người dùng', () => {
    for (const status of STATUSES) {
      for (const action of ['PAUSE', 'RESUME', 'TERMINATE'] as AlgoAction[]) {
        const result = algoActionAvailability({ status }, action)
        if (!result.allowed) expect(result.reason, `${status}/${action}`).toBeTruthy()
      }
    }
  })

  it('hệ thống tạm dừng thì không tiếp tục trực tiếp (phải để vận hành mở lại)', () => {
    expect(algoActionAvailability({ status: 'PAUSED_SYSTEM' }, 'RESUME').reason).toContain('vận hành')
  })

  it.each<[string, ParentOrderStatus, number, AlgoAction, ParentOrderStatus | null]>([
    ['tạm dừng lệnh đang chạy', 'ACTIVE', 0, 'PAUSE', 'PAUSED_USER'],
    ['tiếp tục khi chưa khớp gì → ACTIVE', 'PAUSED_USER', 0, 'RESUME', 'ACTIVE'],
    ['tiếp tục khi đã khớp một phần → PARTIALLY_EXECUTED', 'PAUSED_USER', 2_000, 'RESUME', 'PARTIALLY_EXECUTED'],
    ['kết thúc sớm → CANCELLED', 'PARTIALLY_EXECUTED', 2_000, 'TERMINATE', 'CANCELLED'],
    ['kết thúc lệnh đang tạm dừng → CANCELLED', 'PAUSED_USER', 0, 'TERMINATE', 'CANCELLED'],
    ['thao tác không được phép → null', 'COMPLETED', 6_000, 'PAUSE', null],
    ['tiếp tục lệnh đang chạy → null', 'ACTIVE', 0, 'RESUME', null],
  ])('statusAfter: %s', (_label, status, executed_qty, action, expected) => {
    expect(statusAfter({ status, executed_qty, total_qty: 6_000 }, action)).toBe(expected)
  })

  it('chỉ lệnh đang chạy mới sinh lệnh con', () => {
    expect(STATUSES.filter(generatesChildren)).toEqual(['ACTIVE', 'PARTIALLY_EXECUTED'])
  })
})

// ===== Tích hợp với engine: thao tác thật đổi trạng thái và dừng/tiếp tục sinh lệnh con =====
const TODAY = '2026-11-06'
const at = (hour: number, minute: number) => hour * 3600 + minute * 60

function quote(last = 100_000): SymbolQuote {
  return {
    symbol: 'FPT',
    ref_price: 100_000,
    ceiling_price: 107_000,
    floor_price: 93_000,
    last_price: last,
    indicative_price: null,
    last_qty: 100,
    total_volume: 0,
    bid_price: last - 100,
    ask_price: last + 100,
    tick_direction: 0,
  }
}

function market(seconds: number): MarketState {
  return { trading_date: TODAY, sim_seconds: seconds, quote_age_seconds: 0, session: getSessionAt(seconds), speed: 1, quotes: [quote()] }
}

const param = (parameter_code: string, parameter_value: string, data_type: 'INTEGER' | 'TIME'): StrategyParameter => ({ parameter_code, parameter_value, data_type })

function twapRequest(): CreateOrderRequest {
  return {
    client_request_id: 'req',
    account_no: '058C123456',
    symbol: 'FPT',
    side: 'BUY',
    total_qty: 6_000,
    // Giá mua 99.000 thấp hơn giá thị trường 100.000: lệnh con không tự khớp, tiến độ chỉ nhích khi test cho khớp.
    limit_price: 99_000,
    strategy_type: 'TWAP',
    persistence_mode: 'DAY',
    valid_to: null,
    parameters: [param('start_time', '10:00', 'TIME'), param('end_time', '11:00', 'TIME'), param('interval_min', '10', 'INTEGER')],
  }
}

function startedTwap() {
  const engine: OrderEngine = createOrderEngine({ random: () => 0.5 })
  engine.onMarketTick(market(at(10, 0)))
  const id = engine.createOrder(twapRequest(), 'tester').parent_order_id
  engine.onMarketTick(market(at(10, 0) + 1))
  return { engine, id }
}

const live = (engine: OrderEngine, id: string) => engine.getChildren(id).filter((child) => isChildLive(child.status))

describe('Pause / Resume / Terminate trên engine (TWAP)', () => {
  it('đang chạy: sinh lệnh con đầu tiên theo lịch (1.000 CP)', () => {
    const { engine, id } = startedTwap()
    expect(engine.getOrder(id).status).toBe('ACTIVE')
    expect(engine.getChildren(id).map((child) => child.quantity)).toEqual([1_000])
  })

  it('Tạm dừng: trạng thái PAUSED_USER, hủy lệnh con đang chờ, và KHÔNG sinh lệnh con mới dù qua nhiều chu kỳ', () => {
    const { engine, id } = startedTwap()
    engine.pauseOrder(id, 'tester')
    expect(engine.getOrder(id).status).toBe('PAUSED_USER')
    expect(live(engine, id)).toHaveLength(0)
    const before = engine.getChildren(id).length

    for (const minute of [10, 20, 30]) engine.onMarketTick(market(at(10, minute)))
    expect(engine.getChildren(id)).toHaveLength(before)
    expect(engine.getOrder(id).status).toBe('PAUSED_USER')
  })

  it('Tiếp tục: về ACTIVE và sinh lại lệnh con, bù phần lịch đã trôi qua trong lúc dừng', () => {
    const { engine, id } = startedTwap()
    engine.pauseOrder(id, 'tester')
    engine.onMarketTick(market(at(10, 25)))
    const before = engine.getChildren(id).length

    engine.resumeOrder(id, 'tester')
    expect(engine.getOrder(id).status).toBe('ACTIVE')
    engine.onMarketTick(market(at(10, 26)))
    // 10:26 là chu kỳ thứ 3: kỳ vọng lũy kế 3.000, chưa khớp gì nên lệnh con mới = 3.000.
    expect(engine.getChildren(id)).toHaveLength(before + 1)
    expect(engine.getChildren(id).at(-1)?.quantity).toBe(3_000)
  })

  it('Tiếp tục khi đã khớp một phần: về PARTIALLY_EXECUTED', () => {
    const { engine, id } = startedTwap()
    const [child] = engine.getChildren(id)
    engine.applyExecution({ child_order_id: child.child_order_id, exchange_match_id: 'M1', price: 99_000, qty: 400 })
    engine.pauseOrder(id, 'tester')
    engine.resumeOrder(id, 'tester')
    expect(engine.getOrder(id).executed_qty).toBe(400)
    expect(engine.getOrder(id).status).toBe('PARTIALLY_EXECUTED')
  })

  it('Kết thúc sớm: CANCELLED, hủy lệnh con đang chờ, giữ phần đã khớp và không sinh lệnh con nữa', () => {
    const { engine, id } = startedTwap()
    const [child] = engine.getChildren(id)
    engine.applyExecution({ child_order_id: child.child_order_id, exchange_match_id: 'M1', price: 99_000, qty: 400 })

    engine.cancelOrder(id, 'tester')
    expect(engine.getOrder(id).status).toBe('CANCELLED')
    expect(engine.getOrder(id).executed_qty).toBe(400)
    expect(live(engine, id)).toHaveLength(0)
    const before = engine.getChildren(id).length

    for (const minute of [10, 20, 30]) engine.onMarketTick(market(at(10, minute)))
    expect(engine.getChildren(id)).toHaveLength(before)
    expect(engine.getOrder(id).status).toBe('CANCELLED')
  })

  it('Kết thúc sớm cả lệnh đang tạm dừng', () => {
    const { engine, id } = startedTwap()
    engine.pauseOrder(id, 'tester')
    engine.cancelOrder(id, 'tester')
    expect(engine.getOrder(id).status).toBe('CANCELLED')
  })

  it('thao tác sai trạng thái bị engine từ chối (khớp bảng luật thuần)', () => {
    const { engine, id } = startedTwap()
    expect(() => engine.resumeOrder(id, 'tester')).toThrow()
    engine.cancelOrder(id, 'tester')
    expect(() => engine.pauseOrder(id, 'tester')).toThrow()
    expect(() => engine.cancelOrder(id, 'tester')).toThrow()
  })
})
