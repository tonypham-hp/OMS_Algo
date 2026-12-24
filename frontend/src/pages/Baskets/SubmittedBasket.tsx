import { Link } from 'react-router-dom'
import { OrderStatusBadge } from '@/components/OrderStatusBadge'
import { ProgressBar } from '@/components/ProgressBar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { SIDE_LABELS, STRATEGIES } from '@/config/strategies'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  LEG_STATUS_LABELS,
  summarizeBasket,
  type BasketSubmission,
  type LegStatus,
} from '@/baskets/basket'
import type { ParentOrder } from '@/types'

const STATUS_STYLES: Record<LegStatus, string> = {
  WAITING: 'text-muted-foreground',
  PARTIAL: 'text-status-info',
  FILLED: 'text-status-success',
  REJECTED: 'text-status-danger',
  CANCELLED: 'text-muted-foreground',
  EXPIRED: 'text-status-warning',
}

interface SubmittedBasketProps {
  submission: BasketSubmission
  orders: ParentOrder[]
  cancelling: boolean
  /** Kết quả lần hủy gần nhất, hiện dưới tiêu đề. */
  notice: string | null
  onCancel: () => void
  onDismiss: () => void
}

/** Một rổ đã gửi: tổng quan (giá trị, % khớp), trạng thái từng lệnh và nút hủy cả rổ. */
export function SubmittedBasket({ submission, orders, cancelling, notice, onCancel, onDismiss }: SubmittedBasketProps) {
  const summary = summarizeBasket(submission, orders)
  const id = submission.basket_id
  const counts = summary.counts

  return (
    <Card data-demo-id={`basket-card-${id}`}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle className="text-sm">
            {submission.name} <span className="text-muted-foreground font-mono text-xs font-normal">{id}</span>
          </CardTitle>
          <p className="text-muted-foreground text-xs">
            {submission.legs.length} lệnh · gửi lúc {submission.submitted_at.slice(11, 19)} · tài khoản {submission.account_no}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={cancelling || summary.cancellableCount === 0}
            data-demo-id={`basket-cancel-${id}`}
            onClick={onCancel}
          >
            {cancelling ? 'Đang hủy...' : `Hủy cả rổ (${summary.cancellableCount})`}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onDismiss}>
            Ẩn
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <p>
            Tổng giá trị dự kiến:{' '}
            <span className="font-semibold tabular-nums" data-demo-id={`basket-planned-${id}`}>
              {formatNumber(summary.plannedValue)}đ
            </span>
          </p>
          <div className="flex items-center gap-2">
            <span>Đã khớp</span>
            <span data-demo-id={`basket-filled-${id}`}>
              <ProgressBar value={summary.executedValue} max={summary.plannedValue} label={`Tiến độ khớp của rổ ${submission.name}`} />
            </span>
          </div>
          <p className="text-muted-foreground text-xs" data-demo-id={`basket-counts-${id}`}>
            Chờ {counts.WAITING} · Khớp một phần {counts.PARTIAL} · Khớp hết {counts.FILLED} · Từ chối {counts.REJECTED} · Đã hủy{' '}
            {counts.CANCELLED + counts.EXPIRED}
          </p>
        </div>
        {notice && (
          <p role="status" className="text-muted-foreground text-xs" data-demo-id={`basket-notice-${id}`}>
            {notice}
          </p>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>Mã</TableHead>
              <TableHead>Chiều</TableHead>
              <TableHead>Loại lệnh</TableHead>
              <TableHead className="text-right">KL</TableHead>
              <TableHead className="text-right">Giá</TableHead>
              <TableHead>Trạng thái</TableHead>
              <TableHead>Lệnh</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {summary.legs.map(({ outcome, order, status }) => (
              <TableRow key={outcome.leg.id} data-demo-id={`basket-leg-${id}-${outcome.leg.id}`}>
                <TableCell className="text-muted-foreground">{outcome.leg.id}</TableCell>
                <TableCell className="font-medium">{outcome.leg.symbol}</TableCell>
                <TableCell className={cn('font-medium', outcome.leg.side === 'BUY' ? 'text-price-up' : 'text-price-down')}>
                  {SIDE_LABELS[outcome.leg.side]}
                </TableCell>
                <TableCell>{STRATEGIES[outcome.leg.strategy_type].label}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {order ? `${formatNumber(order.executed_qty)}/` : ''}
                  {formatNumber(outcome.leg.total_qty)}
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(outcome.leg.limit_price)}</TableCell>
                <TableCell>
                  <span className="flex flex-col gap-0.5">
                    <span className={cn('font-medium', STATUS_STYLES[status])} data-leg-status={status}>
                      {LEG_STATUS_LABELS[status]}
                    </span>
                    {outcome.error && <span className="text-status-danger text-xs">{outcome.error}</span>}
                  </span>
                </TableCell>
                <TableCell>
                  {order ? (
                    <span className="flex items-center gap-2">
                      <Link to={`/so-lenh/${order.parent_order_id}`} className="font-mono text-xs hover:underline">
                        {order.parent_order_id}
                      </Link>
                      <OrderStatusBadge status={order.status} order={order} />
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
