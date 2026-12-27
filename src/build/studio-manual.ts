import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'
import type { Plugin } from 'vite'

const manual = new URL('../../docs/product/studio-manual/', import.meta.url)

export function studioManualPlugin(): Plugin {
  const id = 'virtual:studio-manual'
  return {
    name: 'studio-manual',
    resolveId(source) {
      if (source === id) return '\0' + id
    },
    load(source) {
      if (source !== '\0' + id) return
      const read = (file: string) => {
        const path = fileURLToPath(new URL(file, manual))
        this.addWatchFile(path)
        return readFileSync(path, 'utf8')
      }
      const { chapters } = JSON.parse(read('manifest.json'))
      const documents: Record<string, string> = {}
      let start: Buffer | undefined
      // Storing reference chapters first improves compression. Navigation follows the manifest.
      for (const { id, file } of [...chapters].reverse()) {
        if (id === 'shortcuts') continue
        if (!/^[\w-]+\.md$/.test(file)) throw new Error(`Invalid manual chapter: ${file}`)
        const text = read(file).replace(/\r\n/g, '\n')
        if (id === 'start') start = Buffer.from(text, 'utf16le')
        else documents[file] = text
      }
      if (!start) throw new Error('Missing manual start chapter')
      // Open the first chapter independently and reuse its UTF-16LE bytes as a DEFLATE dictionary.
      const pack = (bytes: Buffer, dictionary?: Buffer) => ({
        data: deflateRawSync(bytes, { level: 9, memLevel: 9, dictionary }).toString('base64'),
        size: bytes.length
      })
      const packed = {
        start: pack(start),
        chapters: pack(Buffer.from(JSON.stringify(documents), 'utf16le'), start)
      }
      return `export default ${JSON.stringify(packed)}`
    }
  }
}
