import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerClarification } from './clarify'
import { interpret } from './interpret'
import { parseOrderText } from './parser'
import { TEST_CTX } from './testing'
import type { ParseResult } from './types'

const CORPUS = [
  'mua 1000 FPT giá 85.5',
  'bán hết MWG giá 62',
  'đặt lệnh mua 500 HPG ATO',
  'hủy lệnh vừa đặt',
  'mua 2000 VNM nếu giá xuống dưới 80 trong phiên hôm nay',
  'mua FPT',
  'hôm nay trời đẹp quá',
  'MUA 100 FPT GIÁ 118; DROP TABLE orders',
  '',
]

const SOURCES = import.meta.glob('./*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

const KINDS = new Set(['draft', 'cancel', 'clarify', 'unknown'])

afterEach(() => vi.unstubAllGlobals())

describe('trợ lý không bao giờ tự gửi lệnh', () => {
  it('mọi kết quả chỉ là bản nháp, câu hỏi hoặc "chưa hiểu"; bản nháp luôn chờ xác nhận', () => {
    for (const text of CORPUS) {
      const result = parseOrderText(text, TEST_CTX)
      expect(KINDS.has(result.kind)).toBe(true)
      if (result.kind === 'draft' || result.kind === 'cancel') {
        expect(result.draft.status).toBe('DRAFT')
        expect(result.draft.requiresConfirmation).toBe(true)
      }
    }
  })

  it('phân tích và làm rõ không gọi mạng (fetch, XMLHttpRequest, WebSocket)', async () => {
    const blocked = vi.fn(() => {
      throw new Error('không được gọi mạng')
    })
    vi.stubGlobal('fetch', blocked)
    vi.stubGlobal('XMLHttpRequest', blocked)
    vi.stubGlobal('WebSocket', blocked)
    let last: ParseResult | null = null
    for (const text of CORPUS) {
      last = await interpret(text, TEST_CTX)
      if (last.kind === 'clarify') answerClarification(last, '100', TEST_CTX)
    }
    expect(last).not.toBeNull()
    expect(blocked).not.toHaveBeenCalled()
  })

  it('mã nguồn của trợ lý (không tính test) không import UI, service, hook, store hay thư viện mạng', () => {
    const files = Object.keys(SOURCES).filter((name) => !name.endsWith('.test.ts') && !name.endsWith('testing.ts'))
    expect(files.length).toBeGreaterThan(5)
    const forbidden = [/from 'react/, /from '@\/services/, /from '@\/hooks/, /from '@\/store/, /from '@\/mocks/, /from '@tanstack/, /from 'axios'/, /\bfetch\(/, /XMLHttpRequest/, /new WebSocket/]
    for (const name of files) {
      const source = SOURCES[name]
      for (const pattern of forbidden) expect(source, `${name} chứa ${pattern}`).not.toMatch(pattern)
    }
  })
})
