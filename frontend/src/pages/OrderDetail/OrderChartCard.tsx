import { useMemo, useState } from 'react'
import { buildAlgoOverlay } from '@/chart/algoOverlay'
import type { Timeframe } from '@/chart/candles'
import { orderPriceLines } from '@/chart/orderLines'
import { PriceChart } from '@/chart/PriceChart'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { formatClock } from '@/lib/format'
import { useMarketStore } from '@/store/market.store'
import type { OrderDetailData, ParentOrder } from '@/types'

interface OrderChartCardProps {
  order: ParentOrder
  detail: OrderDetailData
}

/** Thẻ biểu đồ nến trên Chi tiết lệnh: đường giá của lệnh + lớp phủ thuật toán (arrival/VWAP/chấm khớp lệnh con). */
export function OrderChartCard({ order, detail }: OrderChartCardProps) {
  const [timeframe, setTimeframe] = useState<Timeframe>('5m')

  const orderLines = useMemo(() => orderPriceLines(order, detail.parameters), [order, detail.parameters])
  const algo = useMemo(() => {
    const { trading_date: date, sim_seconds: seconds } = useMarketStore.getState()
    return buildAlgoOverlay({
      order,
      children: detail.children,
      executions: detail.executions,
      snapshot: detail.snapshot,
      market: detail.market,
      now: `${date}T${formatClock(seconds)}`,
    })
  }, [order, detail])

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>
          <h2>Biểu đồ {order.symbol}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-80">
          <PriceChart
            symbol={order.symbol}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            orderLines={orderLines}
            algo={algo}
            amendOrder={order}
          />
        </div>
      </CardContent>
    </Card>
  )
}
