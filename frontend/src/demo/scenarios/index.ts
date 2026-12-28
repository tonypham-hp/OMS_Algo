import type { Scenario } from '../types'
import { algoMonitor } from './algoMonitor'
import { amendPriority } from './amendPriority'
import { chartDragAmend } from './chartDragAmend'
import { coreAckLost } from './coreAckLost'
import { dot12Summary } from './dot12Summary'
import { haltResume } from './haltResume'
import { hnxToHose } from './hnxToHose'
import { huntSweep } from './huntSweep'
import { icebergSuccess } from './icebergSuccess'
import { oddLotAtc } from './oddLotAtc'
import { omsRestart } from './omsRestart'
import { povAdjust } from './povAdjust'
import { putThroughAfterHours } from './putThroughAfterHours'
import { restrictedAuction } from './restrictedAuction'
import { stopToIceberg } from './stopToIceberg'
import { workspaceDealer } from './workspaceDealer'

/**
 * 6 kịch bản E2E theo docs/test-cases/TC-E2E.md (Scenario 1 → 6), 3 kịch bản luật KRX của Đợt 8A (7 → 9)
 * 3 kịch bản phiên đặc biệt của Đợt 8B (10 → 12), kịch bản Bàn làm việc của Đợt 10A (13),
 * kịch bản kéo sửa giá biểu đồ của Đợt 11B (14), kịch bản tổng kết Đợt 12 (15), kịch bản giám sát lệnh thuật toán Đợt 14 (16).
 */
export const SCENARIOS: ReadonlyArray<Scenario> = [
  icebergSuccess,
  stopToIceberg,
  povAdjust,
  huntSweep,
  coreAckLost,
  omsRestart,
  amendPriority,
  oddLotAtc,
  hnxToHose,
  restrictedAuction,
  haltResume,
  putThroughAfterHours,
  workspaceDealer,
  chartDragAmend,
  dot12Summary,
  algoMonitor,
]

export function getScenario(id: string): Scenario | undefined {
  return SCENARIOS.find((scenario) => scenario.id === id)
}
