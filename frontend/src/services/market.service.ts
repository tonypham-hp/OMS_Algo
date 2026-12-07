import { marketTape, resetDemoDay } from '@/mocks/runtime'
import { marketSimulator } from '@/mocks/simulator'
import type { MarketState, MarketTrade, SimSpeed } from '@/types'

// Hiện lấy giá từ bộ giả lập chạy trong trình duyệt. Khi có backend, chỉ cần đổi phần ruột
// của `subscribe` sang WebSocket; component và hook không phải sửa.
export const marketService = {
  subscribe(listener: (state: MarketState) => void) {
    const unsubscribe = marketSimulator.subscribe(listener)
    marketSimulator.start()
    return () => {
      unsubscribe()
      marketSimulator.stop()
    }
  },
  /** Tick khớp toàn thị trường sau mỗi nhịp (đủ từng lần, không gộp). */
  subscribeTrades: (listener: (trades: MarketTrade[]) => void) => marketSimulator.onTrades(listener),
  /**
   * Tick khớp đã ghi của một mã trong khoảng [from, to] (cả hai đầu, 'YYYY-MM-DDTHH:mm:ss').
   * Dùng dựng nến phần phiên đã trôi qua. Backend sau này đổi sang REST/WebSocket, component không phải sửa.
   */
  listTicks: (symbol: string, from: string, to: string): MarketTrade[] => marketTape.list(symbol, from, to),
  setSpeed: (speed: SimSpeed) => marketSimulator.setSpeed(speed),
  resetDay: () => resetDemoDay(),
  nextDay: () => marketSimulator.nextDay(),
  /** Đổi ngày mô phỏng (ném lỗi nếu không phải ngày giao dịch hoặc lùi về quá khứ). */
  setTradingDate: (date: string) => marketSimulator.setTradingDate(date),
}
