// Shared field-level validation contract for server actions and client forms.
// Keeping the shape structural avoids coupling the UI package to Zod while
// still accepting Zod issues directly (`error.issues`).

export type FieldErrors = Record<string, string>;

export type ValidationIssue = {
  path?: readonly (string | number)[];
  message: string;
};

export type ValidationResult<T> =
  | { success: true; data: T }
  | { success: false; error: { issues: readonly ValidationIssue[] } };

/** Convert a Zod-style issue path into the field name used by FormData. */
export function fieldKeyFromPath(path?: readonly (string | number)[]): string {
  if (!path?.length) return "form";
  return path.map((part) => String(part)).join(".");
}

/** Map Zod issues (or any compatible issue array) to one message per field. */
export function fieldErrorsFromIssues(issues: readonly ValidationIssue[]): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of issues) {
    const key = fieldKeyFromPath(issue.path);
    if (!errors[key]) errors[key] = issue.message;
  }
  return errors;
}

/** Accept a thrown ZodError without importing Zod into the UI package. */
export function fieldErrorsFromZod(error: unknown): FieldErrors {
  if (!error || typeof error !== "object") return {};
  const issues = (error as { issues?: unknown }).issues;
  if (!Array.isArray(issues)) return {};
  return fieldErrorsFromIssues(issues as readonly ValidationIssue[]);
}

/** Convenience helper for `safeParse` results from Zod. */
export function validationResultFieldErrors<T>(result: ValidationResult<T>): FieldErrors {
  return result.success ? {} : fieldErrorsFromIssues(result.error.issues);
}

/** Return the first available error from a list of possible field names. */
export function firstFieldError(errors: FieldErrors | undefined, ...names: string[]): string | undefined {
  if (!errors) return undefined;
  for (const name of names) {
    if (errors[name]) return errors[name];
  }
  return undefined;
}

export function hasFieldErrors(errors: FieldErrors | undefined): boolean {
  return Boolean(errors && Object.keys(errors).length);
}
