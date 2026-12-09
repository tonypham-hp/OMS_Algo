/**
 * Hook chạy alert engine sau mỗi tick thị trường.
 * - Lấy quotes + sim_seconds từ market store
 * - Với mỗi quote, kiểm tra alerts của user
 * - Alert fire → đẩy thông báo chuông + markFired trong store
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

export function useAlertRunner() {
  const username = useAuthStore((state) => state.user?.username)
  const quotes = useMarketStore((state) => state.quotes)
  const simSeconds = useMarketStore((state) => state.sim_seconds)
  const alerts = useAlertStore(username ? selectAlerts(username) : () => [])
  const markFired = useAlertStore((state) => state.markFired)

  // Inject bell notification via notification store's feeds
  const notifFeeds = useNotificationStore((state) => state.feeds)
  const setFeeds = useNotificationStore.setState

  // Track last sim_seconds to avoid re-running on same tick
  const lastSimRef = useRef<number>(-1)

  useEffect(() => {
    if (!username) return
    if (simSeconds === lastSimRef.current) return
    lastSimRef.current = simSeconds

    const enabledAlerts = alerts.filter((a) => a.enabled && !a.group.fired)
    if (enabledAlerts.length === 0) return

    // Build watchlist symbol map (all symbols from all alert watchlists)
    const watchlistSymbols: Record<string, string[]> = {}
    // We don't have direct watchlist access here; alertsForSymbol handles per-symbol alerts correctly.
    // Watchlist-based alerts need the caller to pass watchlistSymbols; here we pass empty map
    // since watchlist support in runner is wired in a future step via the /canh-bao page.
    // Per-symbol alerts work correctly with the empty map.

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

        // Push in-app bell notification
        const notifId = `alert-${f.alert.id}-${f.firedAt}`
        const newNotif = {
          id: notifId,
          notification_type: 'PRICE_ALERT' as const,
          parent_order_id: '',
          message: `Cảnh báo: ${f.alert.description} (${f.symbol})`,
          time: f.firedAt,
          read: false,
        }
        setFeeds((state) => {
          const feed = state.feeds[username] ?? { notifications: [], unread: 0 }
          return {
            feeds: {
              ...state.feeds,
              [username]: {
                notifications: [newNotif, ...feed.notifications].slice(0, 50),
                unread: feed.unread + 1,
              },
            },
          }
        })
      }
    }
  }, [simSeconds, quotes, alerts, username, markFired, setFeeds])
}
