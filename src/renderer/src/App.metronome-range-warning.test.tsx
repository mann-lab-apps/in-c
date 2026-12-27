// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { fireEvent } from '@testing-library/react'
import { it, expect } from 'vitest'
import {createMetronomeTextFixture} from '../../testing/metronome-text-fixture'
import { playbackMockState, registerAppTestHooks } from './App.test-harness'
import { importWarningReport, saveFromFileTools } from './App.warning-harness'
registerAppTestHooks()
it('explains original and legacy applied BPM in Korean and saves the same projected native value',async()=>{
 const report = await importWarningReport('range.musicxml', createMetronomeTextFixture({text:'1001'}))
 expect(report.getByText(/원래 메트로놈 빠르기 1001은 현재 프로젝트 범위 밖이어서 기존 변환 규칙에 따라 240으로 적용했습니다/)).toBeVisible()
 expect(document.querySelector('.studio-status__result')).toHaveTextContent('빠르기 수치 변환');expect(document.querySelector('.studio-status__result')).not.toHaveTextContent(/Normalized|part\[/)
 const path=report.getByText('part[1].measure[1].direction[1].direction-type[1].metronome.per-minute');expect(path).not.toBeVisible();fireEvent.click(report.getByRole('button',{name:'기술 정보'}));expect(path).toBeVisible()
 expect(playbackMockState.lastScore?.tempo?.bpm).toBe(240)
 const { project } = await saveFromFileTools()
 expect(project.score.tempo?.bpm).toBe(240)
 expect(document.querySelector('.editor-status')).toHaveTextContent('0회 수정')
})
