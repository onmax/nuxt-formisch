import { describe, expect, it } from 'vitest'
import * as v from 'valibot'
import { getErrors, getInput, useForm, validate } from '@formisch/vue'
import { computed, reactive } from 'vue'
import type { FieldConfig } from '../../src/runtime/utils/introspectSchema'
import { introspectSchema, toFormSchema } from '../../src/runtime/utils/introspectSchema'

describe('introspectSchema', () => {
  it('resolves leaf types, labels and required', () => {
    const [name, age, active, bio] = introspectSchema(v.object({
      name: v.string(),
      age: v.number(),
      isActive: v.boolean(),
      bio: v.optional(v.string()),
    }))
    expect(name).toMatchObject({ key: 'name', type: 'string', label: 'Name', required: true })
    expect(age).toMatchObject({ type: 'number' })
    expect(active).toMatchObject({ type: 'boolean', label: 'Is Active' })
    expect(bio).toMatchObject({ type: 'string', required: false })
  })

  it.each([
    ['nullable', v.nullable(v.string())],
    ['nullish', v.nullish(v.string())],
    ['exactOptional', v.exactOptional(v.string())],
  ])('treats %s as optional', (_, schema) => {
    expect(introspectSchema(v.object({ x: schema }))[0]!.required).toBe(false)
  })

  it('clears to the empty value the wrappers accept', () => {
    const fields = introspectSchema(v.object({
      a: v.nullable(v.number()),
      b: v.nullish(v.number()),
      c: v.optional(v.nullable(v.number())),
      d: v.number(),
      e: v.exactOptional(v.string()),
      f: v.nonOptional(v.optional(v.string())),
      g: v.nonNullable(v.nullable(v.string())),
      h: v.nonNullable(v.nullish(v.string())),
      i: v.pipe(v.optional(v.string()), v.check(x => x === '' || x === 'yes')),
      j: v.pipe(v.optional(v.string()), v.title('J')),
      k: v.pipe(v.optional(v.pipe(v.string(), v.email())), v.check(x => x === undefined || !x.endsWith('@example.org'))),
      l: v.pipe(v.optional(v.string()), v.transform(x => (x as string).trim())),
    }))
    expect(fields.map(field => field.clearsTo)).toEqual(['null', 'undefined', 'undefined', undefined, undefined, undefined, undefined, 'undefined', undefined, 'undefined', 'undefined', undefined])
  })

  it('turns picklists, enums and literal unions into options', () => {
    const [role, status, size] = introspectSchema(v.object({
      role: v.picklist(['admin', 'user']),
      status: v.enum({ Active: 'active', Paused: 'paused' }),
      size: v.union([v.literal('s'), v.literal('m')]),
    }))
    expect(role).toMatchObject({ type: 'enum', options: [{ label: 'admin', value: 'admin' }, { label: 'user', value: 'user' }] })
    expect(status!.options).toEqual([{ label: 'Active', value: 'active' }, { label: 'Paused', value: 'paused' }])
    expect(size!.options!.map(option => option.value)).toEqual(['s', 'm'])
  })

  it('reads constraints from the pipe', () => {
    const [age, name, email, site, born] = introspectSchema(v.object({
      age: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(120)),
      name: v.pipe(v.string(), v.minLength(2), v.maxLength(50)),
      email: v.pipe(v.string(), v.email()),
      site: v.pipe(v.string(), v.url()),
      born: v.pipe(v.string(), v.isoDate()),
    }))
    expect(age!.constraints).toEqual({ integer: true, min: 0, max: 120 })
    expect(name!.constraints).toEqual({ minLength: 2, maxLength: 50 })
    expect(email!.constraints.format).toBe('email')
    expect(site!.constraints.format).toBe('url')
    expect(born!.constraints.format).toBe('date')
  })

  it('reads constraints from a piped schema reused in another pipe', () => {
    const Email = v.pipe(v.string(), v.email(), v.maxLength(80))
    const [email] = introspectSchema(v.object({ email: v.pipe(Email, v.title('Mail')) }))
    expect(email!.constraints).toEqual({ format: 'email', maxLength: 80 })
  })

  it('reads title, description and metadata, outer schema first', () => {
    const [age, bio] = introspectSchema(v.object({
      age: v.pipe(v.number(), v.title('Age'), v.description('In years'), v.metadata({ unit: 'y', section: 'Personal', placeholder: '18' })),
      bio: v.pipe(v.optional(v.pipe(v.string(), v.title('Inner'), v.metadata({ type: 'textarea' }))), v.title('Biography')),
    }))
    expect(age).toMatchObject({ label: 'Age', description: 'In years', unit: 'y', section: 'Personal', placeholder: '18' })
    expect(bio).toMatchObject({ label: 'Biography', type: 'textarea', required: false })
  })

  it('resolves nested objects and arrays with dotted keys', () => {
    const [address, members, tags] = introspectSchema(v.object({
      address: v.object({ city: v.string() }),
      members: v.array(v.object({ name: v.string(), filters: v.array(v.string()) })),
      tags: v.array(v.pipe(v.string(), v.title('Tag'))),
    }))
    expect(address).toMatchObject({ type: 'object', fields: [{ key: 'address.city', name: 'city' }] })
    expect(members!.item).toMatchObject({ type: 'object', label: '', fields: [{ key: 'members.name' }, { key: 'members.filters', type: 'array' }] })
    expect(members!.item!.fields![1]!.item).toMatchObject({ type: 'string', label: '' })
    expect(tags!.item).toMatchObject({ type: 'string', label: '' })
  })

  it('renders records, unknown and json metadata as JSON', () => {
    const fields = introspectSchema(v.object({
      map: v.pipe(v.record(v.string(), v.string()), v.title('Map')),
      any: v.unknown(),
      raw: v.pipe(v.string(), v.metadata({ type: 'json' })),
    }))
    expect(fields.map(field => field.type)).toEqual(['json', 'json', 'json'])
    expect(fields[0]!.label).toBe('Map')
  })

  it('applies field config by dotted key over schema metadata', () => {
    const fields = introspectSchema(v.object({
      a: v.pipe(v.string(), v.title('A'), v.metadata({ order: 2 })),
      b: v.string(),
      c: v.object({ d: v.string() }),
      e: v.string(),
    }), {
      'a': { description: 'desc' },
      'b': { order: 1, label: 'Bee' },
      'c.d': { label: 'Dee' },
      'e': { hidden: true },
    })
    expect(fields.map(field => field.key)).toEqual(['c', 'b', 'a'])
    expect(fields[2]).toMatchObject({ label: 'A', description: 'desc' })
    expect(fields[1]!.label).toBe('Bee')
    expect(fields[0]!.fields![0]!.label).toBe('Dee')
  })

  it('updates when a reactive field override is added, deleted, or re-added', () => {
    const schema = v.object({ email: v.string() })
    const config = reactive<Record<string, FieldConfig>>({})
    const fields = computed(() => introspectSchema(schema, config))

    expect(fields.value[0]?.label).toBe('Email')
    config.email = { label: 'Work email' }
    expect(fields.value[0]?.label).toBe('Work email')
    delete config.email
    expect(fields.value[0]?.label).toBe('Email')
    config.email = { label: 'Personal email' }
    expect(fields.value[0]?.label).toBe('Personal email')
  })

  it('ignores inherited field overrides', () => {
    const schema = v.object({ email: v.string() })
    const config: Record<string, FieldConfig> = {}
    Object.setPrototypeOf(config, { email: { label: 'Inherited email' } })

    expect(introspectSchema(schema, config)[0]?.label).toBe('Email')
  })

  it('throws for non-object schemas', () => {
    expect(() => introspectSchema(v.string())).toThrow('expects a Valibot object schema, got "string"')
  })

  it('accepts looseObject and strictObject schemas', () => {
    expect(introspectSchema(v.looseObject({ name: v.string() }))[0]).toMatchObject({ key: 'name', type: 'string' })
    expect(introspectSchema(v.strictObject({ count: v.number() }))[0]).toMatchObject({ key: 'count', type: 'number' })
  })

  it('filters numeric enum reverse mappings and keeps numeric option values', () => {
    const Priority = { Low: 1, High: 2, 1: 'Low', 2: 'High' } as const
    const [priority] = introspectSchema(v.object({ priority: v.enum(Priority) }))
    expect(priority).toMatchObject({
      type: 'enum',
      options: [
        { label: 'Low', value: 1 },
        { label: 'High', value: 2 },
      ],
    })
  })

  it('limits textarea and password overrides to strings while allowing json on any type and ignoring invalid metadata', () => {
    const [count, secret, rawNumber, messy] = introspectSchema(v.object({
      count: v.pipe(v.number(), v.metadata({ type: 'textarea' })),
      secret: v.pipe(v.string(), v.metadata({ type: 'password' })),
      rawNumber: v.pipe(v.number(), v.metadata({ type: 'json' })),
      messy: v.pipe(v.string(), v.metadata({ order: 'not-a-number', hidden: 'yes', type: 'bogus', colSpan: '2' })),
    }))
    expect(count!.type).toBe('number')
    expect(secret!.type).toBe('password')
    expect(rawNumber!.type).toBe('json')
    expect(messy).toMatchObject({ key: 'messy', type: 'string' })
    expect(messy!.order).toBeUndefined()
    expect(messy!.hidden).toBeUndefined()
    expect(messy!.colSpan).toBeUndefined()
  })
})

describe('toFormSchema', () => {
  const schema = v.object({
    name: v.string(),
    mappings: v.optional(v.record(v.string(), v.number())),
    rows: v.array(v.object({ meta: v.record(v.string(), v.string()) })),
  })

  it('preserves optional and nested record input in the form store', () => {
    const initialInput = { name: 'Ada', mappings: { x: 1 }, rows: [{ meta: { k: 'v' } }] }
    const form = useForm({ schema: toFormSchema(schema), initialInput })
    expect(getInput(form)).toEqual(initialInput)
  })

  it('still validates records with the original schema', () => {
    const formSchema = toFormSchema(schema)
    expect(v.safeParse(formSchema, { name: 'a', mappings: { x: 1 }, rows: [{ meta: { k: 'v' } }] }).success).toBe(true)
    const result = v.safeParse(formSchema, { name: 'a', mappings: { x: 'no' }, rows: [] })
    expect(result.success).toBe(false)
    expect(v.getDotPath(result.issues![0]!)).toBe('mappings')
  })

  it('keeps wrappers around a piped object, such as v.fallback()', () => {
    const fallback = { tags: {} }
    const schema = v.fallback(v.pipe(v.object({ tags: v.record(v.string(), v.string()) }), v.check(() => false)), fallback)
    expect(v.parse(toFormSchema(schema), { tags: { x: 'a' } })).toEqual(fallback)
  })

  const tags = v.object({ tags: v.record(v.string(), v.pipe(v.string(), v.minLength(2, 'Too short'))) })
  it.each([
    ['an object', tags, { tags: { x: 'a' } }, ['tags']],
    ['a piped object', v.pipe(tags, v.check(() => true)), { tags: { x: 'a' } }, ['tags']],
    ['an optional array item', v.object({ rows: v.optional(v.array(tags)) }), { rows: [{ tags: { x: 'a' } }] }, ['rows', 0, 'tags']],
  ])('shows record issues on the field that edits the record in %s', async (_, schema, initialInput, path) => {
    const form = useForm({ schema: toFormSchema(schema), initialInput })
    await validate(form)
    expect(getErrors(form, { path } as never)).toEqual(['Too short'])
  })

  it('validates async schemas and routes nested record issues to the record field', async () => {
    const asyncSchema = v.pipeAsync(
      v.objectAsync({
        name: v.string(),
        tags: v.recordAsync(v.string(), v.pipeAsync(v.string(), v.checkAsync(async value => value.length >= 2, 'Async too short'))),
      }),
      v.checkAsync(async input => input.name.length > 0),
    )
    const form = useForm({ schema: toFormSchema(asyncSchema), initialInput: { name: 'Ada', tags: { x: 'a' } } })
    await validate(form)
    expect(getErrors(form, { path: ['tags'] } as never)).toEqual(['Async too short'])
  })
})
