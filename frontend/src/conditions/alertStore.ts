/**
 * Cảnh báo giá: model dữ liệu và Zustand store.
 * Mỗi Alert có thể gắn với một mã cụ thể HOẶC một danh mục theo dõi (watchlist).
 * Lưu theo tài khoản trong localStorage.
 */
import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import type { ConditionGroup } from './types'

export interface PriceAlert {
  id: string
  /** Mã chứng khoán cụ thể; null nếu áp dụng cho cả watchlist. */
  symbol: string | null
  /** ID watchlist; null nếu gắn với một mã cụ thể. */
  watchlistId: string | null
  /** Nhóm điều kiện AND. */
  group: ConditionGroup
  /** Mô tả tiếng Việt tự động sinh. */
  description: string
  /** Có bật không. */
  enabled: boolean
  /** Ngày/giờ tạo (ISO string). */
  createdAt: string
  /** Ngày/giờ kích hoạt lần cuối (ISO string), null nếu chưa. */
  firedAt: string | null
}

interface AlertState {
  /** Cảnh báo theo tài khoản. */
  alertsByUser: Record<string, PriceAlert[]>
  add: (username: string, alert: PriceAlert) => void
  update: (username: string, id: string, patch: Partial<Omit<PriceAlert, 'id'>>) => void
  remove: (username: string, id: string) => void
  toggle: (username: string, id: string) => void
  /** Đánh dấu đã kích hoạt (fired). */
  markFired: (username: string, alertId: string, firedAt: string) => void
}

const browserStorage = (): Storage | undefined => (typeof window === 'undefined' ? undefined : window.localStorage)

const safeStorage: StateStorage = {
  getItem: (name) => { try { return browserStorage()?.getItem(name) ?? null } catch { return null } },
  setItem: (name, value) => { try { browserStorage()?.setItem(name, value) } catch { /* noop */ } },
  removeItem: (name) => { try { browserStorage()?.removeItem(name) } catch { /* noop */ } },
}

export const useAlertStore = create<AlertState>()(
  persist(
    (set) => ({
      alertsByUser: {},

      add: (username, alert) =>
        set((state) => ({
          alertsByUser: {
            ...state.alertsByUser,
            [username]: [...(state.alertsByUser[username] ?? []), alert],
          },
        })),

      update: (username, id, patch) =>
        set((state) => ({
          alertsByUser: {
            ...state.alertsByUser,
            [username]: (state.alertsByUser[username] ?? []).map((a) =>
              a.id === id ? { ...a, ...patch } : a
            ),
          },
        })),

      remove: (username, id) =>
        set((state) => ({
          alertsByUser: {
            ...state.alertsByUser,
            [username]: (state.alertsByUser[username] ?? []).filter((a) => a.id !== id),
          },
        })),

      toggle: (username, id) =>
        set((state) => ({
          alertsByUser: {
            ...state.alertsByUser,
            [username]: (state.alertsByUser[username] ?? []).map((a) =>
              a.id === id ? { ...a, enabled: !a.enabled } : a
            ),
          },
        })),

      markFired: (username, alertId, firedAt) =>
        set((state) => ({
          alertsByUser: {
            ...state.alertsByUser,
            [username]: (state.alertsByUser[username] ?? []).map((a) =>
              a.id === alertId
                ? { ...a, firedAt, group: { ...a.group, fired: true } }
                : a
            ),
          },
        })),
    }),
    {
      name: 'oms-price-alerts',
      storage: createJSONStorage(() => safeStorage),
    }
  )
)

const NO_ALERTS: PriceAlert[] = []

/** Lấy cảnh báo của một user, trả mảng rỗng ổn định nếu chưa có (stable ref để tránh vòng lặp React). */
export const selectAlerts = (username: string) => (state: AlertState): PriceAlert[] =>
  state.alertsByUser[username] ?? NO_ALERTS
