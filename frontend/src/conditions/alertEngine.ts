/**
 * Alert evaluation engine: kiểm tra danh sách cảnh báo với snapshot thị trường.
 * Pure functions — không phụ thuộc state/store.
 */
import type { RulePack } from '@/rules/types'
import type { ConditionSnapshot } from './types'
import { evaluateGroup } from './evaluate'
import type { PriceAlert } from './alertStore'

export interface FiredAlert {
  alert: PriceAlert
  /** Symbol thực sự kích hoạt (quan trọng khi alert gắn watchlist). */
  symbol: string
  firedAt: string
}

/**
 * Kiểm tra một alert với snapshot của một symbol.
 * Trả về FiredAlert nếu kích hoạt, null nếu không.
 */
export function checkAlert(
  alert: PriceAlert,
  snap: ConditionSnapshot,
  rules: RulePack,
  now: string = new Date().toISOString()
): FiredAlert | null {
  if (!alert.enabled) return null
  if (alert.group.fired) return null
  // Alert theo symbol: snapshot phải khớp
  if (alert.symbol !== null && alert.symbol !== snap.symbol) return null

  const result = evaluateGroup(alert.group, snap, rules)
  if (!result.met) return null

  return { alert, symbol: snap.symbol, firedAt: now }
}

/**
 * Kiểm tra nhiều alerts với một snapshot.
 * Trả về tất cả alerts đã kích hoạt.
 */
export function checkAlerts(
  alerts: PriceAlert[],
  snap: ConditionSnapshot,
  rules: RulePack,
  now?: string
): FiredAlert[] {
  const fired: FiredAlert[] = []
  for (const alert of alerts) {
    const result = checkAlert(alert, snap, rules, now)
    if (result) fired.push(result)
  }
  return fired
}

/**
 * Lọc alerts áp dụng cho một symbol (theo symbol cụ thể hoặc theo watchlist có chứa symbol đó).
 */
export function alertsForSymbol(
  alerts: PriceAlert[],
  symbol: string,
  watchlistSymbols: Record<string, string[]>
): PriceAlert[] {
  return alerts.filter((a) => {
    if (a.symbol === symbol) return true
    if (a.watchlistId !== null) {
      const symbols = watchlistSymbols[a.watchlistId] ?? []
      return symbols.includes(symbol)
    }
    return false
  })
}
