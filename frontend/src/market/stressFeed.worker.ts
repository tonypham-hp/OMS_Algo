// Web Worker của nguồn tải giả (benchmark Bảng giá, Đợt 11A): sinh dữ liệu ngoài luồng chính, gửi từng lô delta.
import { createStressFeed } from './stressFeed'

interface StartMessage {
  count: number
  hz: number
  seed?: number
}

let timer: ReturnType<typeof setInterval> | null = null

self.onmessage = (event: MessageEvent<StartMessage | 'stop'>) => {
  if (timer !== null) clearInterval(timer)
  timer = null
  if (event.data === 'stop') return
  const { count, hz, seed } = event.data
  const feed = createStressFeed({ count, seed })
  self.postMessage({ type: 'init', quotes: feed.initial() })
  timer = setInterval(() => self.postMessage({ type: 'updates', updates: feed.next(), sentAt: Date.now() }), 1000 / Math.max(1, hz))
}
