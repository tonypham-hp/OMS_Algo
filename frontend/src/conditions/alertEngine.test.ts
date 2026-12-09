import { describe, expect, it } from 'vitest'
import { STO_KRX_2025 } from '@/rules/packs/sto-krx-2025'
import type { PriceAlert } from './alertStore'
import type { ConditionSnapshot } from './types'
import { alertsForSymbol, checkAlert, checkAlerts } from './alertEngine'

const CONTINUOUS_SECONDS = 36000 // 10:00

function mkAlert(overrides: Partial<PriceAlert> = {}): PriceAlert {
  return {
    id: 'a1',
    symbol: 'FPT',
    watchlistId: null,
    group: {
      id: 'g1',
      conditions: [{ id: 'c1', kind: 'PRICE', symbol: 'FPT', operator: 'GTE', value: 118000 }],
      action: 'NOTIFY',
      fired: false,
    },
    description: 'Giá FPT ≥ 118.000đ trở lên',
    enabled: true,
    createdAt: '2026-12-09T09:00:00.000Z',
    firedAt: null,
    ...overrides,
  }
}

function mkSnap(overrides: Partial<ConditionSnapshot> = {}): ConditionSnapshot {
  return {
    symbol: 'FPT',
    lastPrice: 120000,
    prevClose: 115000,
    volume: 1000000,
    secondsOfDay: CONTINUOUS_SECONDS,
    ...overrides,
  }
}

describe('checkAlert', () => {
  it('fires when price meets threshold in CONTINUOUS session', () => {
    const result = checkAlert(mkAlert(), mkSnap(), STO_KRX_2025)
    expect(result).not.toBeNull()
    expect(result?.symbol).toBe('FPT')
  })

  it('does not fire when disabled', () => {
    const result = checkAlert(mkAlert({ enabled: false }), mkSnap(), STO_KRX_2025)
    expect(result).toBeNull()
  })

  it('does not fire when group.fired=true', () => {
    const alert = mkAlert()
    alert.group.fired = true
    expect(checkAlert(alert, mkSnap(), STO_KRX_2025)).toBeNull()
  })

  it('does not fire when price below threshold', () => {
    expect(checkAlert(mkAlert(), mkSnap({ lastPrice: 110000 }), STO_KRX_2025)).toBeNull()
  })

  it('does not fire for wrong symbol (per-symbol alert)', () => {
    expect(checkAlert(mkAlert({ symbol: 'VNM' }), mkSnap({ symbol: 'FPT' }), STO_KRX_2025)).toBeNull()
  })

  it('does not fire outside CONTINUOUS session (ATO)', () => {
    expect(checkAlert(mkAlert(), mkSnap({ secondsOfDay: 32700 }), STO_KRX_2025)).toBeNull()
  })
})

describe('checkAlerts – watchlist', () => {
  it('fires only the matching alert in a list of mixed alerts', () => {
    const alerts = [
      mkAlert({ id: 'a1', symbol: 'FPT' }),
      mkAlert({ id: 'a2', symbol: 'VNM', group: { id: 'g2', conditions: [{ id: 'c2', kind: 'PRICE', symbol: 'VNM', operator: 'GTE', value: 50000 }], action: 'NOTIFY', fired: false } }),
    ]
    const snap = mkSnap({ symbol: 'FPT', lastPrice: 120000 })
    const fired = checkAlerts(alerts, snap, STO_KRX_2025)
    expect(fired).toHaveLength(1)
    expect(fired[0].alert.id).toBe('a1')
  })

  it('watchlist alert fires for any symbol in watchlist', () => {
    const watchlistAlert = mkAlert({
      id: 'wl-a',
      symbol: null,
      watchlistId: 'wl-1',
      group: { id: 'g3', conditions: [{ id: 'c3', kind: 'PRICE', symbol: 'HPG', operator: 'GTE', value: 20000 }], action: 'NOTIFY', fired: false },
    })
    const snap: ConditionSnapshot = { symbol: 'HPG', lastPrice: 25000, prevClose: 20000, volume: 500000, secondsOfDay: CONTINUOUS_SECONDS }
    const watchlistSymbols = { 'wl-1': ['FPT', 'VNM', 'HPG'] }
    const applicable = alertsForSymbol([watchlistAlert], 'HPG', watchlistSymbols)
    expect(applicable).toHaveLength(1)
    const fired = checkAlerts(applicable, snap, STO_KRX_2025)
    expect(fired).toHaveLength(1)
    expect(fired[0].symbol).toBe('HPG')
  })

  it('watchlist alert does NOT fire for symbol not in watchlist', () => {
    const watchlistAlert = mkAlert({
      id: 'wl-b',
      symbol: null,
      watchlistId: 'wl-1',
      group: { id: 'g4', conditions: [{ id: 'c4', kind: 'PRICE', symbol: 'SSI', operator: 'GTE', value: 20000 }], action: 'NOTIFY', fired: false },
    })
    const watchlistSymbols = { 'wl-1': ['FPT', 'VNM'] }
    const applicable = alertsForSymbol([watchlistAlert], 'SSI', watchlistSymbols)
    expect(applicable).toHaveLength(0)
  })
})
