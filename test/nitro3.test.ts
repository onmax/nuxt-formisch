import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, fetch, setup } from '@nuxt/test-utils/e2e'

describe('module on nitro 3', async () => {
  await setup({ rootDir: fileURLToPath(new URL('./fixtures/nitro3', import.meta.url)) })

  it('returns the validated body from readValidatedFormBody', async () => {
    const body = await $fetch('/api/profile', { method: 'POST', body: { email: 'ada@example.com', age: 36 } })
    expect(body).toEqual({ email: 'ada@example.com', age: 36 })
  })

  it('reads URL-encoded bodies', async () => {
    const body = await $fetch('/api/profile', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'email=ada%40example.com&age=36',
    })
    expect(body).toEqual({ email: 'ada@example.com', age: 36 })
  })

  it('leaves the body readable after validation', async () => {
    const body = await $fetch('/api/echo', { method: 'POST', body: { email: 'ada@example.com' } })
    expect(body).toEqual({ email: 'ada@example.com' })
  })

  it('answers 400 with every issue when validation fails', async () => {
    const response = await fetch('/api/profile', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'nope', age: 12 }),
    })
    expect(response.status).toBe(400)
    const error = await response.json()
    expect(error).toMatchObject({ status: 400, statusText: 'Validation Error', message: 'Invalid email' })
    expect(error.data.issues).toEqual([
      { message: 'Invalid email', path: ['email'] },
      { message: 'Must be 18 or older', path: ['age'] },
    ])
  })
})
