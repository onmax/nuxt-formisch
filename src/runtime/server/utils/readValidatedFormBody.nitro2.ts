import type { H3Event } from 'h3'
import { createError, readBody } from 'h3'
import type { StandardSchemaV1 } from '@standard-schema/spec'
import type { FormValidationErrorData } from '../formIssues'
import { toFormIssues } from '../formIssues'

/**
 * Validate the JSON or URL-encoded body with any Standard Schema: returns the typed output or throws a 400 with `data.issues`.
 *
 * @example
 * ```ts
 * export default defineEventHandler(async (event) => {
 *   const profile = await readValidatedFormBody(event, profileSchema)
 *   return { saved: profile.email }
 * })
 * ```
 */
export async function readValidatedFormBody<TSchema extends StandardSchemaV1>(
  event: H3Event,
  schema: TSchema,
): Promise<StandardSchemaV1.InferOutput<TSchema>> {
  const body = await readBody(event, { strict: true })
  const result = await schema['~standard'].validate(body)
  if (!result.issues) return result.value

  const issues = toFormIssues(result.issues)
  throw createError<FormValidationErrorData>({
    status: 400,
    statusText: 'Validation Error',
    message: issues[0]?.message ?? 'Validation Error',
    data: { issues },
  })
}
