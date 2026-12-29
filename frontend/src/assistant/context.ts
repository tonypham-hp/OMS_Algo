// Dựng ngữ cảnh cho trợ lý từ dữ liệu ứng dụng (danh mục mã, vị thế, lệnh). Hàm thuần: dữ liệu được truyền vào.
import type { ParentOrder, Position } from '@/types'
import { normalize } from './text'
import type { AssistantContext } from './types'

/** Trạng thái lệnh cha còn hủy được (cùng tập với rổ lệnh). */
const CANCELLABLE = new Set<ParentOrder['status']>(['ACTIVE', 'PARTIALLY_EXECUTED', 'PAUSED_USER', 'PAUSED_SYSTEM'])

/** Tên gọi → mã, từ tên trong danh mục ("Hòa Phát" → HPG). Bỏ chú thích "(mô phỏng)" và tên trùng chính mã. */
export function buildAliases(listings: ReadonlyArray<{ symbol: string; name: string }>): Record<string, string> {
  const aliases: Record<string, string> = {}
  for (const { symbol, name } of listings) {
    const alias = normalize(name.replace(/\(.*?\)/g, ''))
    if (alias.length >= 4 && alias !== symbol.toLowerCase()) aliases[alias] = symbol
  }
  return aliases
}

export interface AssistantContextInput {
  symbols: readonly string[]
  listings?: ReadonlyArray<{ symbol: string; name: string }>
  positions?: ReadonlyArray<Pick<Position, 'account_no' | 'symbol' | 'qty'>>
  orders?: ReadonlyArray<Pick<ParentOrder, 'parent_order_id' | 'account_no' | 'symbol' | 'side' | 'total_qty' | 'status' | 'created_at'>>
  accountNo: string
}

export function buildAssistantContext(input: AssistantContextInput): AssistantContext {
  const holdings: Record<string, number> = {}
  for (const position of input.positions ?? []) {
    if (position.account_no === input.accountNo) holdings[position.symbol] = (holdings[position.symbol] ?? 0) + position.qty
  }
  const latest = [...(input.orders ?? [])]
    .filter((order) => order.account_no === input.accountNo && CANCELLABLE.has(order.status))
    .sort((a, b) => (a.created_at === b.created_at ? b.parent_order_id.localeCompare(a.parent_order_id) : b.created_at.localeCompare(a.created_at)))[0]
  return {
    symbols: input.symbols.map((symbol) => symbol.toUpperCase()),
    aliases: buildAliases(input.listings ?? []),
    holdings,
    lastCancellable: latest
      ? { id: latest.parent_order_id, symbol: latest.symbol, side: latest.side, total_qty: latest.total_qty, status: latest.status }
      : null,
  }
}
