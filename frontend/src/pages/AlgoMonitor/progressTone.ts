import type { ExceptionSeverity } from '@/algo/exceptions'
import type { ProgressState } from '@/algo/progress'

export type Tone = 'success' | 'warning' | 'danger' | 'neutral'

/**
 * Màu của cột tiến độ theo trạng thái: xanh = đúng/vượt lịch hoặc đã xong, vàng = chậm lịch,
 * đỏ = chậm tới mức lỗi (`behindSeverity` = 'error' của ngoại lệ chậm lịch), xám = chưa có lịch để so.
 */
export function toneOf(state: ProgressState, behindSeverity?: ExceptionSeverity): Tone {
  switch (state) {
    case 'AHEAD':
    case 'ON_TRACK':
    case 'DONE':
      return 'success'
    case 'BEHIND':
      return behindSeverity === 'error' ? 'danger' : 'warning'
    default:
      return 'neutral'
  }
}
