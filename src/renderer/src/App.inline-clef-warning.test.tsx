// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import {expect,it,vi} from 'vitest'
import {createInlineClefFixture} from '../../testing/inline-clef-fixture'
import {parseMusicXml} from '../../musicxml'
import { registerAppTestHooks, playbackMockState } from './App.test-harness'
import { expectSavedProject, importWarningReport } from './App.warning-harness'
registerAppTestHooks()
it('shows the exact inline-clef loss outside technical disclosure and preserves the supported import snapshot',async()=>{
 const xml=createInlineClefFixture('middle'),source=parseMusicXml(xml)
 vi.mocked(window.inC.project.save).mockResolvedValue({filePath:'/fixture/inline.chromatics',fileName:'inline.chromatics'})
 const report = await importWarningReport('inline.musicxml', xml)
 expect(report.getByText(/^1번째 파트 · 2마디 · 마디 안 음자리표 변경의 위치는 보존하지 못합니다/)).toBeVisible()
 expect(report.getByText('part[1].measure[2].attributes[1].clef[1]')).not.toBeVisible()
 expect(playbackMockState.lastScore).toEqual(source)
 fireEvent.click(report.getByRole('button',{name:'기술 정보'}));expect(report.getByText('part[1].measure[2].attributes[1].clef[1]')).toBeVisible()
 await expectSavedProject(source)
})
