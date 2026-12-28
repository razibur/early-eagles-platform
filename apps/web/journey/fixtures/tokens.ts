import { createPrivateKey, sign } from "node:crypto"

import type { Page } from "@playwright/test"

import { TEST_TOKEN_STORAGE_KEY } from "../../lib/auth/test-token"
import {
  JOURNEY_ADMIN_USER_ID,
  JOURNEY_ISSUER,
  JOURNEY_KEY_ID,
  JOURNEY_MEMBER_USER_ID,
  JOURNEY_ORGANIZATION_ID,
  JOURNEY_ORIGIN,
  SIGNING_KEY_ENV,
  runSecret,
} from "./journey-settings"

// Session tokens shaped like Clerk's v2 tokens (P1-029.4), signed with this
// run's key, which the API trusts in the Testing environment (P1-029.1). The
// `o` claim names the seeded club's organization, so the API gives the admin
// and the member their roles exactly as it would for a real Clerk session.

export type JourneyUser = "admin" | "member"

const USERS: Record<JourneyUser, { userId: string; role: string }> = {
  admin: { userId: JOURNEY_ADMIN_USER_ID, role: "admin" },
  member: { userId: JOURNEY_MEMBER_USER_ID, role: "member" },
}

const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url")

/** A signed RS256 token for `user`, valid for 15 minutes. */
export function journeyToken(user: JourneyUser, now: Date = new Date()): string {
  const { userId, role } = USERS[user]
  const issuedAt = Math.floor(now.getTime() / 1000) - 10
  const header = { alg: "RS256", typ: "JWT", kid: JOURNEY_KEY_ID }
  const payload = {
    iss: JOURNEY_ISSUER,
    sub: userId,
    sid: `sess_${userId}`,
    azp: JOURNEY_ORIGIN,
    v: 2,
    o: { id: JOURNEY_ORGANIZATION_ID, rol: role },
    iat: issuedAt,
    nbf: issuedAt,
    exp: issuedAt + 15 * 60,
  }
  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`
  const signature = sign("sha256", Buffer.from(signingInput), createPrivateKey(runSecret(SIGNING_KEY_ENV)))
  return `${signingInput}.${base64url(signature)}`
}

/**
 * Signs the page in as `user`: the token goes where the test
 * build's API client reads it (P1-029.2) before any page script runs. Call it
 * again to switch users; the next navigation picks the new token up.
 */
export async function signInAs(page: Page, user: JourneyUser): Promise<void> {
  const token = journeyToken(user)
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [TEST_TOKEN_STORAGE_KEY, token])
}
