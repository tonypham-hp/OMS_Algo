// Ô của Bảng giá (Đợt 11A): renderer thuần DOM (không phải component React) vì mỗi giây có hàng chục nghìn ô đổi;
// AG Grid gọi refresh() khi dữ liệu dòng đổi, renderer chỉ sửa đúng text của ô.
import type { ICellRendererComp, ICellRendererParams } from 'ag-grid-community'
import type { SymbolQuote } from '@/types'
import type { BoardColumn } from './columns'
import { formatBoardChange, formatBoardPercent, formatBoardPrice, formatBoardVolume, type BoardPriceUnit, type BoardVolumeScale } from './format'

/** Ngữ cảnh chung của bảng (AG Grid `context`): đổi cài đặt thì gọi refreshCells({ force: true }). */
export interface BoardContext {
  unit: BoardPriceUnit
  scale: BoardVolumeScale
}

export interface BoardCellParams extends ICellRendererParams<SymbolQuote, unknown, BoardContext> {
  boardColumn: BoardColumn
}

/** Chuỗi hiển thị của một ô (hàm thuần, dùng chung cho renderer và nhãn đọc). */
export function cellText(column: BoardColumn, quote: SymbolQuote, context: BoardContext): string {
  if (column.kind === 'symbol') return quote.symbol
  const value = column.value(quote)
  switch (column.kind) {
    case 'price':
      return formatBoardPrice(value, context.unit)
    case 'volume':
      return formatBoardVolume(value, context.scale)
    case 'change':
      return formatBoardChange(value, context.unit)
    case 'percent':
      return formatBoardPercent(value)
  }
}

export class BoardCellRenderer implements ICellRendererComp<SymbolQuote> {
  private gui!: HTMLSpanElement
  private text = ''

  init(params: BoardCellParams) {
    this.gui = (params.eGridCell?.ownerDocument ?? document).createElement('span')
    this.gui.className = 'bp-cell'
    this.render(params)
  }

  getGui() {
    return this.gui
  }

  refresh(params: BoardCellParams) {
    this.render(params)
    return true
  }

  private render(params: BoardCellParams) {
    const quote = params.data
    if (!quote) return
    const text = cellText(params.boardColumn, quote, params.context)
    if (text !== this.text) {
      this.text = text
      this.gui.textContent = text
    }
  }
}
