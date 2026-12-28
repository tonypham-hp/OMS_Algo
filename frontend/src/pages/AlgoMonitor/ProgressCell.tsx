import { cn } from '@/lib/utils'
import { PROGRESS_LABELS, type AlgoProgress } from '@/algo/progress'
import type { ExceptionSeverity } from '@/algo/exceptions'
import { toneOf, type Tone } from './progressTone'

// Cột tiến độ (Đợt 14.3): thanh nhỏ trong ô, vạch đứng là mức kỳ vọng theo lịch.
// Xanh = đúng/vượt lịch hoặc đã xong, vàng = chậm lịch, đỏ = chậm tới mức lỗi (gấp đôi ngưỡng ngoại lệ), xám = chưa có lịch để so.

const FILL_CLASS: Record<Tone, string> = {
  success: 'bg-status-success',
  warning: 'bg-status-warning',
  danger: 'bg-status-danger',
  neutral: 'bg-status-neutral',
}
const TEXT_CLASS: Record<Tone, string> = {
  success: 'text-status-success',
  warning: 'text-status-warning',
  danger: 'text-status-danger',
  neutral: 'text-muted-foreground',
}

interface ProgressCellProps {
  orderId: string
  progress: AlgoProgress
  behindSeverity?: ExceptionSeverity
}

export function ProgressCell({ orderId, progress, behindSeverity }: ProgressCellProps) {
  const tone = toneOf(progress.state, behindSeverity)
  const actual = Math.min(100, Math.max(0, progress.actualPct))
  const expected = progress.expectedPct === null ? null : Math.min(100, Math.max(0, progress.expectedPct))
  const gap = progress.gapPct
  return (
    <div className="flex w-full flex-col gap-0.5" data-testid="algo-progress" data-state={progress.state} data-tone={tone}>
      <div
        role="progressbar"
        aria-label={`Tiến độ lệnh ${orderId}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(actual)}
        aria-valuetext={`${progress.actualPct}% đã khớp, ${PROGRESS_LABELS[progress.state]}`}
        className="bg-border relative h-1.5 overflow-hidden rounded-full"
      >
        <div className={cn('h-full rounded-full', FILL_CLASS[tone])} style={{ width: `${actual}%` }} />
        {expected !== null && <div className="bg-foreground absolute top-0 h-full w-px" style={{ left: `${expected}%` }} aria-hidden />}
      </div>
      <div className="flex items-baseline justify-between gap-2 text-[11px] leading-none whitespace-nowrap tabular-nums">
        <span>
          {progress.actualPct}%{expected !== null && <span className="text-muted-foreground"> / {expected}%</span>}
        </span>
        <span className={TEXT_CLASS[tone]}>
          {PROGRESS_LABELS[progress.state]}
          {gap !== null && progress.state !== 'DONE' && progress.state !== 'NOT_STARTED' && ` (${gap > 0 ? '+' : ''}${String(gap).replace('.', ',')})`}
        </span>
      </div>
    </div>
  )
}
