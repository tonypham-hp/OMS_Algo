import type { DemoState, Scenario } from '../types'
import { childrenOf, DETAIL_ROUTE, openMarketAt, orderOf, SYMBOL } from './common'

// Scenario 14 (Đợt 11B): sửa giá lệnh LO bằng cách kéo đường lệnh trên biểu đồ.

const child = (s: DemoState) => childrenOf(s)[0]
const amendEvents = (s: DemoState) =>
  s.events.filter(
    (e) => e.parent_order_id === orderOf(s).parent_order_id && e.action === 'MODIFY' && e.child_order_id === null,
  )

export const chartDragAmend: Scenario = {
  id: 'chart-drag-amend',
  number: 14,
  title: 'Sửa giá bằng cách kéo trên biểu đồ',
  summary:
    'Lệnh LO mua FPT đang chờ khớp; kéo đường lệnh trên biểu đồ lên 2 bước giá (phím ↑ hoặc chuột), xác nhận trong hộp Sửa lệnh → nhật ký ghi MODIFY giá.',
  tcRefs: ['CHART-DRAG-01'],
  seed: 114,
  setup: (env) => openMarketAt(env, 110_500),
  steps: [
    {
      id: 'place',
      caption:
        'Đặt lệnh LO mua 500 CP FPT giá 109.900, thấp hơn giá khớp 110.500 nên lệnh nằm chờ. Mở Chi tiết lệnh để xem biểu đồ.',
      action: {
        type: 'placeOrder',
        params: {
          ref: 'order',
          symbol: SYMBOL,
          side: 'BUY',
          strategy_type: 'LIMIT',
          total_qty: 500,
          limit_price: 109_900,
          parameters: {},
        },
      },
      route: DETAIL_ROUTE,
      highlight: 'price-chart',
      checks: [
        {
          label: 'Lệnh con LO đang chờ 500 CP giá 109.900',
          fn: (s) => child(s)?.quantity === 500 && child(s)?.price === 109_900 && child(s)?.status === 'ACKNOWLEDGED',
        },
      ],
    },
    {
      id: 'chart-view',
      caption:
        'Trên biểu đồ nến (khung 5m), đường ngang màu xanh ở mức 109.900 là đường giá lệnh đang chờ. Giữ chuột lên đường đó và kéo lên, hoặc tab tới tay nắm rồi nhấn phím ↑.',
      action: { type: 'note' },
      route: DETAIL_ROUTE,
      highlight: 'price-chart',
      checks: [],
    },
    {
      id: 'tick-advance',
      caption:
        'Thị trường tiếp tục khớp lệnh tại 110.500. Lệnh 109.900 chưa khớp vì giá giới hạn thấp hơn giá thị trường.',
      action: { type: 'advance', params: { seconds: 60 } },
      route: DETAIL_ROUTE,
      highlight: 'price-chart',
      checks: [
        {
          label: 'Lệnh vẫn đang chờ, chưa có lần khớp nào',
          fn: (s) => orderOf(s).executed_qty === 0 && child(s)?.status === 'ACKNOWLEDGED',
        },
      ],
    },
    {
      id: 'drag-amend',
      caption:
        'Kéo đường lệnh lên 2 bước giá (109.900 → 110.100). Giá mới điền sẵn trong hộp Sửa lệnh; xác nhận để ghi lệnh vào sổ với mức giá mới.',
      action: { type: 'amend', params: { order: 'order', limit_price: 110_100 } },
      route: DETAIL_ROUTE,
      highlight: 'price-chart',
      checks: [
        { label: 'Giá lệnh cập nhật thành 110.100', fn: (s) => orderOf(s).limit_price === 110_100 },
        { label: 'Nhật ký có MODIFY loại PRICE', fn: (s) => amendEvents(s).at(-1)?.amend_kind === 'PRICE' },
      ],
    },
    {
      id: 'result',
      caption:
        'Đường lệnh trên biểu đồ chuyển lên mức giá mới 110.100. Nhật ký bên dưới ghi sự kiện MODIFY với loại sửa là "Giá giới hạn". Lệnh vẫn đang chờ khớp.',
      action: { type: 'note' },
      route: DETAIL_ROUTE,
      highlight: 'price-chart',
      checks: [
        { label: 'Lệnh vẫn đang chờ, chưa khớp', fn: (s) => orderOf(s).executed_qty === 0 },
        { label: 'Đúng 1 lần sửa giá', fn: (s) => amendEvents(s).length === 1 },
      ],
    },
  ],
}
