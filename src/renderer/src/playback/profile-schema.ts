import { z } from 'zod/mini'

export const nonemptyText = z.string().check(z.minLength(1))
export const digest = z.string().check(z.regex(/^[a-f0-9]{64}$/))
export const bpm = z.number().check(z.gte(40), z.lte(240))

const source = z.strictObject({
  sourceUrl: nonemptyText, license: nonemptyText, attribution: nonemptyText, kind: nonemptyText
})
const sources = z.array(source)
const transcriptionModels = z.array(z.record(z.string(), z.unknown()))
const provenance = {
  checkpointMetadataSha256: digest,
  labelType: z.literal('pseudo-label'),
  sources,
  transcriptionModels
}

// The older expression format allows missing provenance and empty lists.
export const expressionProvenance = z.optional(z.strictObject(provenance))
export const voicingProvenance = z.strictObject({
  ...provenance,
  sources: sources.check(z.minLength(1)),
  transcriptionModels: transcriptionModels.check(z.minLength(1))
})
