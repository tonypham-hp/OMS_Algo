// Ngữ cảnh mẫu dùng chung cho test của trợ lý.
import type { AssistantContext } from './types'

export const TEST_CTX: AssistantContext = {
  symbols: ['ACB', 'FPT', 'HPG', 'MWG', 'VNM', 'VCB'],
  aliases: { 'hoa phat': 'HPG', vinamilk: 'VNM', 'the gioi di dong': 'MWG' },
  holdings: { MWG: 300, HPG: 150, VNM: 0 },
  lastCancellable: { id: 'PO-1', symbol: 'FPT', side: 'BUY', total_qty: 1000, status: 'ACTIVE' },
}
