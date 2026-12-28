import { describe, expect, it } from 'vitest'
import type { ChildOrderStatus, OrderReasonCode, ParentOrderStatus } from '@/types'
import { detectExceptions, detectOrderExceptions, type AlgoExceptionCode, type ExceptionInput } from './exceptions'
import { computeProgress } from './progress'
import { buildAlgoRows, type AlgoOverviewItem } from './rows'
import { DEFAULT_ALGO_THRESHOLDS, type AlgoThresholds } from './thresholds'

const T10 = 10 * 3600
// Ngưỡng của test: đúng lịch ±5, vào hàng đợi khi chậm từ 15 điểm trở lên (cùng mặc định).
const TH: AlgoThresholds = { onTrackTolerancePct: 5, behindExceptionPct: 15 }

function input(
  executedQty: number,
  expectedQty: number | null,
  over: { status?: ParentOrderStatus; reason?: OrderReasonCode | null; children?: ChildOrderStatus[]; id?: string } = {},
): ExceptionInput {
  return {
    order: { parent_order_id: over.id ?? 'P1', symbol: 'FPT', status: over.status ?? 'ACTIVE', reason_code: over.reason ?? null },
    children: (over.children ?? []).map((status) => ({ status })),
    progress: computeProgress({ totalQty: 10_000, executedQty, expectedQty, tolerancePct: TH.onTrackTolerancePct }),
  }
}

const codes = (exceptions: ReturnType<typeof detectOrderExceptions>) => exceptions.map((item) => item.code)

describe('detectOrderExceptions: chậm lịch', () => {
  // Tổng 10.000 CP, kỳ vọng 5.000 (50%). Ngưỡng vào hàng đợi: chậm từ 15 điểm (1.500 CP).
  it.each<[string, number, AlgoExceptionCode[], 'warn' | 'error' | null]>([
    ['đúng lịch', 5_000, [], null],
    ['vượt lịch', 8_000, [], null],
    ['chậm 10 điểm: chưa tới ngưỡng', 4_000, [], null],
    ['chậm 14,99 điểm: sát dưới ngưỡng', 3_501, [], null],
    ['chậm đúng 15 điểm: vào hàng đợi (cảnh báo)', 3_500, ['BEHIND_SCHEDULE'], 'warn'],
    ['chậm 29 điểm: vẫn cảnh báo', 2_100, ['BEHIND_SCHEDULE'], 'warn'],
    ['chậm đúng 30 điểm (gấp đôi ngưỡng): lỗi', 2_000, ['BEHIND_SCHEDULE'], 'error'],
    ['chưa khớp gì (chậm 50 điểm): lỗi', 0, ['BEHIND_SCHEDULE'], 'error'],
  ])('%s', (_label, executed, expectedCodes, severity) => {
    const found = detectOrderExceptions(input(executed, 5_000), TH)
    expect(codes(found)).toEqual(expectedCodes)
    if (severity) expect(found[0].severity).toBe(severity)
  })

  it('thông báo nêu số điểm % và số CP còn thiếu', () => {
    const [found] = detectOrderExceptions(input(2_000, 5_000), TH)
    expect(found.message).toBe('Chậm lịch 30 điểm % (thiếu 3.000 CP so với kỳ vọng).')
  })

  it('ngưỡng là tham số: nới ngưỡng lên 40 thì chậm 30 điểm không còn là ngoại lệ', () => {
    expect(detectOrderExceptions(input(2_000, 5_000), { ...TH, behindExceptionPct: 40 })).toEqual([])
  })

  it('không có lịch (POV chưa biết KL thị trường) thì không báo chậm lịch', () => {
    expect(detectOrderExceptions(input(0, null), TH)).toEqual([])
  })
})

describe('detectOrderExceptions: lỗi và trạng thái', () => {
  it('hệ thống tạm dừng là lỗi, kèm lý do dễ hiểu', () => {
    const [found] = detectOrderExceptions(input(5_000, 5_000, { status: 'PAUSED_SYSTEM', reason: 'MARKET_DATA_STALE' }), TH)
    expect(found).toMatchObject({ code: 'SYSTEM_PAUSED', severity: 'error' })
    expect(found.message).toContain('Dữ liệu giá thị trường bị trễ')
  })

  it('lệnh con bị từ chối hoặc chưa rõ trạng thái là lỗi; lệnh con bình thường thì không', () => {
    expect(codes(detectOrderExceptions(input(5_000, 5_000, { children: ['FILLED', 'ACKNOWLEDGED'] }), TH))).toEqual([])
    const [found] = detectOrderExceptions(input(5_000, 5_000, { children: ['REJECTED', 'UNKNOWN', 'FILLED'] }), TH)
    expect(found).toMatchObject({ code: 'CHILD_ERROR', severity: 'error' })
    expect(found.message).toContain('2 lệnh con')
  })

  it('một lệnh có thể có nhiều ngoại lệ cùng lúc', () => {
    expect(codes(detectOrderExceptions(input(0, 5_000, { children: ['REJECTED'] }), TH)).sort()).toEqual(['BEHIND_SCHEDULE', 'CHILD_ERROR'])
  })

  it('người dùng tự tạm dừng là chủ ý: không báo chậm lịch', () => {
    expect(detectOrderExceptions(input(0, 5_000, { status: 'PAUSED_USER' }), TH)).toEqual([])
  })

  it.each<ParentOrderStatus>(['COMPLETED', 'CANCELLED', 'EXPIRED'])('lệnh đã kết thúc (%s) không có ngoại lệ', (status) => {
    expect(detectOrderExceptions(input(0, 5_000, { status, children: ['REJECTED'] }), TH)).toEqual([])
  })
})

describe('detectExceptions: nhiều lệnh', () => {
  it('chỉ lệnh lệch/lỗi vào hàng đợi, lỗi xếp trước cảnh báo, cùng mức giữ thứ tự', () => {
    const queue = detectExceptions(
      [
        input(5_000, 5_000, { id: 'OK' }),
        input(3_500, 5_000, { id: 'WARN-1' }),
        input(0, 5_000, { id: 'ERR-1' }),
        input(3_000, 5_000, { id: 'WARN-2' }),
        input(5_000, 5_000, { id: 'SYS', status: 'PAUSED_SYSTEM', reason: 'KILL_SWITCH' }),
      ],
      TH,
    )
    expect(queue.map((item) => `${item.orderId}:${item.severity}`)).toEqual(['ERR-1:error', 'SYS:error', 'WARN-1:warn', 'WARN-2:warn'])
  })

  it('không có lệnh lệch thì hàng đợi rỗng', () => {
    expect(detectExceptions([input(5_000, 5_000), input(5_200, 5_000)], TH)).toEqual([])
  })
})

describe('buildAlgoRows: lịch → tiến độ → ngoại lệ', () => {
  const item = (id: string, executed: number, status: ParentOrderStatus = 'ACTIVE'): AlgoOverviewItem => ({
    order: {
      parent_order_id: id,
      symbol: 'FPT',
      side: 'BUY',
      strategy_type: 'TWAP',
      total_qty: 6_000,
      executed_qty: executed,
      status,
      reason_code: null,
    } as AlgoOverviewItem['order'],
    parameters: [
      { parameter_code: 'start_time', parameter_value: '10:00', data_type: 'TIME' },
      { parameter_code: 'end_time', parameter_value: '11:00', data_type: 'TIME' },
      { parameter_code: 'interval_min', parameter_value: '10', data_type: 'INTEGER' },
    ],
    children: [],
    market_volume: null,
  })

  it('10:25: kỳ vọng 3.000 CP; lệnh đã khớp 3.000 đúng lịch, lệnh khớp 500 bị chậm và vào hàng đợi', () => {
    const rows = buildAlgoRows([item('A', 3_000), item('B', 500)], T10 + 25 * 60, DEFAULT_ALGO_THRESHOLDS)
    expect(rows.map((row) => [row.id, row.expectedQty, row.progress.state])).toEqual([
      ['A', 3_000, 'ON_TRACK'],
      ['B', 3_000, 'BEHIND'],
    ])
    expect(rows[0].exceptions).toEqual([])
    expect(rows[1].exceptions.map((exception) => exception.code)).toEqual(['BEHIND_SCHEDULE'])
  })

  it('lệnh đã hoàn tất: tiến độ DONE, kỳ vọng = tổng; lệnh đã hủy: không còn lịch', () => {
    const rows = buildAlgoRows([item('C', 6_000, 'COMPLETED'), item('D', 1_000, 'CANCELLED')], T10 + 25 * 60, DEFAULT_ALGO_THRESHOLDS)
    expect(rows[0]).toMatchObject({ expectedQty: 6_000, progress: { state: 'DONE' } })
    expect(rows[1]).toMatchObject({ expectedQty: null, progress: { state: 'NO_PLAN' }, exceptions: [] })
  })
})
