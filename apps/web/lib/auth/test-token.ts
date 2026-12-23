// Where a test build's API client finds its session token (P1-029.2). The
// full-stack journey (P1-029) signs a token for the member or the admin and
// puts it here before the page loads; TestTokenApiProvider reads it on every
// call. Only read when authMode() is "test-tokens".

/** localStorage key holding the test's session token. */
export const TEST_TOKEN_STORAGE_KEY = "ee-test-token"

/** The stored token, or null when there is none (or storage can't be read). */
export function readTestToken(storage: Pick<Storage, "getItem"> | null): string | null {
  if (!storage) return null
  try {
    const token = storage.getItem(TEST_TOKEN_STORAGE_KEY)?.trim()
    return token ? token : null
  } catch {
    // Storage blocked (privacy settings): behave as signed out.
    return null
  }
}
