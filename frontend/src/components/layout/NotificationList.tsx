import { BellOff, CheckCheck, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { EmptyState } from '@/components/states'
import { Button } from '@/components/ui/button'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/store/auth.store'
import { selectItems, useNotificationStore } from '@/store/notification.store'
import type { AppNotification, NotificationKind } from '@/utils/notifications'
import { countUnread, filterByKind, notificationKind } from '@/utils/notifications'

/** Nội dung một thông báo (chấm chưa đọc, câu báo, giờ): dùng chung cho chuông và panel Thông báo. */
export function NotificationItemContent({ item }: { item: AppNotification }) {
  return (
    <>
      <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', item.read ? 'bg-transparent' : 'bg-primary')} aria-hidden />
      <span className="flex min-w-0 flex-col text-left">
        <span className={cn('text-sm whitespace-normal', !item.read && 'font-semibold')}>
          {item.message}
          {!item.read && <span className="sr-only"> (chưa đọc)</span>}
        </span>
        <span className="text-muted-foreground text-xs tabular-nums">{formatDateTime(item.time)}</span>
      </span>
    </>
  )
}

const KIND_LABELS: Record<NotificationKind, string> = {
  order: 'Lệnh',
  condition: 'Điều kiện',
  alert: 'Cảnh báo',
  system: 'Hệ thống',
}

/**
 * Danh sách thông báo dạng panel (Bàn làm việc): bấm một mục thì đánh dấu đã đọc và mở lệnh qua `onOpen`.
 * Truyền `onAlert` để xử lý PRICE_ALERT (mặc định không làm gì).
 */
export function NotificationList({ onOpen, onAlert }: { onOpen: (orderId: string) => void; onAlert?: () => void }) {
  const username = useAuthStore((state) => state.user?.username)
  const items = useNotificationStore(selectItems(username))
  const markRead = useNotificationStore((state) => state.markRead)
  const markAllRead = useNotificationStore((state) => state.markAllRead)
  const remove = useNotificationStore((state) => state.remove)
  const clearAll = useNotificationStore((state) => state.clearAll)
  const unread = countUnread(items)
  const [activeKind, setActiveKind] = useState<NotificationKind | undefined>(undefined)
  if (!username) return null

  const filtered = filterByKind(items, activeKind)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-muted-foreground text-xs" role="status">
          {unread > 0 ? `${unread} chưa đọc` : 'Đã đọc hết'}
        </p>
        <div className="flex gap-1">
          <Button size="xs" variant="ghost" disabled={unread === 0} onClick={() => markAllRead(username)}>
            <CheckCheck aria-hidden /> Đánh dấu tất cả
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={items.length === 0}
            onClick={() => clearAll(username)}
            className="text-muted-foreground hover:text-destructive"
            title="Xóa tất cả"
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex flex-wrap gap-1">
        {([undefined, 'order', 'condition', 'alert', 'system'] as (NotificationKind | undefined)[]).map((kind) => {
          const label = kind === undefined ? 'Tất cả' : KIND_LABELS[kind]
          return (
            <button
              key={String(kind)}
              type="button"
              onClick={() => setActiveKind(kind)}
              className={cn(
                'rounded-full px-2 py-0.5 text-xs whitespace-nowrap transition-colors',
                activeKind === kind ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-surface-hover',
              )}
            >
              {label}
            </button>
          )
        })}
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={BellOff} title="Chưa có thông báo nào." description="Lệnh bị từ chối, tạm dừng hay khớp xong sẽ báo ở đây." />
      ) : (
        <ul className="flex flex-col" aria-label="Danh sách thông báo" data-grid-list>
          {filtered.map((item) => (
            <li key={item.id} className="group flex items-start gap-1">
              <button
                type="button"
                data-notification-id={item.id}
                className="hover:bg-surface-hover focus-visible:bg-surface-hover flex min-w-0 flex-1 items-start gap-2 rounded-md px-2 py-2"
                onClick={() => {
                  markRead(username, item.id)
                  if (notificationKind(item.notification_type) === 'alert') {
                    onAlert?.()
                  } else {
                    onOpen(item.parent_order_id)
                  }
                }}
              >
                <NotificationItemContent item={item} />
              </button>
              <button
                type="button"
                aria-label="Xóa thông báo"
                className="text-muted-foreground hover:text-destructive mt-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
                onClick={() => remove(username, item.id)}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
