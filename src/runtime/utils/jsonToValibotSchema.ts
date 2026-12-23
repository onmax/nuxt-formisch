import * as v from 'valibot'
import { humanize } from './humanize'

export interface JsonToValibotSchemaOptions {
  /** Nesting depth after which values become `v.any()`. @default 10 */
  maxDepth?: number
}

const HTTP_URL = /^https?:\/\/\S+$/
const PLAIN_STRING = v.string()
const EMAIL_SCHEMA = v.pipe(v.string(), v.email())
const URL_SCHEMA = v.pipe(v.string(), v.regex(HTTP_URL), v.url())
const ISO_DATE_SCHEMA = v.pipe(v.string(), v.isoDate())
const ISO_TIMESTAMP_SCHEMA = v.pipe(v.string(), v.isoTimestamp())

function inferString(value: string): v.GenericSchema<string> {
  if (value.includes('@') && v.is(EMAIL_SCHEMA, value)) return EMAIL_SCHEMA
  if ((value.startsWith('http://') || value.startsWith('https://')) && v.is(URL_SCHEMA, value)) return URL_SCHEMA
  if (value.length >= 10 && value.charCodeAt(4) === 45) {
    const first = value.charCodeAt(0)
    if (first >= 48 && first <= 57) {
      if (v.is(ISO_DATE_SCHEMA, value)) return ISO_DATE_SCHEMA
      if (v.is(ISO_TIMESTAMP_SCHEMA, value)) return ISO_TIMESTAMP_SCHEMA
    }
  }
  return PLAIN_STRING
}

type JsonKind = 'null' | 'string' | 'number' | 'boolean' | 'array' | 'object' | 'other'

function kindOf(value: unknown): JsonKind {
  if (value === null || value === undefined) return 'null'
  switch (typeof value) {
    case 'string': return 'string'
    case 'number': return Number.isNaN(value) ? 'other' : 'number'
    case 'boolean': return 'boolean'
    case 'object': return Array.isArray(value) ? 'array' : 'object'
    default: return 'other'
  }
}

function inferArray(items: unknown[], depth: number, maxDepth: number): v.GenericSchema {
  const present: unknown[] = []
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (item !== null && item !== undefined) present.push(item)
  }
  const item = inferItem(present, depth, maxDepth)
  return v.array(present.length < items.length ? v.nullable(item) : item)
}

/** Infers from the first item, or falls back to a wider schema when another item fails it or loses keys to it. */
function inferItem(present: unknown[], depth: number, maxDepth: number): v.GenericSchema {
  if (!present.length) return v.string()
  const firstKind = kindOf(present[0])
  for (let i = 1; i < present.length; i++) {
    if (kindOf(present[i]) !== firstKind) return v.any()
  }
  if (firstKind === 'number') return depth + 1 > maxDepth ? v.any() : v.number()
  if (firstKind === 'boolean') return depth + 1 > maxDepth ? v.any() : v.boolean()
  const item = infer(present[0], depth + 1, maxDepth)
  if (firstKind === 'string') {
    if (item === PLAIN_STRING || item.type === 'any') return item
    for (let i = 1; i < present.length; i++) {
      if (!v.is(item, present[i])) return v.string()
    }
    return item
  }
  if (firstKind === 'other') return item
  for (let i = 0; i < present.length; i++) {
    if (!keeps(item, present[i])) return v.any()
  }
  return item
}

/** Whether `schema` accepts `value` and outputs it unchanged. `v.object()` passes extra keys but strips them. */
function keeps(schema: v.GenericSchema, value: unknown) {
  const result = v.safeParse(schema, value)
  return result.success && sameJsonValue(result.output, value)
}

function sameJsonValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null)
    return Number.isNaN(a) && Number.isNaN(b)
  if (typeof Reflect.get(a, 'toJSON') === 'function' || typeof Reflect.get(b, 'toJSON') === 'function')
    return JSON.stringify(a) === JSON.stringify(b)
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (!sameJsonValue(a[i], b[i])) return false
    }
    return true
  }
  if (Array.isArray(b)) return false
  let aCount = 0
  for (const [key, aVal] of Object.entries(a)) {
    if (aVal === undefined) continue
    aCount++
    if (!Object.hasOwn(b, key) || !sameJsonValue(aVal, Reflect.get(b, key))) return false
  }
  let bCount = 0
  for (const [, bVal] of Object.entries(b)) {
    if (bVal !== undefined) bCount++
  }
  return aCount === bCount
}

function infer(value: unknown, depth: number, maxDepth: number): v.GenericSchema {
  if (depth > maxDepth) return v.any()
  if (value === null || value === undefined) return v.nullable(v.any())
  switch (typeof value) {
    case 'string': return inferString(value)
    case 'number': return Number.isNaN(value) ? v.any() : v.number()
    case 'boolean': return v.boolean()
    case 'object': {
      if (Array.isArray(value)) return inferArray(value, depth, maxDepth)
      return v.object(Object.fromEntries(Object.entries(value).map(([key, entry]) => {
        const schema = infer(entry, depth + 1, maxDepth)
        return [key, v.pipe(schema, v.title(humanize(key)))]
      })))
    }
    default: return v.any()
  }
}

/**
 * Infers a Valibot schema from a sample JSON value, so you can render or
 * validate data whose shape you only know at runtime. Object keys get a
 * humanized `v.title()` (`user_name` becomes `User Name`) and strings that look
 * like emails, http(s) URLs, ISO dates or ISO timestamps get the matching check.
 * The sample itself always passes the inferred schema.
 *
 * @example
 * ```vue
 * <FAutoForm :schema="jsonToValibotSchema(settings)" :initial-input="settings" />
 * ```
 */
type NonObjectRecord = readonly unknown[] | ((...args: never[]) => unknown)

type InferredSchema<T> = [T] extends [never]
  ? v.GenericSchema
  : [T] extends [object]
      ? [Extract<T, NonObjectRecord>] extends [never]
          ? v.GenericSchema<Record<string, unknown>>
          : v.GenericSchema
      : v.GenericSchema

export function jsonToValibotSchema<T>(value: T, options: JsonToValibotSchemaOptions = {}): InferredSchema<T> {
  // SAFETY: non-array, non-function objects infer to `v.object(...)`, which matches `v.GenericSchema<Record<string, unknown>>`.
  return infer(value, 0, options.maxDepth ?? 10) as InferredSchema<T>
}
