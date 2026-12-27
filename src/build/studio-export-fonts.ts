import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { normalizePath, type Plugin } from 'vite'

// Both renderers use VexFlow's default Bravura and Academico faces.
// Match the package root only, leaving subpath imports untouched.
export const notationAlias = { find: /^vexflow$/, replacement: 'vexflow/bravura' }

// The export SVG needs the same WOFF2 data as the on-screen notation.
// Import the installed modules so Rollup can share their data URIs with
// the renderer instead of embedding a second copy in the export chunk.
export function studioExportFontsPlugin(): Plugin {
  const id = 'virtual:studio-export-fonts'
  return {
    name: 'studio-export-fonts',
    resolveId(value) { if (value === id) return '\0' + id },
    load(value) {
      if (value !== '\0' + id) return
      const entry = createRequire(import.meta.url).resolve('vexflow/bravura')
      const directory = resolve(dirname(entry), '../esm/src/fonts')
      const font = (name: string) => JSON.stringify(normalizePath(resolve(directory, name + '.js')))
      return `
        import { Bravura } from ${font('bravura')}
        import { Academico } from ${font('academico')}
        import { AcademicoBold } from ${font('academicobold')}

        function face(family, weight, uri) {
          return "@font-face{font-family:'" + family + "';font-style:normal;font-weight:" + weight +
            ";font-display:block;src:url('" + uri + "') format('woff2');}"
        }
        export default [
          face('Bravura', 'normal', Bravura),
          face('Academico', 'normal', Academico),
          face('Academico', 'bold', AcademicoBold)
        ].join('\\n')
      `
    }
  }
}
