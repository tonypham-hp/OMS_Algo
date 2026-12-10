import { Bell, BellOff, CheckCheck, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { EmptyState } from '@/components/states'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/store/auth.store'
import { selectItems, useNotificationStore } from '@/store/notification.store'
import type { AppNotification, NotificationKind } from '@/utils/notifications'
import { countUnread, filterByKind, notificationKind } from '@/utils/notifications'

const KIND_LABELS: Record<NotificationKind, string> = {
  order: 'Lệnh',
  condition: 'Điều kiện',
  alert: 'Cảnh báo',
  system: 'Hệ thống',
}

const ALL_KINDS: (NotificationKind | undefined)[] = [undefined, 'order', 'condition', 'alert', 'system']
const ALL_LABELS: Record<string, string> = { undefined: 'Tất cả', ...KIND_LABELS }

/** Điều hướng tới ngữ cảnh phù hợp khi bấm vào thông báo. */
function notifTarget(item: AppNotification): string {
  const kind = notificationKind(item.notification_type)
  if (kind === 'alert') return '/canh-bao'
  if (item.parent_order_id) return `/so-lenh/${item.parent_order_id}`
  return '/trung-tam'
}

/** Màu chấm theo loại thông báo. */
function dotClass(item: AppNotification): string {
  if (item.read) return 'bg-transparent'
  const kind = notificationKind(item.notification_type)
  if (kind === 'alert') return 'bg-warning'
  if (kind === 'condition') return 'bg-primary'
  return 'bg-primary'
}

/** Chuông: badge số chưa đọc, danh sách thông báo gộp với filter theo loại, xóa từng mục và tất cả. */
export function NotificationBell() {
  const navigate = useNavigate()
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
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          className="relative"
          data-demo-id="notification-bell"
          aria-label={unread > 0 ? `Thông báo, ${unread} chưa đọc` : 'Thông báo'}
        >
          <Bell aria-hidden />
          {unread > 0 && (
            <span
              className="bg-danger absolute -top-1 -right-1 min-w-4 rounded-full px-1 text-[10px] leading-4 font-semibold text-sell-fg tabular-nums"
              data-demo-id="notification-unread"
            >
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[420px] max-w-[calc(100vw-2rem)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-2 py-1">
          <DropdownMenuLabel className="px-0">
            Thông báo{unread > 0 && <span className="text-muted-foreground ml-1 text-xs font-normal">({unread} chưa đọc)</span>}
          </DropdownMenuLabel>
          <div className="flex gap-1">
            <Button
              size="xs"
              variant="ghost"
              disabled={unread === 0}
              onClick={(e) => { e.preventDefault(); markAllRead(username) }}
              title="Đánh dấu tất cả đã đọc"
            >
              <CheckCheck aria-hidden />
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={items.length === 0}
              onClick={(e) => { e.preventDefault(); clearAll(username) }}
              title="Xóa tất cả thông báo"
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 aria-hidden />
            </Button>
          </div>
        </div>

        {/* Filter tabs */}
        <div className="flex gap-1 overflow-x-auto px-2 pb-1">
          {ALL_KINDS.map((kind) => {
            const label = ALL_LABELS[String(kind)]
            const isActive = activeKind === kind
            return (
              <button
                key={String(kind)}
                type="button"
                onClick={(e) => { e.preventDefault(); setActiveKind(kind) }}
                className={cn(
                  'rounded-full px-2 py-0.5 text-xs whitespace-nowrap transition-colors',
                  isActive
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-surface-hover',
                )}
              >
                {label}
              </button>
            )
          })}
        </div>

        <DropdownMenuSeparator />

        {/* List */}
        {filtered.length === 0 ? (
          <EmptyState icon={BellOff} title="Không có thông báo." description="Lệnh, điều kiện hay cảnh báo giá sẽ hiện ở đây." />
        ) : (
          <ul className="max-h-96 overflow-y-auto" aria-label="Danh sách thông báo">
            {filtered.map((item) => (
              <li
                key={item.id}
                className="group flex items-start gap-2 px-2 py-2 hover:bg-surface-hover"
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  data-notification-id={item.id}
                  onClick={() => {
                    markRead(username, item.id)
                    navigate(notifTarget(item))
                  }}
                >
                  <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', dotClass(item))} aria-hidden />
                  <span className="flex min-w-0 flex-col">
                    <span className={cn('text-sm whitespace-normal', !item.read && 'font-semibold')}>
                      {item.message}
                      {!item.read && <span className="sr-only"> (chưa đọc)</span>}
                    </span>
                    <span className="text-muted-foreground text-xs tabular-nums">{formatDateTime(item.time)}</span>
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Xóa thông báo"
                  className="text-muted-foreground hover:text-destructive mt-1 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
                  onClick={(e) => { e.stopPropagation(); remove(username, item.id) }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
