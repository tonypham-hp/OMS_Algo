// Lớp phủ thuật toán trên biểu đồ (hàm thuần): đường arrival, đường VWAP thị trường từ lúc kích hoạt, chấm đánh dấu
// từng lần khớp của lệnh con, và vùng thời gian chạy. Dùng ĐÚNG getExecQuality/getMarketWindow (Đợt 2), không tính lại.
import { getExecQuality, getMarketWindow } from '@/utils/execQuality'
import type { ChildOrder, Execution, MarketSnapshot, MarketWindowStats, ParentOrder, Side } from '@/types'
import { tradeTimeToUnix } from './candles'

export interface ExecMarkerInfo {
  /** Mốc thời gian khớp, giây epoch (cho trục biểu đồ). */
  unix: number
  /** 'YYYY-MM-DDTHH:mm:ss'. */
  time: string
  childId: string
  side: Side
  qty: number
  price: number
}

export interface AlgoOverlay {
  arrivalPrice: number | null
  /** VWAP thị trường trong khoảng (lấy từ getExecQuality, không tính lại). */
  vwap: number | null
  /** 0..1, tỷ lệ tham gia. */
  participation: number | null
  /** Vùng thời gian chạy lệnh, giây epoch; null khi chưa có arrival. */
  window: { fromUnix: number; toUnix: number } | null
  /** Một chấm cho mỗi lần khớp của lệnh con, màu theo chiều lệnh con. */
  markers: ExecMarkerInfo[]
}

export interface AlgoOverlayInput {
  order: ParentOrder
  children: ChildOrder[]
  executions: Execution[]
  snapshot: MarketSnapshot | null
  market: MarketWindowStats | null
  /** Giờ mô phỏng hiện tại 'YYYY-MM-DDTHH:mm:ss'. */
  now: string
}

export function buildAlgoOverlay({ order, children, executions, snapshot, market, now }: AlgoOverlayInput): AlgoOverlay {
  const quality = getExecQuality(order, children, executions, snapshot, market)
  const window = getMarketWindow(order, snapshot, now)
  const sideOf = new Map(children.map((child) => [child.child_order_id, child.side]))

  const markers = executions
    .map((execution) => ({
      unix: tradeTimeToUnix(execution.match_time),
      time: execution.match_time,
      childId: execution.child_order_id,
      side: sideOf.get(execution.child_order_id) ?? order.side,
      qty: execution.qty,
      price: execution.price,
    }))
    .sort((a, b) => a.unix - b.unix)

  return {
    arrivalPrice: quality.arrivalPrice,
    vwap: quality.vwap,
    participation: quality.participation,
    window: window ? { fromUnix: tradeTimeToUnix(window.from), toUnix: tradeTimeToUnix(window.to) } : null,
    markers,
  }
}
