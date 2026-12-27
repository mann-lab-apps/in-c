import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import metadata from './desktop-package.cjs'
import { packageCli } from './package-test-helpers.mjs'
import { verifyPackagedContent } from './verify-packaged-content.cjs'

const require = createRequire(import.meta.url)
const { createPackage } = require('@electron/asar')
const packageJson = require('../package.json')
const licenses = packageJson.build.extraResources.find(resource => resource.to === 'licenses')
const runCli = packageCli(new URL('./verify-packaged-content.cjs', import.meta.url))

async function verifyFixture(platform, change = {}, check = verifyPackagedContent) {
  const root = mkdtempSync(join(tmpdir(), 'studio-package-content-'))
  try {
    const names = metadata.desktopPackageInfo(packageJson, platform)
    const archiveSource = join(root, 'archive-source')
    const release = join(root, 'release')
    const app = platform === 'darwin' ? join(release, 'mac-universal', names.bundleName, 'Contents')
      : join(release, platform === 'win32' ? 'win-unpacked' : 'linux-unpacked')
    const executable = platform === 'darwin' ? join(app, 'MacOS', names.executableName) : join(app, names.executableName)
    const resources = join(app, platform === 'darwin' ? 'Resources' : 'resources')
    mkdirSync(dirname(executable), { recursive: true })
    mkdirSync(resources, { recursive: true })
    writeFileSync(executable, 'launcher fixture')

    const files = {
      'package.json': JSON.stringify({ main: change.main ?? './out/main/index.js' }),
      'out/main/index.js': 'main',
      'out/preload/index.js': 'preload',
      'out/renderer/index.html': '<html></html>'
    }
    if (change.embeddedModule) files[change.embeddedModule + '/package.json'] = '{}'
    for (const [path, contents] of Object.entries(files)) {
      if (path === change.missingEntry) continue
      const entry = join(archiveSource, path)
      mkdirSync(dirname(entry), { recursive: true })
      writeFileSync(entry, path === change.emptyEntry ? '' : contents)
    }
    await createPackage(archiveSource, join(resources, 'app.asar'))

    for (const name of licenses.filter) {
      if (name === change.missingLicense) continue
      const destination = join(resources, 'licenses', name)
      mkdirSync(dirname(destination), { recursive: true })
      if (name === change.alteredLicense) writeFileSync(destination, 'different contents')
      else copyFileSync(fileURLToPath(new URL(`../${licenses.from}/${name}`, import.meta.url)), destination)
    }
    return check(release, platform)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test.each(['darwin', 'win32', 'linux'])('verifies a complete ASAR and licenses in the %s app layout', async platform => {
  const result = await verifyFixture(platform)
  expect(result.licenseCount).toBe(15)
})

test.each([
  [{ missingEntry: 'package.json' }, 'Missing or empty packaged entry: package.json'],
  [{ main: 'missing.js' }, 'Unexpected packaged main: missing.js'],
  [{ missingEntry: 'out/main/index.js' }, 'Missing or empty packaged entry: out/main/index.js'],
  [{ emptyEntry: 'out/preload/index.js' }, 'Missing or empty packaged entry: out/preload/index.js'],
  [{ missingEntry: 'out/renderer/index.html' }, 'Missing or empty packaged entry: out/renderer/index.html'],
  [{ embeddedModule: 'node_modules/zod' }, 'Unexpected node_modules in app.asar'],
  [{ embeddedModule: 'node_modules/@ddirori/ui' }, 'Unexpected node_modules in app.asar'],
  [{ embeddedModule: 'out/main/node_modules/fflate' }, 'Unexpected node_modules in app.asar'],
  [{ missingLicense: 'fast-xml-parser/LICENSE' }, 'Missing packaged license: fast-xml-parser/LICENSE'],
  [{ missingLicense: 'fflate/LICENSE' }, 'Missing packaged license: fflate/LICENSE'],
  [{ missingLicense: 'zod/LICENSE' }, 'Missing packaged license: zod/LICENSE'],
  [{ missingLicense: 'vexflow/LICENSE' }, 'Missing packaged license: vexflow/LICENSE'],
  [{ alteredLicense: 'react/LICENSE' }, 'Packaged license differs from its source: react/LICENSE']
])('rejects packaged content that violates the runtime and license contract %#', async (change, message) => {
  await expect(verifyFixture('darwin', change)).rejects.toThrow(message)
})

test('the CLI resolves its platform and release directory and reports success', async () => {
  const result = await verifyFixture('linux', {}, runCli)
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toContain('Packaged content verified with 15 licenses')
})

test('the CLI exits with an error for a missing main entry', async () => {
  const result = await verifyFixture('darwin', { missingEntry: 'out/main/index.js' }, runCli)
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('Missing or empty packaged entry: out/main/index.js')
})
