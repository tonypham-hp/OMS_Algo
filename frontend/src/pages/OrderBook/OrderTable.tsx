import { memo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { OrderStatusBadge } from '@/components/OrderStatusBadge'
import { ProgressBar } from '@/components/ProgressBar'
import { SensitiveAccount } from '@/components/Sensitive'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { PERSISTENCE_LABELS, SIDE_LABELS, STRATEGIES } from '@/config/strategies'
import { explainOrderBrief } from '@/explain/explain'
import { useBriefMarket } from '@/explain/useExplainMarket'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { SymbolStatusBadge } from '@/components/SymbolStatusBadge'
import { useAuthStore } from '@/store/auth.store'
import { selectQuote, useMarketStore } from '@/store/market.store'
import type { ParentOrder, Role } from '@/types'
import { daysUntilExpiry } from '@/orders/gtdDate'
import { OrderActions } from './OrderActions'

const NUMBER_CELL = 'text-right tabular-nums'

interface OrderRowProps {
  order: ParentOrder
  showAccount: boolean
  isBusy: boolean
  role: Role
  onEdit: (order: ParentOrder) => void
  onCancel: (order: ParentOrder) => void
  onPause: (order: ParentOrder) => void
  onResume: (order: ParentOrder) => void
  /** Bàn làm việc: bấm mã lệnh mở ở panel Chi tiết lệnh cùng nhóm thay vì chuyển trang. */
  onOpenOrder?: (orderId: string) => void
  /** Lệnh đang mở ở panel Chi tiết cùng nhóm: đánh dấu dòng. */
  selected?: boolean
}

/**
 * Một dòng của Sổ lệnh. memo + chỉ theo dõi giá của đúng mã của dòng: nhịp giá của mã khác không vẽ lại dòng này,
 * còn lời giải thích trạng thái (phụ thuộc phiên và giá) vẫn cập nhật khi giá của mã đó đổi.
 */
const OrderRow = memo(function OrderRow({
  order,
  showAccount,
  isBusy,
  role,
  onEdit,
  onCancel,
  onPause,
  onResume,
  onOpenOrder,
  selected = false,
}: OrderRowProps) {
  const market = useBriefMarket(order.symbol)
  // Chỉ chọn trạng thái (chuỗi) để dòng không vẽ lại mỗi nhịp giá.
  const tradingStatus = useMarketStore((state) => selectQuote(state, order.symbol)?.trading_status)
  const haltStatus = useMarketStore((state) => selectQuote(state, order.symbol)?.halt?.status)
  const tradingDate = useMarketStore((state) => state.trading_date)
  return (
    <TableRow
      data-order-id={order.parent_order_id}
      data-demo-id={`order-row-${order.parent_order_id}`}
      data-state={selected ? 'selected' : undefined}
    >
      <TableCell>
        {onOpenOrder ? (
          <button
            type="button"
            onClick={() => onOpenOrder(order.parent_order_id)}
            aria-pressed={selected}
            className="font-mono text-xs hover:underline"
          >
            {order.parent_order_id}
          </button>
        ) : (
          <Link to={`/so-lenh/${order.parent_order_id}`} className="font-mono text-xs hover:underline">
            {order.parent_order_id}
          </Link>
        )}
      </TableCell>
      {showAccount && <TableCell className="tabular-nums"><SensitiveAccount value={order.account_no} /></TableCell>}
      <TableCell className="font-semibold">
        <span className="flex flex-col items-start gap-0.5">
          {order.derived_from_id && (
            <span className="text-muted-foreground font-normal text-[10px] leading-none">
              ↳{' '}
              {onOpenOrder ? (
                <button
                  type="button"
                  onClick={() => onOpenOrder(order.derived_from_id!)}
                  className="font-mono hover:underline"
                >
                  {order.derived_from_id}
                </button>
              ) : (
                <Link to={`/so-lenh/${order.derived_from_id}`} className="font-mono hover:underline">
                  {order.derived_from_id}
                </Link>
              )}
            </span>
          )}
          {order.basket_id && (
            <Link
              to="/ro-lenh"
              className="bg-status-info-bg text-status-info rounded px-1 font-mono text-[10px] leading-4 font-semibold hover:underline"
              data-testid="basket-badge"
              data-demo-id={`basket-badge-${order.parent_order_id}`}
              title="Lệnh thuộc một rổ lệnh"
            >
              Rổ {order.basket_id}
            </Link>
          )}
          <span className="flex items-center gap-1.5">
            {order.symbol}
            <SymbolStatusBadge
              quote={{
                symbol: order.symbol,
                trading_status: tradingStatus,
                halt: haltStatus ? { status: haltStatus, since: 0, reopen_end: null } : undefined,
              }}
            />
          </span>
        </span>
      </TableCell>
      <TableCell className={cn('font-medium', order.side === 'BUY' ? 'text-price-up' : 'text-price-down')}>
        {SIDE_LABELS[order.side]}
      </TableCell>
      <TableCell>
        {order.strategy_type === 'PRO' ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="bg-status-info-bg text-status-info rounded px-1 text-[10px] font-semibold" data-testid="pro-badge">
              PRO
            </span>
            {STRATEGIES.PRO.label}
          </span>
        ) : (
          STRATEGIES[order.strategy_type].label
        )}
      </TableCell>
      <TableCell className={NUMBER_CELL}>{formatNumber(order.total_qty)}</TableCell>
      <TableCell className={NUMBER_CELL}>{formatNumber(order.executed_qty)}</TableCell>
      <TableCell>
        <ProgressBar
          value={order.executed_qty}
          max={order.total_qty}
          label={`Tiến độ khớp lệnh ${order.parent_order_id}`}
        />
      </TableCell>
      <TableCell className={NUMBER_CELL}>
        {order.limit_price === null ? '—' : formatNumber(order.limit_price)}
      </TableCell>
      <TableCell>
        {order.persistence_mode !== 'DAY' && order.valid_to ? (
          <span
            className="text-status-warning inline-flex flex-col items-start gap-0"
            title={PERSISTENCE_LABELS[order.persistence_mode]}
          >
            <span className="text-[10px] font-semibold uppercase leading-none">GTD</span>
            <span className="text-muted-foreground text-[11px] tabular-nums">
              {order.valid_to} · {daysUntilExpiry(order.valid_to, tradingDate)}n
            </span>
          </span>
        ) : (
          <span className="text-muted-foreground text-xs">—</span>
        )}
      </TableCell>
      <TableCell>
        <OrderStatusBadge status={order.status} order={order} explain={explainOrderBrief(order, market, role)} />
      </TableCell>
      <TableCell>
        <OrderActions
          order={order}
          isBusy={isBusy}
          onEdit={onEdit}
          onCancel={onCancel}
          onPause={onPause}
          onResume={onResume}
        />
      </TableCell>
    </TableRow>
  )
})

interface OrderTableProps {
  orders: ParentOrder[]
  showAccount: boolean
  isBusy: boolean
  onEdit: (order: ParentOrder) => void
  onCancel: (order: ParentOrder) => void
  onPause: (order: ParentOrder) => void
  onResume: (order: ParentOrder) => void
  /** Nội dung khi không có dòng nào (chưa có lệnh, hoặc bộ lọc không ra kết quả). */
  empty: ReactNode
  onOpenOrder?: (orderId: string) => void
  selectedOrderId?: string | null
}

export function OrderTable({
  orders,
  showAccount,
  isBusy,
  onEdit,
  onCancel,
  onPause,
  onResume,
  empty,
  onOpenOrder,
  selectedOrderId = null,
}: OrderTableProps) {
  const columnCount = showAccount ? 12 : 11
  const role = useAuthStore((state) => state.user?.role ?? 'CUSTOMER')

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Mã lệnh</TableHead>
          {showAccount && <TableHead>Tài khoản</TableHead>}
          <TableHead>Mã</TableHead>
          <TableHead>Chiều</TableHead>
          <TableHead>Loại lệnh</TableHead>
          <TableHead className="text-right">KL đặt</TableHead>
          <TableHead className="text-right">KL khớp</TableHead>
          <TableHead>Tiến độ</TableHead>
          <TableHead className="text-right">Giá giới hạn</TableHead>
          <TableHead>Hiệu lực</TableHead>
          <TableHead>Trạng thái</TableHead>
          <TableHead className="text-right">Hành động</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {orders.length === 0 && (
          <TableRow>
            <TableCell colSpan={columnCount} className="whitespace-normal">
              {empty}
            </TableCell>
          </TableRow>
        )}
        {orders.map((order) => (
          <OrderRow
            key={order.parent_order_id}
            order={order}
            showAccount={showAccount}
            isBusy={isBusy}
            role={role}
            onEdit={onEdit}
            onCancel={onCancel}
            onPause={onPause}
            onResume={onResume}
            onOpenOrder={onOpenOrder}
            selected={order.parent_order_id === selectedOrderId}
          />
        ))}
      </TableBody>
    </Table>
  )
}
