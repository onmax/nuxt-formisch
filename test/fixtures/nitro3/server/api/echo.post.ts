import * as v from 'valibot'

export default defineEventHandler(async (event) => {
  await readValidatedFormBody(event, v.object({ email: v.string() }))
  return await readBody(event)
})
