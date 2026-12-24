/**
 * Rổ lệnh: mẫu (lưu theo tài khoản người dùng trong localStorage) và các rổ đã gửi trong phiên làm việc.
 * Rổ đã gửi không lưu lại: lệnh nằm trong engine giả lập (mất khi tải lại trang), giữ lại sẽ thành rổ "mồ côi".
 */
import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import type { BasketSubmission, BasketTemplate } from './basket'

interface BasketState {
  templatesByUser: Record<string, BasketTemplate[]>
  submissionsByUser: Record<string, BasketSubmission[]>
  /** Lưu mẫu; trùng tên (không phân biệt hoa thường) thì ghi đè mẫu cũ. */
  saveTemplate: (username: string, template: BasketTemplate) => void
  removeTemplate: (username: string, templateId: string) => void
  addSubmission: (username: string, submission: BasketSubmission) => void
  /** Xóa rổ đã gửi khỏi danh sách theo dõi (lệnh vẫn nằm trong Sổ lệnh). */
  removeSubmission: (username: string, basketId: string) => void
}

const browserStorage = (): Storage | undefined => (typeof window === 'undefined' ? undefined : window.localStorage)

const safeStorage: StateStorage = {
  getItem: (name) => { try { return browserStorage()?.getItem(name) ?? null } catch { return null } },
  setItem: (name, value) => { try { browserStorage()?.setItem(name, value) } catch { /* noop */ } },
  removeItem: (name) => { try { browserStorage()?.removeItem(name) } catch { /* noop */ } },
}

export const useBasketStore = create<BasketState>()(
  persist(
    (set) => ({
      templatesByUser: {},
      submissionsByUser: {},

      saveTemplate: (username, template) =>
        set((state) => {
          const key = template.name.trim().toLowerCase()
          const kept = (state.templatesByUser[username] ?? []).filter(
            (item) => item.id !== template.id && item.name.trim().toLowerCase() !== key,
          )
          return { templatesByUser: { ...state.templatesByUser, [username]: [...kept, template] } }
        }),

      removeTemplate: (username, templateId) =>
        set((state) => ({
          templatesByUser: {
            ...state.templatesByUser,
            [username]: (state.templatesByUser[username] ?? []).filter((item) => item.id !== templateId),
          },
        })),

      addSubmission: (username, submission) =>
        set((state) => ({
          submissionsByUser: {
            ...state.submissionsByUser,
            [username]: [submission, ...(state.submissionsByUser[username] ?? [])],
          },
        })),

      removeSubmission: (username, basketId) =>
        set((state) => ({
          submissionsByUser: {
            ...state.submissionsByUser,
            [username]: (state.submissionsByUser[username] ?? []).filter((item) => item.basket_id !== basketId),
          },
        })),
    }),
    {
      name: 'oms-basket-templates',
      storage: createJSONStorage(() => safeStorage),
      partialize: (state) => ({ templatesByUser: state.templatesByUser }),
    },
  ),
)

const NO_TEMPLATES: BasketTemplate[] = []
const NO_SUBMISSIONS: BasketSubmission[] = []

/** Mảng rỗng ổn định khi chưa có dữ liệu (tránh vòng lặp vẽ lại của React). */
export const selectTemplates = (username: string) => (state: BasketState): BasketTemplate[] =>
  state.templatesByUser[username] ?? NO_TEMPLATES

export const selectSubmissions = (username: string) => (state: BasketState): BasketSubmission[] =>
  state.submissionsByUser[username] ?? NO_SUBMISSIONS
