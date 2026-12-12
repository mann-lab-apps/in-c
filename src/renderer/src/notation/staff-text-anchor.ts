import { readSvgShapeInk, readSvgTextInk, type MeasureInkOwner, type StaffInk } from './staff-ink-spacing'
import { isVisibleSvgPaint } from './system-ink-spacing'

type Ink = Pick<StaffInk, 'x' | 'y' | 'width' | 'height'>
type OrderedInk = { ink: Ink; order: number }
type MeasuredInk = OrderedInk & { owner?: MeasureInkOwner }
const valid = (b: Ink) => [b.x, b.y, b.width, b.height].every(Number.isFinite) && b.width > 0 && b.height > 0
function painted(node: SVGElement): boolean {
  for (let parent: Element | null = node; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent)
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0' ||
      [...parent.classList].some(name => name.endsWith('-hit')) ||
      parent.classList.contains('notation-note-input-cursor') ||
      parent.classList.contains('notation-range-selection-layer') ||
      parent.classList.contains('notation-playhead')) return false
    if (parent.tagName.toLowerCase() === 'svg') break
  }
  const style = getComputedStyle(node)
  return (isVisibleSvgPaint(style.fill) && style.fillOpacity !== '0') ||
    (isVisibleSvgPaint(style.stroke) && style.strokeOpacity !== '0')
}

/** Place automatic text, navigation glyphs and rehearsal marks against their formatted staff. Onsets/top lines come from the existing
 * formatted stave, never its constructor origin or a note's font/em box.
 * Measured neighboring-staff clearance remains the staff/system layout's job.
 */
export function applyStaffAnnotationAnchors(
  svg: SVGSVGElement,
  owners: ReadonlyMap<string, MeasureInkOwner | undefined>,
  spanInk: readonly StaffInk[] = []
): StaffInk[] {
  const texts = [...svg.querySelectorAll<SVGTextElement>(':is(.notation-staff-text,.notation-navigation-symbol)[data-staff-anchor-x]')]
  const rehearsalMarks = [...svg.querySelectorAll<SVGGElement>('.notation-rehearsal-mark[data-rehearsal-anchor-top]')]
  if ((!texts.length && !rehearsalMarks.length) || document.fonts?.status !== 'loaded' || typeof svg.getCTM !== 'function') return []
  if ([...svg.querySelectorAll<SVGElement>('use,image,foreignObject')].some(painted)) return []
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return []
  const ownerOf = (node: SVGElement) => {
    const ref = node.closest<SVGElement>('[data-measure-id],[data-print-measure-id],[data-fermata-measure-id],[data-ornament-measure-id]')
    const owner = owners.get(ref?.dataset.measureId ?? ref?.dataset.printMeasureId ?? ref?.dataset.fermataMeasureId ?? ref?.dataset.ornamentMeasureId ?? '')
    if (owner) return owner
    if (node.classList.contains('notation-staff-label')) return [...owners.values()].find(value => value &&
      value.partId === node.dataset.partId && value.staffId === node.dataset.staffId && value.systemIndex === Number(node.dataset.systemIndex))
    return undefined
  }
  const measured = new Map<SVGGraphicsElement, MeasuredInk>()
  const inkByStaff = new Map<number, Map<number, MeasuredInk[]>>()
  const unownedInk: MeasuredInk[] = []
  for (const node of svg.querySelectorAll<SVGGraphicsElement>('text,path,line,circle,ellipse,rect,polygon,polyline')) {
    if (node.closest('defs,clipPath,mask') || !painted(node) || node.classList.contains('notation-tempo-marking--transparent')) continue
    const text = node.tagName.toLowerCase() === 'text'
    if (text && !node.textContent?.trim()) continue
    if (text && node.querySelector('tspan')) return []
    const ink = text ? readSvgTextInk(node as SVGTextElement, context) : readSvgShapeInk(node)
    if (!ink || ![ink.x, ink.y, ink.width, ink.height].every(Number.isFinite)) return []
    if (!ink.width || !ink.height) continue
    if (!valid(ink)) return []
    const owner = ownerOf(node)
    const record = { ink, owner, order: measured.size }
    measured.set(node, record)
    if (!owner) {
      unownedInk.push(record)
      continue
    }
    let system = inkByStaff.get(owner.systemIndex)
    if (!system) {
      system = new Map()
      inkByStaff.set(owner.systemIndex, system)
    }
    const staff = system.get(owner.staffIndex)
    if (staff) staff.push(record)
    else system.set(owner.staffIndex, [record])
  }
  const relocated: StaffInk[] = []
  const sortedObstaclesByStaff = new Map<MeasuredInk[], OrderedInk[]>()
  const compareObstacles = (a: OrderedInk, b: OrderedInk) => b.ink.y - a.ink.y || a.order - b.order
  // Bottom row first; preserve DOM/model/keyboard order while higher rows clear it.
  const ordered = [...texts].sort((a, b) => Number(b.dataset.staffAnchorY) - Number(a.dataset.staffAnchorY))
  const staffNodes = new Map<string | undefined, SVGGraphicsElement[]>()
  if (ordered.length) for (const node of measured.keys()) {
    const measureId = node.closest<SVGElement>('.vf-stave')?.dataset.measureId
    const nodes = staffNodes.get(measureId)
    if (nodes) nodes.push(node)
    else staffNodes.set(measureId, [node])
  }
  for (const text of ordered) {
    const before = measured.get(text), owner = ownerOf(text)
    const x = Number(text.dataset.staffAnchorX), y = Number(text.dataset.staffAnchorY), space = Number(text.dataset.staffAnchorSpace)
    const oldX = Number(text.getAttribute('x')), oldY = Number(text.getAttribute('y'))
    if (!owner || !before || ![x, y, oldX, oldY, space].every(Number.isFinite) || space <= 0 || !painted(text)) continue
    // VexFlow pixel-aligns painted staff strokes half a device-independent SVG
    // unit away from getYForLine(). Use five measured horizontal stroke centers,
    // not a hard-coded half pixel or the stroke's outer edge.
    const lineCenters = (staffNodes.get(text.dataset.measureId) ?? []).flatMap(node => {
      const ink = measured.get(node)!.ink
      return ink.width > space * 4 && ink.height <= space / 3 ? [ink.y + ink.height / 2] : []
    })
      .sort((a, b) => a - b).filter((value, index, all) => index === 0 || value - all[index - 1] > .1)
    const apiTop = Number(text.dataset.staffAnchorTop)
    const alignedTop = lineCenters.length === 5 && lineCenters.every((value, index) => Math.abs(value - lineCenters[0] - index * space) < .1)
    if (text.dataset.staffAnchorTop !== undefined && (!Number.isFinite(apiTop) || !alignedTop)) continue
    const topCorrection = alignedTop && Number.isFinite(apiTop) ? lineCenters[0] - apiTop : 0
    const candidate = { ...before.ink, x: before.ink.x + x - oldX, y: before.ink.y + y + topCorrection - oldY }
    // Fit the complete automatic ink if possible, never abbreviate or scale it.
    const width = Number(svg.getAttribute('width'))
    if (width > 8 && candidate.width <= width - 8) candidate.x += candidate.x < 4 ? 4 - candidate.x : Math.min(0, width - 4 - candidate.x - candidate.width)
    const staffInk = inkByStaff.get(owner.systemIndex)?.get(owner.staffIndex) ?? []
    let obstacles = sortedObstaclesByStaff.get(staffInk)
    if (!obstacles) {
      obstacles = [...unownedInk, ...staffInk]
      for (const [index, ink] of spanInk.entries()) {
        if (ink.staffIndex === owner.staffIndex && ink.systemIndex === owner.systemIndex && valid(ink)) {
          obstacles.push({ ink, order: measured.size + index })
        }
      }
      obstacles.sort(compareObstacles)
      sortedObstaclesByStaff.set(staffInk, obstacles)
    }
    const gap = space / 2
    for (const obstacle of obstacles) {
      if (obstacle === before) continue
      const { ink } = obstacle
      if (candidate.x < ink.x + ink.width && candidate.x + candidate.width > ink.x &&
        candidate.y < ink.y + ink.height + gap && candidate.y + candidate.height > ink.y - gap) {
        candidate.y = ink.y - gap - candidate.height
      }
    }
    text.setAttribute('x', String(oldX + candidate.x - before.ink.x))
    text.setAttribute('y', String(oldY + candidate.y - before.ink.y))
    const oldTop = before.ink.y
    before.ink = candidate
    // Later marks must clear this mark at its new top, with the same tie order.
    if (candidate.y !== oldTop) {
      const previousIndex = obstacles.indexOf(before)
      if (previousIndex >= 0) {
        obstacles.splice(previousIndex, 1)
        let lower = 0
        let upper = obstacles.length
        while (lower < upper) {
          const middle = Math.floor((lower + upper) / 2)
          if (compareObstacles(before, obstacles[middle]) > 0) lower = middle + 1
          else upper = middle
        }
        obstacles.splice(lower, 0, before)
      }
    }
    const hit = text.parentElement?.querySelector<SVGRectElement>(':scope > .notation-staff-text-hit')
    if (hit) for (const [key, value] of Object.entries(candidate)) hit.setAttribute(key, String(value))
    relocated.push({ ...candidate, ...owner })
  }
  // Moving the frame down keeps later-system marks from reading as part of
  // the preceding system. Sweep the frame and its text together against ink.
  const orderedMarks = rehearsalMarks
    .map(mark => ({ mark, frame: mark.querySelector('rect'), label: mark.querySelector('text') }))
    .sort((a, b) => Number(b.frame?.getAttribute('y')) - Number(a.frame?.getAttribute('y')))
  for (const { mark, frame, label } of orderedMarks) {
    if (!frame || !label) continue
    const frameRecord = measured.get(frame), labelRecord = measured.get(label), owner = ownerOf(mark)
    const staffTop = Number(mark.dataset.rehearsalAnchorTop), space = Number(mark.dataset.rehearsalAnchorSpace)
    if (!frameRecord || !labelRecord || !owner || owner.systemIndex === 0 || !Number.isFinite(staffTop) || !(space > 0)) continue
    const pair = [frameRecord.ink, labelRecord.ink]
    const left = Math.min(...pair.map(ink => ink.x)), top = Math.min(...pair.map(ink => ink.y))
    const right = Math.max(...pair.map(ink => ink.x + ink.width)), bottom = Math.max(...pair.map(ink => ink.y + ink.height))
    const gap = space / 2
    let shift = staffTop - gap - bottom
    const keepClear = (ink: Ink) => {
      if (ink.x >= right + gap || ink.x + ink.width <= left - gap || ink.y + ink.height <= top - gap) return
      shift = Math.min(shift, ink.y - gap - bottom)
    }
    for (const [node, item] of measured) {
      if (node !== frame && node !== label && (!item.owner || item.owner.systemIndex === owner.systemIndex)) keepClear(item.ink)
    }
    for (const ink of spanInk) {
      if (ink.systemIndex === owner.systemIndex && valid(ink)) keepClear(ink)
    }
    if (shift <= 0) continue
    frame.setAttribute('y', String(Number(frame.getAttribute('y')) + shift))
    label.setAttribute('y', String(Number(label.getAttribute('y')) + shift))
    frameRecord.ink = { ...frameRecord.ink, y: frameRecord.ink.y + shift }
    labelRecord.ink = { ...labelRecord.ink, y: labelRecord.ink.y + shift }
  }
  return relocated
}
