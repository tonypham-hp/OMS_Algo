import { useState } from 'react'
import { PriceChart } from '@/chart/PriceChart'
import type { Timeframe } from '@/chart/candles'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { OrderDetailData, ParentOrder } from '@/types'

interface OrderChartCardProps {
  order: ParentOrder
  detail: OrderDetailData
}

/** Thẻ biểu đồ nến trên Chi tiết lệnh. Lớp phủ lệnh/thuật toán (arrival, VWAP, chấm khớp) thêm ở commit sau. */
export function OrderChartCard({ order }: OrderChartCardProps) {
  const [timeframe, setTimeframe] = useState<Timeframe>('5m')
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>
          <h2>Biểu đồ {order.symbol}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-80">
          <PriceChart symbol={order.symbol} timeframe={timeframe} onTimeframeChange={setTimeframe} />
        </div>
      </CardContent>
    </Card>
  )
}
