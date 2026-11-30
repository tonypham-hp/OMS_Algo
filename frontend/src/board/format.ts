// Định dạng số của Bảng giá (Đợt 11A). Giá lưu là số nguyên ĐỒNG; bảng mặc định hiện NGHÌN ĐỒNG, 2 số lẻ
// (25.150 đ → "25,15"), như bảng giá các công ty chứng khoán VN. Phiếu lệnh vẫn nhập và hiện bằng đồng.
// Dấu thập phân, phân cách nghìn theo vi-VN như mọi màn khác của app.
export type BoardPriceUnit = 'thousand' | 'dong'
export type BoardVolumeScale = 1 | 10

const thousandFormatter = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const integerFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })
const percentFormatter = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Giá: null/không có → chuỗi rỗng (ô trống). */
export function formatBoardPrice(price: number | null | undefined, unit: BoardPriceUnit = 'thousand'): string {
  if (price === null || price === undefined || !Number.isFinite(price)) return ''
  return unit === 'thousand' ? thousandFormatter.format(price / 1000) : integerFormatter.format(price)
}

/** Chênh lệch so tham chiếu, có dấu: +0,35 / −1,20 (dấu trừ Unicode, đọc rõ hơn gạch nối). */
export function formatBoardChange(change: number | null | undefined, unit: BoardPriceUnit = 'thousand'): string {
  if (change === null || change === undefined || !Number.isFinite(change)) return ''
  const text = formatBoardPrice(Math.abs(change), unit)
  return change > 0 ? `+${text}` : change < 0 ? `−${text}` : text
}

export function formatBoardPercent(percent: number | null | undefined): string {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return ''
  const text = `${percentFormatter.format(Math.abs(percent))}%`
  return percent > 0 ? `+${text}` : percent < 0 ? `−${text}` : text
}

/**
 * Khối lượng theo cổ phiếu; tùy chọn ×10 hiện số đã chia 10 (đơn vị 10 cổ phiếu, như nhiều bảng giá VN),
 * làm tròn xuống. 0 vẫn hiện "0"; không có → ô trống.
 */
export function formatBoardVolume(qty: number | null | undefined, scale: BoardVolumeScale = 1): string {
  if (qty === null || qty === undefined || !Number.isFinite(qty)) return ''
  return integerFormatter.format(scale === 10 ? Math.floor(qty / 10) : qty)
}

/** Nhãn đơn vị cho chú thích của bảng. */
export const unitLabel = (unit: BoardPriceUnit, scale: BoardVolumeScale) =>
  `Giá: ${unit === 'thousand' ? 'nghìn đồng' : 'đồng'} · KL: ${scale === 10 ? '×10 cổ phiếu' : 'cổ phiếu'}`
