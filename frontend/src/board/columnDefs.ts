// Định nghĩa cột AG Grid của Bảng giá (Đợt 11A), dựng từ mô hình cột thuần (columns.ts).
import type { ColDef, ColGroupDef, GetRowIdParams } from 'ag-grid-community'
import type { BoardContext } from './cells'
import type { SymbolQuote } from '@/types'
import { BoardCellRenderer } from './cells'
import { BOARD_COLUMNS, BOARD_GROUPS, type BoardColumn } from './columns'

export const getRowId = (params: GetRowIdParams<SymbolQuote>) => params.data.symbol

function toColDef(column: BoardColumn): ColDef<SymbolQuote> {
  return {
    colId: column.id,
    headerName: column.header,
    headerTooltip: column.label,
    width: column.width,
    minWidth: 44,
    resizable: true,
    sortable: false,
    cellRenderer: BoardCellRenderer,
    cellRendererParams: { boardColumn: column },
    cellClass: column.kind === 'symbol' ? 'bp-symbol' : column.book && column.kind === 'price' ? ['bp-num', 'bp-pick'] : 'bp-num',
    headerClass: column.kind === 'symbol' ? undefined : 'bp-num-header',
    hide: column.hiddenByDefault,
    ...(column.kind === 'symbol'
      ? { pinned: 'left' as const, lockVisible: true, rowDrag: (params: { context: BoardContext }) => params.context.reorderable }
      : {}),
  }
}

/** Định nghĩa cột theo nhóm (đầy đủ) hoặc phẳng (thu gọn). */
export function buildColumnDefs(compact: boolean): Array<ColDef<SymbolQuote> | ColGroupDef<SymbolQuote>> {
  if (compact) return BOARD_COLUMNS.filter((column) => column.compact).map(toColDef)
  return BOARD_GROUPS.map((group) => {
    const children = BOARD_COLUMNS.filter((column) => column.group === group.id).map(toColDef)
    return group.id === 'code' ? children[0] : { groupId: group.id, headerName: group.label, children }
  })
}
