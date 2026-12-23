import { describe, expect, it } from 'vitest'
import { rulesFor } from '@/rules/registry'
import type { SecType } from '@/rules/types'
import { buildTpSlGroups, computeTpSlPrices, evaluateTpSl, validateTpSlConfig, type TpSlConfig } from './tpsl'

const rules = rulesFor('STO', '2026-11-16')!
const pct = (tp: number | null, sl: number | null): TpSlConfig => ({
  tp: tp === null ? null : { mode: 'PCT', value: tp },
  sl: sl === null ? null : { mode: 'PCT', value: sl },
})

describe('computeTpSlPrices: TP/SL theo % giá vốn, làm tròn lên theo bước giá', () => {
  // Bước giá cổ phiếu: dưới 10.000 là 10, dưới 50.000 là 50, từ 50.000 là 100.
  const cases: Array<[string, number, number, number, SecType, number, number]> = [
    ['giá vốn tròn, ra đúng bước giá (chặn nhiễu số thực 0,93)', 100_000, 15, 7, 'STOCK', 115_000, 93_000],
    ['giá vốn lẻ 58.735,5, bước 100', 58_735.5, 15, 7, 'STOCK', 67_600, 54_700],
    ['giá vốn lẻ 24.812,4, bước 50', 24_812.4, 10, 5, 'STOCK', 27_300, 23_600],
    ['giá vốn lẻ 9.876,5: TP vượt 10.000 sang bước 50, SL ở bước 10', 9_876.5, 12, 8, 'STOCK', 11_100, 9_090],
    ['giá vốn lẻ 66.120,75', 66_120.75, 20, 10, 'STOCK', 79_400, 59_600],
    ['TP đúng 9.990 (bước 10) không bị đẩy lên do nhiễu', 9_000, 11, 1, 'STOCK', 9_990, 8_910],
    ['TP 10.035 sang bước 50 → 10.050', 9_000, 11.5, 1, 'STOCK', 10_050, 8_910],
    ['TP 49.980 làm tròn lên đúng 50.000', 49_000, 2, 1, 'STOCK', 50_000, 48_550],
    ['SL 49.950 nằm đúng bước 50 dưới mốc 50.000', 50_000, 5, 0.1, 'STOCK', 52_500, 49_950],
    ['chứng quyền bước 10', 1_234, 10, 5, 'CW', 1_360, 1_180],
  ]
  it.each(cases)('%s', (_name, avgCost, tpPct, slPct, secType, tp, sl) => {
    expect(computeTpSlPrices(avgCost, pct(tpPct, slPct), secType, rules)).toEqual({ tp, sl })
  })

  it('giá tuyệt đối dùng nguyên giá nhập, không làm tròn', () => {
    const config: TpSlConfig = { tp: { mode: 'PRICE', value: 120_000 }, sl: { mode: 'PRICE', value: 90_000 } }
    expect(computeTpSlPrices(100_000, config, 'STOCK', rules)).toEqual({ tp: 120_000, sl: 90_000 })
  })

  it('chỉ cấu hình một chân thì chân kia là null', () => {
    expect(computeTpSlPrices(100_000, pct(15, null), 'STOCK', rules)).toEqual({ tp: 115_000, sl: null })
    expect(computeTpSlPrices(100_000, pct(null, 7), 'STOCK', rules)).toEqual({ tp: null, sl: 93_000 })
  })

  it('trộn %: TP theo %, SL theo giá', () => {
    const config: TpSlConfig = { tp: { mode: 'PCT', value: 15 }, sl: { mode: 'PRICE', value: 95_000 } }
    expect(computeTpSlPrices(100_000, config, 'STOCK', rules)).toEqual({ tp: 115_000, sl: 95_000 })
  })
})

describe('validateTpSlConfig', () => {
  const cases: Array<[string, TpSlConfig, string[]]> = [
    ['hợp lệ theo %', pct(15, 7), []],
    ['hợp lệ theo giá', { tp: { mode: 'PRICE', value: 110_000 }, sl: { mode: 'PRICE', value: 95_000 } }, []],
    ['không có chân nào', pct(null, null), ['tp: Nhập ít nhất một mức chốt lời hoặc cắt lỗ']],
    ['% chốt lời bằng 0', pct(0, null), ['tp: % chốt lời phải lớn hơn 0']],
    ['% cắt lỗ âm', pct(null, -1), ['sl: % cắt lỗ phải lớn hơn 0']],
    ['% cắt lỗ từ 100 trở lên', pct(null, 100), ['sl: % cắt lỗ phải nhỏ hơn 100']],
    ['giá chốt lời không cao hơn giá vốn', { tp: { mode: 'PRICE', value: 100_000 }, sl: null }, ['tp: Giá chốt lời phải cao hơn giá vốn']],
    ['giá chốt lời sai bước giá', { tp: { mode: 'PRICE', value: 110_050 }, sl: null }, ['tp: Giá chốt lời không đúng bước giá']],
    ['giá cắt lỗ không thấp hơn giá vốn', { tp: null, sl: { mode: 'PRICE', value: 100_000 } }, ['sl: Giá cắt lỗ phải thấp hơn giá vốn']],
    ['giá cắt lỗ sai bước giá', { tp: null, sl: { mode: 'PRICE', value: 95_050 } }, ['sl: Giá cắt lỗ không đúng bước giá']],
    ['cả hai chân sai', { tp: { mode: 'PCT', value: 0 }, sl: { mode: 'PCT', value: 150 } }, ['tp: % chốt lời phải lớn hơn 0', 'sl: % cắt lỗ phải nhỏ hơn 100']],
  ]
  it.each(cases)('%s', (_name, config, expected) => {
    expect(validateTpSlConfig(100_000, config, 'STOCK', rules).map((error) => `${error.field}: ${error.message}`)).toEqual(expected)
  })
})

describe('buildTpSlGroups: biểu diễn bằng model điều kiện chung', () => {
  const position = { account_no: '058C123456', symbol: 'FPT' }

  it('TP là PRICE >= mức TP, SL là PRICE <= mức SL, hành động NOTIFY, chưa fired', () => {
    const groups = buildTpSlGroups(position, { tp: 115_000, sl: 93_000 })
    expect(groups.map((group) => group.action)).toEqual(['NOTIFY', 'NOTIFY'])
    expect(groups.map((group) => group.fired)).toEqual([false, false])
    expect(groups[0].conditions).toEqual([
      { id: 'tpsl-tp-058C123456-FPT', kind: 'PRICE', symbol: 'FPT', operator: 'GTE', value: 115_000 },
    ])
    expect(groups[1].conditions).toEqual([
      { id: 'tpsl-sl-058C123456-FPT', kind: 'PRICE', symbol: 'FPT', operator: 'LTE', value: 93_000 },
    ])
  })

  it('chân null thì không sinh nhóm', () => {
    expect(buildTpSlGroups(position, { tp: 115_000, sl: null })).toHaveLength(1)
    expect(buildTpSlGroups(position, { tp: null, sl: null })).toEqual([])
  })
})

describe('evaluateTpSl: giá vốn, lãi/lỗ, khoảng còn lại tới ngưỡng', () => {
  const position = { account_no: '058C123456', symbol: 'FPT', avg_cost: 100_000 }
  const evaluate = (last: number, config = pct(15, 7)) => evaluateTpSl(position, config, last, 'STOCK', rules)

  it('giá giữa hai ngưỡng: còn khoảng tới cả TP và SL', () => {
    const view = evaluate(108_000)
    expect(view.pnlPct).toBeCloseTo(8, 6)
    expect(view.tp).toMatchObject({ price: 115_000, remaining: 7_000, hit: false })
    expect(view.tp!.remainingPct).toBeCloseTo((7_000 / 108_000) * 100, 6)
    expect(view.sl).toMatchObject({ price: 93_000, remaining: 15_000, hit: false })
  })

  const hitCases: Array<[string, number, boolean, boolean]> = [
    ['đúng bằng mức TP', 115_000, true, false],
    ['vượt mức TP', 116_000, true, false],
    ['đúng bằng mức SL', 93_000, false, true],
    ['thủng mức SL', 92_000, false, true],
    ['sát TP một bước giá', 114_900, false, false],
  ]
  it.each(hitCases)('%s', (_name, last, tpHit, slHit) => {
    const view = evaluate(last)
    expect(view.tp!.hit).toBe(tpHit)
    expect(view.sl!.hit).toBe(slHit)
    if (tpHit) expect(view.tp!.remaining).toBe(0)
    if (slHit) expect(view.sl!.remaining).toBe(0)
  })

  it('không cấu hình chân nào thì chân đó là null', () => {
    const view = evaluate(100_000, pct(15, null))
    expect(view.sl).toBeNull()
    expect(view.tp).not.toBeNull()
  })

  it('lãi/lỗ âm khi giá dưới giá vốn', () => {
    expect(evaluate(95_000).pnlPct).toBeCloseTo(-5, 6)
  })
})
