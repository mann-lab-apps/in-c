import { act, screen, waitFor } from '@testing-library/react'
import { expect } from 'vitest'
import { encodeNativeProject, type NativeProject } from '../../project/schema'
import { fixtureWriter } from './App.fixture-output-harness'
import { chooseOutputView } from './App.output-controls-harness'
import { openStudioWorkspace, playbackMockState } from './App.test-harness'
import { saveFromFileTools } from './App.warning-harness'

export const viewScenarios = [
  'score-to-part', 'part-to-part', 'part-to-score', 'unchanged', 'return-to-source', 'score-return-to-source'
] as const

type Scenario = typeof viewScenarios[number]

export async function finishViewCopy(
  initial: NativeProject, scenario: Scenario, [first, second]: [string, string],
  fileName: string, finish: () => void, checkCopy: () => void
) {
  switch (scenario) {
    case 'score-to-part':
      chooseOutputView('악보 보기', 'part')
      chooseOutputView('파트보 선택', second)
      break
    case 'part-to-part':
      chooseOutputView('파트보 선택', second)
      break
    case 'part-to-score':
      chooseOutputView('악보 보기', 'score')
      break
    case 'return-to-source':
      chooseOutputView('파트보 선택', second)
      chooseOutputView('파트보 선택', first)
      break
    case 'score-return-to-source':
      chooseOutputView('악보 보기', 'part')
      chooseOutputView('파트보 선택', second)
      chooseOutputView('악보 보기', 'score')
      break
    case 'unchanged':
      break
  }
  const selected = screen.getByTestId('notation-preview').getAttribute('data-selected-event-address')
  const dirty = document.querySelector('.studio-document__state')!.textContent
  await act(async () => finish())
  await waitFor(() => expect(document.querySelector('.editor-status')).toHaveTextContent(fileName))
  const viewWarning = ['score-to-part', 'part-to-part', 'part-to-score'].includes(scenario)
  const result = document.querySelector('.studio-status__result')
  if (viewWarning) expect(result).toHaveTextContent('내보내기 시작 이후의 보기 변경은 포함되지 않았습니다.')
  else expect(result).not.toHaveTextContent('보기 변경')
  expect(playbackMockState.lastScore).toEqual(initial.score)
  expect(document.querySelector('.studio-document__state')).toHaveTextContent(dirty!)
  expect(screen.getByTestId('notation-preview')).toHaveAttribute('data-selected-event-address', selected!)

  checkCopy()
  expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
  openStudioWorkspace('파일')
  const { project } = await saveFromFileTools()
  expect(project.score).toEqual(initial.score)
  const expected = scenario === 'score-to-part' || scenario === 'part-to-part'
    ? { mode: 'part', partId: second }
    : scenario === 'part-to-score' ? { mode: 'score' } : initial.view
  expect(project.view).toEqual(expected)
  return { project, scenario, sourceView: initial.view, resultView: project.view, viewWarning }
}

export function writeViewFixtures(
  root: string, source: string,
  { project, ...view }: Awaited<ReturnType<typeof finishViewCopy>>,
  scopeParts: string[], midi: Uint8Array, xml?: { mode: string; contents: string }
) {
  const write = fixtureWriter(root, xml ? xml.mode + '-' + view.scenario : view.scenario)
  write('source.chromatics', source)
  if (xml) write('expected.musicxml', xml.contents)
  write('expected.mid', midi)
  write('expected-native.chromatics', encodeNativeProject(project))
  write('expectations.json', JSON.stringify({ mode: xml?.mode, ...view, scopeParts }, null, 2))
}
