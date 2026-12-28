import { generateKeyPairSync, randomBytes } from "node:crypto"

// Shared by playwright.journey.config.ts and the journey specs (P1-029.4).
// The values the API's journey seed uses (JourneySeeder.cs) are repeated here:
// the specs sign tokens for those user ids, in that club's organization.

export const JOURNEY_WEB_PORT = 3300
export const JOURNEY_API_PORT = 3301

/** The seeded club's slug; the browser calls it on its own subdomain. */
export const JOURNEY_SLUG = "journey"
export const JOURNEY_ORIGIN = `http://${JOURNEY_SLUG}.localhost:${JOURNEY_WEB_PORT}`

/** Made-up Clerk instance the API is told to trust; never contacted. */
export const JOURNEY_ISSUER = "https://journey.clerk.test"
export const JOURNEY_KEY_ID = "journey-run-key"

export const JOURNEY_ORGANIZATION_ID = "org_journey"
export const JOURNEY_ADMIN_USER_ID = "user_journey_admin"
export const JOURNEY_MEMBER_USER_ID = "user_journey_member"
export const JOURNEY_VENUE = "Journey Hall"

/** The private half, as PKCS#8 PEM; only ever in the environment of this run. */
export const SIGNING_KEY_ENV = "EE_JOURNEY_SIGNING_KEY"
/** The public half, as the JWK the API takes in Clerk__TestSigningKey. */
export const PUBLIC_JWK_ENV = "EE_JOURNEY_PUBLIC_JWK"
/** The web app's key for the API's TrustedProxy check. */
export const PROXY_KEY_ENV = "EE_JOURNEY_PROXY_KEY"

/**
 * Makes this run's signing key pair and proxy key, once. The config file is
 * loaded again in every worker; the workers inherit the runner's environment,
 * so they find the values already there and sign with the same key. Nothing is
 * written to disk: a new pair each run means there is no key to leak.
 */
export function ensureRunSecrets(env: NodeJS.ProcessEnv = process.env): void {
  if (!env[SIGNING_KEY_ENV] || !env[PUBLIC_JWK_ENV]) {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
    const { kty, n, e } = publicKey.export({ format: "jwk" })
    env[SIGNING_KEY_ENV] = privateKey.export({ format: "pem", type: "pkcs8" }).toString()
    env[PUBLIC_JWK_ENV] = JSON.stringify({ kty, kid: JOURNEY_KEY_ID, n, e })
  }
  env[PROXY_KEY_ENV] ||= randomBytes(24).toString("hex")
}

/** Reads one of the run's values, failing loudly when the config didn't set it. */
export function runSecret(name: string, env: NodeJS.ProcessEnv = process.env): string {
  const value = env[name]
  if (!value) throw new Error(`${name} is not set: run the journey with playwright.journey.config.ts`)
  return value
}
