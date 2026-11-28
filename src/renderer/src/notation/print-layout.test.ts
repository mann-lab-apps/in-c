import { describe, expect, it, vi } from 'vitest'

import { createMeasure, createScore } from '../../../score-core'
import { resolvePrintLayoutPlan } from './print-layout'
import * as systemLayout from './system-layout'

describe('print layout planning', () => {
  it('includes measured lyric widths when estimating automatic pages without changing native layout', () => {
    const measures=createMeasures(24)
    const score=createScore({parts:[{id:'p',name:'Lyric part',staves:[{id:'s',measures}]}]})
    const original=structuredClone(score)
    const minimumMeasureWidths=new Map(measures.map(measure=>[measure.id,800]))
    const regular=resolvePrintLayoutPlan(score,'auto')
    const spaced=resolvePrintLayoutPlan(score,'auto',minimumMeasureWidths)
    expect(spaced.pageCount).toBeGreaterThan(regular.pageCount)
    expect(score).toEqual(original)
  })

  it.each([
    { target: 'auto', id: 'balanced' },
    { target: 2, id: 'comfortable' }
  ] as const)('evaluates only the selected $id candidate for $target pages when it fits', ({ target, id }) => {
    const score = createScore({
      parts: [
        {
          id: 'part-1',
          name: 'Part',
          staves: [
            {
              id: 'staff-1',
              measures: createMeasures(8)
            }
          ]
        }
      ]
    })

    const createLayout = vi.spyOn(systemLayout, 'createSystemLayout')
    try {
      expect(resolvePrintLayoutPlan(score, target)).toMatchObject({
        engravingStyle: 'default',
        id,
        overflowedTarget: false,
        pageMarginMm: 8,
        scale: 1
      })
      expect(createLayout).toHaveBeenCalledTimes(1)
    } finally {
      createLayout.mockRestore()
    }
  })

  it('layout.page-setup applies page size, orientation, margins, staff size, and system spacing', () => {
    const score = createScore({
      layout: {
        pageSetup: {
          pageSize: 'letter',
          orientation: 'landscape',
          pageMarginMm: 12,
          staffSizePercent: 90,
          systemSpacingPercent: 120
        }
      },
      parts: [
        {
          id: 'part-1',
          name: 'Part',
          staves: [
            {
              id: 'staff-1',
              measures: createMeasures(8)
            }
          ]
        }
      ]
    })
    const plan = resolvePrintLayoutPlan(score, 'auto')

    expect(plan).toMatchObject({
      engravingStyle: 'readable',
      id: 'balanced',
      pageCssSize: 'Letter landscape',
      pageMarginMm: 12,
      pageSetup: {
        pageSize: 'letter',
        orientation: 'landscape',
        pageMarginMm: 12,
        staffSizePercent: 90,
        systemSpacingPercent: 120
      },
      scale: 0.9
    })
    expect(plan.renderWidth).toBeGreaterThan(900)
    expect(plan.pageHeight).toBeLessThan(plan.renderWidth)
    expect(plan.systemHeight).toBeGreaterThan(148)
  })

  it('layout.style-preset-contract maps compact part setup to denser spacing knobs', () => {
    const defaultScore = createScore({
      parts: [
        {
          id: 'part-1',
          name: 'Part',
          staves: [
            {
              id: 'staff-1',
              measures: createMeasures(16)
            }
          ]
        }
      ]
    })
    const compactPartScore = createScore({
      layout: {
        pageSetup: {
          pageSize: 'a4',
          orientation: 'portrait',
          pageMarginMm: 6,
          staffSizePercent: 90,
          systemSpacingPercent: 90
        }
      },
      parts: defaultScore.parts
    })
    const defaultPlan = resolvePrintLayoutPlan(defaultScore, 'auto')
    const compactPlan = resolvePrintLayoutPlan(compactPartScore, 'auto')

    expect(compactPlan).toMatchObject({
      engravingStyle: 'compact',
      pageMarginMm: 6,
      scale: 0.9
    })
    expect(compactPlan.renderWidth).toBeGreaterThan(defaultPlan.renderWidth)
    expect(compactPlan.systemHeight).toBeLessThan(defaultPlan.systemHeight)
  })

  it('forces a strict target page count by scaling beyond the tightest candidate', () => {
    const score = createScore({
      parts: [
        {
          id: 'part-1',
          name: 'Part',
          staves: [
            {
              id: 'staff-1',
              measures: createMeasures(140)
            }
          ]
        }
      ]
    })
    const plan = resolvePrintLayoutPlan(score, 2)

    expect(plan).toMatchObject({
      id: 'forced',
      overflowedTarget: false,
      pageCount: 2,
      targetPages: 2
    })
    expect(plan.scale).toBeLessThan(1)
    expect(plan.renderWidth).toBeGreaterThan(820)
    expect(plan.pageHeight).toBeGreaterThan(1192)
    expect(plan.systemTop).toBeGreaterThanOrEqual(72)
  })

  it('marks targets as overflowed when the readability floor cannot satisfy them', () => {
    const score = createScore({
      parts: [
        {
          id: 'part-1',
          name: 'Part',
          staves: [
            {
              id: 'staff-1',
              measures: createMeasures(360)
            }
          ]
        }
      ]
    })
    const plan = resolvePrintLayoutPlan(score, 1)

    expect(plan).toMatchObject({
      id: 'forced',
      overflowedTarget: true,
      targetPages: 1
    })
    expect(plan.pageCount).toBeGreaterThan(1)
    expect(plan.scale).toBe(0.72)
  })

  it('keeps near-page-boundary explicit targets within the requested maximum', () => {
    const score = createScore({
      parts: [
        {
          id: 'part-1',
          name: 'Part',
          staves: [
            {
              id: 'staff-1',
              measures: createMeasures(64)
            }
          ]
        }
      ]
    })
    const plan = resolvePrintLayoutPlan(score, 2)

    expect(plan.pageCount).toBeLessThanOrEqual(2)
    expect(plan.targetPages).toBe(2)
    expect(plan.overflowedTarget).toBe(false)
  })
})

function createMeasures(count: number) {
  return Array.from({ length: count }, (_, index) =>
    createMeasure({
      id: `measure-${index + 1}`,
      number: index + 1
    })
  )
}
