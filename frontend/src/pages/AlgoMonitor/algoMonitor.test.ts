import { describe, expect, it } from 'vitest'
import type { ProgressState } from '@/algo/progress'
import type { ExceptionSeverity } from '@/algo/exceptions'
import type { AlgoRow } from '@/algo/rows'
import type { ChildOrder } from '@/types'
import { toneOf, type Tone } from './progressTone'
import { toTree } from './tree'

describe('toneOf: màu cột tiến độ (xanh = đúng/vượt lịch, vàng/đỏ = chậm lịch)', () => {
  it.each<[ProgressState, ExceptionSeverity | undefined, Tone]>([
    ['ON_TRACK', undefined, 'success'],
    ['AHEAD', undefined, 'success'],
    ['DONE', undefined, 'success'],
    ['BEHIND', undefined, 'warning'], // chậm nhưng chưa tới ngưỡng ngoại lệ
    ['BEHIND', 'warn', 'warning'],
    ['BEHIND', 'error', 'danger'],
    ['NOT_STARTED', undefined, 'neutral'],
    ['NO_PLAN', undefined, 'neutral'],
  ])('%s (%s) → %s', (state, severity, tone) => {
    expect(toneOf(state, severity)).toBe(tone)
  })
})

describe('toTree: lệnh cha - lệnh con cho blotter', () => {
  const child = (id: string) => ({ child_order_id: id }) as ChildOrder
  const row = (id: string, children: ChildOrder[]) => ({ id, children }) as unknown as AlgoRow

  it('mỗi lệnh cha có đúng các lệnh con của nó, lệnh con không có dòng con', () => {
    const tree = toTree([row('P1', [child('C1'), child('C2')]), row('P2', []), row('P3', [child('C3')])])
    expect(tree.map((node) => [node.id, node.kind, node.subRows.map((sub) => sub.id)])).toEqual([
      ['P1', 'parent', ['C1', 'C2']],
      ['P2', 'parent', []],
      ['P3', 'parent', ['C3']],
    ])
    const leaf = tree[0].subRows[0]
    expect(leaf.kind).toBe('child')
    expect(leaf.subRows).toEqual([])
  })

  it('không có lệnh thì cây rỗng', () => {
    expect(toTree([])).toEqual([])
  })
})
