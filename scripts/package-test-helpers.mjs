import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Keep process-level checks for the actual CLI boundary. File rules can be
// exercised directly against fixtures without starting another Node process.
export function packageCli(url) {
  const cli = fileURLToPath(url)
  return (directory, platform, ...args) => spawnSync(process.execPath, [cli, ...args], {
    env: { ...process.env, PACKAGE_DIRECTORY: directory, PACKAGE_PLATFORM: platform },
    encoding: 'utf8',
    timeout: 5000
  })
}
