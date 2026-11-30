import { describe, expect, it } from 'vitest'
import pkg from '../../package.json'

const SOURCES = import.meta.glob(['/src/**/*.ts', '/src/**/*.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const ENTERPRISE = ['ag-grid', 'enterprise'].join('-')

describe('AG Grid: chỉ bản Community (MIT)', () => {
  it('không file nào import gói Enterprise', () => {
    const offenders = Object.entries(SOURCES)
      .filter(([, text]) => text.includes(`'${ENTERPRISE}`) || text.includes(`"${ENTERPRISE}`))
      .map(([file]) => file)
    expect(offenders).toEqual([])
  })

  it('package.json không có gói Enterprise và khóa đúng phiên bản Community', () => {
    const all: Record<string, string> = { ...pkg.dependencies, ...pkg.devDependencies }
    expect(all[ENTERPRISE]).toBeUndefined()
    expect(all['ag-grid-community']).toMatch(/^\d+\.\d+\.\d+$/)
    expect(all['ag-grid-react']).toBe(all['ag-grid-community'])
  })
})
