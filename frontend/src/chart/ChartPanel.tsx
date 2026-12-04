import { useState } from 'react'
import { PriceChart } from './PriceChart'
import type { Timeframe } from './candles'

/** Panel "Biểu đồ" của Bàn làm việc: mã theo nhóm liên kết; chuột phải để đặt lệnh tại giá; đường nháp theo phiếu cùng nhóm. */
export function ChartPanel() {
  const [timeframe, setTimeframe] = useState<Timeframe>('5m')
  return (
    <div className="h-full min-h-0">
      <PriceChart timeframe={timeframe} onTimeframeChange={setTimeframe} enableTrade />
    </div>
  )
}
