import { resolve } from 'node:path'

import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import { notationAlias, studioExportFontsPlugin } from './src/build/studio-export-fonts'
import { studioManualPlugin } from './src/build/studio-manual'

function desktopTarget() {
  return {
    build: { minify: 'esbuild' as const },
    plugins: [externalizeDepsPlugin()]
  }
}

export default defineConfig({
  main: desktopTarget(),
  preload: desktopTarget(),
  renderer: {
    root: resolve('src/renderer'),
    resolve: { alias: [notationAlias] },
    build: { minify: 'esbuild' },
    plugins: [react(), studioExportFontsPlugin(), studioManualPlugin()]
  }
})
