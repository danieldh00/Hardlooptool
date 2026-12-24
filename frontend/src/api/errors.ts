/**
 * Error types thrown by the API client. Views catch `ApiError` and show `userMessage`;
 * the technical `message` is meant for logs and tests.
 */

/** Shape of Laravel's validation error body (HTTP 422). */
function validationBodyOf(body: unknown): { errors: FieldErrors } | null {
  if (!isRecord(body) || typeof body.message !== 'string' || !isRecord(body.errors)) return null
  const errors: FieldErrors = {}
  for (const [field, messages] of Object.entries(body.errors)) {
    if (!Array.isArray(messages) || !messages.every((m) => typeof m === 'string')) return null
    errors[field] = messages
  }
  return { errors }
}

export type FieldErrors = Record<string, string[]>

/** A single problem found while validating a response body. */
export interface ValidationIssue {
  readonly message: string
  readonly path?: readonly PropertyKey[]
}

/**
 * What the API client needs from a response validator. Zod (mini) schemas satisfy this, and so do the small
 * hand-written guards used on the startup path, which keeps the validation library out of the main bundle.
 */
export interface Validator<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false; error: { issues: readonly ValidationIssue[] } }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** `status` is the HTTP status, or 0 only for a network failure (no response at all). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly userMessage: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** The server rejected the input (HTTP 422); `fieldErrors` maps field names to messages. */
export class ApiValidationError extends ApiError {
  constructor(
    readonly fieldErrors: FieldErrors,
    userMessage: string,
  ) {
    super('Validation failed (HTTP 422)', 422, userMessage)
    this.name = 'ApiValidationError'
  }
}

/** The response did not match the expected schema: a contract break between API and SPA. */
export class ApiContractError extends ApiError {
  constructor(
    readonly path: string,
    status: number,
    readonly issues: readonly ValidationIssue[],
  ) {
    super(`Response of ${path} has an unexpected shape`, status, 'De server gaf een onverwacht antwoord.')
    this.name = 'ApiContractError'
  }
}

const userMessages: Record<number, string> = {
  401: 'Je bent niet (meer) ingelogd.',
  403: 'Je hebt geen toegang tot deze actie.',
  404: 'Niet gevonden.',
  409: 'Dat kan nu niet: de gegevens zijn intussen veranderd. Vernieuw de pagina.',
  419: 'Je sessie is verlopen. Vernieuw de pagina.',
  429: 'Te veel verzoeken. Probeer het zo opnieuw.',
}

function dutchMessageOf(body: unknown): string | undefined {
  const message = isRecord(body) ? body.message : undefined
  return typeof message === 'string' && message.length >= 1 && message.length <= 500 ? message : undefined
}

/** Builds the right error for a non-2xx response. `body` is the parsed JSON, or undefined. */
export function errorFromResponse(path: string, status: number, body: unknown): ApiError {
  if (status === 422) {
    const parsed = validationBodyOf(body)
    if (parsed !== null) {
      // Laravel's summary message may be English until backend translations exist; field messages go via fieldErrors.
      return new ApiValidationError(parsed.errors, 'Controleer de invoer.')
    }
  }
  // The app's own errors carry a code (`error`) next to a Dutch, user-readable message. Framework errors have no code and may be English.
  const serverMessage = isRecord(body) && typeof body.error === 'string' ? dutchMessageOf(body) : undefined
  const fallback = status >= 500 ? `Er ging iets mis op de server (fout ${String(status)}). Probeer het later opnieuw.` : 'Er ging iets mis. Probeer het later opnieuw.'
  const userMessage = serverMessage ?? userMessages[status] ?? fallback
  return new ApiError(`Request to ${path} failed with HTTP ${String(status)}`, status, userMessage)
}

/** Message for a toast: the Dutch text of an API error, otherwise the fallback. */
export function messageOf(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.userMessage : fallback
}
