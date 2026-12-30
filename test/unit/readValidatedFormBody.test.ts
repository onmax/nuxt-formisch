import { describe, expect, it } from 'vitest'
import * as v from 'valibot'
import type { StandardSchemaV1 } from '@standard-schema/spec'
import { createApp, defineEventHandler, toWebHandler } from 'h3'
import { readValidatedFormBody } from '../../src/runtime/server/utils/readValidatedFormBody.nitro2'

const schema = v.object({
  email: v.pipe(v.string(), v.email('Invalid email')),
  age: v.pipe(v.string(), v.toNumber(), v.minValue(18, 'Too young')),
})

function makeHandler<TSchema extends StandardSchemaV1>(targetSchema: TSchema) {
  return toWebHandler(createApp().use(defineEventHandler(event => readValidatedFormBody(event, targetSchema))))
}

const handler = makeHandler(schema)

function post(body: string, type: string, target = handler) {
  return target(new Request('http://localhost/', { method: 'POST', headers: { 'content-type': type }, body }))
}

describe('readValidatedFormBody on nitro 2', () => {
  it('returns the schema output for a JSON body', async () => {
    const response = await post(JSON.stringify({ email: 'ada@example.com', age: '36' }), 'application/json')
    expect(await response.json()).toEqual({ email: 'ada@example.com', age: 36 })
  })

  it('reads URL-encoded bodies from native form posts', async () => {
    const response = await post('email=ada%40example.com&age=40', 'application/x-www-form-urlencoded')
    expect(await response.json()).toEqual({ email: 'ada@example.com', age: 40 })
  })

  it('throws a 400 with plain issues', async () => {
    const response = await post(JSON.stringify({ email: 'nope', age: '3' }), 'application/json')
    expect(response.status).toBe(400)
    const error = await response.json()
    expect(error.statusMessage).toBe('Validation Error')
    expect(error.data.issues).toEqual([
      { message: 'Invalid email', path: ['email'] },
      { message: 'Too young', path: ['age'] },
    ])
  })

  it('preserves numeric array indexes and empty form-level paths in issues', async () => {
    const nestedSchema = v.pipe(
      v.object({
        members: v.array(v.object({ name: v.pipe(v.string(), v.minLength(2, 'Name too short')) })),
      }),
      v.check(input => input.members.length >= 2, 'Need at least two members'),
    )
    const nestedHandler = makeHandler(nestedSchema)

    const nestedRes = await post(JSON.stringify({ members: [{ name: 'A' }, { name: 'Ada' }] }), 'application/json', nestedHandler)
    expect(nestedRes.status).toBe(400)
    const nestedErr = await nestedRes.json()
    expect(nestedErr.data.issues).toEqual([
      { message: 'Name too short', path: ['members', 0, 'name'] },
    ])

    const rootRes = await post(JSON.stringify({ members: [{ name: 'Ada' }] }), 'application/json', nestedHandler)
    expect(rootRes.status).toBe(400)
    const rootErr = await rootRes.json()
    expect(rootErr.data.issues).toEqual([
      { message: 'Need at least two members', path: [] },
    ])
  })

  it('reads each nested issue key once and preserves every index', async () => {
    let reads = 0
    const index = (value: number) => ({
      get key() {
        reads++
        return value
      },
    })
    const nestedHandler = makeHandler({
      '~standard': {
        version: 1,
        vendor: 'custom',
        validate: () => ({
          issues: [
            { message: 'Required', path: ['groups', index(1), 'members', index(0), 'name'] },
            { message: 'Invalid', path: ['groups', index(1), 'members', index(2), 'email'] },
          ],
        }),
      },
    })

    const response = await post('{}', 'application/json', nestedHandler)
    expect((await response.json()).data.issues).toEqual([
      { message: 'Required', path: ['groups', 1, 'members', 0, 'name'] },
      { message: 'Invalid', path: ['groups', 1, 'members', 2, 'email'] },
    ])
    expect(reads).toBe(4)
  })

  it('supports async Standard Schema v1 with raw keys, path segments, and empty issues fallback', async () => {
    const asyncStandard: StandardSchemaV1<unknown, { ok: boolean }> = {
      '~standard': {
        version: 1,
        vendor: 'custom',
        async validate(input) {
          if (typeof input === 'object' && input !== null && 'empty' in input) {
            return { issues: [] }
          }
          return {
            issues: [
              { message: 'Mixed path', path: ['rows', { key: 1 }, 'label'] },
              { message: 'Form level' },
            ],
          }
        },
      },
    }
    let thrown: unknown
    const standardHandler = toWebHandler(createApp().use(defineEventHandler(async (event) => {
      try {
        return await readValidatedFormBody(event, asyncStandard)
      }
      catch (error) {
        thrown = error
        throw error
      }
    })))

    const mixedRes = await post(JSON.stringify({ ok: false }), 'application/json', standardHandler)
    expect(mixedRes.status).toBe(400)
    expect(thrown).toMatchObject({ statusCode: 400, statusMessage: 'Validation Error', message: 'Mixed path' })
    const mixedErr = await mixedRes.json()
    expect(mixedErr.data.issues).toEqual([
      { message: 'Mixed path', path: ['rows', 1, 'label'] },
      { message: 'Form level', path: [] },
    ])

    const emptyRes = await post(JSON.stringify({ empty: true }), 'application/json', standardHandler)
    expect(emptyRes.status).toBe(400)
    expect(thrown).toMatchObject({ statusCode: 400, statusMessage: 'Validation Error', message: 'Validation Error' })
    const emptyErr = await emptyRes.json()
    expect(emptyErr.data.issues).toEqual([])
  })

  it('rejects malformed JSON bodies with 400', async () => {
    const response = await post('{invalid-json', 'application/json')
    expect(response.status).toBe(400)
  })
})
