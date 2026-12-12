import { createDirectSoundTempoFixture } from './direct-sound-tempo-fixture'

export function createDamperPassFixture(kind: 'direct' | 'direction' | 'release' | 'mixed') {
  const { title, xml: source } = createDirectSoundTempoFixture('direct')
  const press = kind === 'direction' ? '70' : 'yes'
  const down = `<sound damper-pedal="${press}"${kind === 'release' ? '' : ' time-only="2"'}><offset>1</offset></sound>`
  const up = `<sound damper-pedal="no"${kind === 'release' ? ' time-only="2"' : ''}><offset>3</offset></sound>`
  const direction = `<direction><direction-type><pedal type="start" sign="no"/></direction-type>${down}</direction>`
  const score = source
    .replace('</attributes>', '</attributes><barline location="left"><repeat direction="forward"/></barline>')
    .replace('</measure>', '<barline location="right"><repeat direction="backward" times="2"/></barline></measure>')
  const xml = kind === 'mixed'
    ? score.replace('tempo="60"', 'tempo="60" damper-pedal="yes" time-only="2"').replace('<note>', up + '<note>')
    : score.replace('<note>', (kind === 'direction' ? direction : down) + up + '<note>')

  return { title, xml, plain: xml.replace(/ time-only="2"/g, '') }
}
