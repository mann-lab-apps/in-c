const { readFileSync, statSync } = require('node:fs')
const { dirname, normalize, resolve } = require('node:path')
const { extractFile, listPackage, statFile } = require('@electron/asar')
const packageJson = require('../package.json')
const { desktopPackageInfo } = require('./desktop-package.cjs')
const { findPackagedExecutable } = require('./verify-packaged-app.cjs')

// JavaScript dependencies are bundled at build time. The packaged app must
// boot from its own entry points without a second copy of node_modules.
function verifyArchive(archive) {
  const entries = new Set(listPackage(archive).map(path => path.replaceAll('\\', '/').replace(/^\//, '')))
  const dependency = [...entries].find(path => path.split('/').includes('node_modules'))
  if (dependency) throw new Error(`Unexpected node_modules in app.asar: ${dependency}`)

  const main = packageJson.main.replace(/^\.\//, '')
  for (const entry of ['package.json', main, 'out/preload/index.js', 'out/renderer/index.html']) {
    // @electron/asar resolves nested paths using the host's path.sep.
    if (!entries.has(entry) || !statFile(archive, normalize(entry)).size) {
      throw new Error(`Missing or empty packaged entry: ${entry}`)
    }
  }
  const manifest = JSON.parse(extractFile(archive, 'package.json').toString('utf8'))
  if (manifest.main?.replace(/^\.\//, '') !== main) {
    throw new Error(`Unexpected packaged main: ${manifest.main}`)
  }
}

function verifyPackagedContent(releaseDirectory, platform) {
  const executable = findPackagedExecutable(releaseDirectory, desktopPackageInfo(packageJson, platform), platform)
  if (!executable) throw new Error(`Packaged executable not found in ${releaseDirectory}`)
  const resources = resolve(dirname(executable), platform === 'darwin' ? '../Resources' : 'resources')
  verifyArchive(resolve(resources, 'app.asar'))

  const licenses = packageJson.build.extraResources.find(resource => resource.to === 'licenses')
  if (!licenses?.filter?.length) throw new Error('Packaged licenses are missing from the build configuration')
  for (const name of licenses.filter) {
    const packaged = resolve(resources, licenses.to, name)
    if (!statSync(packaged, { throwIfNoEntry: false })?.isFile()) throw new Error(`Missing packaged license: ${name}`)
    const source = resolve(__dirname, '..', licenses.from, name)
    if (!readFileSync(packaged).equals(readFileSync(source))) throw new Error(`Packaged license differs from its source: ${name}`)
  }
  return { resources, licenseCount: licenses.filter.length }
}

module.exports = { verifyPackagedContent }

if (require.main === module) {
  const platform = process.env.PACKAGE_PLATFORM || process.platform
  const directory = resolve(process.env.PACKAGE_DIRECTORY || resolve(__dirname, '../release'))
  const { resources, licenseCount } = verifyPackagedContent(directory, platform)
  console.log(`Packaged content verified with ${licenseCount} licenses: ${resources}`)
}
