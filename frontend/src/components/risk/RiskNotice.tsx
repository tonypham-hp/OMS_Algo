import { ruleMessage } from '@/explain/reasons'
import type { RuleViolation } from '@/rules/types'

interface RiskNoticeProps {
  failures: readonly RuleViolation[]
  warnings: readonly RuleViolation[]
  /** Id của khối lỗi, để nút gửi trỏ tới bằng aria-describedby. */
  id?: string
  /** Chữ đứng trước từng câu, ví dụ tên chân của rổ. */
  prefix?: string
}

/**
 * Kết quả bộ kiểm tra rủi ro: lý do không đạt (đỏ, chặn gửi) và cảnh báo sắp chạm hạn mức (vàng, vẫn gửi được).
 * Câu giải thích lấy từ src/explain (ruleMessage), không viết câu riêng ở đây.
 */
export function RiskNotice({ failures, warnings, id, prefix }: RiskNoticeProps) {
  if (failures.length === 0 && warnings.length === 0) return null
  const lead = prefix ? `${prefix}: ` : ''
  return (
    <div className="flex flex-col gap-2">
      {failures.length > 0 && (
        <div id={id} role="alert" data-testid="risk-failures" className="bg-status-danger-bg text-status-danger rounded-md p-2 text-xs">
          <p className="font-medium">Vượt hạn mức rủi ro, chưa gửi được lệnh:</p>
          <ul className="list-disc pl-4">
            {failures.map((violation) => (
              <li key={violation.code} data-risk-code={violation.code}>
                {lead}
                {ruleMessage(violation)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div role="status" data-testid="risk-warnings" className="bg-status-warning-bg text-status-warning rounded-md p-2 text-xs">
          <p className="font-medium">Sắp chạm hạn mức (vẫn gửi được):</p>
          <ul className="list-disc pl-4">
            {warnings.map((violation) => (
              <li key={violation.code} data-risk-code={violation.code}>
                {lead}
                {ruleMessage(violation)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
