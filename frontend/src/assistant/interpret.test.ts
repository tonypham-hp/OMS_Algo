import { describe, expect, it, vi } from 'vitest'
import { NullAdapter, type IOrderAssistantAdapter } from './adapter'
import { ENABLE_LLM_ASSISTANT } from './config'
import { interpret } from './interpret'
import { TEST_CTX } from './testing'

const VAGUE = 'tôi muốn có thêm chút cổ phiếu công nghệ lớn nhất'

const fake = (answer: Awaited<ReturnType<IOrderAssistantAdapter['interpret']>>) => {
  const spy = vi.fn(() => Promise.resolve(answer))
  const adapter: IOrderAssistantAdapter = { name: 'fake', usesNetwork: true, interpret: spy }
  return { adapter, spy }
}

describe('adapter LLM (điểm mở rộng, tắt mặc định)', () => {
  it('cờ ENABLE_LLM_ASSISTANT mặc định là false', () => {
    expect(ENABLE_LLM_ASSISTANT).toBe(false)
  })

  it('NullAdapter: offline, không dùng mạng, không hiểu thêm gì', async () => {
    const adapter = new NullAdapter()
    expect(adapter.usesNetwork).toBe(false)
    await expect(adapter.interpret()).resolves.toBeNull()
  })

  it('câu không hiểu + cờ tắt mặc định: trả "chưa hiểu" kèm câu mẫu, không gọi adapter', async () => {
    const { adapter, spy } = fake({ side: 'BUY', symbol: 'FPT', qty: 100 })
    const result = await interpret('hôm nay trời đẹp quá', TEST_CTX, { adapter })
    expect(spy).not.toHaveBeenCalled()
    expect(result.kind).toBe('unknown')
    if (result.kind === 'unknown') {
      expect(result.message).toContain('Chưa hiểu')
      expect(result.message).toContain('theo mẫu')
      expect(result.examples.length).toBeGreaterThanOrEqual(3)
    }
  })

  it('câu hiểu được thì adapter không bao giờ được gọi, kể cả khi bật cờ', async () => {
    const { adapter, spy } = fake({ side: 'SELL', symbol: 'HPG', qty: 1 })
    const result = await interpret('mua 1000 FPT giá 118', TEST_CTX, { llmEnabled: true, adapter })
    expect(spy).not.toHaveBeenCalled()
    expect(result.kind).toBe('draft')
  })

  it('bật cờ + adapter gợi ý: kết quả vẫn chỉ là bản nháp chờ xác nhận, có ghi chú kiểm tra', async () => {
    const { adapter, spy } = fake({ side: 'BUY', symbol: 'fpt', qty: 1000, price: 118_000 })
    const result = await interpret(VAGUE, TEST_CTX, { llmEnabled: true, adapter })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(result.kind).toBe('draft')
    if (result.kind === 'draft') {
      expect(result.draft).toMatchObject({ status: 'DRAFT', requiresConfirmation: true, symbol: 'FPT', qty: 1000, price: 118_000 })
      expect(result.draft.assumptions.join(' ')).toContain('kiểm tra kỹ')
    }
  })

  it('gợi ý thiếu thông tin thì vẫn phải hỏi lại, không tự điền', async () => {
    const { adapter } = fake({ side: 'BUY', symbol: 'FPT' })
    const result = await interpret(VAGUE, TEST_CTX, { llmEnabled: true, adapter })
    expect(result.kind).toBe('clarify')
  })

  it('gợi ý sai danh mục hoặc sai kiểu bị bỏ: mã lạ, KL âm', async () => {
    const lạ = fake({ side: 'BUY', symbol: 'ZZZ', qty: 100 })
    const unknownCode = await interpret(VAGUE, TEST_CTX, { llmEnabled: true, adapter: lạ.adapter })
    expect(unknownCode.kind).toBe('clarify')
    if (unknownCode.kind === 'clarify') {
      expect(unknownCode.partial.symbol).toBeNull()
      expect(unknownCode.questions.map((q) => q.field)).toContain('symbol')
    }
    const âm = fake({ side: 'BUY', symbol: 'FPT', qty: -5, price: Number.NaN })
    const result = await interpret(VAGUE, TEST_CTX, { llmEnabled: true, adapter: âm.adapter })
    expect(result.kind).toBe('clarify')
    if (result.kind === 'clarify') expect(result.questions.map((q) => q.field)).toContain('qty')
  })

  it('adapter ném lỗi: báo chưa hiểu, không làm hỏng trợ lý', async () => {
    const adapter: IOrderAssistantAdapter = { name: 'hỏng', usesNetwork: true, interpret: () => Promise.reject(new Error('mất mạng')) }
    const result = await interpret(VAGUE, TEST_CTX, { llmEnabled: true, adapter })
    expect(result.kind).toBe('unknown')
  })
})
