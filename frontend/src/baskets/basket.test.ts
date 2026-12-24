import { beforeEach, describe, expect, it } from 'vitest'
import { createDemoEnv } from '@/demo/env'
import { openMarketAt } from '@/demo/scenarios/common'
import type { DemoEnv } from '@/demo/types'
import type { ParentOrder } from '@/types'
import {
  addLeg,
  basketFromTemplate,
  cancelBasket,
  cancelBasketAsync,
  createBasket,
  estimateBasketValue,
  legRequest,
  legStatus,
  nextLegId,
  removeLeg,
  submitBasket,
  submitBasketAsync,
  summarizeBasket,
  toTemplate,
  updateLeg,
  validateBasket,
  type Basket,
  type BasketLeg,
  type BasketSubmission,
  type LegStatus,
} from './basket'
import { selectTemplates, useBasketStore } from './basketStore'

type LegInput = Omit<BasketLeg, 'id'>

const lo = (symbol: string, price: number, qty: number, overrides: Partial<LegInput> = {}): LegInput => ({
  symbol,
  side: 'BUY',
  strategy_type: 'LIMIT',
  total_qty: qty,
  limit_price: price,
  trigger_price: null,
  persistence_mode: 'DAY',
  valid_to: null,
  ...overrides,
})

function basketOf(legs: LegInput[], name = 'Rổ thử'): Basket {
  return legs.reduce((basket, leg) => addLeg(basket, leg), createBasket('BK-1', name, '058C999999'))
}

describe('rổ lệnh: tạo và kiểm tra hình thức', () => {
  it('thêm, sửa, xóa lệnh giữ mã không trùng; tổng giá trị dự kiến = Σ KL × giá', () => {
    let basket = basketOf([lo('FPT', 118_000, 100), lo('HPG', 27_000, 1_000)])
    expect(basket.legs.map((leg) => leg.id)).toEqual(['L1', 'L2'])
    expect(estimateBasketValue(basket.legs)).toBe(118_000 * 100 + 27_000 * 1_000)

    basket = removeLeg(basket, 'L1')
    basket = addLeg(basket, lo('VCB', 60_000, 200))
    expect(basket.legs.map((leg) => leg.id)).toEqual(['L2', 'L3'])
    expect(nextLegId(basket.legs)).toBe('L4')

    basket = updateLeg(basket, 'L2', { total_qty: 2_000 })
    expect(basket.legs[0].total_qty).toBe(2_000)
    expect(estimateBasketValue(basket.legs)).toBe(27_000 * 2_000 + 60_000 * 200)
  })

  it.each<[string, Basket, string]>([
    ['rổ chưa đặt tên', basketOf([lo('FPT', 118_000, 100)], '  '), 'Vui lòng đặt tên rổ'],
    ['rổ rỗng', basketOf([]), 'Rổ chưa có lệnh nào'],
    ['KL không phải số nguyên dương', basketOf([lo('FPT', 118_000, 0)]), 'Khối lượng phải là số nguyên dương'],
    ['KL lẻ phần thập phân', basketOf([lo('FPT', 118_000, 10.5)]), 'Khối lượng phải là số nguyên dương'],
    ['giá bằng 0', basketOf([lo('FPT', 0, 100)]), 'Giá phải lớn hơn 0'],
    ['lệnh có điều kiện thiếu giá kích hoạt', basketOf([lo('HPG', 28_100, 100, { strategy_type: 'STOP_LIMIT' })]), 'Thiếu giá kích hoạt'],
    ['GTD thiếu ngày hết hạn', basketOf([lo('FPT', 118_000, 100, { persistence_mode: 'GTD' })]), 'Lệnh GTD cần ngày hết hạn'],
  ])('báo lỗi hình thức: %s', (_name, basket, message) => {
    expect(validateBasket(basket).map((issue) => issue.message)).toContain(message)
  })

  it('rổ hợp lệ không có lỗi; quá 20 lệnh bị chặn', () => {
    expect(validateBasket(basketOf([lo('FPT', 118_000, 100)]))).toEqual([])
    const big = basketOf(Array.from({ length: 21 }, () => lo('FPT', 118_000, 100)))
    expect(validateBasket(big).map((issue) => issue.message)).toContain('Một rổ tối đa 20 lệnh')
  })

  it('đổi lệnh thành yêu cầu đặt lệnh: mã yêu cầu cố định theo rổ và lệnh, gắn basket_id, tham số kích hoạt', () => {
    const basket = basketOf([
      lo('FPT', 118_000, 100, { persistence_mode: 'GTD', valid_to: '2026-11-16' }),
      lo('HPG', 28_100, 100, { strategy_type: 'STOP_LIMIT', trigger_price: 28_000 }),
    ])
    const [gtd, stop] = basket.legs.map((leg) => legRequest(basket, leg))
    expect(gtd).toMatchObject({ client_request_id: 'BK-1-L1', basket_id: 'BK-1', persistence_mode: 'GTD', valid_to: '2026-11-16', parameters: [] })
    expect(stop.parameters).toEqual([{ parameter_code: 'trigger_price', parameter_value: '28000', data_type: 'INTEGER' }])
    expect(stop.valid_to).toBeNull()
  })
})

// Chạy trên engine thật (luật KRX bật) để trạng thái từng lệnh con đi qua đúng đường như khi đặt lệnh đơn lẻ.
describe('rổ lệnh: gửi, theo dõi trạng thái và hủy trên engine', () => {
  let env: DemoEnv

  beforeEach(() => {
    env = createDemoEnv()
    env.simulator.setScripted(true)
    openMarketAt(env, 118_500)
  })

  /** Gửi rổ rồi tua vài nhịp để engine sinh và gửi lệnh con lên sàn (như runner của Demo). */
  const submit = (basket: Basket): BasketSubmission => {
    const submission = submitBasket(basket, (request) => env.engine.createOrder(request, env.userId), '2026-11-12T10:00:00')
    env.simulator.advance(3)
    return submission
  }

  const orderOf = (submission: BasketSubmission, index: number): ParentOrder =>
    env.engine.getOrder(submission.legs[index].order_id as string)

  const statuses = (submission: BasketSubmission): LegStatus[] =>
    summarizeBasket(submission, env.engine.listOrders()).legs.map((view) => view.status)

  /** Core báo khớp một phần hoặc hết lệnh con đang chờ của lệnh thứ `index` trong rổ. */
  function fill(submission: BasketSubmission, index: number, qty?: number) {
    const order = orderOf(submission, index)
    const child = env.engine.listChildren().find((item) => item.parent_order_id === order.parent_order_id && item.status === 'ACKNOWLEDGED')
    if (!child) throw new Error(`Lệnh ${index + 1} chưa có lệnh con đang chờ`)
    env.engine.applyExecution({
      child_order_id: child.child_order_id,
      exchange_match_id: `T-${index}-${qty ?? 'all'}-${child.filled_qty}`,
      price: child.price ?? 0,
      qty: qty ?? child.quantity - child.filled_qty,
    })
    env.simulator.advance(2)
  }

  type Case = {
    name: string
    legs: LegInput[]
    /** Thao tác sau khi gửi: [chỉ số lệnh, KL khớp (bỏ trống = khớp hết)]. */
    fills: Array<[number, number?]>
    expected: LegStatus[]
  }

  const CASES: Case[] = [
    {
      name: '3 lệnh LO hợp lệ, chưa khớp: cả 3 chờ',
      legs: [lo('FPT', 118_000, 100), lo('HPG', 27_000, 1_000), lo('VCB', 60_000, 200)],
      fills: [],
      expected: ['WAITING', 'WAITING', 'WAITING'],
    },
    {
      name: '3 lệnh LO: một khớp hết, một khớp một phần, một chờ',
      legs: [lo('FPT', 118_000, 100), lo('HPG', 27_000, 1_000), lo('VCB', 60_000, 200)],
      fills: [[0], [1, 400]],
      expected: ['FILLED', 'PARTIAL', 'WAITING'],
    },
    {
      name: 'PRO ngoài ATO/ATC bị từ chối, lệnh còn lại vẫn được nhận',
      legs: [lo('FPT', 126_200, 100, { strategy_type: 'PRO' }), lo('HPG', 27_000, 1_000)],
      fills: [],
      expected: ['REJECTED', 'WAITING'],
    },
    {
      name: 'lệnh sai bước giá bị từ chối, không chặn các lệnh khác',
      legs: [lo('FPT', 118_050, 100), lo('HPG', 27_000, 1_000), lo('VCB', 60_000, 200)],
      fills: [],
      expected: ['REJECTED', 'WAITING', 'WAITING'],
    },
    {
      name: 'rổ trộn lệnh thường, GTD và có điều kiện',
      legs: [
        lo('FPT', 118_000, 100),
        lo('VCB', 60_000, 200, { persistence_mode: 'GTD', valid_to: '2026-11-16' }),
        lo('HPG', 28_100, 500, { strategy_type: 'STOP_LIMIT', trigger_price: 28_000 }),
      ],
      fills: [[1, 200]],
      expected: ['WAITING', 'FILLED', 'WAITING'],
    },
  ]

  it.each(CASES)('$name', ({ legs, fills, expected }) => {
    const submission = submit(basketOf(legs))
    fills.forEach(([index, qty]) => fill(submission, index, qty))
    expect(statuses(submission)).toEqual(expected)

    const rejected = submission.legs.filter((outcome) => outcome.order_id === null)
    rejected.forEach((outcome) => expect(outcome.error).toBeTruthy())
    // Lệnh được nhận mang mã rổ, nhìn thấy được từ Sổ lệnh.
    submission.legs.filter((outcome) => outcome.order_id !== null).forEach((_o, index) => {
      const accepted = submission.legs.filter((outcome) => outcome.order_id !== null)
      expect(env.engine.getOrder(accepted[index].order_id as string).basket_id).toBe('BK-1')
    })
  })

  it('tổng quan rổ: giá trị dự kiến chỉ tính lệnh được nhận, % khớp theo giá trị', () => {
    const submission = submit(basketOf([lo('FPT', 118_000, 100), lo('HPG', 27_000, 1_000), lo('FPT', 126_200, 100, { strategy_type: 'PRO' })]))
    fill(submission, 0) // khớp hết lệnh FPT: 11.800.000
    const summary = summarizeBasket(submission, env.engine.listOrders())
    const planned = 118_000 * 100 + 27_000 * 1_000
    expect(summary.plannedValue).toBe(planned)
    expect(summary.executedValue).toBe(118_000 * 100)
    expect(summary.filledPct).toBeCloseTo((118_000 * 100 * 100) / planned, 6)
    expect(summary.counts).toMatchObject({ FILLED: 1, WAITING: 1, REJECTED: 1, PARTIAL: 0 })
    expect(summary.cancellableCount).toBe(1)
  })

  it('hủy rổ: chỉ hủy lệnh còn hiệu lực, lệnh đã khớp hết và lệnh bị từ chối giữ nguyên', () => {
    const submission = submit(
      basketOf([
        lo('FPT', 118_000, 100), // khớp hết
        lo('HPG', 27_000, 1_000), // khớp một phần rồi bị hủy phần còn lại
        lo('VCB', 60_000, 200), // chờ
        lo('FPT', 126_200, 100, { strategy_type: 'PRO' }), // bị từ chối từ đầu
      ]),
    )
    fill(submission, 0)
    fill(submission, 1, 300)
    const filledBefore = JSON.stringify(orderOf(submission, 0))

    const result = cancelBasket(submission, env.engine.listOrders(), (id) => env.engine.cancelOrder(id, env.userId))
    env.simulator.advance(5)

    expect(result.cancelled).toEqual([submission.legs[1].order_id, submission.legs[2].order_id])
    expect(result.skipped).toEqual([submission.legs[0].order_id])
    expect(result.failed).toEqual([])
    expect(JSON.stringify(orderOf(submission, 0))).toBe(filledBefore)
    expect(orderOf(submission, 0).status).toBe('COMPLETED')
    expect(orderOf(submission, 1)).toMatchObject({ status: 'CANCELLED', executed_qty: 300 })
    expect(orderOf(submission, 2).status).toBe('CANCELLED')
    expect(statuses(submission)).toEqual(['FILLED', 'CANCELLED', 'CANCELLED', 'REJECTED'])
    expect(summarizeBasket(submission, env.engine.listOrders()).cancellableCount).toBe(0)
  })

  it('hủy rổ lần hai không làm gì thêm', () => {
    const submission = submit(basketOf([lo('FPT', 118_000, 100), lo('HPG', 27_000, 1_000)]))
    cancelBasket(submission, env.engine.listOrders(), (id) => env.engine.cancelOrder(id, env.userId))
    env.simulator.advance(5)
    const again = cancelBasket(submission, env.engine.listOrders(), (id) => env.engine.cancelOrder(id, env.userId))
    expect(again.cancelled).toEqual([])
    expect(again.skipped).toHaveLength(2)
  })

  it('lệnh còn hiệu lực nhưng engine từ chối hủy được ghi vào failed, không dừng các lệnh khác', () => {
    const submission = submit(basketOf([lo('FPT', 118_000, 100), lo('HPG', 27_000, 1_000)]))
    const result = cancelBasket(submission, env.engine.listOrders(), (id) => {
      if (id === submission.legs[0].order_id) throw new Error('Ngoài phiên cho hủy')
      return env.engine.cancelOrder(id, env.userId)
    })
    expect(result.failed).toEqual([{ order_id: submission.legs[0].order_id, message: 'Ngoài phiên cho hủy' }])
    expect(result.cancelled).toEqual([submission.legs[1].order_id])
  })

  it('gửi rổ sai hình thức: không gửi lệnh nào', () => {
    expect(() => submit(basketOf([lo('FPT', 118_000, 0)]))).toThrow('Khối lượng phải là số nguyên dương')
    expect(env.engine.listOrders()).toHaveLength(0)
  })

  it('gửi và hủy qua API bất đồng bộ cho cùng kết quả như bản đồng bộ', async () => {
    const basket = basketOf([lo('FPT', 118_000, 100), lo('FPT', 126_200, 100, { strategy_type: 'PRO' }), lo('HPG', 27_000, 1_000)])
    const submission = await submitBasketAsync(basket, (request) => Promise.resolve(env.engine.createOrder(request, env.userId)), '2026-11-12T10:00:00')
    env.simulator.advance(3)
    expect(statuses(submission)).toEqual(['WAITING', 'REJECTED', 'WAITING'])
    expect(submission.legs.map((outcome) => outcome.leg.id)).toEqual(['L1', 'L2', 'L3'])

    const result = await cancelBasketAsync(submission, env.engine.listOrders(), (id) => Promise.resolve(env.engine.cancelOrder(id, env.userId)))
    env.simulator.advance(5)
    expect(result.cancelled).toHaveLength(2)
    expect(statuses(submission)).toEqual(['CANCELLED', 'REJECTED', 'CANCELLED'])
  })

  it('legStatus: không có lệnh trong engine thì coi là bị từ chối', () => {
    expect(legStatus({ order_id: null }, undefined)).toBe('REJECTED')
    expect(legStatus({ order_id: 'X' }, undefined)).toBe('REJECTED')
  })
})

describe('rổ mẫu (template)', () => {
  const USER = 'cust01'

  beforeEach(() => {
    useBasketStore.setState({ templatesByUser: {}, submissionsByUser: {} })
  })

  const sample = (): Basket =>
    basketOf(
      [
        lo('FPT', 118_000, 100),
        lo('VCB', 60_000, 200, { persistence_mode: 'GTD', valid_to: '2026-11-16' }),
        lo('HPG', 28_100, 500, { strategy_type: 'STOP_LIMIT', trigger_price: 28_000 }),
      ],
      '  Danh mục tuần  ',
    )

  it('lưu rồi tải lại: đúng tên (đã cắt khoảng trắng) và đúng từng lệnh', () => {
    const basket = sample()
    useBasketStore.getState().saveTemplate(USER, toTemplate(basket, 'T1', '2026-11-12T10:00:00'))

    const [saved] = selectTemplates(USER)(useBasketStore.getState())
    const loaded = basketFromTemplate(saved, 'BK-2', '058C888888')
    expect(loaded.name).toBe('Danh mục tuần')
    expect(loaded.id).toBe('BK-2')
    expect(loaded.account_no).toBe('058C888888')
    expect(loaded.legs).toEqual(basket.legs)
    // Bản sao: sửa rổ mới không đổi mẫu đã lưu.
    expect(updateLeg(loaded, 'L1', { total_qty: 999 }).legs[0].total_qty).toBe(999)
    expect(selectTemplates(USER)(useBasketStore.getState())[0].legs[0].total_qty).toBe(100)
  })

  it('mẫu qua JSON (như lưu vào localStorage) giữ nguyên dữ liệu', () => {
    const template = toTemplate(sample(), 'T1', '2026-11-12T10:00:00')
    expect(JSON.parse(JSON.stringify(template))).toEqual(template)
  })

  it('trùng tên (không phân biệt hoa thường) thì ghi đè; mẫu của người khác không lẫn vào', () => {
    const { saveTemplate, removeTemplate } = useBasketStore.getState()
    saveTemplate(USER, toTemplate(sample(), 'T1', 'a'))
    saveTemplate(USER, toTemplate({ ...sample(), name: 'DANH MỤC TUẦN', legs: sample().legs.slice(0, 1) }, 'T2', 'b'))
    saveTemplate('khac', toTemplate(sample(), 'T3', 'c'))

    const mine = selectTemplates(USER)(useBasketStore.getState())
    expect(mine.map((item) => item.id)).toEqual(['T2'])
    expect(mine[0].legs).toHaveLength(1)
    expect(selectTemplates('khac')(useBasketStore.getState())).toHaveLength(1)

    removeTemplate(USER, 'T2')
    expect(selectTemplates(USER)(useBasketStore.getState())).toEqual([])
  })

  it('chưa có mẫu: trả về cùng một mảng rỗng (ổn định cho React)', () => {
    const select = selectTemplates('moi')
    expect(select(useBasketStore.getState())).toBe(select(useBasketStore.getState()))
  })
})
