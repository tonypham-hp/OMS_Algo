// Màu biểu đồ nến lấy từ token theme (Đợt 9). lightweight-charts vẽ bằng canvas nên không nhận chuỗi var(--token);
// phải đọc giá trị đã phân giải. Đọc trực tiếp trên phần tử chứa biểu đồ: biến CSS kế thừa xuống phần tử đó, nên
// đúng cho cả cửa sổ chính lẫn cửa sổ tách rời (data-theme/data-palette được windowMirror đồng bộ sang).
import { ColorType, CrosshairMode, type ChartOptions, type DeepPartial } from 'lightweight-charts'
import { PALETTES, type TokenName } from '@/config/theme'
import type { Timeframe } from './candles'

/** Đọc token đã phân giải từ phần tử (kế thừa biến CSS); rỗng thì về màu theme tối mặc định. */
function readVar(el: HTMLElement, name: TokenName): string {
  const view = el.ownerDocument.defaultView ?? window
  const value = view.getComputedStyle(el).getPropertyValue(`--${name}`).trim()
  return value || PALETTES.dark[name]
}

export interface CandleColors {
  up: string
  down: string
  volumeUp: string
  volumeDown: string
}

/** Màu nến tăng/giảm theo quy ước VN (tăng xanh, giảm đỏ; tự đổi theo bảng màu mù màu). */
export function candleColors(el: HTMLElement): CandleColors {
  return {
    up: readVar(el, 'price-up'),
    down: readVar(el, 'price-down'),
    volumeUp: readVar(el, 'price-up'),
    volumeDown: readVar(el, 'price-down'),
  }
}

/** Tùy chọn biểu đồ từ token; bật attributionLogo (logo dẫn tới tradingview.com — thỏa yêu cầu ghi công). */
export function chartOptionsFromTokens(el: HTMLElement, timeframe: Timeframe): DeepPartial<ChartOptions> {
  const border = readVar(el, 'border')
  return {
    autoSize: true,
    layout: {
      attributionLogo: true,
      background: { type: ColorType.Solid, color: readVar(el, 'surface') },
      textColor: readVar(el, 'text-muted'),
      fontFamily: 'inherit',
    },
    grid: {
      vertLines: { color: border },
      horzLines: { color: border },
    },
    crosshair: { mode: CrosshairMode.Normal },
    rightPriceScale: { borderColor: border },
    timeScale: {
      borderColor: border,
      // Khung trong ngày hiện giờ; khung ngày chỉ hiện ngày.
      timeVisible: timeframe !== '1D',
      secondsVisible: false,
    },
  }
}

/** Màu các đường tham chiếu/trần/sàn. */
export function bandLineColors(el: HTMLElement): { ref: string; ceiling: string; floor: string } {
  return {
    ref: readVar(el, 'price-ref'),
    ceiling: readVar(el, 'price-ceiling'),
    floor: readVar(el, 'price-floor'),
  }
}

/** Màu đường lệnh (mua/bán) và đường cảnh báo khi kéo ra ngoài biên. */
export function orderLineColors(el: HTMLElement): { buy: string; sell: string; warning: string } {
  return { buy: readVar(el, 'buy'), sell: readVar(el, 'sell'), warning: readVar(el, 'danger') }
}

/** Màu lớp phủ thuật toán: đường arrival, đường VWAP (không dùng màu giá vì không mang nghĩa tăng/giảm). */
export function algoLineColors(el: HTMLElement): { arrival: string; vwap: string } {
  return { arrival: readVar(el, 'chart-plan'), vwap: readVar(el, 'chart-actual') }
}

/** Màu đường cảnh báo giá: nét đứt màu vàng/amber trung tính (không gắn chiều mua/bán). */
export function alertLineColor(el: HTMLElement): string {
  return readVar(el, 'price-ref')
}

/** Màu chấm khớp của lệnh con theo chiều (tăng xanh/giảm đỏ, tự đổi theo bảng màu mù màu). */
export function execMarkerColors(el: HTMLElement): { buy: string; sell: string } {
  return { buy: readVar(el, 'price-up'), sell: readVar(el, 'price-down') }
}
