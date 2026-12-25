import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { RiskCheckResult, RiskRuleId } from '@/risk/types'

interface RuleLabel {
  label: string
  /** Đơn vị hiện sau số. */
  unit: string
}

const RULE_LABELS: Record<RiskRuleId, RuleLabel> = {
  MAX_ORDER_VALUE: { label: 'Giá trị lệnh', unit: 'đ' },
  MAX_SYMBOL_QTY: { label: 'KL theo mã', unit: 'CP' },
  POSITION_CONCENTRATION: { label: 'Tập trung vị thế', unit: '%' },
  MAX_OPEN_ORDERS_SYMBOL: { label: 'Lệnh mở theo mã', unit: 'lệnh' },
  MAX_OPEN_ORDERS_ACCOUNT: { label: 'Lệnh mở cả tài khoản', unit: 'lệnh' },
  BUYING_POWER: { label: 'Sức mua', unit: 'đ' },
}

const BAR_CLASS = { pass: 'bg-status-success', warn: 'bg-status-warning', fail: 'bg-status-danger' } as const
const TEXT_CLASS = { pass: 'text-muted-foreground', warn: 'text-status-warning', fail: 'text-status-danger' } as const

function percentText(ratio: number): string {
  if (!Number.isFinite(ratio)) return '>999%'
  return `${Math.min(999, Math.round(ratio * 100))}%`
}

interface RiskUsagePanelProps {
  results: readonly RiskCheckResult[]
  /** Nhãn mô tả phạm vi, ví dụ "FPT · 058C123456". */
  scope?: string
}

/** "Tình trạng hạn mức hiện tại": % đã dùng của từng hạn mức, đổi màu khi sắp chạm (vàng) hoặc đã vượt (đỏ). */
export function RiskUsagePanel({ results, scope }: RiskUsagePanelProps) {
  if (results.length === 0) return null
  return (
    <section aria-label="Tình trạng hạn mức" data-testid="risk-usage" className="bg-muted/40 rounded-md p-2 text-xs">
      <h3 className="text-muted-foreground mb-1.5 font-medium">
        Tình trạng hạn mức{scope ? <span className="font-normal"> · {scope}</span> : null}
      </h3>
      <ul className="flex flex-col gap-1.5">
        {results.map((result) => {
          const { label, unit } = RULE_LABELS[result.rule]
          const width = Math.min(100, Math.max(0, Number.isFinite(result.ratio) ? result.ratio * 100 : 100))
          return (
            <li key={result.rule} data-risk-rule={result.rule} data-risk-status={result.status}>
              <div className="flex items-baseline justify-between gap-2">
                <span>{label}</span>
                <span className={cn('tabular-nums', TEXT_CLASS[result.status])}>
                  {percentText(result.ratio)} · {formatNumber(result.used)}/{formatNumber(result.limit)} {unit}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(width)}
                className="bg-border mt-0.5 h-1 overflow-hidden rounded-full"
              >
                <div className={cn('h-full rounded-full', BAR_CLASS[result.status])} style={{ width: `${width}%` }} />
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
