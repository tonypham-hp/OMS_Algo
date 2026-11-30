import { useEffect } from 'react'
import { connectMarketFeed } from '@/market/feed'

/** Nhận dữ liệu giá và đưa vào store (gộp theo khung hình, xem market/feed.ts). Chỉ gọi một lần, ở layout. */
export function useMarketStream() {
  useEffect(() => connectMarketFeed(), [])
}
