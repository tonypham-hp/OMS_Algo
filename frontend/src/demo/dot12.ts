import { selectAlerts, useAlertStore } from '@/conditions/alertStore'
import { alertsForSymbol, checkAlerts } from '@/conditions/alertEngine'
import { describeGroup } from '@/conditions/alertDescribe'
import type { ConditionGroup, ConditionSnapshot } from '@/conditions/types'
import { cancelBasket, submitBasket } from '@/baskets/basket'
import { selectSubmissions, useBasketStore } from '@/baskets/basketStore'
import { shiftTradingDays } from '@/rules/calendar'
import { SEED_POSITIONS } from '@/mocks/seedPositions'
import { positionKey, useTpSlStore } from '@/portfolio/tpslStore'
import type { TpSlConfig } from '@/portfolio/tpsl'
import { useAuthStore } from '@/store/auth.store'
import { useNotificationStore } from '@/store/notification.store'
import { formatClock } from '@/lib/format'
import { rulesForQuote } from '@/utils/hose'
import type { DemoAction, DemoContext, DemoEnv } from './types'

// Các thao tác của kịch bản tổng kết Đợt 12 (kịch bản 15) trên dữ liệu phía giao diện: cảnh báo giá, thông báo,
// TP/SL theo giá vốn, rổ lệnh. Đặt lệnh và hủy lệnh vẫn đi qua engine như mọi kịch bản.
// Mọi mã tạo ra có tiền tố DEMO_PREFIX để dọn được khi chạy lại kịch bản.

export const DEMO_PREFIX = 'demo-'
export const DEMO_BASKET_PREFIX = 'BK-DEMO'

/** Người dùng đang đăng nhập; chạy headless (test) không có thì dùng user của môi trường. */
const usernameOf = (env: DemoEnv) => useAuthStore.getState().user?.username ?? env.userId

/** Mốc thời gian theo đồng hồ giả lập, để dữ liệu của kịch bản giống nhau mỗi lần chạy. */
function simIso(env: DemoEnv): string {
  const state = env.simulator.getState()
  return `${state.trading_date}T${formatClock(state.sim_seconds)}`
}

/** Xóa dữ liệu kịch bản 15 đã tạo ở lần chạy trước (Làm lại): cảnh báo, thông báo, TP/SL, rổ. */
export function cleanupDot12(env: DemoEnv) {
  const username = usernameOf(env)
  const alerts = selectAlerts(username)(useAlertStore.getState())
  alerts.filter((alert) => alert.id.startsWith(DEMO_PREFIX)).forEach((alert) => useAlertStore.getState().remove(username, alert.id))

  const feed = useNotificationStore.getState().feeds[username]
  feed?.items
    .filter((item) => item.id.startsWith(`alert-${DEMO_PREFIX}`))
    .forEach((item) => useNotificationStore.getState().remove(username, item.id))

  const configs = useTpSlStore.getState().configsByUser[username] ?? {}
  Object.keys(configs)
    .filter((key) => key.startsWith(`${env.account}:`) && SEED_POSITIONS.some((position) => positionKey(position.account_no, position.symbol) === key))
    .forEach((key) => useTpSlStore.getState().clear(username, key))

  selectSubmissions(username)(useBasketStore.getState())
    .filter((submission) => submission.basket_id.startsWith(DEMO_BASKET_PREFIX))
    .forEach((submission) => useBasketStore.getState().removeSubmission(username, submission.basket_id))
}

type Dot12Action = Extract<DemoAction, { type: 'alert' | 'fireAlerts' | 'tpsl' | 'basketSubmit' | 'basketCancel' }>

export function runDot12Action(env: DemoEnv, ctx: DemoContext, action: Dot12Action) {
  const username = usernameOf(env)
  switch (action.type) {
    case 'alert': {
      const { ref, symbol, operator, value } = action.params
      const id = `${DEMO_PREFIX}${ref}`
      const group: ConditionGroup = {
        id: `${id}-group`,
        conditions: [{ id: `${id}-c1`, kind: 'PRICE', symbol, operator, value }],
        action: 'NOTIFY',
        fired: false,
      }
      useAlertStore.getState().add(username, {
        id,
        symbol,
        watchlistId: null,
        group,
        description: describeGroup(group),
        enabled: true,
        createdAt: simIso(env),
        firedAt: null,
      })
      ctx.refs[ref] = id
      return
    }
    case 'fireAlerts': {
      // Như useAlertRunner chạy sau mỗi nhịp giá: xét cảnh báo của người dùng với giá hiện tại, kích hoạt thì đẩy thông báo.
      const state = env.simulator.getState()
      const now = simIso(env)
      const enabled = selectAlerts(username)(useAlertStore.getState()).filter((alert) => alert.enabled && !alert.group.fired)
      for (const quote of state.quotes) {
        const applicable = alertsForSymbol(enabled, quote.symbol, {})
        if (applicable.length === 0) continue
        const snap: ConditionSnapshot = {
          symbol: quote.symbol,
          lastPrice: quote.last_price ?? quote.ref_price,
          prevClose: quote.ref_price,
          volume: quote.total_volume,
          secondsOfDay: state.sim_seconds,
        }
        for (const fired of checkAlerts(applicable, snap, rulesForQuote(quote).rules, now)) {
          useAlertStore.getState().markFired(username, fired.alert.id, fired.firedAt)
          useNotificationStore.getState().push(username, {
            id: `alert-${fired.alert.id}-${fired.firedAt}`,
            notification_type: 'PRICE_ALERT',
            parent_order_id: fired.symbol,
            message: `Cảnh báo: ${fired.alert.description} (${fired.symbol})`,
            time: fired.firedAt,
            read: false,
          })
        }
      }
      return
    }
    case 'tpsl': {
      // Vị thế đầu tiên của tài khoản đặt lệnh trong dữ liệu mẫu (cần có giá vốn).
      const position = SEED_POSITIONS.find((item) => item.account_no === env.account)
      if (!position) throw new Error(`Tài khoản ${env.account} chưa có vị thế mẫu để đặt TP/SL`)
      const config: TpSlConfig = {
        tp: { mode: 'PCT', value: action.params.tp_pct },
        sl: { mode: 'PCT', value: action.params.sl_pct },
      }
      useTpSlStore.getState().set(username, positionKey(position.account_no, position.symbol), config)
      ctx.refs[action.params.ref] = `${position.account_no}-${position.symbol}`
      return
    }
    case 'basketSubmit': {
      const { ref, name, legs } = action.params
      const basketId = `${DEMO_BASKET_PREFIX}-${ref}`
      const basket = {
        id: basketId,
        name,
        account_no: env.account,
        // Lệnh GTD chưa có ngày hết hạn: lấy ngày giao dịch thứ 3 kể từ ngày mô phỏng (luôn hợp lệ, không phụ thuộc ngày thật).
        legs: legs.map((leg, index) => ({
          ...leg,
          id: `L${index + 1}`,
          valid_to: leg.persistence_mode === 'GTD' && !leg.valid_to ? shiftTradingDays(env.simulator.getState().trading_date, 3) : leg.valid_to,
        })),
      }
      const submission = submitBasket(basket, (request) => env.engine.createOrder(request, env.userId), simIso(env))
      ctx.baskets[ref] = submission
      ctx.refs[ref] = basketId
      // Mã lệnh của từng lệnh trong rổ (basket_L1, ...) để các bước sau khớp, tô sáng hoặc kiểm tra.
      submission.legs.forEach((outcome) => {
        if (outcome.order_id) ctx.refs[`${ref}_${outcome.leg.id}`] = outcome.order_id
      })
      useBasketStore.getState().addSubmission(username, submission)
      return
    }
    case 'basketCancel': {
      const submission = ctx.baskets[action.params.ref]
      if (!submission) throw new Error(`Kịch bản chưa gửi rổ "${action.params.ref}"`)
      cancelBasket(submission, env.engine.listOrders(), (orderId) => env.engine.cancelOrder(orderId, env.userId))
      return
    }
  }
}
