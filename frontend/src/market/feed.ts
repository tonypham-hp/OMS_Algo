// Đường dữ liệu giá vào UI (Đợt 11A): simulator (sau này WebSocket) → bộ đệm theo khung hình → market store.
// Engine KHÔNG đi qua đây: runtime.ts vẫn nhận từng nhịp đồng bộ, nên khớp lệnh không trễ thêm khung hình nào.
import { marketService } from '@/services/market.service'
import { useMarketStore } from '@/store/market.store'
import type { SymbolQuote } from '@/types'
import { readStress, STRESS_ENABLED } from './stress'
import { createTickBuffer, type QuoteUpdate } from './tickBuffer'

export const marketBuffer = createTickBuffer({ onFlush: (batch) => useMarketStore.getState().applyMarketBatch(batch) })

// Test e2e dừng đồng hồ (page.clock) thì rAF cũng dừng: cho test xả bộ đệm sau khi dừng ở một mốc. Chỉ bản dev.
if (import.meta.env.DEV && typeof window !== "undefined") {
  ;(window as unknown as { __omsFlushMarket?: () => void }).__omsFlushMarket = () => marketBuffer.flushNow()
}

/** Đăng ký nhận giá; trả hàm hủy. Ảnh chụp ĐẦU TIÊN vào store ngay (không chờ khung hình) để màn đầu có dữ liệu. */
export function connectMarketFeed(): () => void {
  let first = true
  const stopState = marketService.subscribe((state) => {
    if (first) {
      first = false
      useMarketStore.getState().setMarket(state)
      return
    }
    marketBuffer.pushSnapshot(state)
  })
  const stopTrades = marketService.subscribeTrades((trades) => marketBuffer.pushTrades(trades))
  const stopStress = STRESS_ENABLED ? startStressFeed() : () => {}
  return () => {
    stopState()
    stopTrades()
    stopStress()
    marketBuffer.flushNow()
  }
}

/** Số đo cho benchmark (chỉ dev / bản đo): số lần xả bộ đệm, số delta đã nhận từ Worker. */
const stressStats = { updates: 0, messages: 0 }
if (STRESS_ENABLED && typeof window !== 'undefined') {
  ;(window as unknown as { __omsMarketStats?: () => object }).__omsMarketStats = () => ({
    flushes: marketBuffer.flushCount(),
    batches: useMarketStore.getState().batches,
    workerMessages: stressStats.messages,
    workerUpdates: stressStats.updates,
    extraSymbols: useMarketStore.getState().extra_quotes.length,
  })
}

/** Chế độ tải: nguồn giả chạy trong Web Worker, đẩy delta vào CÙNG bộ đệm. */
function startStressFeed(): () => void {
  const config = readStress()
  if (!config || typeof Worker === 'undefined') return () => {}
  const worker = new Worker(new URL('./stressFeed.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<{ type: 'init'; quotes: SymbolQuote[] } | { type: 'updates'; updates: QuoteUpdate[] }>) => {
    const message = event.data
    stressStats.messages += 1
    stressStats.updates += message.type === 'init' ? message.quotes.length : message.updates.length
    marketBuffer.pushUpdates(message.type === 'init' ? message.quotes : message.updates)
  }
  worker.postMessage(config)
  return () => {
    worker.postMessage('stop')
    worker.terminate()
  }
}
