// Chế độ tải cho benchmark Bảng giá (Đợt 11A): `?stress=2000&hz=10` sinh 2.000 mã giả × 10 cập nhật/giây trong Web Worker.
// Chỉ có ở bản dev và bản build đo hiệu năng (VITE_ENABLE_STRESS=1, scripts/perf-board.mjs); bản build thường bỏ hẳn nhánh này.
export interface StressConfig {
  count: number
  hz: number
}

export const STRESS_ENABLED = import.meta.env.DEV || import.meta.env.VITE_ENABLE_STRESS === '1'

const STORAGE_KEY = 'oms-stress'

/** Đọc từ query string (lưu sessionStorage để giữ qua điều hướng trong tab), giới hạn 1–5.000 mã, 1–60 Hz. */
export function parseStress(search: string): StressConfig | null {
  const params = new URLSearchParams(search)
  const count = Number(params.get('stress'))
  if (!params.has('stress') || !Number.isFinite(count) || count <= 0) return null
  const hz = Number(params.get('hz') ?? 10)
  return { count: Math.min(5_000, Math.floor(count)), hz: Math.min(60, Math.max(1, Number.isFinite(hz) ? hz : 10)) }
}

export function readStress(): StressConfig | null {
  if (!STRESS_ENABLED || typeof window === 'undefined') return null
  try {
    const fromUrl = parseStress(window.location.search)
    if (fromUrl) {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(fromUrl))
      return fromUrl
    }
    const saved = window.sessionStorage.getItem(STORAGE_KEY)
    return saved ? (JSON.parse(saved) as StressConfig) : null
  } catch {
    return null
  }
}
