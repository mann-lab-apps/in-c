import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import metadata from './desktop-package.cjs'
import { packageCli } from './package-test-helpers.mjs'
import { verifyReleaseArtifacts, stagePlatformArtifacts } from './verify-release-artifacts.cjs'

const require = createRequire(import.meta.url)
const pkg = require('../package.json')
const platforms = ['darwin', 'win32', 'linux']
const artifactNames = platform => metadata.desktopPackageInfo(pkg, platform).artifacts
const allNames = platforms.flatMap(artifactNames)
const linuxArtifact = artifactNames('linux')[0]
const verify = packageCli(new URL('./verify-release-artifacts.cjs', import.meta.url))

function withArtifacts(names, check) {
  const directory = mkdtempSync(join(tmpdir(), 'studio-release-artifacts-'))
  try {
    for (const name of names) writeFileSync(join(directory, name), name)
    return check(directory)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

test.each(platforms)('checks only the %s artifacts in an ordinary package directory', platform => {
  withArtifacts(artifactNames(platform), directory => {
    mkdirSync(join(directory, 'unpacked-fixture'))
    const result = verify(directory, platform)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim().split('\n')).toHaveLength(artifactNames(platform).length)
  })
})

test('accepts the exact five files after downloading all platform artifacts', () => {
  withArtifacts(allNames, directory => {
    const result = verify(directory, 'linux', '--all-platforms')
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim().split('\n')).toHaveLength(5)
  })
})

test('rejects a download containing only the macOS and Windows artifacts', () => {
  withArtifacts(allNames.filter(name => name !== linuxArtifact), directory => {
    const result = verify(directory, 'linux', '--all-platforms')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Expected release artifact not found:')
    expect(result.stderr).toContain(linuxArtifact)
  })
})

test.each(['empty', 'directory'])('rejects a required artifact represented by %s', kind => {
  withArtifacts(allNames, directory => {
    const artifact = join(directory, linuxArtifact)
    rmSync(artifact)
    if (kind === 'empty') writeFileSync(artifact, '')
    else mkdirSync(artifact)
    expect(() => verifyReleaseArtifacts(directory, 'linux', true))
      .toThrow(`Expected a nonempty regular release artifact: ${artifact}`)
  })
})

test.skipIf(process.platform === 'win32')('rejects a symlink in place of an expected artifact', () => {
  withArtifacts(allNames, directory => {
    const artifact = join(directory, linuxArtifact)
    rmSync(artifact)
    symlinkSync(join(directory, allNames[0]), artifact)
    expect(() => verifyReleaseArtifacts(directory, 'linux', true))
      .toThrow(`Expected a nonempty regular release artifact: ${artifact}`)
  })
})

test('rejects an unexpected download even when all five expected files are present', () => {
  withArtifacts([...allNames, 'additional-release.zip'], directory => {
    expect(() => verifyReleaseArtifacts(directory, 'linux', true))
      .toThrow('Unexpected release artifacts: additional-release.zip')
  })
})

function withPlatformDownloads(check) {
  return withArtifacts([], directory => {
    const downloads = join(directory, 'downloads')
    const release = join(directory, 'release')
    const groups = [
      ['in-c-macOS', 'darwin'],
      ['in-c-Windows', 'win32'],
      ['in-c-Linux', 'linux']
    ]
    for (const [group, platform] of groups) {
      mkdirSync(join(downloads, group), { recursive: true })
      for (const name of artifactNames(platform)) {
        writeFileSync(join(downloads, group, name), `${group}/${name}`)
      }
    }
    const stage = () => stagePlatformArtifacts(downloads, release)
    return check({ downloads, release, groups, stage })
  })
}

test('stages five files from the corresponding platform downloads', () => {
  withPlatformDownloads(({ release, groups, downloads }) => {
    const result = verify(release, 'linux', '--stage-platform-artifacts', downloads)
    expect(result.status, result.stderr).toBe(0)
    expect(readdirSync(release).sort()).toEqual([...allNames].sort())
    for (const [group, platform] of groups) {
      for (const name of artifactNames(platform)) {
        expect(readFileSync(join(release, name), 'utf8')).toBe(`${group}/${name}`)
      }
    }
  })
})

test('rejects a download with a duplicate filename in the wrong platform folder', () => {
  withPlatformDownloads(({ downloads, release, stage }) => {
    const macName = artifactNames('darwin')[0]
    writeFileSync(join(downloads, 'in-c-Linux', macName), 'would replace the macOS asset')
    expect(stage).toThrow(`Unexpected release artifacts: ${macName}`)
    expect(existsSync(release)).toBe(false)
  })
})

test('rejects a missing platform download', () => {
  withPlatformDownloads(({ downloads, release, stage }) => {
    rmSync(join(downloads, 'in-c-Linux'), { recursive: true })
    expect(stage).toThrow(`Expected a platform artifact directory: ${join(downloads, 'in-c-Linux')}`)
    expect(existsSync(release)).toBe(false)
  })
})

test('rejects an unexpected platform download', () => {
  withPlatformDownloads(({ downloads, release, stage }) => {
    mkdirSync(join(downloads, 'in-c-unknown'))
    expect(stage).toThrow('Unexpected platform artifact downloads: in-c-unknown')
    expect(existsSync(release)).toBe(false)
  })
})

test('preserves an existing publication directory', () => {
  withPlatformDownloads(({ release, stage }) => {
    mkdirSync(release)
    const sentinel = join(release, linuxArtifact)
    writeFileSync(sentinel, 'previous contents')
    expect(stage).toThrow('EEXIST')
    expect(readFileSync(sentinel, 'utf8')).toBe('previous contents')
  })
})
