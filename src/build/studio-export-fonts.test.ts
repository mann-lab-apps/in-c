import { expect, it } from 'vitest'
import css from 'virtual:studio-export-fonts'

it('embeds the three offline notation faces in PNG exports', () => {
  const rules = [...css.matchAll(/@font-face\{font-family:'([^']+)';font-style:normal;font-weight:(\w+);[^}]*?url\('(data:font\/woff2[^']+)'\)/g)]
  expect(rules.map(([, family, weight]) => [family, weight])).toEqual([
    ['Bravura', 'normal'], ['Academico', 'normal'], ['Academico', 'bold']
  ])
  const fonts = rules.map(([, , , uri]) => Buffer.from(uri.split(',')[1], 'base64'))
  for (const font of fonts) expect(font.toString('ascii', 0, 4)).toBe('wOF2')
  expect(fonts[1].equals(fonts[2])).toBe(false)
})
