// Trạng thái của một dòng Bảng giá (Đợt 11A, mục 5): mã ngừng giao dịch ngày này (chuyển sàn), tạm ngừng, mở lại
// sau tạm ngừng, hạn chế giao dịch (khớp định kỳ theo lượt, có đếm ngược). Hàm thuần theo quote và giờ giả lập.
import type { SymbolQuote } from '@/types'

export interface BoardRowStatus {
  /** Nhãn ngắn hiện cạnh mã; null: bình thường. */
  tag: string | null
  /** Giải thích đầy đủ (chú thích, nhãn đọc). */
  title: string
  /** Dòng không giao dịch: ô giá 3 mức, khớp lệnh để trống, dòng mờ. */
  inactive: boolean
  tone: 'warning' | 'danger' | 'info' | null
}

const mmss = (seconds: number) => {
  const left = Math.max(0, Math.floor(seconds))
  return `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`
}

export function boardRowStatus(quote: SymbolQuote, simSeconds: number): BoardRowStatus {
  if (quote.board === null) {
    return { tag: 'Ngừng GD', title: 'Ngừng giao dịch ngày này (chuyển sàn)', inactive: true, tone: 'danger' }
  }
  if (quote.halt?.status === 'HALTED') {
    return { tag: 'Tạm ngừng', title: 'Mã đang tạm ngừng giao dịch', inactive: true, tone: 'danger' }
  }
  if (quote.halt?.status === 'REOPEN') {
    const end = quote.halt.reopen_end
    const countdown = end !== null && end > simSeconds ? ` ${mmss(end - simSeconds)}` : ''
    return { tag: `Mở lại${countdown}`, title: `Khớp định kỳ sau tạm ngừng${countdown ? `, còn${countdown}` : ''}`, inactive: false, tone: 'info' }
  }
  if (quote.trading_status === 'RESTRICTED') {
    const end = quote.phase?.call_end ?? null
    const countdown = end !== null && end > simSeconds ? ` ${mmss(end - simSeconds)}` : ''
    const locked = quote.phase?.session === 'PERIODIC_LOCK' ? ', đang khóa sửa/hủy' : ''
    return {
      tag: `Hạn chế${countdown}`,
      title: `Hạn chế giao dịch: chỉ khớp định kỳ theo lượt${countdown ? `, khớp lượt kế tiếp sau${countdown}` : ''}${locked}`,
      inactive: false,
      tone: 'warning',
    }
  }
  return { tag: null, title: '', inactive: false, tone: null }
}
