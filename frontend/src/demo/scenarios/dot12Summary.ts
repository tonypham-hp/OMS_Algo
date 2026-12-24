import { selectAlerts, useAlertStore } from '@/conditions/alertStore'
import { summarizeBasket, type BasketLeg, type LegStatus } from '@/baskets/basket'
import { selectSubmissions, useBasketStore } from '@/baskets/basketStore'
import { positionKey, useTpSlStore } from '@/portfolio/tpslStore'
import { SEED_POSITIONS } from '@/mocks/seedPositions'
import { useAuthStore } from '@/store/auth.store'
import { useNotificationStore } from '@/store/notification.store'
import { cleanupDot12 } from '../dot12'
import type { DemoState, Scenario } from '../types'
import { BOOK_ROUTE, openMarketAt, orderOf, SYMBOL } from './common'

// Scenario 15 (Đợt 12.6): tổng kết Đợt 12. Một luồng liền mạch qua 12.1 → 12.6:
// điều kiện dùng chung → cảnh báo giá → thông báo → lệnh GTD → PRO + TP/SL theo giá vốn → rổ lệnh → kết quả trên Sổ lệnh.

const ALERT_PRICE = 119_000
const CEILING = 126_200
const GTD_DAYS = 3
const TP_PCT = 15
const SL_PCT = 7

const user = (state: DemoState) => useAuthStore.getState().user?.username ?? state.env.userId
const alertOf = (state: DemoState) => selectAlerts(user(state))(useAlertStore.getState()).find((alert) => alert.id === state.ctx.refs.alert)
const submissionOf = (state: DemoState) => selectSubmissions(user(state))(useBasketStore.getState()).find((item) => item.basket_id === state.ctx.refs.basket)

/** Trạng thái từng lệnh trong rổ (đọc từ engine), theo thứ tự L1, L2, … */
function legStatuses(state: DemoState): LegStatus[] {
  const submission = state.ctx.baskets.basket
  return summarizeBasket(submission, state.orders).legs.map((view) => view.status)
}

const basketLeg = (leg: Partial<BasketLeg> & Pick<BasketLeg, 'symbol' | 'total_qty' | 'limit_price'>): Omit<BasketLeg, 'id'> => ({
  side: 'BUY',
  strategy_type: 'LIMIT',
  trigger_price: null,
  persistence_mode: 'DAY',
  valid_to: null,
  ...leg,
})

export const dot12Summary: Scenario = {
  id: 'dot12-summary',
  number: 15,
  title: 'Tổng kết Đợt 12: điều kiện → cảnh báo → GTD/PRO/TP-SL → rổ lệnh',
  summary:
    'Một luồng liền: tạo điều kiện giá và cảnh báo, nhận thông báo, đặt lệnh GTD, thử lệnh PRO (bị chặn ngoài ATO/ATC), cấu hình TP/SL theo giá vốn, gửi một rổ lệnh nhiều mã rồi hủy cả rổ và xem kết quả trên Sổ lệnh.',
  tcRefs: ['COND-01', 'ALERT-01', 'NOTI-01', 'GTD-01', 'PRO-01', 'TPSL-01', 'BASKET-01', 'BASKET-02'],
  seed: 115,
  setup: (env) => {
    openMarketAt(env, 118_500)
    cleanupDot12(env)
  },
  steps: [
    {
      id: 'condition-model',
      caption:
        'Đợt 12.1: mọi điều kiện (cảnh báo giá, TP/SL, lệnh có điều kiện) dùng chung một mô hình: nhóm tối đa 5 điều kiện nối bằng VÀ, chỉ kích hoạt một lần, và chỉ được xét trong phiên khớp lệnh. Không có công cụ điều kiện riêng cho từng tính năng.',
      action: { type: 'note' },
      route: '/canh-bao',
      settle: 0,
      checks: [{ label: 'Chưa có lệnh nào trước khi bắt đầu', fn: (s) => s.orders.length === 0 }],
    },
    {
      id: 'alert',
      caption: `Đợt 12.2: đặt cảnh báo "Giá ${SYMBOL} ≥ ${ALERT_PRICE.toLocaleString('vi-VN')}đ". FPT đang khớp 118.500 nên cảnh báo chờ.`,
      action: { type: 'alert', params: { ref: 'alert', symbol: SYMBOL, operator: 'GTE', value: ALERT_PRICE } },
      route: '/canh-bao',
      highlight: 'alert-row-{alert}',
      settle: 0,
      checks: [
        { label: 'Cảnh báo được tạo và đang bật', fn: (s) => alertOf(s)?.enabled === true },
        { label: 'Cảnh báo chưa kích hoạt (giá chưa chạm)', fn: (s) => alertOf(s)?.group.fired === false },
      ],
    },
    {
      id: 'price-moves',
      caption: `Thị trường khớp ${SYMBOL} ở ${ALERT_PRICE.toLocaleString('vi-VN')}đ: giá chạm ngưỡng của cảnh báo.`,
      action: { type: 'trade', params: { symbol: SYMBOL, price: ALERT_PRICE, qty: 100 } },
      route: '/bang-gia',
      settle: 0,
      checks: [{ label: 'Chưa gửi lệnh nào (cảnh báo chỉ báo, không đặt lệnh)', fn: (s) => s.orders.length === 0 }],
    },
    {
      id: 'notified',
      caption:
        'Đợt 12.3: bộ xét cảnh báo thấy điều kiện đạt, khóa cảnh báo (kích hoạt một lần) và đẩy thông báo vào Trung tâm thông báo, gộp chung với thông báo của lệnh.',
      action: { type: 'fireAlerts' },
      route: '/trung-tam',
      highlight: 'notification-bell',
      settle: 0,
      checks: [
        { label: 'Cảnh báo đã kích hoạt đúng một lần', fn: (s) => alertOf(s)?.group.fired === true && alertOf(s)?.firedAt !== null },
        {
          label: 'Có thông báo cảnh báo giá chưa đọc',
          fn: (s) => (useNotificationStore.getState().feeds[user(s)]?.items ?? []).some((item) => item.id.startsWith('alert-demo-alert') && !item.read),
        },
      ],
    },
    {
      id: 'gtd',
      caption: `Đợt 12.4: đặt lệnh mua ${SYMBOL} loại GTD, hiệu lực tới ngày giao dịch thứ ${GTD_DAYS} kể từ hôm nay thay vì hết hạn cuối ngày. Sổ lệnh hiện ngày hết hạn của lệnh.`,
      action: {
        type: 'placeOrder',
        params: {
          ref: 'gtd',
          symbol: SYMBOL,
          side: 'BUY',
          strategy_type: 'LIMIT',
          total_qty: 500,
          limit_price: 118_000,
          parameters: {},
          persistence: { mode: 'GTD', tradingDays: GTD_DAYS },
        },
      },
      route: BOOK_ROUTE,
      highlight: 'order-row-{gtd}',
      checks: [
        { label: 'Lệnh có hiệu lực GTD, hết hạn sau ngày hôm nay', fn: (s) => orderOf(s, 'gtd').persistence_mode === 'GTD' && orderOf(s, 'gtd').valid_to > s.env.simulator.getState().trading_date },
        { label: 'Lệnh con LO đã lên sàn (chờ khớp)', fn: (s) => s.children.filter((c) => c.parent_order_id === orderOf(s, 'gtd').parent_order_id).some((c) => c.status === 'ACKNOWLEDGED') },
      ],
    },
    {
      id: 'pro-rejected',
      caption: `Đợt 12.5: lệnh PRO (mua tại giá trần ${CEILING.toLocaleString('vi-VN')}) chỉ nhận trong ATO và ATC. Đang phiên khớp liên tục nên hệ thống từ chối ngay, kèm lý do rõ ràng, không để lệnh lọt vào sổ.`,
      action: {
        type: 'placeOrder',
        params: { ref: 'pro', symbol: SYMBOL, side: 'BUY', strategy_type: 'PRO', total_qty: 100, limit_price: CEILING, parameters: {}, expectError: true },
      },
      route: BOOK_ROUTE,
      settle: 0,
      checks: [
        { label: 'Lệnh PRO bị từ chối vì sai phiên', fn: (s) => (s.ctx.lastError ?? '').includes('ATO') },
        { label: 'Sổ lệnh vẫn chỉ có lệnh GTD', fn: (s) => s.orders.length === 1 },
      ],
    },
    {
      id: 'tpsl',
      caption: `Đợt 12.5: đặt chốt lời ${TP_PCT}% và cắt lỗ ${SL_PCT}% trên giá vốn trung bình của vị thế. Mức giá tính ra từ giá vốn, làm tròn lên theo bước giá, kèm khoảng còn lại tới từng ngưỡng. Dùng chung mô hình điều kiện của 12.1.`,
      action: { type: 'tpsl', params: { ref: 'position', tp_pct: TP_PCT, sl_pct: SL_PCT } },
      route: '/vi-the',
      highlight: 'position-tp-{position}',
      settle: 0,
      checks: [
        {
          label: `Vị thế có cấu hình TP ${TP_PCT}% và SL ${SL_PCT}%`,
          fn: (s) => {
            const position = SEED_POSITIONS.find((item) => item.account_no === s.env.account)
            const config = position && useTpSlStore.getState().configsByUser[user(s)]?.[positionKey(position.account_no, position.symbol)]
            return config?.tp?.value === TP_PCT && config?.sl?.value === SL_PCT
          },
        },
        { label: 'TP/SL chỉ để theo dõi: chưa có lệnh mới', fn: (s) => s.orders.length === 1 },
      ],
    },
    {
      id: 'basket-submit',
      caption:
        'Đợt 12.6: gửi một rổ 4 lệnh cùng lúc: LO FPT, LO HPG, LO VCB dạng GTD và một lệnh PRO. Mỗi lệnh được kiểm tra như lệnh đặt riêng: 3 lệnh được nhận, lệnh PRO bị từ chối (sai phiên) nhưng không chặn các lệnh còn lại.',
      action: {
        type: 'basketSubmit',
        params: {
          ref: 'basket',
          name: 'Rổ tổng kết Đợt 12',
          legs: [
            basketLeg({ symbol: 'FPT', total_qty: 100, limit_price: 118_000 }),
            basketLeg({ symbol: 'HPG', total_qty: 1_000, limit_price: 27_000 }),
            basketLeg({ symbol: 'VCB', total_qty: 200, limit_price: 60_000, persistence_mode: 'GTD' }),
            basketLeg({ symbol: 'FPT', total_qty: 100, limit_price: CEILING, strategy_type: 'PRO' }),
          ],
        },
      },
      route: '/ro-lenh',
      highlight: 'basket-card-{basket}',
      checks: [
        { label: 'Trạng thái 4 lệnh: 3 chờ khớp, 1 bị từ chối', fn: (s) => legStatuses(s).join() === 'WAITING,WAITING,WAITING,REJECTED' },
        { label: 'Lệnh bị từ chối ghi rõ lý do', fn: (s) => (s.ctx.baskets.basket.legs[3].error ?? '').includes('ATO') },
        { label: 'Rổ nằm trong danh sách theo dõi', fn: (s) => submissionOf(s) !== undefined },
        { label: 'Lệnh được nhận mang mã rổ', fn: (s) => ['basket_L1', 'basket_L2', 'basket_L3'].every((ref) => orderOf(s, ref).basket_id === s.ctx.refs.basket) },
      ],
    },
    {
      id: 'basket-fill-one',
      caption: 'Core báo khớp hết lệnh FPT trong rổ. Trạng thái của lệnh đó chuyển sang "Khớp hết"; hai lệnh còn lại vẫn chờ.',
      action: { type: 'coreFill', params: { order: 'basket_L1', child: 'open' } },
      route: '/ro-lenh',
      highlight: 'basket-filled-{basket}',
      checks: [{ label: 'Lệnh FPT khớp hết, hai lệnh kia chờ', fn: (s) => legStatuses(s).join() === 'FILLED,WAITING,WAITING,REJECTED' }],
    },
    {
      id: 'basket-fill-part',
      caption: 'Lệnh HPG khớp một phần (400/1.000 CP). Tổng quan rổ tính % đã khớp theo giá trị của cả rổ, không theo số lệnh.',
      action: { type: 'coreFill', params: { order: 'basket_L2', child: 'open', qty: 400 } },
      route: '/ro-lenh',
      highlight: 'basket-filled-{basket}',
      checks: [
        { label: 'Lệnh HPG khớp một phần', fn: (s) => legStatuses(s).join() === 'FILLED,PARTIAL,WAITING,REJECTED' },
        {
          label: '% khớp theo giá trị nằm giữa 0 và 100',
          fn: (s) => {
            const pct = summarizeBasket(s.ctx.baskets.basket, s.orders).filledPct
            return pct > 0 && pct < 100
          },
        },
      ],
    },
    {
      id: 'basket-cancel',
      caption:
        'Hủy cả rổ bằng một thao tác: chỉ các lệnh còn hiệu lực (HPG còn lại, VCB) bị hủy. Lệnh FPT đã khớp hết giữ nguyên, phần HPG đã khớp (400 CP) vẫn được giữ.',
      action: { type: 'basketCancel', params: { ref: 'basket' } },
      route: '/ro-lenh',
      highlight: 'basket-cancel-{basket}',
      checks: [
        { label: 'Trạng thái: khớp hết, đã hủy, đã hủy, bị từ chối', fn: (s) => legStatuses(s).join() === 'FILLED,CANCELLED,CANCELLED,REJECTED' },
        { label: 'Lệnh đã khớp hết giữ nguyên COMPLETED', fn: (s) => orderOf(s, 'basket_L1').status === 'COMPLETED' },
        { label: 'Phần HPG đã khớp được giữ (400 CP)', fn: (s) => orderOf(s, 'basket_L2').executed_qty === 400 },
        { label: 'Lệnh GTD ngoài rổ không bị ảnh hưởng', fn: (s) => orderOf(s, 'gtd').status === 'ACTIVE' },
      ],
    },
    {
      id: 'positions',
      caption: 'Bảng Vị thế vẫn giữ mức TP/SL đã cấu hình theo giá vốn. Vị thế mẫu là dữ liệu cố định của demo nên lệnh khớp trong rổ không đổi giá vốn ở đây.',
      action: { type: 'note' },
      route: '/vi-the',
      highlight: 'position-row-{position}',
      settle: 0,
      checks: [{ label: 'Cấu hình TP/SL vẫn còn sau khi gửi và hủy rổ', fn: (s) => Object.keys(useTpSlStore.getState().configsByUser[user(s)] ?? {}).length > 0 }],
    },
    {
      id: 'blotter',
      caption: 'Kết quả trên Sổ lệnh: mọi lệnh của rổ mang nhãn "Rổ" kèm mã rổ, bấm vào để về màn Rổ lệnh. Lệnh GTD hiện ngày hết hạn, lệnh bị từ chối không có trong sổ.',
      action: { type: 'note' },
      route: BOOK_ROUTE,
      highlight: 'basket-badge-{basket_L1}',
      settle: 0,
      checks: [
        { label: 'Sổ lệnh có 4 lệnh: 1 GTD ngoài rổ và 3 lệnh của rổ', fn: (s) => s.orders.length === 4 && s.orders.filter((o) => o.basket_id === s.ctx.refs.basket).length === 3 },
        { label: 'Lệnh PRO bị từ chối không nằm trong sổ', fn: (s) => !s.orders.some((o) => o.strategy_type === 'PRO') },
      ],
    },
  ],
}
