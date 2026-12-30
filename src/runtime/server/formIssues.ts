import type { StandardSchemaV1 } from '@standard-schema/spec'

/** One validation problem, as sent to the client in `error.data.issues`. */
export interface FormIssue {
  message: string
  /** Path of the field, e.g. `['members', 0, 'name']`. Empty for form-level issues. */
  path: (string | number)[]
}

/** The `data` of the 400 error thrown by `readValidatedFormBody()`. */
export interface FormValidationErrorData {
  issues: FormIssue[]
}

function toPathKey(segment: PropertyKey | StandardSchemaV1.PathSegment): string | number {
  const key = typeof segment === 'object' ? segment.key : segment
  return typeof key === 'number' && !Number.isNaN(key) ? key : String(key)
}

export function toFormIssues(issues: ReadonlyArray<StandardSchemaV1.Issue>): FormIssue[] {
  return issues.map(issue => ({
    message: issue.message,
    path: (issue.path ?? []).map(toPathKey),
  }))
}
