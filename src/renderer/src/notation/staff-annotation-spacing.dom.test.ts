// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { measureAnnotationTexts } from './staff-annotation-spacing'

it('measures unique styled text probes together and cleans them up after missing metrics', () => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const original = document.createElementNS.bind(document)
  const reads: string[] = []
  const createElement = vi.spyOn(document, 'createElementNS').mockImplementation((namespace, tag) => {
    const element = original(namespace, tag) as SVGTextElement
    element.getBBox = () => {
      expect([...svg.children].map(node => node.textContent)).toEqual(['첫째', '누락', '셋째'])
      expect(element.parentNode).toBe(svg)
      expect(element.getAttribute('class')).toBe('notation-staff-text')
      expect(element.getAttribute('aria-hidden')).toBe('true')
      expect(element.getAttribute('font-size')).toBe('13')
      const text = element.textContent!
      reads.push(text)
      if (text === '누락') throw new Error('Text metrics unavailable')
      return { x: 0, width: 23, y: -reads.length, height: 12 } as DOMRect
    }
    return element
  })
  try {
    const ink = measureAnnotationTexts(svg, 'notation-staff-text', ['첫째', '누락', '셋째', '첫째'], 13)
    expect(reads).toEqual(['첫째', '누락', '셋째'])
    expect([...ink]).toEqual([['첫째', { y: -1, height: 12 }], ['셋째', { y: -3, height: 12 }]])
    expect(svg.children).toHaveLength(0)
  } finally {
    createElement.mockRestore()
  }
})
