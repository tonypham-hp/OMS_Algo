/**
 * Hook chạy alert engine sau mỗi tick thị trường.
 * - Lấy quotes + sim_seconds từ market store
 * - Với mỗi quote, kiểm tra alerts của user
 * - Alert fire → đẩy thông báo chuông qua store.push() + markFired trong alert store
 * Gọi một lần ở AppLayout (cạnh useNotificationSync).
 */
import { useEffect, useRef } from 'react'
import { useAuthStore } from '@/store/auth.store'
import { useMarketStore } from '@/store/market.store'
import { useNotificationStore } from '@/store/notification.store'
import { rulesForQuote } from '@/utils/hose'
import { selectAlerts, useAlertStore } from '@/conditions/alertStore'
import { alertsForSymbol, checkAlerts } from '@/conditions/alertEngine'
import type { ConditionSnapshot } from '@/conditions/types'
import type { PriceAlert } from '@/conditions/alertStore'

// Stable selector khi chưa đăng nhập — tránh React infinite loop từ inline () => [].
const NO_ALERTS: PriceAlert[] = []
const selectNoAlerts = (): PriceAlert[] => NO_ALERTS

export function useAlertRunner() {
  const username = useAuthStore((state) => state.user?.username)
  const quotes = useMarketStore((state) => state.quotes)
  const simSeconds = useMarketStore((state) => state.sim_seconds)
  const alerts = useAlertStore(username ? selectAlerts(username) : selectNoAlerts)
  const markFired = useAlertStore((state) => state.markFired)
  const push = useNotificationStore((state) => state.push)

  const lastSimRef = useRef<number>(-1)

  useEffect(() => {
    if (!username) return
    if (simSeconds === lastSimRef.current) return
    lastSimRef.current = simSeconds

    const enabledAlerts = alerts.filter((a) => a.enabled && !a.group.fired)
    if (enabledAlerts.length === 0) return

    // Per-symbol alerts work correctly with an empty watchlist map.
    const watchlistSymbols: Record<string, string[]> = {}
    const now = new Date().toISOString()

    for (const quote of quotes) {
      const applicable = alertsForSymbol(enabledAlerts, quote.symbol, watchlistSymbols)
      if (applicable.length === 0) continue

      const { rules } = rulesForQuote(quote)
      const snap: ConditionSnapshot = {
        symbol: quote.symbol,
        lastPrice: quote.last_price ?? quote.ref_price,
        prevClose: quote.ref_price,
        volume: quote.total_volume,
        secondsOfDay: simSeconds,
      }

      const fired = checkAlerts(applicable, snap, rules, now)
      for (const f of fired) {
        markFired(username, f.alert.id, f.firedAt)
        push(username, {
          id: `alert-${f.alert.id}-${f.firedAt}`,
          notification_type: 'PRICE_ALERT',
          parent_order_id: f.symbol,
          message: `Cảnh báo: ${f.alert.description} (${f.symbol})`,
          time: f.firedAt,
          read: false,
        })
      }
    }
  }, [simSeconds, quotes, alerts, username, markFired, push])
}
