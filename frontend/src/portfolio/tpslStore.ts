/** Cấu hình TP/SL theo giá vốn của từng vị thế, lưu theo người dùng trong localStorage. */
import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import type { TpSlConfig } from './tpsl'

/** Khóa một vị thế: tài khoản và mã. */
export const positionKey = (accountNo: string, symbol: string) => `${accountNo}:${symbol}`

interface TpSlState {
  configsByUser: Record<string, Record<string, TpSlConfig>>
  set: (username: string, key: string, config: TpSlConfig) => void
  clear: (username: string, key: string) => void
}

const NO_CONFIGS: Record<string, TpSlConfig> = {}

const browserStorage = (): Storage | undefined => (typeof window === 'undefined' ? undefined : window.localStorage)

const safeStorage: StateStorage = {
  getItem: (name) => {
    try {
      return browserStorage()?.getItem(name) ?? null
    } catch {
      return null
    }
  },
  setItem: (name, value) => {
    try {
      browserStorage()?.setItem(name, value)
    } catch {
      /* noop */
    }
  },
  removeItem: (name) => {
    try {
      browserStorage()?.removeItem(name)
    } catch {
      /* noop */
    }
  },
}

export const useTpSlStore = create<TpSlState>()(
  persist(
    (set) => ({
      configsByUser: {},
      set: (username, key, config) =>
        set((state) => ({
          configsByUser: { ...state.configsByUser, [username]: { ...state.configsByUser[username], [key]: config } },
        })),
      clear: (username, key) =>
        set((state) => {
          const rest = { ...state.configsByUser[username] }
          delete rest[key]
          return { configsByUser: { ...state.configsByUser, [username]: rest } }
        }),
    }),
    { name: 'oms-tpsl', storage: createJSONStorage(() => safeStorage) },
  ),
)

/** Selector ổn định: người dùng chưa có cấu hình thì trả cùng một đối tượng rỗng. */
export const selectTpSlConfigs = (username: string) => (state: TpSlState) => state.configsByUser[username] ?? NO_CONFIGS
