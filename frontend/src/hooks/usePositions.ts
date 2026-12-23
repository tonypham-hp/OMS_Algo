import { useQuery } from '@tanstack/react-query'
import { positionsService } from '@/services/positions.service'
import { useAuthStore } from '@/store/auth.store'

export function usePositions() {
  const username = useAuthStore((state) => state.user?.username)
  return useQuery({ queryKey: ['positions', username], queryFn: positionsService.list })
}
