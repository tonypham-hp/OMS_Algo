import { buildAlgoRows } from '@/algo/rows'
import { DEFAULT_ALGO_THRESHOLDS } from '@/algo/thresholds'
import type { DemoState, Scenario } from '../types'
import { childrenOf, openMarketAt, orderOf, SYMBOL, workingOf } from './common'

// Scenario 16 (Đợt 14.5): giám sát lệnh thuật toán. Một lệnh TWAP chạy theo lịch: Core chậm khớp nên lệnh chậm lịch,
// rơi vào hàng đợi ngoại lệ; người dùng tạm dừng (không sinh lệnh con), tiếp tục (bù phần lịch đã trôi), rồi kết thúc sớm.

const ROUTE = '/giam-sat-thuat-toan'
const TOTAL = 6_000

/** Dòng blotter của lệnh, tính đúng như trang Giám sát (cùng hàm thuần của src/algo). */
function rowOf(state: DemoState) {
  const order = orderOf(state)
  const { engine } = state.env
  const [row] = buildAlgoRows(
    [{ order, parameters: engine.getParameters(order.parent_order_id), children: childrenOf(state), market_volume: null }],
    state.simSeconds,
    DEFAULT_ALGO_THRESHOLDS,
  )
  return row
}

const behindException = (state: DemoState) => rowOf(state).exceptions.find((exception) => exception.code === 'BEHIND_SCHEDULE')

export const algoMonitor: Scenario = {
  id: 'algo-monitor',
  number: 16,
  title: 'Giám sát lệnh TWAP: chậm lịch → ngoại lệ → tạm dừng/tiếp tục → kết thúc sớm',
  summary:
    'Đặt TWAP 6.000 CP chia 6 chu kỳ. Core chỉ khớp chu kỳ đầu nên lệnh chậm lịch và vào hàng đợi ngoại lệ; tạm dừng thì không sinh lệnh con, tiếp tục thì bù phần lịch đã trôi, rồi kết thúc sớm giữ phần đã khớp.',
  tcRefs: ['ALGO-01', 'ALGO-02', 'ALGO-03', 'ALGO-04'],
  seed: 116,
  // Giá thị trường cao hơn giá mua nên lệnh con chỉ khớp khi kịch bản cho Core khớp: tiến độ do kịch bản điều khiển.
  setup: (env) => openMarketAt(env, 118_800),
  steps: [
    {
      id: 'place',
      caption:
        'Đặt TWAP mua 6.000 FPT từ 10:00 đến 11:00, chu kỳ 10 phút: 6 bậc, mỗi bậc 1.000 CP. Giá mua thấp hơn thị trường nên chỉ khớp khi Core báo khớp. Blotter hiện lệnh cha, mở ra thấy các lệnh con sinh theo lịch.',
      action: {
        type: 'placeOrder',
        params: {
          ref: 'order',
          symbol: SYMBOL,
          side: 'BUY',
          strategy_type: 'TWAP',
          total_qty: TOTAL,
          limit_price: 112_000,
          parameters: { start_time: '10:00', end_time: '11:00', interval_min: 10 },
        },
      },
      route: ROUTE,
      highlight: 'algo-row-{order}',
      checks: [
        { label: 'Lệnh TWAP đang chạy', fn: (s) => orderOf(s).status === 'ACTIVE' },
        { label: 'Chu kỳ đầu sinh 1 lệnh con 1.000 CP', fn: (s) => childrenOf(s).length === 1 && childrenOf(s)[0].quantity === 1_000 },
      ],
    },
    {
      id: 'first-fill',
      caption: 'Core khớp lệnh con đầu tiên. Đã khớp 1.000 CP, bằng đúng bậc kỳ vọng của chu kỳ 1, nên tiến độ là "Đúng lịch" và hàng đợi ngoại lệ còn trống.',
      action: { type: 'coreFill', params: { order: 'order', child: 1 } },
      route: ROUTE,
      highlight: 'algo-row-{order}',
      checks: [
        { label: 'Đã khớp 1.000 CP', fn: (s) => orderOf(s).executed_qty === 1_000 },
        { label: 'Đúng lịch, không có ngoại lệ', fn: (s) => rowOf(s).progress.state === 'ON_TRACK' && rowOf(s).exceptions.length === 0 },
      ],
    },
    {
      id: 'fall-behind',
      caption:
        'Đồng hồ chạy 25 phút nhưng Core không báo khớp thêm. Lịch đã tới 3.000 CP mà mới khớp 1.000 CP: chậm 33 điểm phần trăm, vượt ngưỡng nên lệnh vào hàng đợi ngoại lệ.',
      action: { type: 'advance', params: { seconds: 1_500 } },
      route: ROUTE,
      highlight: 'algo-exceptions',
      checks: [
        { label: 'Kỳ vọng theo lịch 3.000 CP', fn: (s) => rowOf(s).expectedQty === 3_000 },
        { label: 'Chậm lịch', fn: (s) => rowOf(s).progress.state === 'BEHIND' },
        { label: 'Lệnh nằm trong hàng đợi ngoại lệ (chậm lịch)', fn: (s) => behindException(s) !== undefined },
        { label: 'Vẫn chỉ khớp 1.000 CP', fn: (s) => orderOf(s).executed_qty === 1_000 },
      ],
    },
    {
      id: 'pause',
      caption: 'Người dùng tạm dừng lệnh. Các lệnh con đang chờ bị hủy và lệnh chuyển sang "Tạm dừng"; người dùng chủ động dừng nên không bị tính là ngoại lệ chậm lịch nữa.',
      action: { type: 'pause', params: { order: 'order' } },
      route: ROUTE,
      highlight: 'algo-row-{order}',
      checks: [
        { label: 'Trạng thái PAUSED_USER', fn: (s) => orderOf(s).status === 'PAUSED_USER' },
        { label: 'Không còn lệnh con đang chờ', fn: (s) => workingOf(s) === 0 },
        { label: 'Không còn trong hàng đợi chậm lịch', fn: (s) => behindException(s) === undefined },
      ],
    },
    {
      id: 'mark-paused',
      caption: 'Ghi lại số lệnh con hiện có để so sánh: trong lúc tạm dừng, engine không được sinh thêm lệnh con nào.',
      action: { type: 'mark', params: { key: 'paused', order: 'order' } },
      route: ROUTE,
      settle: 0,
      checks: [{ label: 'Đã ghi số lệnh con', fn: (s) => s.ctx.marks.paused === childrenOf(s).length }],
    },
    {
      id: 'paused-quiet',
      caption: 'Đồng hồ chạy thêm 10 phút, qua một chu kỳ mới của lịch. Lệnh vẫn tạm dừng nên không có lệnh con mới.',
      action: { type: 'advance', params: { seconds: 600 } },
      route: ROUTE,
      highlight: 'algo-row-{order}',
      checks: [
        { label: 'Số lệnh con không đổi', fn: (s) => childrenOf(s).length === s.ctx.marks.paused },
        { label: 'Vẫn PAUSED_USER', fn: (s) => orderOf(s).status === 'PAUSED_USER' },
      ],
    },
    {
      id: 'resume',
      caption: 'Tiếp tục lệnh. Vì đã khớp một phần nên trạng thái là "Khớp một phần"; engine bù phần lịch đã trôi qua trong lúc dừng bằng một lệnh con mới.',
      action: { type: 'resume', params: { order: 'order' } },
      route: ROUTE,
      highlight: 'algo-row-{order}',
      checks: [{ label: 'Trạng thái PARTIALLY_EXECUTED', fn: (s) => orderOf(s).status === 'PARTIALLY_EXECUTED' }],
    },
    {
      id: 'catch-up',
      caption:
        'Lịch hiện đã tới bậc 4 (4.000 CP). Engine sinh lệnh con bù: 4.000 trừ 1.000 đã khớp = 3.000 CP. Lệnh vẫn chậm lịch vì Core chưa báo khớp, nên còn trong hàng đợi ngoại lệ.',
      action: { type: 'advance', params: { seconds: 30 } },
      route: ROUTE,
      highlight: 'algo-chart',
      checks: [
        { label: 'Sinh lại lệnh con sau khi tiếp tục', fn: (s) => childrenOf(s).length === s.ctx.marks.paused + 1 },
        { label: 'Lệnh con bù 3.000 CP', fn: (s) => childrenOf(s).at(-1)?.quantity === 3_000 },
        { label: 'Lại chậm lịch, vào hàng đợi ngoại lệ', fn: (s) => behindException(s) !== undefined },
      ],
    },
    {
      id: 'terminate',
      caption:
        'Kết thúc sớm: hủy lệnh con đang chờ, giữ nguyên 1.000 CP đã khớp, lệnh chuyển sang "Đã hủy" và rời hàng đợi ngoại lệ. Không còn lệnh con nào được sinh thêm.',
      action: { type: 'cancel', params: { order: 'order' } },
      route: ROUTE,
      highlight: 'algo-row-{order}',
      checks: [
        { label: 'Trạng thái CANCELLED', fn: (s) => orderOf(s).status === 'CANCELLED' },
        { label: 'Giữ phần đã khớp 1.000 CP', fn: (s) => orderOf(s).executed_qty === 1_000 },
        { label: 'Không còn lệnh con đang chờ', fn: (s) => workingOf(s) === 0 },
        { label: 'Rời hàng đợi ngoại lệ', fn: (s) => rowOf(s).exceptions.length === 0 },
      ],
    },
  ],
}
