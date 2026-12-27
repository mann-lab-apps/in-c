import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Score } from '../../score-core'

// Create the directory only inside a test's opt-in QA export branch.
export function fixtureWriter(root: string, ...folders: string[]) {
  const directory = join(root, ...folders)
  mkdirSync(directory, { recursive: true })
  return (name: string, contents: string | Uint8Array) => {
    writeFileSync(join(directory, name), contents)
  }
}

export async function writeScoreFixtures(
  write: ReturnType<typeof fixtureWriter>,
  scores: Record<string, Score>
) {
  const { createNativeProject, encodeNativeProject } = await import('../../project/schema')
  const { serializeMusicXml } = await import('../../musicxml')
  const { serializeMidi } = await import('./midi/serialize-midi')
  for (const [name, score] of Object.entries(scores)) {
    write(name + '.chromatics', encodeNativeProject(createNativeProject(score)))
    write(name + '.musicxml', serializeMusicXml(score))
    write(name + '.mid', serializeMidi(score))
  }
}
