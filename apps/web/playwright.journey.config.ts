import { defineConfig } from "@playwright/test"

import {
  JOURNEY_API_PORT,
  JOURNEY_ISSUER,
  JOURNEY_ORIGIN,
  JOURNEY_WEB_PORT,
  PROXY_KEY_ENV,
  PUBLIC_JWK_ENV,
  ensureRunSecrets,
  runSecret,
} from "./journey/fixtures/journey-settings"

// The full-stack journey (P1-029): the web app, the real API and Postgres,
// with nothing stubbed. Separate from playwright.config.ts, whose specs run
// against the echo API.
//
//   npm --workspace web run test:journey
//
// Needs Docker (for the compose Postgres) and the .NET SDK. Set
// EE_JOURNEY_POSTGRES to a connection string to use another Postgres; its
// database name must contain "journey", because every run drops it.
//
// Sign-in: no Clerk. Each run makes an RSA key pair (journey-settings.ts);
// the API trusts the public half in its Testing environment (P1-029.1) and
// the specs sign tokens with the private half (journey/fixtures/tokens.ts).
// Uses the same .next folder as the e2e config, so don't run both at once.
ensureRunSecrets()

const apiOrigin = `http://127.0.0.1:${JOURNEY_API_PORT}`

export default defineConfig({
  testDir: "./journey",
  // One club, one database: the journey's steps change shared rows, so they
  // run one at a time, in order.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never", outputFolder: "playwright-report-journey" }]] : [["list"]],
  outputDir: "test-results-journey",
  use: {
    // The club's own address: the web app reads the club from the subdomain
    // and forwards it to the API. Chrome sends *.localhost to this machine.
    baseURL: JOURNEY_ORIGIN,
    trace: "retain-on-failure",
  },
  projects: [{ name: "journey", use: { channel: "chrome", viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true } }],
  webServer: [
    {
      command: "node journey/start-api.mjs",
      // /ready checks Postgres too, so the specs start only once data is there.
      url: `${apiOrigin}/ready`,
      // Always a fresh database: never reuse an API someone left running.
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        ASPNETCORE_ENVIRONMENT: "Testing",
        ASPNETCORE_URLS: apiOrigin,
        Clerk__Issuer: JOURNEY_ISSUER,
        Clerk__AuthorizedParties__0: JOURNEY_ORIGIN,
        Clerk__TestSigningKey: runSecret(PUBLIC_JWK_ENV),
        TrustedProxy__Key: runSecret(PROXY_KEY_ENV),
      },
    },
    {
      command: `npm run build && npx next start --port ${JOURNEY_WEB_PORT}`,
      url: `http://localhost:${JOURNEY_WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        // No Clerk: the API client sends the token a spec stores (P1-029.2).
        EE_AUTH_DISABLED: "1",
        EE_TEST_TOKENS: "1",
        EE_API_ORIGIN: apiOrigin,
        EE_API_PROXY_KEY: runSecret(PROXY_KEY_ENV),
      },
    },
  ],
})
