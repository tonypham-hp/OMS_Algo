import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { AlgoRow } from '@/algo/rows'
import { buildAlgoSeries, secondsOfTimestamp } from '@/algo/series'
import { EmptyState } from '@/components/states'
import { CHART_COLORS } from '@/config/chartColors'
import { formatClock, formatNumber } from '@/lib/format'
import { useOrderDetail } from '@/hooks/useOrders'
import { useMarketStore } from '@/store/market.store'

// Biểu đồ tiến độ (Đợt 14.3): KL khớp thực tế so với đường kỳ vọng theo lịch của MỘT lệnh. Dùng Recharts như
// biểu đồ KL khớp ở Chi tiết lệnh. POV không có lịch theo giờ nên đường kỳ vọng thay bằng vạch ngang "kỳ vọng hiện tại".

const AXIS_TICK = { fill: 'var(--text-muted)', fontSize: 12, style: { fontVariantNumeric: 'tabular-nums' } }
const clock = (sec: number) => formatClock(sec).slice(0, 5)

export function AlgoProgressChart({ row, marketVolume }: { row: AlgoRow; marketVolume: number | null }) {
  const detail = useOrderDetail(row.id)
  const nowSec = useMarketStore((state) => state.sim_seconds)

  if (!row.spec) return <EmptyState title="Chưa có lịch để vẽ." description="Lệnh thiếu tham số thời gian hoặc tỷ lệ tham gia." />

  const fills = (detail.data?.executions ?? []).flatMap((execution) => {
    const sec = secondsOfTimestamp(execution.match_time)
    return sec === null ? [] : [{ sec, qty: execution.qty }]
  })
  const { points, expectedNow } = buildAlgoSeries({ spec: row.spec, fills, nowSec, marketVolume: marketVolume ?? undefined })
  const hasPlan = row.spec.kind !== 'POV'

  return (
    <div className="flex flex-col gap-2" data-testid="algo-chart" data-demo-id="algo-chart">
      <dl className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
        <div className="flex gap-1">
          <dt>Thực tế:</dt>
          <dd className="text-foreground" data-testid="algo-chart-actual">{formatNumber(row.order.executed_qty)} CP</dd>
        </div>
        <div className="flex gap-1">
          <dt>Kỳ vọng theo lịch:</dt>
          <dd className="text-foreground" data-testid="algo-chart-expected">{expectedNow === null ? 'Chưa có' : `${formatNumber(expectedNow)} CP`}</dd>
        </div>
      </dl>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="sec" type="number" domain={['dataMin', 'dataMax']} tickFormatter={clock} tick={AXIS_TICK} stroke="var(--border)" />
            <YAxis domain={[0, row.order.total_qty]} tickFormatter={(qty: number) => formatNumber(qty)} tick={AXIS_TICK} stroke="var(--border)" width={64} />
            <Tooltip
              labelFormatter={(sec) => clock(Number(sec))}
              formatter={(qty) => `${formatNumber(Number(qty))} CP`}
              contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
              labelStyle={{ color: 'var(--text)' }}
              itemStyle={{ color: 'var(--text)' }}
            />
            <Legend formatter={(name) => <span className="text-foreground text-xs">{name}</span>} wrapperStyle={{ fontSize: 12 }} />
            {hasPlan && (
              <Line dataKey="expected" name="Kỳ vọng theo lịch" type="stepAfter" stroke={CHART_COLORS.plan} strokeWidth={2} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
            )}
            {!hasPlan && expectedNow !== null && <ReferenceLine y={expectedNow} stroke={CHART_COLORS.plan} strokeDasharray="6 4" label={{ value: 'Kỳ vọng hiện tại', fill: 'var(--text-muted)', fontSize: 11, position: 'insideTopLeft' }} />}
            <Line dataKey="actual" name="Thực tế" type="stepAfter" stroke={CHART_COLORS.actual} strokeWidth={2} dot={points.length === 1} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
