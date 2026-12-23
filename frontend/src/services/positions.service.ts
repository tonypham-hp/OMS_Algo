import type { Position } from '@/types'
import { http } from './http'

export const positionsService = {
  list: () => http.get<Position[]>('/api/positions'),
}
