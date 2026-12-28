import type { AlgoRow } from '@/algo/rows'
import type { ChildOrder } from '@/types'

// Cây dữ liệu của blotter cha-con: lệnh thuật toán (cha) có các lệnh con sinh theo lịch.

export type TreeRow =
  | { id: string; kind: 'parent'; row: AlgoRow; subRows: TreeRow[] }
  | { id: string; kind: 'child'; child: ChildOrder; parent: AlgoRow; subRows: TreeRow[] }

export function toTree(rows: AlgoRow[]): TreeRow[] {
  return rows.map((row) => ({
    id: row.id,
    kind: 'parent',
    row,
    subRows: row.children.map((child) => ({ id: child.child_order_id, kind: 'child', child, parent: row, subRows: [] })),
  }))
}
