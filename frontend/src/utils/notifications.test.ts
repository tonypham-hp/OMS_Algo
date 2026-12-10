import { describe, expect, it } from 'vitest'
import {
  addNotification,
  clearAllNotifications,
  countUnread,
  EMPTY_FEED,
  filterByKind,
  markAllRead,
  markRead,
  mergeNotifications,
  NOTIFICATION_LIMIT,
  notificationKind,
  removeNotification,
  type AppNotification,
  type NotificationFeed,
} from './notifications'
import type { NotificationType } from '@/types'

function mkNotif(id: string, type: NotificationType = 'PARENT_ACTIVATED', read = false): AppNotification {
  return { id, notification_type: type, parent_order_id: `PO-${id}`, message: `msg ${id}`, time: `2026-12-10T0${id}:00:00Z`, read }
}

function mkFeed(items: AppNotification[]): NotificationFeed {
  return { items, seen: [] }
}

// ─── notificationKind ───────────────────────────────────────────────────────
describe('notificationKind', () => {
  it.each([
    ['PARENT_ACTIVATED', 'order'],
    ['PARENT_COMPLETED', 'order'],
    ['PARENT_CANCELLED', 'order'],
    ['PARENT_EXPIRED', 'order'],
    ['PARENT_PAUSED', 'order'],
    ['CONDITION_TRIGGERED', 'condition'],
    ['CHILD_REJECTED', 'condition'],
    ['PRICE_ALERT', 'alert'],
    ['CHILD_UNKNOWN', 'system'],
    ['DUPLICATE_FILL_IGNORED', 'system'],
  ] as [NotificationType, string][])('%s → %s', (type, expected) => {
    expect(notificationKind(type)).toBe(expected)
  })
})

// ─── filterByKind ───────────────────────────────────────────────────────────
describe('filterByKind', () => {
  const items = [
    mkNotif('1', 'PARENT_ACTIVATED'),
    mkNotif('2', 'CONDITION_TRIGGERED'),
    mkNotif('3', 'PRICE_ALERT'),
    mkNotif('4', 'PARENT_COMPLETED'),
    mkNotif('5', 'CHILD_REJECTED'),
  ]

  it('filters to order kind', () => {
    expect(filterByKind(items, 'order').map((i) => i.id)).toEqual(['1', '4'])
  })
  it('filters to condition kind', () => {
    expect(filterByKind(items, 'condition').map((i) => i.id)).toEqual(['2', '5'])
  })
  it('filters to alert kind', () => {
    expect(filterByKind(items, 'alert').map((i) => i.id)).toEqual(['3'])
  })
  it('returns all when kind=undefined', () => {
    expect(filterByKind(items, undefined)).toHaveLength(5)
  })
})

// ─── countUnread ────────────────────────────────────────────────────────────
describe('countUnread', () => {
  it('counts correctly with mixed read/unread', () => {
    const items = [mkNotif('1', 'PARENT_ACTIVATED', true), mkNotif('2'), mkNotif('3')]
    expect(countUnread(items)).toBe(2)
  })
  it('returns 0 for empty list', () => {
    expect(countUnread([])).toBe(0)
  })
})

// ─── markRead / markAllRead ─────────────────────────────────────────────────
describe('markRead', () => {
  it('marks single item read', () => {
    const items = [mkNotif('1'), mkNotif('2')]
    const next = markRead(items, '1')
    expect(next[0].read).toBe(true)
    expect(next[1].read).toBe(false)
  })
  it('is idempotent on already-read item', () => {
    const items = [mkNotif('1', 'PARENT_ACTIVATED', true)]
    const next = markRead(items, '1')
    expect(next[0]).toBe(items[0]) // same reference
  })
})

describe('markAllRead', () => {
  it('marks every item read', () => {
    const items = [mkNotif('1'), mkNotif('2'), mkNotif('3', 'PARENT_ACTIVATED', true)]
    const next = markAllRead(items)
    expect(next.every((i) => i.read)).toBe(true)
  })
})

// ─── removeNotification / clearAllNotifications ──────────────────────────────
describe('removeNotification', () => {
  it('removes item by id', () => {
    const items = [mkNotif('1'), mkNotif('2'), mkNotif('3')]
    expect(removeNotification(items, '2').map((i) => i.id)).toEqual(['1', '3'])
  })
  it('no-op for unknown id', () => {
    const items = [mkNotif('1')]
    expect(removeNotification(items, 'x')).toHaveLength(1)
  })
})

describe('clearAllNotifications', () => {
  it('returns empty array', () => {
    expect(clearAllNotifications([mkNotif('1'), mkNotif('2')])).toEqual([])
  })
})

// ─── addNotification ─────────────────────────────────────────────────────────
describe('addNotification', () => {
  it('prepends new notification', () => {
    const feed = mkFeed([mkNotif('old')])
    const next = addNotification(feed, mkNotif('new'))
    expect(next.items[0].id).toBe('new')
    expect(next.items).toHaveLength(2)
  })
  it('deduplicates by id', () => {
    const feed = mkFeed([mkNotif('1')])
    const next = addNotification(feed, mkNotif('1'))
    expect(next).toBe(feed) // same reference = no change
  })
})

// ─── NOTIFICATION_LIMIT (FIFO) ───────────────────────────────────────────────
describe('NOTIFICATION_LIMIT', () => {
  it('is 200', () => {
    expect(NOTIFICATION_LIMIT).toBe(200)
  })

  it('addNotification trims oldest when over limit', () => {
    // Build feed with LIMIT items (ids 0…199)
    const items = Array.from({ length: NOTIFICATION_LIMIT }, (_, i) => mkNotif(String(i)))
    let feed = mkFeed(items)
    // Add one more
    feed = addNotification(feed, mkNotif('new'), NOTIFICATION_LIMIT)
    expect(feed.items).toHaveLength(NOTIFICATION_LIMIT)
    // Newest is at index 0
    expect(feed.items[0].id).toBe('new')
    // Oldest (id '0') was dropped because slice(0, LIMIT) keeps newest 200
    // items[0] = new, items[1] = '0', items[199] = '198'
    // After slice: ['new', '0', '1', …, '198'] — id '199' dropped
    expect(feed.items.map((i) => i.id)).not.toContain('199')
  })

  it('mergeNotifications respects limit', () => {
    const events = Array.from({ length: 5 }, (_, i) => ({
      event_id: String(i),
      parent_order_id: `PO-${i}`,
      child_order_id: null,
      action: 'CREATE' as const,
      user_id: 'u',
      channel: 'web',
      old_value: null,
      new_value: 'ACTIVE',
      event_time: `2026-12-10T0${i}:00:00Z`,
    }))
    const feed = mergeNotifications(EMPTY_FEED, events, 3)
    expect(feed.items).toHaveLength(3)
  })
})
