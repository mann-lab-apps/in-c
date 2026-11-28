const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')

const repository = 'https://github.com/mann-lab-apps/in-c'
const releases = {
  "0.1.0-alpha.46": {
    "commit": "2a14068892434d0c76d619c16f831a6dfaed1c1a",
    "checksums": "f82e964d6ab9ed07407513b39bc01c795b02b2a0e74505de659dbd9e5758eb6b",
    "files": {
      "windows-x64-setup.exe": "48d61ceba2ec2819d8be4b554aa1ebffe370deeec501d1853b468159ded6b3a3"
    }
  },
  "0.1.0-alpha.47": {
    "commit": "5609c90a90b9e2ae4253c42a04ccd05a6ac5a3e5",
    "checksums": "40b3ebe3a22a1eeb91e32bd993ae5e84ddee16e9fb82df5a3c942c0499b43397",
    "files": {
      "windows-x64-setup.exe": "a8688729f9dba2e1009435dd468fdd553c6d12f192e8142d6afdf334c3e97341",
      "windows-x64-portable.exe": "513371d9080a9aa74fe5f367c1793d57e2f6c59f7bc07e08bbb5e468ba2475cf",
      "linux-x86_64.AppImage": "7b427f0accd4a5132152eecfa8e399f1dbe075ec76cceb6154428ee0cd08b2b5"
    }
  }
}

function downloaded(url, file) {
  if (fs.existsSync(file)) return
  const partial = file + '.partial'
  const result = spawnSync(process.platform === 'win32' ? 'curl.exe' : 'curl',
    ['--proto', '=https', '--proto-redir', '=https', '-fSLsS', '--retry', '2',
      '--connect-timeout', '20', '--max-time', '360', '-o', partial, url], { stdio: 'inherit' })
  assert.ifError(result.error)
  assert.equal(result.status, 0, 'Download failed: ' + url)
  fs.renameSync(partial, file)
}

async function hash(file) {
  const sha = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) sha.update(chunk)
  return sha.digest('hex')
}

async function main() {
  const [platform, directory, evidence] = process.argv.slice(2)
  assert(['windows', 'linux'].includes(platform) && directory && evidence)
  fs.mkdirSync(directory, { recursive: true })
  fs.mkdirSync(evidence, { recursive: true })
  const assets = []
  for (const [version, release] of Object.entries(releases)) {
    const files = Object.entries(release.files).filter(([name]) => name.startsWith(platform))
    if (!files.length) continue
    const tag = 'v' + version
    const ref = 'refs/tags/' + tag
    const remote = spawnSync('git', ['ls-remote', repository + '.git', ref, ref + '^{}'], { encoding: 'utf8' })
    assert.ifError(remote.error)
    assert.equal(remote.status, 0, remote.stderr)
    const refs = Object.fromEntries(remote.stdout.trim().split('\n').filter(Boolean).map(row => row.trim().split('\t').reverse()))
    assert.equal(refs[ref + '^{}'] ?? refs[ref], release.commit, tag)
    const prefix = repository + '/releases/download/' + tag + '/'
    const checksumPath = path.join(evidence, version + '-SHA256SUMS.txt')
    downloaded(prefix + 'SHA256SUMS.txt', checksumPath)
    const checksumFileSha256 = await hash(checksumPath)
    if (release.checksums) assert.equal(checksumFileSha256, release.checksums)
    const sums = Object.fromEntries(fs.readFileSync(checksumPath, 'utf8').trim().split(/\r?\n/).map(line => {
      const [, sha, name] = /^([0-9a-f]{64})\s+\*?(.+)$/.exec(line)
      return [name, sha]
    }))
    for (const [suffix, expected] of files) {
      const name = 'Ddirori-Studio-' + version + '-' + suffix
      const file = path.join(directory, name)
      const url = prefix + name
      assert.equal(sums[name], expected, 'Published checksums changed for ' + name)
      downloaded(url, file)
      const sha256 = await hash(file)
      assert.equal(sha256, sums[name], name)
      assets.push({ version, tag, commit: release.commit, name, url, sha256,
        bytes: fs.statSync(file).size, checksumFileSha256 })
      console.log('PASS published SHA-256', name, sha256)
    }
  }
  fs.writeFileSync(path.join(evidence, 'published-assets.json'), JSON.stringify({ platform, assets }, null, 2) + '\n')
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
