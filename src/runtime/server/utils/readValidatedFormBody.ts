import type { RequestEvent } from 'nuxt/server'
import { createError, readBody } from 'nuxt/server'
import type { StandardSchemaV1 } from '@standard-schema/spec'
import type { FormValidationErrorData } from '../formIssues'
import { toFormIssues } from '../formIssues'

/**
 * Validate the JSON or URL-encoded body with any Standard Schema: returns the typed output or throws a 400 with `data.issues`.
 *
 * @example
 * ```ts
 * export default defineHandler(async (event) => {
 *   const profile = await readValidatedFormBody(event, profileSchema)
 *   return { saved: profile.email }
 * })
 * ```
 */
export async function readValidatedFormBody<TSchema extends StandardSchemaV1>(
  event: Pick<RequestEvent, 'req'>,
  schema: TSchema,
): Promise<StandardSchemaV1.InferOutput<TSchema>> {
  // Read a clone so the handler can still read the body after validating it, as on Nitro 2.
  const result = await schema['~standard'].validate(await readBody({ req: event.req.clone() }))
  if (!result.issues) return result.value

  const issues = toFormIssues(result.issues)
  throw createError<FormValidationErrorData>({
    status: 400,
    statusText: 'Validation Error',
    message: issues[0]?.message ?? 'Validation Error',
    data: { issues },
  })
}
