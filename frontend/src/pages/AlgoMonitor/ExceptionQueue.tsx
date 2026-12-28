import { AlertTriangle, CircleAlert } from 'lucide-react'
import type { AlgoRow } from '@/algo/rows'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// Hàng đợi ngoại lệ (Đợt 14.4): lệnh thuật toán lệch lịch quá ngưỡng, bị hệ thống tạm dừng hoặc có lệnh con lỗi.
// Màu: lỗi = đỏ, cảnh báo = vàng (token status-*).

interface ExceptionQueueProps {
  rows: AlgoRow[]
  focusId: string | null
  onFocus: (orderId: string) => void
}

export function ExceptionQueue({ rows, focusId, onFocus }: ExceptionQueueProps) {
  const items = rows.flatMap((row) => row.exceptions.map((exception) => ({ row, exception })))
  const errors = items.filter((item) => item.exception.severity === 'error').length
  return (
    <section aria-label="Hàng đợi ngoại lệ" className="flex flex-col gap-2" data-testid="algo-exception-queue" data-demo-id="algo-exceptions">
      <h2 className="text-sm font-semibold">
        Hàng đợi ngoại lệ <span className="text-muted-foreground font-normal">({items.length}{errors > 0 && `, ${errors} lỗi`})</span>
      </h2>
      {items.length === 0 ? (
        <p className="text-muted-foreground text-sm" data-testid="algo-exception-empty">
          Không có lệnh nào lệch lịch quá ngưỡng hoặc gặp lỗi.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {items.map(({ row, exception }) => {
            const isError = exception.severity === 'error'
            const Icon = isError ? CircleAlert : AlertTriangle
            return (
              <li
                key={`${exception.orderId}-${exception.code}`}
                data-testid="algo-exception"
                data-order-id={exception.orderId}
                data-code={exception.code}
                data-severity={exception.severity}
                className={cn(
                  'flex items-start gap-2 rounded-md border p-2 text-sm',
                  isError ? 'bg-status-danger-bg text-status-danger border-status-danger' : 'bg-status-warning-bg text-status-warning border-status-warning',
                )}
              >
                <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div className="flex-1">
                  <span className="font-medium">
                    {row.order.symbol} · {exception.orderId}
                  </span>
                  <span className="text-foreground block text-xs">{exception.message}</span>
                </div>
                <Button type="button" size="xs" variant="outline" aria-pressed={focusId === exception.orderId} onClick={() => onFocus(exception.orderId)}>
                  Xem
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
