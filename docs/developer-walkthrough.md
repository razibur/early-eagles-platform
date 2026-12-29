# Developer Walkthrough — Building the Early Eagles Platform from Zero

> **Purpose.** This is a reproducible, step-by-step guide to building the Early Eagles
> platform by hand, in the same order and with the same choices the real repo was built.
> Follow it top to bottom and you will arrive at the current state of the codebase
> (Phase 0, multi-tenancy core complete). Every version and path here is taken from the
> actual repo — when in doubt, the committed files are the source of truth.
>
> **Scope of this document.** It covers everything built through **P0-034.4** (the
> tenant-isolation gate, read and write sides). Later phases (Clerk auth, Stripe, SignalR,
> Azure/Bicep, CI/CD) are **not built yet**; where they belong is flagged in
> [§13 Not-yet-built](#13-not-yet-built-and-where-it-goes) so you know what comes next.
>
> **How to read it.** Prose explains *why*; fenced blocks are commands or file contents
> you can copy. `▶ Reference:` links point at the real file so you can diff your result.
> `⚠ Gotcha:` blocks are traps we actually hit — read them before you hit them too.

---

## Table of contents

1. [What you are building](#1-what-you-are-building)
2. [Prerequisites & toolchain](#2-prerequisites--toolchain)
3. [The monorepo root](#3-the-monorepo-root)
4. [Frontend — Next.js 16 web app](#4-frontend--nextjs-16-web-app)
5. [Backend — Clean Architecture solution](#5-backend--clean-architecture-solution)
6. [Backend — shared build rules & quality gates](#6-backend--shared-build-rules--quality-gates)
7. [Backend — cross-cutting API infrastructure](#7-backend--cross-cutting-api-infrastructure)
8. [Multi-tenancy core](#8-multi-tenancy-core)
9. [Persistence — EF Core, the query filter & migrations](#9-persistence--ef-core-the-query-filter--migrations)
10. [Testing infrastructure](#10-testing-infrastructure)
11. [Running & verifying locally](#11-running--verifying-locally)
12. [Infrastructure — Bicep modules](#12-infrastructure--bicep-modules)
13. [Not-yet-built (and where it goes)](#13-not-yet-built-and-where-it-goes)
14. [Appendix A — version pin table](#appendix-a--version-pin-table)
15. [Appendix B — the gotcha catalogue](#appendix-b--the-gotcha-catalogue)

---

## 1. What you are building

An **enterprise, multi-tenant B2B SaaS** for badminton clubs. The load-bearing facts that
shape every decision below:

- **Multi-tenant from day one** — pool model: one Postgres, `tenant_id` on every domain
  table, EF Core global query filters, subdomain-based tenant resolution, and an automated
  isolation test gate that must stay green before any feature ships.
- **Quality over speed** — it is meant to be sold to other clubs. Warnings are errors,
  analyzers run in the build, architecture rules are enforced by tests.
- **English only for now** — i18n is deliberately deferred ([ADR-0003](./adr/0003-defer-i18n.md)).

Read [`project-scope.md`](../project-scope.md) and [ADR-0002](./adr/0002-enterprise-saas-reframe.md)
(the operative architecture decision) before building — this walkthrough assumes that context.

**Final layout you are working toward:**

```text
early-eagles/                     # monorepo root (npm workspaces)
├── package.json                  # workspaces + dev/build/lint scripts
├── apps/
│   ├── web/                      # Next.js 16 + React 19 + Tailwind v4 + shadcn/ui
│   └── api/                      # ASP.NET Core 10, Clean Architecture
│       ├── EarlyEagles.slnx      # solution (new XML .slnx format)
│       ├── Directory.Build.props # shared TFM, warnings-as-errors, StyleCop
│       ├── .config/dotnet-tools.json   # local dotnet-ef tool
│       ├── src/
│       │   ├── EarlyEagles.Domain/         # entities, value objects, no deps
│       │   ├── EarlyEagles.Application/     # Mediator, FluentValidation, Mapperly
│       │   ├── EarlyEagles.Infrastructure/  # EF Core, tenancy impls
│       │   └── EarlyEagles.Api/             # ASP.NET Core host
│       └── tests/
│           ├── EarlyEagles.Tests.Unit/         # xUnit + NetArchTest
│           ├── EarlyEagles.Tests.Integration/  # WebApplicationFactory + Testcontainers
│           └── EarlyEagles.Tests.Acceptance/   # (scaffold, no tests yet)
├── docs/                         # ADRs, this walkthrough, alternatives, chat-log
└── infra/                        # Bicep (modules only; nothing deployed yet)
    ├── types.bicep               # shared exported types (required tags)
    └── modules/                  # one file per resource kind
```

---

## 2. Prerequisites & toolchain

| Tool | Version | Why | Notes |
|---|---|---|---|
| **.NET SDK** | **10.0.x** (LTS) | backend targets net10.0 ([ADR-0006](./adr/0006-target-dotnet-10-lts.md)) | See ⚠ below |
| **Node.js** | **≥ 22** | Next.js 16 / React 19 | `engines` in root `package.json` |
| **npm** | **11** | workspace manager | ⚠ pnpm was preferred; see below |
| **Docker** | any recent | Testcontainers (integration tests) + local Postgres | daemon must be running |
| **Git** | any | version control | |
| **Azure CLI + Bicep CLI** | az 2.x · Bicep 0.47.x | builds `infra/` | `az bicep install` (see §12) |
| **PowerShell 7** or Git Bash | — | the repo is developed on Windows | commands below work in both unless noted |

Verify:

```pwsh
dotnet --version      # -> 10.0.x
node --version        # -> v22+
npm --version         # -> 11.x
docker version        # server section must respond
az bicep version      # -> Bicep CLI version 0.47.x
```

⚠ **Gotcha — the .NET 10 SDK must actually be installed and on PATH.** On the dev machine
`C:\Program Files\dotnet` initially had only .NET 9 SDKs plus a broken empty `10.0.203`
folder, so `dotnet build` failed with `NETSDK1045: The current .NET SDK does not support
targeting .NET 10.0`. Fix: install the .NET 10 SDK (`winget install Microsoft.DotNet.SDK.10`,
or the [dotnet-install script](https://dot.net/v1/dotnet-install.ps1) with `-Channel 10.0`).
If you install per-user (into `%LOCALAPPDATA%\Microsoft\dotnet`) it will **not** override a
system `C:\Program Files\dotnet` on PATH — prefer an elevated install into `Program Files`
so your IDE picks it up too.

⚠ **Gotcha — pnpm vs npm.** pnpm was the preferred package manager, but `corepack enable`
requires admin rights on Windows (Node lives in `Program Files`). We fell back to **npm 11
workspaces**. To switch later: run `corepack enable pnpm` from an elevated terminal, add
`"packageManager": "pnpm@<version>"` to the root `package.json`, and convert the workspace
scripts.

---

## 3. The monorepo root

The root is an **npm workspaces** monorepo. Only `apps/*` are workspaces; the .NET solution
lives inside `apps/api` and is managed by `dotnet`, not npm.

```bash
mkdir early-eagles && cd early-eagles
git init
```

Create the root `package.json`:

```json
{
  "name": "early-eagles",
  "version": "0.0.0",
  "private": true,
  "workspaces": ["apps/*"],
  "scripts": {
    "dev": "npm --workspace web run dev",
    "build": "npm --workspace web run build",
    "lint": "npm --workspace web run lint"
  },
  "engines": { "node": ">=22.0.0" }
}
```

▶ Reference: [`package.json`](../package.json)

Add a `.gitignore` covering Node (`node_modules`, `.next`) and .NET (`bin`, `obj`).

**Root commands** (run from the repo root):

```bash
npm install          # install all workspace deps
npm run dev          # start Next dev server (apps/web on :3000)
npm run build        # production build for apps/web
npm run lint         # eslint via next lint
```

---

## 4. Frontend — Next.js 16 web app

> ⚠ **This is not the Next.js in your training data.** Next 16 has breaking changes to
> routing, caching, server components, and middleware. Before writing Next-specific code,
> read the guide in `apps/web/node_modules/next/dist/docs/` or Context7 (`/vercel/next.js`).
> This rule is enforced in [`apps/web/AGENTS.md`](../apps/web/AGENTS.md).

Scaffold under `apps/web`. The result uses **Next 16.2, React 19.2, Tailwind v4, TypeScript,
shadcn/ui (Base UI variant), and Recharts**. The dependency set to reproduce:

```jsonc
// apps/web/package.json — dependencies (exact versions in the real file)
"next": "16.4.1", "react": "19.2.4", "react-dom": "19.2.4",
"@base-ui/react": "^1.5.0",          // shadcn Base UI variant primitive layer
"shadcn": "^4.8.0",                  // component CLI/registry
"recharts": "^3.8.0",               // charts
"class-variance-authority", "clsx", "tailwind-merge", "tw-animate-css",
"lucide-react", "motion"
// devDependencies: tailwindcss ^4, @tailwindcss/postcss ^4, eslint ^9,
//                  eslint-config-next 16.4.1, typescript ^5, @types/*
```

▶ Reference: [`apps/web/package.json`](../apps/web/package.json)

**Key conventions already established:**

- **Charts** = shadcn/ui Charts (Recharts under the hood). Primitives live in
  `apps/web/components/ui/chart.tsx`; feature charts in `apps/web/components/charts/`.
  Chart colors are the CSS variables `--chart-1`…`--chart-5` in `apps/web/app/globals.css`.
- New chart components **must be Client Components** (Recharts requires it) and are composed
  into Server Component pages.
- A sample dashboard (bar / line / area over fake club data) is on `/`.

Run it: `npm run dev` from the root → http://localhost:3000.

### 4.1 The service worker — no PWA plugin (P0-067.1)

The PWA layer has **no plugin** ([ADR-0011](./adr/0011-hand-written-service-worker-instead-of-next-pwa.md)).
`next-pwa` hasn't been released since 2022 and only hooks into webpack, while Next 16 builds
with Turbopack. The Next.js 16 PWA guide (`node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md`)
does it by hand, and so do we. Three pieces:

1. **`apps/web/public/sw.js`** — served as-is from `/sw.js`. It calls `skipWaiting()` on
   install and `clients.claim()` on activate, and nothing else: **no `fetch` handler, no
   caches**, so every request goes to the network and a deploy can't be hidden behind a stale
   cache. It also shows pushes as notifications (P0-068.2.1, below).
2. **`apps/web/components/pwa/service-worker-registration.tsx`** — a Client Component that
   registers `/sw.js` in a `useEffect` with `scope: "/"` and `updateViaCache: "none"`, and
   renders nothing. It sits at the end of `<body>` in `app/layout.tsx`.
3. **`apps/web/next.config.ts`** — an `async headers()` rule for `/sw.js`:
   `Cache-Control: no-cache, no-store, must-revalidate`, an explicit JavaScript
   `Content-Type`, and `Content-Security-Policy: default-src 'self'; script-src 'self'`.

▶ Reference: [`public/sw.js`](../apps/web/public/sw.js),
[`service-worker-registration.tsx`](../apps/web/components/pwa/service-worker-registration.tsx),
[`next.config.ts`](../apps/web/next.config.ts)

Check it: `npm run dev`, open http://localhost:3000, then DevTools → **Application → Service
workers** shows `/sw.js` *activated and running* for scope `/`. In the console,
`navigator.serviceWorker.controller` is non-null on the **first** visit (that's
`clients.claim()`). `curl -I http://localhost:3000/sw.js` shows the three headers.

**Pushes (P0-068.2.1).** The same `sw.js` has a `push` handler and a `notificationclick` handler. The sender (P1-026) posts JSON `{ title, body, url, tag }`, and every field is optional. Browsers only allow push for messages the user sees, so every push shows *something*: “Early Eagles” when there is no title, and non-JSON text as the body. The title is cut to 120 characters and the body to 400. A `tag` replaces an older notification about the same thing. `url` is accepted only as a path on this site; anything else becomes `/`, so a payload can't send a member to another site. A tap focuses a window already on that page, or opens one. [`e2e/push-handler.spec.ts`](../apps/web/e2e/push-handler.spec.ts) tests this without VAPID keys. It grants the notification permission, enables the DevTools protocol's `ServiceWorker` domain to learn the registration id, and delivers pushes with `ServiceWorker.deliverPushMessage`. Then it reads `registration.getNotifications()`. A real tap can't be scripted, so the tap tests call the worker's top-level `openNotification` through `worker.evaluate`, with `self.clients` replaced by stand-in windows.

**Turning them on (P0-068.2.2).** `/account` ends with *Notifications*, one big word for this device. [`lib/pwa/push.ts`](../apps/web/lib/pwa/push.ts) does the work. `readPushState` works out the state, and touches the push APIs only when they can matter, because on an iPhone outside the home screen the worker may never be ready. `turnOnPush` runs from the button's click: it asks permission, then subscribes with `{ userVisibleOnly: true, applicationServerKey }`, then posts `subscription.toJSON()` to `/api/push/subscribe`. Browsers refuse a permission prompt that doesn't come from a click. The key is `NEXT_PUBLIC_VAPID_PUBLIC_KEY`. It is **inlined at build time**, so setting it on a running server does nothing; rebuild. Without it the card says “Not yet” and asks nothing. A subscription made under a different key counts as off and is replaced on the next turn-on, and a device that is already on re-sends its subscription each visit. Tests: Playwright builds with a throwaway public key whose private half was discarded, and stubs `Notification.requestPermission` and `PushManager.prototype.{getSubscription,subscribe}` in an init script, because a real subscribe would call Google's push service.

> ⚠ **Gotcha — a cached worker outlives the deploy.** Without `updateViaCache: "none"` *and*
> `no-cache` on `/sw.js`, the browser can keep checking against a cached copy of the old worker,
> and users run it until the cache expires. Keep both.

> ⚠ **Gotcha — "cleaning up" with `skipWaiting` once caching exists.** Taking over immediately
> is safe only because the worker caches nothing. If offline precaching is added later (Serwist,
> per ADR-0011), revisit it: a new worker taking over a page that loaded old assets can serve a
> mismatched mix.

> ⚠ **Gotcha — CSS-only properties in a Recharts `tick` object (P0-067.4).** A chart's `tick`
> object becomes SVG attributes on `<text>`. `text-transform` is CSS, not an SVG attribute, so
> `tick={{ textTransform: "uppercase" }}` fails the type check (and `npm run build`) and would be
> ignored by the browser anyway. Put it in `style`:
> `tick={{ fill: …, fontSize: 11, style: { textTransform: "uppercase" } }}`. `npm run dev`
> doesn't type-check, so this only shows up at build time.

**The install card (P1-023).** [`components/pwa/install-card.tsx`](../apps/web/components/pwa/install-card.tsx)
asks once per device whether to add the app to the home screen. The browser side is in
[`lib/pwa/install-offer.ts`](../apps/web/lib/pwa/install-offer.ts):

- **Chromium** fires `beforeinstallprompt`. We cancel it, which stops Chrome's own bar, keep the
  event, and call its `prompt()` from the card's *Install* button.
- **iOS** has no event and can't install from script, so the card shows the Share menu steps.
- **Already installed** (`display-mode: standalone`, or `navigator.standalone` on iOS): no card.

The card shares its spot and its look with the cookie banner through
[`components/shell/floating-card.tsx`](../apps/web/components/shell/floating-card.tsx), and it waits
until the cookie choice is made. `localStorage["ee-install-card"]` holds when it was shown.

Check it: Chrome on `http://localhost:3000` in a fresh profile, choose a cookie option, and the card
appears if Chrome considers the app installable. To see it again, delete `ee-install-card` in
DevTools → **Application → Local storage** and reload. If Chrome doesn't offer it, look at
**Application → Manifest → Installability**.

> ⚠ **Gotcha — listen at module load, not in `useEffect`.** `beforeinstallprompt` can fire before
> React hydrates and isn't sent again. The listener in `install-offer.ts` is at the top of the module
> for that reason, and the event is kept there while the cookie banner is up.

> ⚠ **Gotcha — the card is recorded when shown, not when answered.** The plan says once per device,
> so an ignored card stays gone. Safari can clear site storage after 7 days without a visit, so an
> iPhone may be asked one more time.

### 4.2 Manifest and icons (P0-067.2)

The manifest is Next's built-in metadata route, **`app/manifest.ts`**, served at
`/manifest.webmanifest` and linked from every page automatically. Name *Early Eagles — Club
HQ*, short name *Early Eagles*, `display: "standalone"`, and `theme_color` / `background_color`
both `#080d11`, the dark theme's `--background`. The root layout repeats that color as
`viewport.themeColor` (Next 16 keeps it in the `viewport` export, not `metadata`) and sets
`metadata.appleWebApp` for iOS, which ignores most of the manifest.

**Icons are generated, not hand-exported.** There's no club logo in the repo yet (the masthead's
logo slot is empty), so the mark is a placeholder: a jersey-block **"EE"** slanted forward over
the masthead's green/red accent strike. The letters are plain rectangles, so no font file is
involved and the mark holds up at 16px. One script draws everything from the same geometry, and
converts the colors from the OKLCH tokens in `globals.css`:

```pwsh
node apps/web/scripts/generate-icons.mjs   # from the repo root
```

| File | Size | Used by |
|---|---|---|
| `app/icon.svg` | vector | modern browser tabs (`<link rel="icon" type="image/svg+xml">`, added by Next) |
| `app/favicon.ico` | 16 / 32 / 48 | older browsers; replaces the Next default |
| `app/apple-icon.png` | 180 | iOS home screen (`apple-touch-icon`, added by Next); full-bleed, iOS rounds it |
| `public/icons/icon-192.png`, `icon-512.png` | 192 / 512 | manifest, `purpose: "any"`; rounded corners |
| `public/icons/icon-maskable-512.png` | 512 | manifest, `purpose: "maskable"`; full-bleed, mark scaled into the central 80% |

Rendering uses **sharp**, which Next already installs for image optimisation, so there's no new
dependency. When the real logo arrives, change the drawing in the script and re-run it; the
file names and the manifest stay the same.

▶ Reference: [`app/manifest.ts`](../apps/web/app/manifest.ts),
[`scripts/generate-icons.mjs`](../apps/web/scripts/generate-icons.mjs),
[`app/layout.tsx`](../apps/web/app/layout.tsx)

Check it: `npm run build && npm --workspace web run start`, then DevTools → **Application →
Manifest**: no errors or warnings, the three icons render, and Chrome offers *Install*.

> ⚠ **Gotcha — "Page is in an incognito window".** Installability checks fail in a private or
> automation profile (`in-incognito`). Test installing in a normal profile.

> ⚠ **Gotcha — `black-translucent` hides the masthead on iOS.** That status-bar style draws the
> page *under* the iOS status bar. Nothing pads for `env(safe-area-inset-top)` yet, so the
> layout uses `black`. Switch only together with safe-area padding.

> ⚠ **Gotcha — one manifest for every tenant.** Name and icons are the Early Eagles ones for
> all clubs. Per-tenant manifests (each club's name and icon) need a request-aware
> `manifest.ts` and belong with tenant branding, later.


### 4.3 App shell — top bar (P0-070.1)

Every page sits under one sticky **app bar**, mounted in `app/layout.tsx`:
[`components/shell/app-top-bar.tsx`](../apps/web/components/shell/app-top-bar.tsx). It is chrome, so it
stays slim (56px) and quiet. The editorial `Masthead` keeps being *page content* on `/`, and the two
deliberately don't look alike. Left: the EE mark (`/icon.svg` from §4.2) with the wordmark and the
green/red tick from the masthead strike. Right: the account menu.

[`user-menu.tsx`](../apps/web/components/shell/user-menu.tsx) is a Client Component on the shadcn
`dropdown-menu` (Base UI `Menu`). There is no user until Clerk (P0-039), so it shows **Guest · Not
signed in**, a disabled *Sign in* entry that says why, and a *Settings* link. When Clerk lands, the
trigger becomes the avatar and the label the member's name. The shape stays the same.

⚠ **Gotcha — `shadcn add` can install a stray package.** `npx shadcn@4.8.0 add dropdown-menu`
wrote `import { cn } from "cn"` and added the unrelated npm package **`cn`** to `package.json`.
Fix the import to `@/lib/utils` and `npm uninstall cn --workspace web`. Always diff
`package.json` after a `shadcn add`.

### 4.4 Navigation — bottom bar and section links (P0-070.2)

One list, [`lib/navigation.ts`](../apps/web/lib/navigation.ts), defines the six sections (Home,
Wall, Roster, Events, Chat, Settings) with their icons and, for sections not built yet, the phase
that delivers them. Two Client Components read it with `usePathname()`:

- [`bottom-nav.tsx`](../apps/web/components/shell/bottom-nav.tsx): a fixed tab bar **below 768px**
  (`md:hidden`). The active section turns brand green with a court-line marker on its top edge. It
  pads by `env(safe-area-inset-bottom)` so an installed app clears the home indicator, and the body
  pads by the bar's height on phones so the last content isn't hidden under it.
- [`desktop-nav.tsx`](../apps/web/components/shell/desktop-nav.tsx): the same links in the top bar
  **from 768px up**. Settings is left out there because it sits in the account menu.

`aria-current="page"` marks the active link in both. Unbuilt sections route to
[`ComingSoon`](../apps/web/components/shell/coming-soon.tsx) pages (`app/{wall,roster,events,chat,settings}/page.tsx`),
which say which phase delivers them. The navigation never leads to a 404, and each placeholder is
replaced by its real page when that phase lands.

⚠ **Gotcha — the dev indicator sits on the Home tab.** In `next dev`, the "N" bubble floats over
the bottom-left of the viewport, covering the first tab on phones. It doesn't exist in production
builds.

### 4.5 Theme switcher — light, dark, system (P0-070.3)

Dark is the default surface; `.light` on `<html>` swaps every token in `globals.css` (the
`@custom-variant light` targets it too). [`lib/theme.ts`](../apps/web/lib/theme.ts) owns the
preference: `localStorage["ee-theme"]` = `light` | `dark` | `system`, read and written inside
`try/catch` (private mode and storage policies throw), and `applyTheme()`, which sets the class,
`color-scheme` and the `theme-color` meta (browser chrome: `#080d11` / `#f6f9fb`).

**No flash.** `app/layout.tsx` renders `themeBootScript` as an inline `<script>` in `<head>`. It
runs before first paint, so a light-theme user never sees a dark frame. Because that script changes
`<html>` before React hydrates, `<html>` carries `suppressHydrationWarning`. That flag covers that
element only, not its children.

[`theme-switcher.tsx`](../apps/web/components/shell/theme-switcher.tsx) is a radio menu in the top
bar. It reads the choice with **`useSyncExternalStore`**, whose server snapshot is `null` so the
first render matches the server HTML. It subscribes to its own change event and the `storage` event,
so other open tabs follow. While `system` is selected, it follows the OS through a
`matchMedia("(prefers-color-scheme: light)")` listener.

Verified in headless Chrome: the class is already right at `DOMContentLoaded` after a reload, System
follows an emulated OS change live and after reload, a second tab switches, and there are no
hydration warnings.

⚠ **Gotcha — reading `localStorage` in `useState` + `useEffect`.** The React lint rule
`react-hooks/set-state-in-effect` rejects `useEffect(() => setTheme(readTheme()), [])`. Saved
preferences are an external store, so read them with `useSyncExternalStore`.

⚠ **Gotcha — the boot script can't import.** It's a string injected into the HTML, so it can't
reach module code. It repeats the storage key and light color via `JSON.stringify` of the
constants, so a rename can't leave it behind.

### 4.6 Responsive layout tests (P0-070.4)

Browser tests live in `apps/web/e2e/` and run with **Playwright** (`@playwright/test` 1.64.0,
pinned exactly) against a **production build**. [`playwright.config.ts`](../apps/web/playwright.config.ts)
starts `npm run build && next start --port 3200` itself and defines three projects: **phone**
390×844, **tablet** 768×1024 (the `md` breakpoint, the first width with desktop nav) and **desktop**
1280×800. `channel: "chrome"` drives the installed Google Chrome, so nothing downloads; GitHub's
ubuntu runners ship Chrome too.

```pwsh
npm run test:e2e          # from the repo root; HTML report in apps/web/playwright-report/
```

[`responsive-layout.spec.ts`](../apps/web/e2e/responsive-layout.spec.ts) visits every section from
`lib/navigation.ts` at each width and asserts structure, not pixels:

- 200, no console errors, no horizontal overflow (`scrollWidth <= innerWidth`)
- the top bar, the theme button and the account menu are present
- exactly one navigation is visible (bottom bar below 768px, top-bar links from 768px) and it marks
  the current section with `aria-current="page"`
- on phones, the body's bottom padding is at least the bar's height

A full-page screenshot is attached to every test in the HTML report for eyeballing. A theme test
checks that Light survives a reload at each width. 21 tests in total.

⚠ **Gotcha — pixel snapshots don't travel.** Font rasterisation differs between Windows and the
Linux CI runner, so `toHaveScreenshot` baselines from one machine fail on the other. Assert
structure and attach screenshots for humans instead.

⚠ **Gotcha — the bottom bar is 65px, not 64.** `h-16` tabs plus the 1px `border-t`. The first run
caught the body padding at `4rem`, leaving the last pixel of every phone page under the bar. It's
now `calc(4rem + 1px + env(safe-area-inset-bottom))`.

**iPhone run (P0-070.5).** A fourth project, **iphone**, runs every spec again in Playwright's
**WebKit** (the engine behind every iPhone browser) with `devices["iPhone 15"]`: 393×659 (Safari's
toolbars make it shorter than the Chrome phone run), touch, an iPhone user agent. Chrome runs keep
using the installed Chrome; WebKit is downloaded once:

```pwsh
cd apps/web; npx playwright install webkit          # once per machine; CI uses --with-deps
npx playwright test --project=iphone                 # just the iPhone run
```

The iphone project depends on **iphone-setup** ([`returning-visitor.setup.ts`](../apps/web/e2e/returning-visitor.setup.ts)),
which answers the cookie banner and dismisses the install card, then saves the browser state to the
gitignored `e2e/.state/`. Specs start from there, as a member on their second visit. The cookie and
install-card specs reset it with `test.use({ storageState: { cookies: [], origins: [] } })`.

⚠ **Gotcha — WebKit hides service-worker-era fetches from `page.route`.** Once `sw.js` controls the
page, later `fetch` calls in WebKit no longer reach the spec's route stubs, so they went to the echo
API and the page crashed on a session with no `date`. The iphone project sets
`serviceWorkers: "block"`. Real iPhones are unaffected: the worker has no fetch handler.

⚠ **Gotcha — branch on width, not project name.** A spec that checked `project.name === "phone"` broke
when a second phone-sized project arrived. Use `page.viewportSize().width < 768`.

⚠ **Gotcha — fixed cards on short screens.** On the iPhone screen the install card covered the
footer, and the page couldn't scroll far enough to free it. [`FloatingCard`](../apps/web/components/shell/floating-card.tsx)
now publishes its height as `--floating-card-space` and the body's bottom padding adds it (P0-070.6).

### 4.7 Server state — TanStack Query (P0-071.1)

`@tanstack/react-query` 5.104.2 caches data fetched from the API on the client.
[`components/providers/query-provider.tsx`](../apps/web/components/providers/query-provider.tsx)
wraps the whole layout in `QueryClientProvider`, creating the `QueryClient` the way TanStack's App
Router guide prescribes:

- **on the server, a new client per request** (`isServer`). A module-level client would be shared
  by every request the server handles, so one member's cached data, or another tenant's, could be
  rendered into someone else's page.
- **in the browser, one client for the tab's lifetime.** It is created lazily, so a re-render or a
  suspense boundary never drops the cache.
- `staleTime: 60s`, so data the server already fetched isn't refetched the moment the page hydrates.

The authenticated fetch wrapper (P0-071.2) and the first real query (P0-071.3) need Clerk. Until
then, nothing calls `useQuery` in committed code. The provider was checked with a throwaway page
that called `useQueryClient` and ran a query in a production build, then deleted.

⚠ **Gotcha — `app/_anything` is not a route.** Folders starting with `_` are private in the App
Router, so a test page at `app/__probe/page.tsx` silently 404s. Use a plain name.

### 4.8 Client state — Zustand, starting with consent (P0-072)

Zustand 5.0.15 holds client-only state that several components share. Server data belongs to
TanStack Query (§4.7). The first store is a real one:
[`lib/stores/consent-store.ts`](../apps/web/lib/stores/consent-store.ts), the cookie-consent decision.
The P0-076.1 banner writes it, a footer link reopens it, and analytics (P0-074) will check
`analytics` before loading.

- **Persisted to a first-party cookie**, `ee_consent` (`SameSite=Lax`, 365 days, `Secure` on
  HTTPS), through a small Zustand `StateStorage` over `document.cookie`:
  [`lib/stores/cookie-storage.ts`](../apps/web/lib/stores/cookie-storage.ts). A consent record that
  is itself a cookie can be read server-side later without another round trip.
- **Only the decision is persisted** (`partialize`: `analytics`, `decidedAt`). Whether the
  preferences panel is open is per page view.
- **`skipHydration: true`** + [`ConsentHydrator`](../apps/web/components/providers/consent-hydrator.tsx),
  which calls `persist.rehydrate()` after mount. Server and first client render both start from the
  defaults, so there's no hydration mismatch and pages stay static. `useConsentHydrated()` (a
  `useSyncExternalStore` over `persist.hasHydrated()` / `onFinishHydration`) turns true once the
  cookie has been read, and the banner waits for it so it never flashes at someone who already
  decided.

Verified with a throwaway page (two components, one writing, one reading) under a production build:
state crosses components, the cookie holds `{"state":{"analytics":true,…},"version":1}`, and both
accept and reject survive a reload.

⚠ **Gotcha — `persist` reads storage while the store is created.** Without `skipHydration`, the
browser's first render already has the cookie's value while the server HTML has the default, which
is a hydration mismatch on anything that renders consent. Rehydrate in an effect instead.

⚠ **Gotcha — every `set()` on a persisted store writes storage.** A first version kept a
`hydrated` flag in the store and set it after rehydrating. That `set` wrote an *undecided* consent
cookie on every first visit, before the visitor chose anything. The P0-076.1 browser test caught
it. Track hydration through the `persist` API, never as persisted state.

### 4.9 Cookie consent and policy (P0-076.1, P0-076.2)

[`components/consent/cookie-banner.tsx`](../apps/web/components/consent/cookie-banner.tsx) appears
for a visitor who hasn't decided, and whenever the footer's **Cookie settings** reopens it.
**Necessary only** has the same weight as **Accept analytics**: refusing must be as easy as
agreeing. **Preferences** shows Necessary (always on) and an Analytics switch (`role="switch"`). On
phones it floats above the bottom bar, and from `md` up it sits bottom-centre.

The new [`SiteFooter`](../apps/web/components/shell/site-footer.tsx) carries the policy link and
*Cookie settings*. The policy itself is served at **`/cookies`**
([`app/cookies/page.tsx`](../apps/web/app/cookies/page.tsx)) and is backed by the maintained
inventory in [`docs/cookie-policy.md`](./cookie-policy.md): every cookie or storage key, its category
and lifetime, the planned ones (Clerk, PostHog) and open questions for legal review. **Rule: a new
cookie or storage key goes into both, in the same change**, and anything optional checks
`useConsentStore().analytics === true` before it loads.

[`e2e/cookie-consent.spec.ts`](../apps/web/e2e/cookie-consent.spec.ts) (×3 widths): first visit shows
both choices and **sets no cookie**; *Necessary only* is remembered across a reload; *Cookie settings*
reopens the preferences with the current state and saves a change; the banner links to the policy,
which lists `ee_consent`, `ee-theme` and `ee-install-card`.

### 4.10 Tenant from the subdomain — `proxy.ts` (P0-077.1)

Next 16 renamed `middleware.ts` to **`proxy.ts`** (exported function `proxy`, same `config.matcher`).
[`apps/web/proxy.ts`](../apps/web/proxy.ts) reads the `Host`, extracts the tenant slug with
[`lib/tenancy/subdomain.ts`](../apps/web/lib/tenancy/subdomain.ts), and passes it on as the request
header **`x-ee-tenant-slug`** through `NextResponse.next({ request: { headers } })`. The matcher
skips `_next/static`, `_next/image`, `sw.js`, the manifest and anything with a file extension.

- **Same rules as the API.** `extractTenantSlug` mirrors `SubdomainExtractor`: base domains
  `earlyeagles.club` and `localhost`, exactly one label, port stripped, lowercased, IPs and IPv6
  rejected. [`e2e/tenant-subdomain.spec.ts`](../apps/web/e2e/tenant-subdomain.spec.ts) runs **every
  case from the API's `SubdomainExtractorTests`** against it (29 pure-function tests, run once), so
  the two can't drift silently.
- **Reserved labels are the platform (P2-010.2).** On both sides, a host whose label is one of the
  platform's own names (`www`, `api`, `status`…) gives no tenant, exactly like the bare domain. So
  `www.earlyeagles.club` is the marketing site and never "no such club" (the API answers 400 "not
  specified", not 404). The web app keeps a copy of the API's list in
  [`lib/tenancy/reserved-slugs.ts`](../apps/web/lib/tenancy/reserved-slugs.ts). A spec reads
  `ReservedSlugs.cs` and fails when the copies differ, so **change both together**.
- **The client can't choose a tenant.** The proxy deletes any incoming `x-ee-tenant-slug` before
  setting its own. A spoofed header on a bare host yields no tenant, and on `alpha.localhost` yields
  `alpha`.
- **Render-only.** No lookup and no redirect happen here. The API remains the authority on which
  tenant a request belongs to, and on whether that tenant exists.

Verified with a throwaway route handler (deleted) that echoed the header under `next start`:
`alpha.localhost` → `alpha`, `ALPHA.EarlyEagles.club` → `alpha`, `localhost` → none, nested
`a.b.localhost` → none, spoofed header stripped, `/icon.svg` still served.

**Into React (P0-077.2).** The root layout is now `async`: it reads the header with
`(await headers()).get(TENANT_SLUG_HEADER)` and wraps the app in
[`TenantProvider`](../apps/web/components/providers/tenant-provider.tsx). Client components call
`useTenant()` to get `{ slug }`, which is `null` on a bare host. The first consumer is
[`TenantLabel`](../apps/web/components/shell/tenant-label.tsx), the line under the wordmark: it shows
the slug on a tenant subdomain and "Club HQ" otherwise. It's the slug, not a display name, because
names need a lookup against the API (P0-071.2). E2E: `http://alpha.localhost:3200/` renders `alpha`
in the top bar, and plain `localhost` renders "Club HQ".

⚠ **Gotcha — reading `headers()` in the root layout makes every page dynamic.** The build's route
list switches from `○ (Static)` to `ƒ (Dynamic)`, and pages render per request. For a multi-tenant
app whose pages are per tenant, that's the right trade. If a page ever needs to be static
(marketing), give it its own root layout that doesn't read headers.

⚠ **Gotcha — `*.localhost` resolves in browsers, not in Windows (P0-077.3).** Chrome, Edge, Firefox
and curl map any `*.localhost` to loopback themselves. The Windows resolver doesn't: `ping`, .NET's
`HttpClient` and similar tools fail with "No such host is known" until the name is in the hosts file.
The README's *Local development* section has the lines.

⚠ **Gotcha — `middleware.ts` is deprecated in Next 16.** The build lists the file as
`ƒ Proxy (Middleware)`. New code uses `proxy.ts` and an exported `proxy` function.

### 4.11 Sign-in — Clerk (P0-039)

The web app signs users in with **Clerk** (`@clerk/nextjs`, pinned exactly). One Clerk
*organization* is one club (tenant); the API side is §8.5–§8.6.

**One-time setup (per developer).**

1. clerk.com → create an application → framework **Next.js**. It starts with a **Development**
   instance; keep it. The production instance needs the real domain and DNS (P0-006).
2. Configure → **Organizations** → enable. Keep the default roles `admin` / `member`; the API maps
   exactly those.
3. The instance's *Frontend API* host (Development: `https://<name>.clerk.accounts.dev`, shown as
   the primary domain) is the API's issuer:

   ```bash
   dotnet user-secrets set "Clerk:Issuer" "https://<name>.clerk.accounts.dev" --project apps/api/src/EarlyEagles.Api
   dotnet user-secrets set "Clerk:AuthorizedParties:0" "http://localhost:3000" --project apps/api/src/EarlyEagles.Api
   ```

4. The two keys go in `apps/web/.env.local` (gitignored by `.env*`):

   ```bash
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   ```

**Fails closed.** [`lib/auth/config.ts`](../apps/web/lib/auth/config.ts) `authMode()` returns
`"clerk"` for a `pk_test_` / `pk_live_` key and **throws** when the key is missing or malformed,
unless `EE_AUTH_DISABLED=1` says this build runs without sign-in. Only CI (`web.yml`) and the
Playwright web server set it: they have no Clerk instance. A deploy that forgot its key breaks
loudly instead of serving every page to anyone.

**Provider (P0-039.2).** The root layout calls `authMode()` on every request and wraps the app in
`<ClerkProvider>` when it says `"clerk"`. A missing key therefore fails each page render, not the
build: pages are rendered per request anyway (the layout reads the tenant header).

**Pages (P0-039.3).** `app/sign-in/[[...sign-in]]/page.tsx` and `app/sign-up/[[...sign-up]]/page.tsx`
render Clerk's `<SignIn>` / `<SignUp>`. The optional catch-all matters: Clerk walks through its own
steps (`/sign-in/factor-one`, `/sign-in/sso-callback`, …) under the same path. The paths live in
[`lib/auth/routes.ts`](../apps/web/lib/auth/routes.ts) and go to `ClerkProvider` as `signInUrl` /
`signUpUrl`, so no `NEXT_PUBLIC_CLERK_SIGN_IN_URL` env var is needed. Without Clerk
(`EE_AUTH_DISABLED=1`) both pages are 404s.

Theming: Clerk reads `--clerk-color-primary`, `--clerk-color-background`, … as its appearance
variables. `globals.css` points them at the app's own tokens, so the card follows the light/dark
switch with no JS. [`lib/auth/appearance.ts`](../apps/web/lib/auth/appearance.ts) only adds element
classes (hairline ring instead of Clerk's shadow, display font on the title).

⚠ **Gotcha — Clerk's styles beat plain Tailwind classes.** Clerk injects its own CSS with higher
specificity, so `headerTitle: "font-display"` did nothing. Use Tailwind v4's important suffix
(`font-display!`) for properties Clerk sets itself.

⚠ **Gotcha — the appearance types are `any`.** `@clerk/nextjs` 7 loads its UI from Clerk's CDN
(`@clerk/ui`), so `appearance` isn't type-checked: a misspelt variable or element key fails
silently. Check names against Clerk's *appearance prop* docs.

**Redirect (P0-039.4).** [`proxy.ts`](../apps/web/proxy.ts) wraps the tenant-slug step (§4.10) in
`clerkMiddleware`. Anything [`isPublicPath`](../apps/web/lib/auth/public-routes.ts) rejects gets
`auth.protect()`: a signed-out page request → **307** to `/sign-in?redirect_url=<where they were
going>`, and Clerk sends them back after signing in. Public today: `/sign-in`, `/sign-up` (and their
sub-steps) and `/cookies`. Static files, `sw.js` and the manifest never reach the proxy (matcher).
A new public page means a new entry in `PUBLIC_PREFIXES` plus a test line in
`e2e/public-routes.spec.ts`.

The proxy picks per request: `authMode()` `"clerk"` → Clerk then tenant; `"disabled"` → tenant only.
So the browser tests (no Clerk) still open every page, and a build missing its key answers 500
everywhere rather than skipping sign-in.

Check it by hand with the dev keys: `npm run build && npx next start`, then
`curl -I http://localhost:3000/roster` → `307` to `/sign-in?redirect_url=…`.

**Account menu (P0-039.5).** [`UserMenu`](../apps/web/components/shell/user-menu.tsx) only draws;
[`ClerkUserMenu`](../apps/web/components/shell/clerk-user-menu.tsx) feeds it from `useUser()` and
signs out with `useClerk().signOut({ redirectUrl: "/sign-in" })`. The top bar (a server component)
calls `authMode()` to choose: Clerk hooks throw outside `ClerkProvider`, so a build without Clerk
must never render `ClerkUserMenu`.

**Landing by role (P1-035, ADR-0017).** Sign-in and sign-up land on `/welcome` (`AFTER_AUTH_PATH`),
not `/`. [`RoleLanding`](../apps/web/components/auth/role-landing.tsx) asks `/me` and calls
`router.replace` with `/admin` for `tenant-admin` and `/` for everyone else. The role comes from the
API, not from Clerk's `orgRole` in the proxy, because only the API knows whether the user's active
organization is the club at this address. `ClerkUserMenu` uses the same `/me` query to show a
**Club desk** link to admins, and calls `queryClient.clear()` before signing out.

**Insights (P1-034).** The Phase 0 sample dashboard moved from `/` to
[`/insights`](../apps/web/app/insights/page.tsx), behind the same `AdminGate` as `/admin`; the menu
shows admins an **Insights** link under **Club desk**. The figures are still samples and the page
says so. `/` is now the member home: the masthead and the "This Sunday" card, with more to come in
P1-032. The page is a Server Component that passes the chart sections to the client `AdminGate` as
`children`, so the charts stay Client Components composed into a server page.

**Roll call (P1-033.1).** `/admin` opens with
[`RollCallPanel`](../apps/web/components/admin/roll-call-panel.tsx): the next session's
`GET /sessions/{id}/rsvps`, grouped with the members who haven't answered first. It finds the next
session with [`fetchNextSession`](../apps/web/lib/sessions/fetch-next.ts) under the same query key
as the home card, so an admin who answers on `/` and comes back sees the same session. The response
is checked with `Array.isArray` before use: in browser tests an unstubbed call reaches the echo API,
which answers with an object.

**Roster as standings (P1-019).** `/roster` shows
[`StandingsTable`](../apps/web/components/roster/standings-table.tsx), from
`GET /leaderboard?period=year`, which already lists every current member. The page ranks rows in
the API's order (level members share a place) and sorts on the client, since 35 rows need no server
paging. The sorting lives in pure functions in
[`lib/roster/standings.ts`](../apps/web/lib/roster/standings.ts). Column headers are buttons
inside `<th aria-sort>`, the accessible pattern for a sortable table. The page doesn't print the
year: a Server Component computes `new Date()` at build time, so the label would go stale after
New Year until the next deploy.

**Member directory (P1-018.1).** `GET /members` lists every current member of the club: Clerk id,
name, avatar and role, never email. It follows the usual read path: endpoint → `ListMembersQuery` →
the `IMemberDirectory` port → `EfMemberDirectory`, which reads `TenantMembers` through the tenant
query filter. It sorts in memory rather than in SQL: a club has tens of members, and sorting with
`StringComparer.OrdinalIgnoreCase` gives the same order on every Postgres collation. Test data
for a case-insensitive sort needs names whose case-sensitive order is different (`dir Ahsan`
before `Dir Zubair`). Otherwise a case-sensitive sort passes the test too.

**Who can be notified (P1-036.1).** `GET /members/notifications` is the directory again, for
admins only (`TenantPolicies.Admin`), with `devices`: how many browsers hold a push subscription
for that member in this club. It's a second method on `IMemberDirectory`, counting
`PushSubscriptions` per member in one query. Both sets go through the tenant query filter, so a
member who turned notifications on in another club shows 0 here. Members are listed, not
subscriptions, so a browser still subscribed by someone who left counts for nobody. The answer
never carries an endpoint or key. It's a separate admin route, rather than a field on `/members`,
because members must not learn who can be reached.

On `/admin`, [`NotificationsPanel`](../apps/web/components/admin/notifications-panel.tsx) shows the
answer as a third ledger after the roll call and dues desk: the same frame (tally, a strip, name
chips), with **Off** first because those are the members the admin can help, and the iPhone
home-screen step spelled out, since iOS won't offer notifications to a page that isn't on the
home screen. A new admin endpoint the desk calls must also go into the shared stubs
([`e2e/support/full-club.ts`](../apps/web/e2e/support/full-club.ts), `newClub` in
`empty-states.spec.ts`, `adminDesk` in `loading-states.spec.ts`), or those sweeps fail on an
unanswered request.

**Admin badge (P1-018.2).** `StandingsTable` runs a second query, `GET /members`, alongside the
leaderboard, and badges the rows whose Clerk id [`adminIds`](../apps/web/lib/roster/members.ts)
returns. It is a separate query rather than a reason to hold the table: if the directory fails,
the standings render without badges instead of showing an error.

**Profile on `/account` (P1-021).** The name and photo belong to Clerk, so the page doesn't edit
them. [`ProfileCard`](../apps/web/components/account/profile-card.tsx) shows the club's copy, your
entry in `GET /members` (query key `["members"]`, shared with the roster), and takes the edit
control as a prop. The Server Component page passes
[`EditProfileButton`](../apps/web/components/account/edit-profile-button.tsx) only when
`authMode()` is `"clerk"`, because `useClerk()` needs `ClerkProvider`. It's the same split as
`ClerkUserMenu` / `UserMenu`, and it keeps the card testable in Playwright, where Clerk is off.
The directory query waits on `/me` (`enabled: me.isSuccess`), so a signed-out visitor makes no
second request.

*Gotcha:* the first Playwright run after a fresh `next build` can time out every test in the
first worker batch (around 40 s each) while the server warms up. A rerun passes. Check that a
spec fails on a warm server before chasing it.

**Latest notice on `/` (P1-032.1).** [`LatestNotice`](../apps/web/components/home/latest-notice.tsx)
asks for one notice (`/announcements?limit=1`) under the key `["announcements", "latest"]`.
TanStack Query's `invalidateQueries` matches keys by prefix, so the composer, reply box and delete
button, which all invalidate `FEED_QUERY_KEY` (`["announcements"]`), refresh the home card without
knowing it exists. When you add a home card, stub its endpoint in the other home-page specs. An
unstubbed request fails, and its error text can match the same `getByText` as the card under test.

**Your year on `/` (P1-032.2).** [`YourYear`](../apps/web/components/home/your-year.tsx) and
`/roster` call the same `fetchStandings` under `STANDINGS_KEY`. Two components that share a key
must store the same shape, here ranked rows. If they don't, whichever page loads second reads the
wrong data from the cache. With the client's 60-second `staleTime`, a tap from the home card to the
roster renders from the cache without a second request. `your-year.spec.ts` asserts exactly that.

**Your dues (P1-032.3).** `GET /me/dues` is a member's own read, so it takes the user from the
token's `sub` claim and no route parameter, like `POST /sessions/{id}/payment-report`. The reader
narrows in SQL as far as plain columns allow, then applies `Session.HasStarted` in memory, as the
leaderboard does, so "started" is defined once, in the domain.

*Gotcha, mutation testing in C#:* if you delete a whole line to test that a check matters, the
line left behind is only whitespace. StyleCop fails the build on that, and `dotnet test --no-build`
then runs the previous binaries, so the mutant looks like it survived. Replace the check with
something that compiles (`.Where(x => x.Session != null)`) and confirm the build succeeded.

**Dues on `/` (P1-032.4).** [`YourDues`](../apps/web/components/home/your-dues.tsx) reuses the
dues strip's `ReportForm`, which takes the query key to invalidate, so a report from the list
refreshes `["me", "dues"]` and nothing else. Home-page specs now start with
[`quietHome(page)`](../apps/web/e2e/support/quiet-home.ts), which gives every card calm
answers. Playwright tries the most recently added route first, so a spec's own stubs, added
afterwards, win. When you add a home card, add its endpoint there. Two regions can't share an
accessible name, or a screen reader user can't tell them apart (and `getByRole` matches both).
That's why the strip is now **Dues for this Sunday** and the card is **Your dues**.

**Today's date in the masthead (P1-032.5).** Anything that depends on the clock can't be rendered
on the server: a static page keeps the build's date, and a dynamic one uses the server's time zone,
so the browser's markup won't match. [`EditionDate`](../apps/web/components/editorial/edition-date.tsx)
uses `useSyncExternalStore` with a server snapshot of `null`. The server renders nothing, and the
first client render fills in the device's date, with no hydration warning. The snapshot is a
string, so React compares it by value and doesn't re-render on every call.

*Gotcha, the cookie banner in specs:* the `iphone` project (P0-070.5) starts as a returning
visitor who has already answered the banner. A spec that clicks **Necessary only**
unconditionally then waits out the 30-second timeout on that project only. Call
[`answerCookieBanner(page)`](../apps/web/e2e/support/cookie-banner.ts), which clicks only if
the `ee_consent` cookie isn't set.

**Loading placeholders (P1-025.1).** Use [`Skeleton`](../apps/web/components/ui/skeleton.tsx)
with a `label` that says what's loading, and `SkeletonBlock`s inside for the shapes. Don't put
`aria-label` on a plain `<span>` or `<div>`. ARIA doesn't allow it on generic elements, and
screen readers skip it. A `role="status"` region is also named by its author, never by its
content, so `getByRole("status", { name })` won't find it. Tests use
`getByRole("status").filter({ hasText: label })`. [`loading-states.spec.ts`](../apps/web/e2e/loading-states.spec.ts)
holds endpoints open behind a promise to show the loading state. Add any new page's placeholders
there.

**State in the URL (P1-015.2).** The week page keeps its week in `?week=2026-W47`, read with
`useSearchParams` and changed with `router.push(..., { scroll: false })`. A client component that
reads search params must sit under `<Suspense>` or the production build refuses to prerender the
page; give the fallback the shape of what loads. Never trust the value: `weekToShow` turns a
missing, malformed or future week into this week before anything is fetched.

**One query key per resource (P1-015.3).** Each listed session reads `GET /sessions/{id}` with
`detailsKey(id)` from [`next-session.ts`](../apps/web/lib/sessions/next-session.ts), the same key
the home card uses, so this Sunday is fetched once and an RSVP on the card updates the list too.
If two components read the same endpoint, they share one exported key; don't declare a second key
in a component file. A called-off session isn't asked for its details at all.

**Writes refresh by key prefix (P1-037.1).** Every session query key starts with `"sessions"`
(next, recent, week, details, rsvps, payments), so after posting a session the composer calls
`invalidateQueries({ queryKey: ["sessions"] })` and every session view on screen refetches. Keep new
session queries under that prefix. Admin page tests must stub each endpoint a panel will ask for
once data exists, or the panel shows its error text.

**Messages that outlast a refetch (P1-037.2).** When a save fails because the board moved on
(409 called off, 404 gone), the refetch that follows can unmount the component that showed the
error. The roll call's editor hands those messages up to the panel's own `role="status"` line,
which stays mounted whatever the panel shows below it. Errors the admin can fix (400, a bad fee)
stay in the form, next to the fields.

**Actions with no way back ask first (P1-037.3).** Calling off a session can't be undone through
the API (no restore endpoint, edits and answers refused with 409). Such a button sends nothing:
it opens a question in place that says so in words, and moves focus to the safe choice ("Keep
it") so a stray Enter backs out. The confirm button is `bg-live text-primary-foreground`, the
pair the dues desk already uses, so its text stays readable in both themes.

**One crash, one card (P1-038.1).** Every card on `/` and `/admin` sits in a
[`PanelBoundary`](../apps/web/components/ui/panel-boundary.tsx), built on Next 16's `catchError`
from `next/error` (not a hand-written class boundary: `catchError` lets `redirect()` and
`notFound()` through and clears on navigation). Wrap any new card. Its **Try again** calls
`queryClient.removeQueries({ type: "inactive" })` before `reset()`; without that, TanStack Query
hands the remounted card the same cached answer that crashed it. Boundaries are the backstop, not
the plan: still check a list is a list in the `queryFn` (as the roll call and dues desk do), so a
bad answer reads as an error in words.

**The smallest phones are measured, not eyeballed (P1-024.1).**
[`small-screens.spec.ts`](../apps/web/e2e/small-screens.spec.ts) loads every page at 375 px (iPhone SE)
and 320 px with a *full* club (long names, a long venue, every card filled), in Chrome and
WebKit, and checks four things in the page: no sideways scroll; nothing past the screen's edge, or
past the side of a box that clips it (`overflow-hidden` cards hide what pokes out, so they count;
a box that scrolls is fine); every tap target at least 24 × 24 px (WCAG 2.5.8; links inside a
sentence are exempt); and no text cut short with `truncate`'s "…". New pages go in its `pages`
list; a new endpoint goes in its stub, or the "every request answered" check fails. What it
found: the venue was truncated on the home card and `/sessions` (it now wraps), the roster's Paid
column was clipped off the card at 320 px (cells pad 8 px below `sm`, and names break anywhere),
and the footer links were 17 px tall (now 44 px, iOS's size). Prefer `break-words` to `truncate`
for anything a member needs to read in full.

**The floating card never traps the page end (P1-024.2).** The cookie banner and install card
float over the bottom of the screen, but the body pads by `--floating-card-space`, which
`FloatingCard` keeps equal to its own height through a `ResizeObserver` (the banner grows when
Preferences opens). [`floating-room.spec.ts`](../apps/web/e2e/floating-room.spec.ts) scrolls every page to
the end under each card state at 375 and 320 px and checks the last content and the footer's
Cookie settings clear the card and take a real tap. Any new floating UI should use `FloatingCard`
rather than its own `fixed` box, or it gets none of this. Both phone-width sweeps share
[`e2e/support/full-club.ts`](../apps/web/e2e/support/full-club.ts): its `PAGES` list and stubbed
busy club.

**Placeholders shaped like the list (P1-025.2).** A big list's placeholder is drawn in the
list's own frame, with its own top margin, padding and gaps: the roster's header strip and rows,
the notice feed's lead card, the admin ledgers' four-figure tally (shared
[`LedgerSkeleton`](../apps/web/components/admin/ledger-skeleton.tsx)). Keep the section heading
outside the placeholder, so it doesn't pop in later. `loading-states.spec.ts` holds the endpoint,
measures the placeholder, releases it and checks the list's top edge, left edge and width
match within 1px. If you change a list's outer margin, change its placeholder too.

**Notice board (P1-020.1).** [`/announcements`](../apps/web/app/announcements/page.tsx) renders
[`AnnouncementFeed`](../apps/web/components/announcements/announcement-feed.tsx), the first
`useInfiniteQuery` in the app: `initialPageParam: null`, each page asks
`GET /announcements?limit=10&cursor=…` ([`feedPath`](../apps/web/lib/announcements/feed.ts)), and
`getNextPageParam` hands back the API's opaque `nextCursor` unchanged (`null` ends the list, which
hides **Older notices**). The query key is `["announcements"]`, so the reply and composer tasks
can refresh it with `invalidateQueries`. `formatPosted` takes an optional `timeZone` and does its
day maths on `Intl` calendar parts, not `getDate()`: the pure tests run in Node, where
Playwright's `timezoneId` doesn't apply, so they pass `America/New_York` explicitly.

**Replies (P1-020.2).** Each notice ends with
[`ReplyBox`](../apps/web/components/announcements/reply-box.tsx): a button that opens a form, so
ten notices don't mean ten open text boxes. The mutation doesn't patch the cache by hand; it
invalidates `FEED_QUERY_KEY` on settle, which refetches every loaded page in turn and shows the
reply exactly as the API stored it (trimmed, with the author's Clerk name). A 404 refetches too,
so a deleted notice drops off the board.

**Deleting replies (P1-020.3).** The board asks `/me` under the shared `["me"]` key and shows
[`DeleteReply`](../apps/web/components/announcements/delete-reply.tsx) where `canDeleteReply`
says the API would allow it: the author, or any `tenant-admin`. Hiding the control is a courtesy;
the API's `DeleteCommentCommandHandler` is what enforces the rule. Delete is two taps (ask, then
confirm) because there is no undo.

**Notice composer (P1-033.2).** `/admin` ends with
[`NoticeComposer`](../apps/web/components/admin/notice-composer.tsx), which posts to
`POST /announcements` and invalidates `FEED_QUERY_KEY`. That completes P1-033: roll call, dues desk,
composer. The field limits (`NOTICE_TITLE_MAX`, `NOTICE_BODY_MAX`, `COMMENT_BODY_MAX` in
[`lib/announcements/feed.ts`](../apps/web/lib/announcements/feed.ts)) copy the domain's constants
by hand. If the API changes them, change them here too; the API's 400 is the backstop.

⚠ **Gotcha — don't act on a cached `/me` after sign-in.** TanStack keeps `/me` for 60 s, and one
tab can see two users (sign out, sign in as someone else). `RoleLanding` sets
`refetchOnMount: "always"` and waits until `isFetching` is false before redirecting.

⚠ **Gotcha — `user.imageUrl` is never empty.** Clerk returns a generated placeholder for users
without a photo. Check `user.hasImage` first, or everyone gets Clerk's default avatar instead of
their initials.

⚠ **Gotcha — port 3000 may be taken.** Another local app (here an Open WebUI container) can hold
`localhost:3000`, and the page you see is that app, not this one. Run `npm run dev -- --port 3002`
and add the origin to the API: `dotnet user-secrets set "Clerk:AuthorizedParties:1"
"http://localhost:3002" --project apps/api/src/EarlyEagles.Api`. Clerk's development instance
accepts any localhost port.

⚠ **Gotcha — the API had no `UserSecretsId`.** `dotnet user-secrets set` fails with "Could not
find the global property 'UserSecretsId'" until `dotnet user-secrets init` adds it to the
`.csproj` (P0-039.1 did). The id isn't secret; the values live in
`%APPDATA%\Microsoft\UserSecrets\<id>\secrets.json`.

⚠ **Gotcha — process env beats `.env.local`.** The Playwright web server sets
`EE_AUTH_DISABLED=1` itself, so the browser tests run without sign-in even on a machine whose
`.env.local` holds real keys.
### 4.12 Calling the API — same-origin `/api/*` (P0-071, ADR-0016)

The API reads the club from the host name, and in production the web app (Vercel) and the API
(Container Apps) live on different hosts. So the browser never calls the API directly: it calls
`/api/<path>` on the club's own address, and the web app forwards that to `<API origin>/<path>`
([ADR-0016](./adr/0016-web-forwards-api-calls-same-origin.md)).

**API side (P0-071.4).** [`ForwardedTenantHostMiddleware`](../apps/api/src/EarlyEagles.Api/Tenancy/ForwardedTenantHostMiddleware.cs)
runs just before tenant resolution. When the request carries `X-EE-Proxy-Key` equal to
`TrustedProxy:Key` (constant-time compare), it sets `Request.Host` to the `X-Forwarded-Host` the web
app sent, so tenant resolution finds the club. Without the key, with a wrong one, or with no key
configured, the forwarded host is ignored. Only one DNS name, optionally with a port, is accepted:
no lists, no IP literals. The key header is removed from every request (logs and handlers never see
it). Log events: **1700** key missing/wrong, **1701** key right but no valid forwarded host.

**The visitor's address (P2-010.6).** The web app also sends `X-EE-Client-IP`, the first entry of
`X-Forwarded-For`. With the right key, the middleware makes it `Connection.RemoteIpAddress`, so
rate limits and logs see the visitor instead of the web app. A list or anything but one IP is refused.
Without the key it's ignored, and it's removed from every request either way. On Vercel the first
`X-Forwarded-For` entry is written by Vercel, so it's the real visitor. Under a bare `next start`,
Next keeps whatever `X-Forwarded-For` the client sent, so behind anything but Vercel the limit is
per *claimed* address.

**Rate limits (P2-010.6).** [`RateLimitingExtensions`](../apps/api/src/EarlyEagles.Api/RateLimiting/RateLimitingExtensions.cs)
uses ASP.NET Core's rate limiter (`UseRateLimiter` after authorization, after the forwarded-request
middleware). Policy `slug-check` on `GET /slugs/{slug}` is a fixed window per visitor address. Over
the limit: **429** problem JSON with `Retry-After`.

| Setting | Where |
|---|---|
| `TrustedProxy:Key` (`TrustedProxy__Key`) | A random string, at least 32 characters, no whitespace; the same value goes to the web app. Locally: `dotnet user-secrets set "TrustedProxy:Key" "<key>" --project apps/api/src/EarlyEagles.Api`. In Azure: Key Vault. A malformed key stops the API at startup |
| `RateLimits:SlugCheckPermitLimit` / `RateLimits:SlugCheckWindowSeconds` | Subdomain checks per visitor per window; default 30 per 60 s. Both must be positive, or the API stops at startup |

⚠ **Gotcha — `api.earlyeagles.club` is no club, but it's no club *host* either.** The subdomain
parser used to read `api` as a club (404 in Production). Since P2-010.2, `api` is a reserved name, so
the host means "no club", like the bare domain. Hosting the API there now works for platform paths.
The Container Apps name is still the simplest choice.
**Web side (P0-071.5).** [`proxy.ts`](../apps/web/proxy.ts) sends every `/api/*` request to
[`lib/api/forwarding.ts`](../apps/web/lib/api/forwarding.ts): `/api/<path>?<query>` →
`<EE_API_ORIGIN>/<path>?<query>`, keeping the browser's headers (including `Authorization`) and
setting `X-Forwarded-Host` to the address the browser called and `X-EE-Proxy-Key` to the key. A copy
of either sent by the browser is replaced. `/api/*` skips Clerk's sign-in redirect: the API is the
authority and answers 401 itself, which is what `fetch()` wants rather than an HTML sign-in page.
Missing settings → **503** problem JSON, never a half-working call.

| Web setting (`apps/web/.env.local`, Vercel env) | Value |
|---|---|
| `EE_API_ORIGIN` | the API's bare origin: `http://localhost:5174` locally, the Container Apps URL in Azure |
| `EE_API_PROXY_KEY` | the same value as the API's `TrustedProxy:Key`. Server-only (no `NEXT_PUBLIC_`) |

**Run it locally end to end.**

```bash
docker compose up -d postgres
export ConnectionStrings__Postgres="Host=localhost;Port=55432;Database=earlyeagles;Username=postgres;Password=postgres"
(cd apps/api && dotnet ef database update --project src/EarlyEagles.Infrastructure --startup-project src/EarlyEagles.Infrastructure)
(cd apps/api && dotnet run --project src/EarlyEagles.Api -- --seed)     # Tenant 0, early-eagles
(cd apps/api && dotnet run --project src/EarlyEagles.Api --launch-profile http)   # :5174
npm run dev --workspace web -- --port 3002
curl -H "Host: early-eagles.localhost:3002" http://localhost:3002/api/whoami
# {"tenantId":"e0000000-…","slug":"early-eagles"}
```

The API also needs `ConnectionStrings:Postgres` in its user-secrets (or the env var above) when run
with `dotnet run`.

**Browser tests.** Playwright starts [`e2e/fixtures/echo-api.mjs`](../apps/web/e2e/fixtures/echo-api.mjs)
on :3299 and points `EE_API_ORIGIN` at it, so `e2e/api-forwarding.spec.ts` checks exactly what was
forwarded (path, query, method, body, `Authorization`, forwarded host, key) without a real API.

⚠ **Gotcha — the EF tools need the Infrastructure project as startup project.** `dotnet ef … --startup-project
src/EarlyEagles.Api` fails with "doesn't reference Microsoft.EntityFrameworkCore.Design"; use
`--startup-project src/EarlyEagles.Infrastructure` (it has the design-time factory).

**The client (P0-071.2).** Components never call `fetch` for API data directly. They take the client
from `useApiFetch()` and use it inside TanStack Query:

```tsx
const apiFetch = useApiFetch()
const me = useQuery({ queryKey: ["me"], queryFn: () => apiFetch<Me>("/me") })
```

[`createApiFetch`](../apps/web/lib/api/client.ts) prefixes `/api`, asks Clerk for the session token
on every call (Clerk caches it and refreshes it before its 60 s expiry) and sends it as
`Authorization: Bearer …`. A non-2xx answer throws `ApiError` with `status` and the API's problem
details, so a page can tell 401 (signed out), 403 (not allowed in this club) and 404 apart. The root
layout mounts `ClerkApiProvider` when Clerk is on and `AnonymousApiProvider` (no token) otherwise.

**Test token mode (P1-029.2).** `EE_TEST_TOKENS=1` (exactly `1`) beside `EE_AUTH_DISABLED=1` makes
`authMode()` return `"test-tokens"`, and the layout mounts `TestTokenApiProvider`. It sends whatever
token is in `localStorage["ee-test-token"]` ([`lib/auth/test-token.ts`](../apps/web/lib/auth/test-token.ts)),
read on every call; with nothing stored it sends nothing, like the anonymous client. `EE_TEST_TOKENS=1`
**without** `EE_AUTH_DISABLED=1` throws, so a build with real Clerk sign-in never reads tokens from
storage. The web app holds no secret in this mode: a token is only accepted by an API started as
`Testing` with the test's own public key (P1-029.1). The Playwright build turns it on for every spec,
so the full-stack journey (P1-029.4) can sign in as the member or the admin by setting that key before
the page loads.

**First page on it (P0-071.3).** [`/account`](../apps/web/app/account/page.tsx) asks `/whoami` and
`/me` and shows the club, your role in it and your Clerk user id. It's the pattern every Phase 1
page follows: a client component, `useQuery` with `useApiFetch`, and a message per `ApiError.status`
instead of a generic error.

To see it with a real session: sign in at `http://early-eagles.localhost:3002` (a different host
from `localhost:3002`, so Clerk asks again) and open `/account`. The API must allow that origin:
`dotnet user-secrets set "Clerk:AuthorizedParties:2" "http://early-eagles.localhost:3002" --project
apps/api/src/EarlyEagles.Api`, then restart the API (allowed origins are read at startup).

**The journey's club (P1-029.3).** `dotnet run --no-launch-profile --project src/EarlyEagles.Api --
--seed-journey` with `ASPNETCORE_ENVIRONMENT=Testing` fills a **fresh** database for the full-stack
journey, then exits. [`JourneySeeder`](../apps/api/src/EarlyEagles.Infrastructure/Development/JourneySeeder.cs)
adds `journey` ("Journey Club") linked to the made-up organization `org_journey`, an admin
`user_journey_admin` and a member `user_journey_member` (both `@example.com`), last Sunday's session
with the member's yes (played, so owed) and next Sunday's with no answers, both 07:00 at "Journey
Hall" for the default fee. "Today" is the club's (New York) date, as the API's dues and week rules
use. Roles come from the token, as always: a token carrying `o: { id: "org_journey", rol: "admin" }`
is a `tenant-admin` there. Once the club exists the seed adds nothing. It refuses any environment
but `Testing`. [`appsettings.Testing.json`](../apps/api/src/EarlyEagles.Api/appsettings.Testing.json)
turns the `sessions` flag on.

Since P1-029.4 the command first **drops and re-migrates** the database, so each journey run starts
from the same rows. That step also refuses any database whose name doesn't contain `journey`, so a
connection string pointing at your dev club (`earlyeagles`) stops it before anything is dropped.

**Running the journey (P1-029.4).** `npm --workspace web run test:journey` runs
[`playwright.journey.config.ts`](../apps/web/playwright.journey.config.ts): the web app, the real API
and Postgres, nothing stubbed. It needs Docker and the .NET SDK.
[`journey/start-api.mjs`](../apps/web/journey/start-api.mjs) starts the compose Postgres (or uses
`EE_JOURNEY_POSTGRES`), builds the API, runs `--seed-journey` against `earlyeagles_journey`, then
serves the API in `Testing` on :3301. The web build runs on :3300 in test token mode. Each run makes
a fresh RSA key pair and proxy key in memory
([`journey-settings.ts`](../apps/web/journey/fixtures/journey-settings.ts)), so no key ever sits in
the repo. The API gets the public half in `Clerk__TestSigningKey`, and the specs sign Clerk-shaped
tokens with the private half ([`tokens.ts`](../apps/web/journey/fixtures/tokens.ts); `signInAs(page,
"member" | "admin")`). Specs browse `http://journey.localhost:3300`, one worker, in order.

**The journey itself (P1-029.5).** [`journey/journey.spec.ts`](../apps/web/journey/journey.spec.ts)
plays one Sunday loop as serial steps on the seeded club:
1. The member starts owing $15 for last Sunday, with Played 1 and Paid 0.
2. They say "I'm in" for next Sunday, and it is still there after a reload.
3. They report a Zelle payment.
4. The admin confirms it on the club desk.
5. The member is all square, and their year shows Paid 1.

Each step reads what the one before wrote, and a failure stops the rest. To add a step, put it in
order in that file. Never stub a route there: the point is the real API.

**In CI (P1-029.6).** The `journey` job in `web.yml` runs the same command on every PR and push to
`main`. To reproduce its setup locally, start a throwaway Postgres
(`docker run -d --rm -p 55433:5432 -e POSTGRES_PASSWORD=postgres postgres:17`) and set
`EE_JOURNEY_POSTGRES=Host=localhost;Port=55433;Database=earlyeagles_journey;Username=postgres;Password=postgres`
and `CI=true`. The compose stack is then left alone.

⚠ **Gotcha — wait for the write before you reload.** The app shows an answer before the API has it
(optimistic updates), so `page.reload()` right after a click can cancel the request. The test then
"loses" a change the app never sent. Wait for the call first:
`page.waitForResponse(r => r.request().method() === "PUT" && …)`, and assert it was `ok()`.

⚠ **Gotcha — Playwright's `request` can't reach `journey.localhost` on Windows.** Chrome resolves
every `*.localhost` to this machine. Node's resolver doesn't, so `request.get(...)` fails with
`ENOTFOUND`. Call the API from the page instead (`page.evaluate(() => fetch("/api/..."))`), as
`journey/smoke.spec.ts` does.

⚠ **Gotcha — `dotnet run` ignores `ASPNETCORE_ENVIRONMENT`.** The `Properties/launchSettings.json`
profile sets `Development` and wins over the shell's variable. Pass `--no-launch-profile` whenever the
environment matters (`Testing` for the journey).

⚠ **Gotcha — a seeded club has no Clerk organization.** `--seed` creates `early-eagles` without a
`ClerkOrganizationId`, so `/me` gives everyone `tenantRole: null` there ("Not a member of this club
yet"). Roles appear once the club is linked to a Clerk organization through the webhook (P0-036).

To try the admin pages locally without the webhook, link the seeded club to a Clerk organization
you're an `org:admin` of, by hand (copy the `org_…` id from the Clerk dashboard → Organizations):

```bash
docker exec early-eagles-postgres-1 psql -U postgres -d earlyeagles -c   "update tenants set clerk_organization_id = 'org_…' where slug = 'early-eagles' and clerk_organization_id is null"
```

The API reads the tenant on every request, so no restart is needed. Sign out and in again so the
token carries the organization; `/account` should then say "Club admin" and the menu shows **Club
desk**. The token names only the session's *active* organization: if `/account` still says "Not a
member", turn off **Allow personal accounts** in Clerk (Configure → Organizations) so sign-in asks
you to pick one. Your own account isn't in `tenant_members`, so the desk lists you as "Unnamed
member".

**First Phase 1 surface (P1-014).** The "This Sunday" card at the top of `/`
([`this-sunday-card.tsx`](../apps/web/components/home/this-sunday-card.tsx)) follows the same pattern.
The API lists one ISO week at a time and leaves "this week" to the device, so the card asks for this
week (`isoWeekOf(now)`), then next week if every session in this week has already started. It shows
the earliest session still to come, cancelled ones included, then reads `GET /sessions/{id}` for the
tally and your own answer. A tap sends `PUT /sessions/{id}/rsvp` and updates the card straight away
(optimistic). A refusal puts the old answer back; 409 means answers are closed. The date maths is in
[`lib/sessions/next-session.ts`](../apps/web/lib/sessions/next-session.ts), as pure functions.

⚠ **Gotcha — `/` calls the API in every browser test.** Specs that don't stub `/api/sessions` get the
echo API's JSON object instead of a list. `isSessionList` treats that as an error, so the card shows
"Couldn't reach the club right now." instead of crashing. Stub the route (`page.route(url =>
url.pathname === "/api/sessions", …)`) when a test needs a real card. Fix the clock with
`page.clock.setFixedTime`, not `install`, so animations and TanStack timers keep running.

**Dues on the card (P1-016).** [`DuesStrip`](../apps/web/components/home/dues-strip.tsx) reads
`myPayment` from the same `GET /sessions/{id}` answer, so it needs no extra request. Reporting posts
`{ senderName, reference }` to `/sessions/{id}/payment-report` and then refetches the session rather
than guessing the new state. Dues are tracked, not collected: the member pays by Zelle outside the
app, and the form only records that they did.

**The admin's dues desk (P1-017).** [`/admin`](../apps/web/app/admin/page.tsx) is the first admin
page. [`AdminGate`](../apps/web/components/admin/admin-gate.tsx) shows it only when `/me` says
`tenantRole: "tenant-admin"`. That check is for the screen only: the security boundary stays in the
API, which answers 403 to non-admins whatever the browser shows. The panel loads three weeks of
sessions in parallel (last, this, next), because dues for Sunday arrive on Sunday and the days
after. It opens on the latest session that has started, and confirm and send back each refetch
`GET /sessions/{id}/payments`.

⚠ **Gotcha — swap a stubbed route only after the first load.** A test that re-routes
`/payments` to the "after" answer before the page has fetched the "before" one makes the page load
the "after" list straight away, and the button the test wants never appears. Wait until the row is
visible, then re-route, then click.

---

## 5. Backend — Clean Architecture solution

The backend is **ASP.NET Core 10** in **Clean Architecture**: four source projects with a
strict dependency direction (Domain ← Application ← Infrastructure ← Api) plus three test
projects. It lives entirely under `apps/api`.

```bash
cd apps/api
dotnet new sln --name EarlyEagles --format slnx   # new XML .slnx solution format

# source projects
dotnet new classlib -o src/EarlyEagles.Domain
dotnet new classlib -o src/EarlyEagles.Application
dotnet new classlib -o src/EarlyEagles.Infrastructure
dotnet new web      -o src/EarlyEagles.Api          # minimal-API host

# test projects
dotnet new xunit    -o tests/EarlyEagles.Tests.Unit
dotnet new xunit    -o tests/EarlyEagles.Tests.Integration
dotnet new xunit    -o tests/EarlyEagles.Tests.Acceptance

# add all to the solution (see EarlyEagles.slnx for the /src and /tests folders)
dotnet sln EarlyEagles.slnx add src/**/*.csproj tests/**/*.csproj
```

**Wire the dependency direction with project references only:**

- `Application` → references `Domain`
- `Infrastructure` → references `Application`
- `Api` → references `Application` **and** `Infrastructure`
- Each test project → references the projects it tests

▶ Reference: [`apps/api/EarlyEagles.slnx`](../apps/api/EarlyEagles.slnx)

**The dependency rule is enforced by a test**, not just convention — Domain must not depend
on Application or Infrastructure, Application must not depend on Infrastructure. This uses
**NetArchTest** in the Unit project:

▶ Reference: [`CleanArchitectureRulesTests.cs`](../apps/api/tests/EarlyEagles.Tests.Unit/Architecture/CleanArchitectureRulesTests.cs)

**So is the audit rule** ("every state change writes an audit row"). `AuditBehavior` audits
every `ICommand`, so the rule holds as long as state only changes through commands.
[`AuditCoverageRulesTests.cs`](../apps/api/tests/EarlyEagles.Tests.Unit/Architecture/AuditCoverageRulesTests.cs)
fails the build when:

- a Mediator message is neither a command nor a query (a plain `IRequest` skips the audit),
- a query handler takes a write port (a repository or `IUnitOfWork`), or
- anything in the API host depends on a write port instead of sending a command.

The Unit project references the Api project for that last rule.

Each source project has an `AssemblyMarker.cs` (an empty public marker type) so tests and DI
can reference the assembly by `typeof(AssemblyMarker).Assembly`.

**Application-layer packages** (per [ADR-0007](./adr/0007-mediator-mapperly-supersede-mediatr-automapper.md) —
`martinothamar/Mediator` + Mapperly replace MediatR + AutoMapper, both MIT-licensed):

```xml
<PackageReference Include="Mediator.Abstractions" Version="3.0.*" />
<PackageReference Include="Mediator.SourceGenerator" Version="3.0.*" PrivateAssets="all" />
<PackageReference Include="FluentValidation" Version="12.1.1" />
<PackageReference Include="FluentValidation.DependencyInjectionExtensions" Version="12.1.1" />
<PackageReference Include="Riok.Mapperly" Version="4.3.1" PrivateAssets="all" />
```

▶ Reference: [`EarlyEagles.Application.csproj`](../apps/api/src/EarlyEagles.Application/EarlyEagles.Application.csproj)

---

## 6. Backend — shared build rules & quality gates

Instead of repeating settings in every `.csproj`, a single **`Directory.Build.props`** at
`apps/api/` applies to every project under it. This is what makes the build strict.

Key settings:

```xml
<TargetFramework>net10.0</TargetFramework>
<LangVersion>latest</LangVersion>
<Nullable>enable</Nullable>
<ImplicitUsings>enable</ImplicitUsings>
<TreatWarningsAsErrors>true</TreatWarningsAsErrors>   <!-- warnings fail the build -->
<EnforceCodeStyleInBuild>true</EnforceCodeStyleInBuild>
<AnalysisLevel>latest-Recommended</AnalysisLevel>
<Deterministic>true</Deterministic>
```

Plus **StyleCop.Analyzers** (`1.2.0-beta.556`, `PrivateAssets=all`) applied repo-wide, with a
shared `stylecop.json` linked into every project.

▶ Reference: [`Directory.Build.props`](../apps/api/Directory.Build.props)

⚠ **Gotcha — `TreatWarningsAsErrors` + StyleCop means every file must be clean.** This shapes
everything downstream: XML-doc crefs must resolve, `using`s must be used (a cref-only `using`
trips `IDE0005`), fields follow the repo's no-underscore camelCase convention, one type per
file (`SA1402`), etc. When you add generated code (EF migrations), check it still builds.

---

## 7. Backend — cross-cutting API infrastructure

Before any tenancy work, the API host (`EarlyEagles.Api`) already wires up several
cross-cutting concerns in `Program.cs`. Build these in this order:

1. **Health & readiness endpoints** — `GET /health` (liveness, custom payload with assembly
   version + uptime) and `GET /ready` (readiness, runs registered `IHealthCheck`s).
   ▶ [`HealthEndpoints.cs`](../apps/api/src/EarlyEagles.Api/Health/HealthEndpoints.cs)

   The one readiness check today is the database (P0-026.2):
   [`PostgresHealthCheck`](../apps/api/src/EarlyEagles.Infrastructure/Persistence/PostgresHealthCheck.cs)
   runs `SELECT 1` through the app's own `NpgsqlDataSource`, so in Azure it also proves the Entra
   token works. `Program.cs` registers it with a **5-second timeout**:
   `AddHealthChecks().AddCheck<PostgresHealthCheck>("postgres", timeout: TimeSpan.FromSeconds(5))`.
   The check lives in Infrastructure, which references only
   `Microsoft.Extensions.Diagnostics.HealthChecks.Abstractions`; the API gets the rest from ASP.NET.
   A down database makes `/ready` return **503** while `/health` stays 200, so the platform stops
   routing traffic to the replica but doesn't restart it.

   Where a bus is configured, a second check joins it (P0-026.2.2):
   [`ServiceBusHealthCheck`](../apps/api/src/EarlyEagles.Infrastructure/Messaging/ServiceBusHealthCheck.cs)
   calls `CreateMessageBatchAsync` on the outbox's own sender. That opens the AMQP link to the
   topic with the app's credentials and sends nothing, so a wrong namespace, a missing topic, a
   revoked *Data Sender* role or a dead broker each fail it. `Program.cs` adds it only when
   `DependencyInjection.IsMessageBusConfigured(configuration)` is true. Without a bus there's
   nothing to check; the outbox just logs.

   ⚠ **Gotcha — `/ready` is public.** Health-check descriptions are written to the response, and
   the endpoint has no auth. Return fixed text (`"Database unreachable."`) and attach the exception
   to the result for logs. An exception message would leak host names and auth errors.

   ⚠ **Gotcha — Npgsql's connect timeout is 15 s.** Without the registration timeout, a probe
   against an unresponsive host hangs past the platform's probe deadline.
   **Telemetry (P0-089.1).** `builder.AddTelemetry()` ([`Observability/TelemetryExtensions.cs`](../apps/api/src/EarlyEagles.Api/Observability/TelemetryExtensions.cs))
   sets up OpenTelemetry with service name `early-eagles-api` and the same `1.0.0+<commit>` version
   `/health` reports (shared through `ApplicationInfo`). Where telemetry goes depends on configuration:

   | Setting | Exporter | Where |
   |---|---|---|
   | `APPLICATIONINSIGHTS_CONNECTION_STRING` (`environment.bicep` passes `appi.outputs.connectionString`) | Azure Monitor distro (traces, metrics, `ILogger` logs) | Azure |
   | `OTEL_EXPORTER_OTLP_ENDPOINT` | OTLP | local: `docker compose --profile otel up -d` → Jaeger on http://localhost:16686 |
   | neither | none (collected and dropped) | tests, plain `dotnet run` |

   Traces cover incoming requests, outgoing HttpClient calls and **Npgsql commands** (`AddNpgsql()`).
   `/health` and `/ready` are filtered out, because the platform probes them every few seconds. The
   database check under a filtered `/ready` isn't sampled either, since a filtered request still
   creates an unrecorded parent span. Verified against Jaeger: request spans, the outbox poller's
   `postgresql` spans with `db.query.text`, and the service version. The `db.npgsql.data_source` tag
   carries the connection string **without the password**.

   **Who a request was for (P0-089.2).** [`TelemetryEnrichmentMiddleware`](../apps/api/src/EarlyEagles.Api/Observability/TelemetryEnrichmentMiddleware.cs)
   runs straight after tenant resolution and tags the request span with `tenant.id` and
   `tenant.slug`, plus `user.id` from the principal's `sub` claim once Clerk signs requests in
   (P0-035). Only identifiers are tagged, never names or emails. In App Insights that makes "every
   slow request for one club" a single filter. [`TelemetryEnrichmentTests`](../apps/api/tests/EarlyEagles.Tests.Integration/Observability/TelemetryEnrichmentTests.cs)
   listen to the `Microsoft.AspNetCore` activity source directly, and a test-only `IStartupFilter`
   signs a request in with a `sub` claim. With the middleware removed, the two positive tests fail.

   **Logs per tenant (P0-090).** The same middleware opens a logging scope around the rest of the
   request with `TenantId`, `TenantSlug` and `UserId`. Every log line written during the request, from
   any class, carries them. Outside Development, the console writes **one JSON object per line**
   (`AddJsonConsole`, `IncludeScopes`, UTC timestamps). Container Apps forwards stdout to Log
   Analytics, and the OpenTelemetry log exporter has `IncludeScopes = true`, so in both places the
   tenant is an ordinary queryable field. This uses .NET's built-in logging rather than **Serilog**,
   which the task named: the OpenTelemetry/App Insights pipeline already carries `ILogger` logs, and
   a second logging framework would add a sink to keep in step for no new capability (Implementation
   Plan, "Logging without Serilog"). [`TenantLogScopeTests`](../apps/api/tests/EarlyEagles.Tests.Integration/Observability/TenantLogScopeTests.cs)
   sends a real tenant request through Mediator and finds `TenantId` / `TenantSlug` on the
   `LoggingBehavior` line.

   ⚠ **Gotcha — the distro already instruments ASP.NET Core and HttpClient.** Adding them again
   alongside `UseAzureMonitor()` would double-count. `AddTelemetry` adds them by hand only when the
   distro is off, and applies the probe filter to the distro's instrumentation through
   `Configure<AspNetCoreTraceInstrumentationOptions>`. The OTLP exporter and Npgsql instrumentation
   are pinned to the distro's OpenTelemetry 1.15 line.

2. **OpenAPI + Swagger UI** — `Microsoft.AspNetCore.OpenApi` generates the doc;
   `Swashbuckle.AspNetCore.SwaggerUI` renders it. Gated to non-Production. Document
   transformers advertise the Clerk bearer scheme and the tenant subdomain contract. An operation
   transformer adds the `Bearer` security requirement to every endpoint that requires authorization
   (P0-027.3): Microsoft.AspNetCore.OpenApi does **not** do that by itself.
   ▶ [`EarlyEagles.Api.csproj`](../apps/api/src/EarlyEagles.Api/EarlyEagles.Api.csproj), `OpenApi/`
3. **Global exception handling** — RFC 7807/9110 ProblemDetails via `IExceptionHandler`
   implementations (`AddExceptionHandling()` / `UseExceptionHandler()`).
   ▶ [`ExceptionHandling/`](../apps/api/src/EarlyEagles.Api/ExceptionHandling/)
4. **Application + Infrastructure DI** — `AddApplication()` registers the source-generated
   Mediator (scoped) with a pipeline of `[Logging, Audit, Validation, Transaction]` and
   FluentValidation validators; `AddInfrastructure(configuration)` registers tenancy, EF,
   `IAuditService`, and `IUnitOfWork`.
   ▶ [`Application/DependencyInjection.cs`](../apps/api/src/EarlyEagles.Application/DependencyInjection.cs)

`Program.cs` ends with `public partial class Program { }` so the integration test project can
reference it via `WebApplicationFactory<Program>`.

▶ Reference: [`Program.cs`](../apps/api/src/EarlyEagles.Api/Program.cs)

> **Pipeline order is load-bearing.** `Logging → Audit → Validation → Transaction → handler`.
> Audit sits *outside* the transaction — and `AuditService` writes on its own connection —
> so a command that fails or rolls back still leaves a trail of what was attempted and why.
> Transaction is innermost, so a validation failure throws before a transaction is ever
> opened. Audit and Transaction both apply only to `ICommand`s; queries pass straight through.
> ▶ [`Behaviors/`](../apps/api/src/EarlyEagles.Application/Behaviors/),
> [`EfUnitOfWork.cs`](../apps/api/src/EarlyEagles.Infrastructure/Persistence/EfUnitOfWork.cs)

---

## 8. Multi-tenancy core

This is the heart of the platform. Build it in this exact order — each step is independently
testable.

### 8.1 The ambient tenant context

A request-scoped holder of "which tenant am I serving." Split into a **reader** and a
**setter** interface so feature code cannot mutate the tenant mid-request:

- `ITenantContext` (reader: `IsResolved`, `TenantId`, `Slug`) — Application layer.
- `ITenantContextInitializer` (setter: `Initialize(tenantId, slug)`) — Application layer.
- `TenantContext` implements both; registered once as scoped, both interfaces resolving to
  the same instance. Throws on read-before-resolve and double-initialize.

▶ [`ITenantContext.cs`](../apps/api/src/EarlyEagles.Application/Abstractions/Tenancy/ITenantContext.cs) ·
[`TenantContext.cs`](../apps/api/src/EarlyEagles.Infrastructure/Tenancy/TenantContext.cs)

### 8.2 Subdomain extraction

A pure parser: `<slug>.earlyeagles.club` (any environment) and `<slug>.localhost` (local dev)
→ `slug`. Strips ports, lowercases, IPv6-safe, rejects bare/foreign/nested hosts. Format
validation is deferred to the DB lookup.

▶ [`SubdomainExtractor.cs`](../apps/api/src/EarlyEagles.Infrastructure/Tenancy/SubdomainExtractor.cs)

### 8.3 Resolution middleware

`TenantResolutionMiddleware` runs before handlers: extract subdomain → `ITenantLookup` →
`ITenantContextInitializer.Initialize`. **Enforcement is environment-gated:** in Production a
missing subdomain → `400`, an unknown slug → `404` (both ProblemDetails); outside Production
it stays lenient so `*.localhost`/IP dev hosts work. Infra paths (`/health`, `/ready`,
`/openapi`, `/swagger`) are never gated.

▶ [`TenantResolutionMiddleware.cs`](../apps/api/src/EarlyEagles.Api/Tenancy/TenantResolutionMiddleware.cs)

**The lookup (P0-031.5).** [`EfTenantLookup`](../apps/api/src/EarlyEagles.Infrastructure/Tenants/EfTenantLookup.cs)
reads `tenants` by slug (lowercased; the unique index makes it one indexed read per request). It
bypasses the query filter and opens **its own short-lived context**, like `EfClerkTenantDirectory`:
the request's `ApplicationDbContext` snapshots the tenant when it's created, so it must not be
created before resolution. A **deactivated** tenant doesn't resolve (its subdomain answers like an
unknown one: 404 in Production); past-due and suspended tenants still resolve, so the app can tell
them why they're limited. No cache yet.

### 8.4 The `/whoami` proof endpoint

A tiny tenant-scoped endpoint that echoes the resolved `ITenantContext`. It exists purely to
make subdomain→tenant resolution observable end-to-end.

▶ [`TenancyEndpoints.cs`](../apps/api/src/EarlyEagles.Api/Tenancy/TenancyEndpoints.cs)

### 8.5 Clerk webhooks — signed, tenant-agnostic (P0-036.1, P0-037)

Clerk tells the platform about new organizations (tenants), memberships and users by webhook, so
`POST /api/webhooks/clerk` is how tenants get provisioned. Anyone on the internet can call it,
so it accepts a request only when it carries a valid **Svix signature**, the scheme Clerk signs
with:

1. **Read the raw body** (at most 1 MB, otherwise 413). The signature covers the exact bytes, so
   nothing parses them first.
2. **Verify** ([`SvixWebhookVerifier`](../apps/api/src/EarlyEagles.Infrastructure/Identity/SvixWebhookVerifier.cs)):
   - compute HMAC-SHA256 over `{svix-id}.{svix-timestamp}.{body}`, keyed with the base64 after
     `whsec_`;
   - compare it in constant time against each `v1,<base64>` entry in `svix-signature` (there are
     several during a secret rotation);
   - reject a timestamp more than 5 minutes from now, so a captured request can't be replayed.

   On failure the endpoint returns 400 without saying why. The reason goes to the log (EventId 1401).
3. **Read `type`** from the JSON (400 if missing). Every type is acknowledged with 200 for now. Any
   non-2xx makes Svix retry with backoff for days, so unhandled types must still succeed.
   Handlers so far: `organization.created` → tenant (P0-036.2) and `organizationMembership.created`
   → member (P0-036.3), both below. Next: user created/updated → profile (.4/.5).

The path is on `TenantResolutionMiddleware`'s allow-list (`/api/webhooks`): Clerk calls the bare
API host, so in Production the tenant gate would otherwise answer 400. The tenant comes from the
payload's organization id instead. The endpoint isn't in the OpenAPI document.

| Setting | Where it comes from |
|---|---|
| `Clerk:WebhookSigningSecret` (`Clerk__WebhookSigningSecret`) | Clerk dashboard → Webhooks → endpoint → *Signing Secret*. Locally: `dotnet user-secrets set Clerk:WebhookSigningSecret whsec_… --project apps/api/src/EarlyEagles.Api`. In Azure: a Key Vault secret reference (with P0-035.1). |

Unset → the endpoint answers **503** and processes nothing (EventId 1403), so the API still boots
without Clerk. Set but malformed (not `whsec_<base64>`) → the host **fails at startup**
(`ValidateOnStart`), rather than rejecting every delivery later.

Tests: [`SvixWebhookVerifierTests`](../apps/api/tests/EarlyEagles.Tests.Unit/Identity/SvixWebhookVerifierTests.cs)
starts from the example in Svix's own documentation, so the implementation is checked against the
scheme rather than against itself. It also covers secret rotation, tampering, a wrong key, replay
and malformed headers.
[`ClerkWebhookEndpointTests`](../apps/api/tests/EarlyEagles.Tests.Integration/Webhooks/ClerkWebhookEndpointTests.cs)
covers the HTTP behaviour, including Production on the bare host. Mutation check: removing
`/api/webhooks` from the allow-list fails that test.

**`organization.created` → a tenant (P0-036.2).** Clerk org = tenant, so a new organization
provisions a tenant row linked by `tenants.clerk_organization_id` (unique, nullable for seed data).
[`ClerkWebhookDispatcher`](../apps/api/src/EarlyEagles.Api/Webhooks/ClerkWebhookDispatcher.cs):

1. Reads `data.id`, `data.slug` and `data.name`, and checks them with `Tenant.IsValidSlug` /
   `IsValidDisplayName`. Since P2-010.1 a valid slug is also not one of the platform's own names
   ([`ReservedSlugs`](../apps/api/src/EarlyEagles.Domain/Tenants/ReservedSlugs.cs): `www`, `api`,
   `admin`, `login`, `status`, the brand…). An organization called `admin` is acknowledged and
   skipped, like any other unusable slug. Before adding a name to the list, check that no live club
   already has it: the rule applies when a slug is chosen, not when a club is loaded.

   **Suggesting a slug (P2-010.3).** [`SlugSuggestion.From`](../apps/api/src/EarlyEagles.Domain/Tenants/SlugSuggestion.cs)
   turns a club's name into a slug to offer:
   - Accents are folded (`Café` → `cafe`), and `ß`/`æ`/`ø`/`ł`/`&` are spelled out.
   - Every other run of characters becomes one hyphen.
   - Long names are cut at a word boundary to fit 63.
   - A leading digit gets `club-` first (`club-24-hour-shuttlers`). A reserved or one-letter result
     gets `-club` after (`admin-club`).
   - A name with no Latin letters or digits (Bangla only) gives `null`, and the owner types one.

   `Numbered(slug, n)` gives the next thing to offer when a slug is taken (`eagles-2`), still within
   63. A fixed-seed test feeds 5,000 random names through both and checks that every result passes
   `Tenant.IsValidSlug`.

   **Is this subdomain free? (P2-010.4)** `GET /slugs/{slug}` (from the browser, `/api/slugs/…`)
   answers `{ slug, status, suggestion }`. `status` is `Free`, `Invalid`, `Reserved` or `Taken`.
   `suggestion` is a free slug to offer when the status isn't `Free`: `alpha-2`, `admin-club`, or one
   built from the input. Send the club's name URL-encoded to get a slug for it: `Beta Badminton & Co!`
   → `Invalid` with `beta-badminton-and-co`. Anonymous, and on the middleware's tenant-agnostic list
   next to `/health` and the webhooks, so it works on the bare domain in Production. Every club row
   counts as taken, active or not. Not rate-limited yet (P2-010.6).

   ⚠ **Gotcha — enums go out as numbers unless told otherwise.** A response record's enum property
   needs `[property: JsonConverter(typeof(JsonStringEnumConverter<T>))]`, as every other response
   here has. Without it the web app gets `"status":3`. Test the raw body for the word.
2. Asks [`IClerkTenantDirectory`](../apps/api/src/EarlyEagles.Application/Abstractions/Tenancy/IClerkTenantDirectory.cs)
   (a platform-level read across tenants) which tenant the organization already is, and whether
   another tenant owns the slug.
3. **Sets the ambient tenant** to that tenant: a new v7 id, or the linked one. Then it sends
   `ProvisionTenantCommand`. The command runs *as* the tenant it creates, so `AuditBehavior` files
   its audit row in that tenant's own log, as its first entry. That row is written after the
   tenant row commits, which the `audit_events → tenants` foreign key requires.

| Outcome | Response | Why |
|---|---|---|
| created / renamed | 200, log 1404 | redeliveries rename at most; the slug (the tenant's address) never changes |
| invalid slug, blank name, missing fields, slug owned by another tenant | **200**, log **1405 (Error)** | a retry would fail the same way; someone has to look |
| database failure | 500 | Svix retries with backoff |

⚠ **Gotcha — the DbContext snapshots the tenant when it's created.** `ApplicationDbContext` reads
`ITenantContext` in its constructor. The directory first used the request's context, *before* the
dispatcher set the tenant, so the context was pinned to "no tenant". On a redelivery the command
then couldn't see its own row through the query filter, inserted it again, and hit the unique index
(500). The directory now opens its own short-lived context, as `AuditService` does. As a backstop,
`EfTenantRepository.FindAsync` throws if the context's tenant isn't the one asked for. Rule: **set
the tenant before anything in the request touches `ApplicationDbContext`.**

⚠ **Gotcha — hand-written, not the Svix SDK.** The `Svix` NuGet package is a full API client; only
its 40-line verification is needed. If Clerk ever moves to the *Standard Webhooks* header names
(`webhook-id`, `webhook-timestamp`, `webhook-signature`), the algorithm is identical and only the
header names change.

**Members (P0-036.3).** A Clerk organization membership is a `tenant_members` row, keyed by
`(tenant_id, clerk_user_id)`, so the same person is a separate member in each club.
[`AddTenantMemberCommand`](../apps/api/src/EarlyEagles.Application/TenantMembers/AddTenantMemberCommand.cs)
inserts the member, or on a redelivery sets the role to whatever Clerk sent: Clerk owns the role.
Like `ProvisionTenantCommand`, it refuses to run unless the ambient tenant is the member's tenant,
so the audit row lands in that club's log. `EfTenantMemberRepository` has the same
context-snapshot guard as `EfTenantRepository` (see the gotcha above).

The dispatcher reads `data.organization.id`, `data.public_user_data.user_id` and `data.role`, looks
the tenant up with `IClerkTenantDirectory.FindTenantAsync`, sets the ambient tenant and sends the
command. Roles go through [`ClerkOrganizationRoles`](../apps/api/src/EarlyEagles.Infrastructure/Identity/ClerkOrganizationRoles.cs):
only `org:admin` (or the legacy `admin`) becomes `TenantAdmin`; custom roles, a missing role, or a
typo become `Member`. An unrecognised role must never widen access.

| Outcome | Response | Why |
|---|---|---|
| added / role updated | 200, log 1406 | Clerk owns the role; a redelivery overwrites ours |
| missing organization or user id, user id too long | **200**, log **1407 (Error)** | a retry would fail the same way |
| organization has no tenant yet | **503**, log 1408 (Warning) | Svix retries with backoff |
| database failure | 500 | Svix retries |

⚠ **Gotcha — Svix doesn't guarantee delivery order.** Creating an organization in Clerk also
creates the creator's admin membership, and the two webhooks race. If the membership wins, there
is no tenant to add it to. Answering 200 would lose the club's first admin for good, so the
endpoint answers 503 and Svix tries again a few seconds later, by which time the tenant exists.
Repeated 1408 warnings for the same organization mean it was never provisioned: look for its 1405.

**Profiles (P0-036.4–.5).** There is no platform-wide `users` table. A Clerk user exists before
joining any club, but nothing outside a tenant may hold domain data, and every audit row belongs
to a tenant. So the profile (display name, email, avatar URL) lives on `TenantMember`, one copy per
club. `TenantMember.UpdateProfile` takes whatever Clerk holds and replaces the whole profile. It
trims each value; a blank value, one longer than its column, or an "email" without `@` (phone-OTP
users have a phone number as their identifier) becomes `null`. Values are dropped, never truncated
or thrown: the profile is cosmetic, and it must never fail a membership. Migration
`AddTenantMemberProfile` adds the three nullable columns (expand-only).

The membership event seeds the profile from `data.public_user_data`: `first_name` + `last_name`
become the display name, `identifier` the email, `image_url` the avatar. It seeds **new members
only**. Svix may redeliver a membership event after a `user.updated` has already changed the
profile, and the older payload must not win. `user.created` is acknowledged and stores nothing:
the user isn't in a club yet, so there is no row to write.

`user.updated` goes to every club the user is in. `IClerkTenantDirectory.FindTenantsOfUserAsync`
lists them, and the dispatcher sends one
[`UpdateTenantMemberProfileCommand`](../apps/api/src/EarlyEagles.Application/TenantMembers/UpdateTenantMemberProfileCommand.cs)
per tenant, each in a **fresh DI scope**. A scope's ambient tenant can be set only once, and the
DbContext snapshots it when it's created, so one scope can't serve two tenants. Each club's audit
row lands in that club's own log. The email is the entry in `email_addresses` whose `id` matches
`primary_email_address_id`; if there is none (phone-only), the email is cleared.

| Outcome | Response | Why |
|---|---|---|
| patched / unchanged / not a member (per tenant) | 200, log 1409 | a member who left in between is never re-added |
| user in no club | 200 | nothing to patch |
| missing or oversized user id | **200**, log **1410 (Error)** | a retry would fail the same way |
| database failure in any tenant | 500 | Svix redelivers the whole event; tenants already patched report `Unchanged` |

### 8.6 Clerk session tokens — JWT bearer (P0-035.2)

The browser signs in with Clerk and sends its **session token** as `Authorization: Bearer …`.
The API checks it with ASP.NET Core's own `Microsoft.AspNetCore.Authentication.JwtBearer`; no Clerk
SDK is needed (P0-035.1's `Clerk.Net.SDK` is only for calling Clerk's Backend API, which nothing
does yet). [`ClerkJwtBearerOptionsSetup`](../apps/api/src/EarlyEagles.Api/Authentication/ClerkJwtBearerOptionsSetup.cs)
follows Clerk's *manual JWT verification* guide:

| Check | How |
|---|---|
| RS256 signature from the instance's keys | `Authority` = the issuer; keys come from its OIDC discovery document and refresh on rotation. Only `RS256` is accepted (an HMAC-signed token is refused) |
| `iss` | must equal `Clerk:Issuer` |
| `exp` / `nbf` | 5 s clock skew, as Clerk's SDKs use (session tokens live 60 s) |
| `azp` | must be one of `Clerk:AuthorizedParties` **when present**. Clerk omits it when the browser sent no `Origin`. Session tokens have **no `aud`**, so audience validation is off; `azp` is the CSRF guard in its place |
| `sts` | `pending` (sign-in tasks unfinished, e.g. no organization chosen) is refused, as Clerk's SDKs treat it as signed out |

Claims keep their JWT names (`MapInboundClaims = false`): `sub` is the user id (and the principal's
`Name`), `sid` the session. `UseAuthentication` / `UseAuthorization` run after tenant resolution
and **before** `TelemetryEnrichmentMiddleware`, which reads `sub` for `user.id`.

| Setting | Where to find it |
|---|---|
| `Clerk:Issuer` (`Clerk__Issuer`) | the instance's Frontend API URL: `https://clerk.earlyeagles.club` (prod) or `https://<name>.clerk.accounts.dev` (dev). Not secret |
| `Clerk:AuthorizedParties:0..n` (`Clerk__AuthorizedParties__0`) | the web origins, e.g. `http://localhost:3000`, `https://earlyeagles.club`. Not secret |

Issuer unset → the scheme returns *no result* for every request, so the API boots without Clerk
and `[Authorize]` endpoints answer 401. Issuer not `https://host` (path, trailing slash, `http`) or
an `AuthorizedParties` entry that isn't a bare origin → the host **fails at startup**. An issuer
set with no authorized parties refuses every token that carries `azp`.

**The journey test's own key (P1-029.1).** `Clerk:TestSigningKey` (`Clerk__TestSigningKey`) holds
an RSA **public** key as a JWK (`{"kty":"RSA","kid":…,"n":…,"e":…}`). When set, the bearer setup
trusts it in place of the keys it would discover from the issuer, so the full-stack Playwright
journey can sign its own session tokens with no Clerk account. Everything else is unchanged: the
issuer string must still match `iss` (it is never fetched), and lifetime, `azp` and pending-session
checks still apply. [`ClerkTestSigningKey`](../apps/api/src/EarlyEagles.Api/Authentication/ClerkTestSigningKey.cs)
**stops startup** if the key is set in any environment but `Testing` (`ASPNETCORE_ENVIRONMENT=Testing`,
exact name; not even Development), without `Clerk:Issuer`, or as anything but a public RSA key (a
private part `d`/`p`/`q`, an EC or `oct` key, or bad JSON). The bearer setup checks the environment
again and ignores the key outside `Testing`, so it never relies on startup validation alone. The
journey generates a fresh key pair for each run, so no private key is ever written to the repo
(gitleaks would rightly flag it).

`GET /me` ([`MeEndpoints`](../apps/api/src/EarlyEagles.Api/Authentication/MeEndpoints.cs)) is the
first endpoint that requires a user: it echoes `{ userId, sessionId, organization }`, 401 without a
valid token.

**The active organization (P0-035.3).** A Clerk user can belong to several clubs; the session has
at most one *active* organization.
[`ClerkActiveOrganization.From`](../apps/api/src/EarlyEagles.Api/Authentication/ClerkActiveOrganization.cs)
reads it from the v2 `o` claim (`{ id, slg, rol, per, fpm }`, a JSON object) and falls back to v1's
`org_id` / `org_slug` / `org_role`. No active org, no `id`, or an `o` that isn't an object → `null`.

⚠ **Gotcha — v2 drops the role prefix.** In a v2 token `o.rol` is `admin`, but webhooks and v1
tokens say `org:admin`. `From` adds the `org:` prefix back so one mapping
(`ClerkOrganizationRoles`) serves both.

**The role in this club (P0-038.1).** [`TenantRoleClaimsTransformation`](../apps/api/src/EarlyEagles.Api/Authentication/TenantRoleClaimsTransformation.cs)
(an `IClaimsTransformation`, scoped, runs inside `UseAuthentication` after tenant resolution)
adds `ee_tenant_role` = `tenant-admin` | `member` **only when the session's active organization is
the request tenant's Clerk organization** (`ITenantContext.ClerkOrganizationId`, filled by
`EfTenantLookup`). Otherwise an admin of club A would be an admin on club B's subdomain. Another
club's org, no active org, or a tenant not linked to Clerk → no role claim. The role comes from
the token, not `tenant_members`: Clerk owns roles and the token is at most 60 s old. `/me` shows it
as `tenantRole`.

⚠ **Gotcha — a token can carry any claim.** Clerk lets the instance add custom session claims, so a
token could arrive with its own `ee_tenant_role: tenant-admin`. The bearer handler drops that
claim on validation; only the transformation grants it. A test pins this.

**Policies (P0-038.2).** [`TenantPolicies`](../apps/api/src/EarlyEagles.Api/Authentication/TenantPolicies.cs):
`TenantMember` (role `member` or `tenant-admin`) and `TenantAdmin` (`tenant-admin`), both on top of
an authenticated user. Guard an endpoint with `.RequireAuthorization(TenantPolicies.Admin)`. No
token → **401**; signed in without the role (another club, no active org, plain member on an
admin endpoint) → **403**.

**Testing without Clerk.** [`ClerkJwtAuthenticationTests`](../apps/api/tests/EarlyEagles.Tests.Integration/Authentication/ClerkJwtAuthenticationTests.cs)
signs tokens with a local RSA key and swaps the bearer options' `ConfigurationManager` for a
`StaticConfigurationManager` holding that key: only key discovery is faked. Covered: valid → 200
with the claims; no token, wrong key (same `kid`), HMAC, expired, not yet valid, wrong issuer,
foreign `azp`, pending session → 401; no `azp` → 200; no issuer → 401 while `/health` still
answers; five malformed settings → startup failure. Mutating the issuer, `azp` or `sts` check each
fails its test.

---

### 8.7 Stripe webhooks — signed, tenant-agnostic (P0-043.1, P0-044)

Stripe reports subscription changes (checkout completed, subscription updated, invoice failed) by
POSTing events to `POST /api/webhooks/stripe`. Like Clerk's endpoint (§8.5), it is anonymous, not
in the OpenAPI document, and on the tenant-resolution allow-list: Stripe calls the bare API host,
and the tenant will come from the Stripe customer (P0-045.2). Stripe only bills tenants for their
subscription. Member dues are never collected through it.

Steps for each delivery:

1. `Stripe:WebhookSigningSecret` unset → **503** (nothing is processed). A secret that isn't
   `whsec_…` stops the API at startup.
2. Read the raw body, capped at 1 MB → **413** beyond that. `WebhookBody` is shared with the Clerk
   endpoint.
3. [`StripeWebhookVerifier`](../apps/api/src/EarlyEagles.Infrastructure/Billing/StripeWebhookVerifier.cs)
   runs Stripe.net's `EventUtility.ValidateSignature`. The `Stripe-Signature` header (`t=…,v1=…`)
   must hold an HMAC-SHA256 of `"{t}.{body}"` under the secret, with `t` within 300 s of now (the
   clock is `TimeProvider`, so tests can move it). Any failure → **400 "Invalid webhook
   signature"**; the reason is logged, not returned.
4. Only then is the body parsed. A signed body that isn't an event (no `id`, `type` or
   `api_version`) → **400 malformed**. A signed event from another **API release train** than
   the SDK's → **400** naming the version the endpoint expects, logged as an error.
5. Otherwise the event is logged (type, id, live mode), handed to `StripeWebhookDispatcher`, and
   acknowledged with **200** unless the dispatcher throws (a database fault → 500 → Stripe
   retries). Event types it doesn't handle yet are acknowledged too.

Stripe retries anything that isn't 2xx for up to three days, so a refusal only drops the event
for good once those retries run out.

**The tenant's Stripe ids (P0-045.1).** `tenants.stripe_customer_id` (`cus_…`) and
`stripe_subscription_id` (`sub_…`) are nullable, ≤ 255 characters, and unique, so one Stripe
customer can never pay for two clubs. They change only through `Tenant.LinkStripeSubscription`.
Linking the ids already recorded returns `false`, so a redelivered checkout does nothing. A new
subscription for the same customer replaces the old one (resubscribing after a cancellation). A
different customer, or a deactivated tenant, throws.

**`checkout.session.completed` → `SubscriptionStarted` (P0-043.2).** Which tenant paid? Stripe
knows only what we gave it. The platform sets the Checkout Session's **`client_reference_id` to
the tenant id** when it creates the session (P2-008), and Stripe returns it on the completed
session. Later events (`customer.subscription.*`, invoices) don't carry it, which is why the
customer id is stored on the tenant: they find the tenant by customer (P0-045.2).

The dispatcher ignores sessions whose `mode` isn't `subscription`. For the rest:

1. `IBillingTenantDirectory` (its own context, ignoring the query filter, like the Clerk
   directory) checks that the tenant exists, isn't deactivated, and isn't already billed to
   another customer.
2. It sets the ambient tenant and sends `StartTenantSubscriptionCommand`. The audit row lands in
   that tenant's log.
3. The handler calls `Tenant.LinkStripeSubscription`, which raises `SubscriptionStarted`. On save,
   the outbox interceptor stages it in the same transaction as the new ids.

A redelivery links nothing new, so nothing is raised or queued. A session that can't be matched
(no or unknown `client_reference_id`, missing ids, a deactivated tenant, another customer) is
logged as an **error** (event 1606) and acknowledged: someone paid and no club recorded it, and
three days of retries wouldn't change that.

**`invoice.payment_failed` → `PaymentFailed` (P0-043.4).** An invoice names the customer, not the
tenant, so `IBillingTenantDirectory.FindByStripeCustomerAsync` finds the tenant by the
`stripe_customer_id` recorded at checkout (the column is unique, so at most one matches). An
active tenant moves to **PastDue** through `RecordTenantPaymentFailureCommand` →
`Tenant.RecordPaymentFailure`, which raises `PaymentFailed` into the outbox. Stripe retries a
failing payment several times and sends this event after each attempt. Only the first one moves
the tenant: a tenant that is already past due raises nothing.

An unknown customer, or a tenant that is suspended or deactivated, is logged as an **error**
(event 1608) and acknowledged. Suspension and reactivation after payment are not handled here.
They come with the subscription events below.

**`customer.subscription.*` → suspend, reactivate, end (P0-043.3).** These events also name the
customer, so the tenant is found the same way. What happens depends on the event and the
subscription's `status`:

| Event / status | Tenant change | Raises |
|---|---|---|
| `updated`, `resumed` with `active` or `trialing` | PastDue or Suspended → Active | `SubscriptionReactivated` |
| `updated`, `paused` with `unpaid` or `paused` | Active or PastDue → Suspended | `SubscriptionSuspended` |
| `deleted` (any status) | forgets the subscription, plan → Free, status → Active | `SubscriptionEnded` |
| `updated` with `past_due` | nothing: `invoice.payment_failed` already did it, and names the invoice | — |
| `updated` with `incomplete`, `incomplete_expired`, `canceled` | nothing: an incomplete subscription never reached the tenant, and a cancel arrives as `deleted` | — |
| `created` | no status change: `checkout.session.completed` links it, and is the only event that names the tenant. Sets the plan (below) | — |

All three run through one `ChangeTenantSubscriptionCommand`, audited in the tenant's log. **Only
the tenant's current subscription counts.** After a tenant resubscribes, Stripe still sends
events about the old subscription (its deletion, for one); the dispatcher compares the id with
`stripe_subscription_id` (now part of `BillingTenant`) and logs event 1610 at Information
instead of running the command. The `Tenant` methods check it too, so a redelivered `deleted`
— the subscription id is already cleared — changes nothing either way. Ending keeps the customer
id, so a later checkout bills the same customer.

The tenant ends **Active on Free** rather than suspended: the free plan costs nothing, so there is
nothing to owe. Mapping a price to Pro or Enterprise is P0-045.2. Stripe doesn't promise event
order; a late `updated` for a subscription that has since been deleted no longer matches the
current subscription and is ignored. An unknown customer or a deactivated tenant is logged as an
**error** (event 1611) and acknowledged.

**Price → plan (P0-045.2).** `customer.subscription.created`, `updated`, `paused` and `resumed`
also carry the subscription's items, each with a price. `Stripe:Prices` maps price ids to plans:

```bash
# appsettings, user-secrets or the environment; price ids are not secret
Stripe__Prices__price_1QAbc=Pro
Stripe__Prices__price_1QXyz=Enterprise
```

The dashboard prices come with the Stripe account (P0-042.*), so the map is empty until then and
no event changes a plan. The values are bound as **strings** and checked at startup (`Free`, `Pro`
or `Enterprise`, any case; numbers refused): the configuration binder silently drops a dictionary
entry it can't convert, so a typed `Dictionary<string, TenantPlan>` would turn a typo into an
unmapped price with no error.

`IBillingPlanCatalog` (Infrastructure `StripePlanCatalog`) answers per price. With several items,
the highest plan wins, so an add-on price never downgrades. When none of the prices is mapped the
plan stays as it is and event 1613 is logged as an **error**: someone is paying for a price the
platform doesn't know. A known plan runs `ChangeTenantPlanCommand` → `Tenant.ChangeSubscriptionPlan`,
which raises `PlanChanged` (from, to) only when the plan actually changes, and only for the current
subscription. It runs **before** the status command, so one `updated` can move both plan and
status, as two audit rows. `deleted` ignores the price: ending already drops to Free.

**Known gap: `created` usually arrives before `checkout.session.completed`.** Until checkout has
recorded the customer and subscription, `created` finds no tenant and is acknowledged without a
change (event 1611), so a new subscription's plan isn't set until its next `updated`. Closing
this needs the price at checkout time. That means either reading the subscription from Stripe's API
when checkout completes (needs the API key) or having P2-008 put the tenant id in the
subscription's metadata so `created` can find the tenant itself. Recorded in Implementation-Plan
(P0-045.2 row) as a follow-up for P2-008.

Stripe.net is in Infrastructure (it will also call Stripe's API for checkout in Phase 2). It pins
an API version: 53.1.0 reads **`2026-10-28.endive`** events. Version checks compare only the
release-train name (`endive`), so other dates in the same train are accepted.

**Local testing**, once the Stripe account exists (P0-041.2):

```pwsh
stripe listen --forward-to http://localhost:5174/api/webhooks/stripe   # prints a whsec_ secret
dotnet user-secrets set "Stripe:WebhookSigningSecret" "whsec_..." --project apps/api/src/EarlyEagles.Api
stripe trigger checkout.session.completed
```

Until then, the integration tests sign deliveries with Stripe.net's own
`EventUtility.GenerateSignatureHeader`, the same scheme `stripe listen` uses.

⚠ **Gotcha — every delivery gets 400 "Unsupported Stripe API version".** The endpoint in the
Stripe dashboard sends events in its own API version, and Stripe.net refuses events from another
release train. Set the endpoint's API version to the one in the error (Workbench → Webhooks →
endpoint → API version), or upgrade Stripe.net to match. Then the retries go through.

⚠ **Gotcha — `stripe listen` and the dashboard endpoint have different secrets.** The CLI prints
its own `whsec_…` for each session; the dashboard endpoint's secret is on its page. Use the one
that matches whoever is sending.

## 9. Persistence — EF Core, the query filter & migrations

### 9.1 The `ITenantScoped` marker

The single source of truth for "which rows are tenant data": `interface ITenantScoped { Guid TenantId { get; } }`.
Applied to every tenant entity. The `Tenant` aggregate is *self-scoped* (`TenantId => Id`);
`TenantMember` exposes a real `TenantId` column.

▶ [`ITenantScoped.cs`](../apps/api/src/EarlyEagles.Domain/Primitives/ITenantScoped.cs)

A **reflection guard test** asserts every concrete `Entity<>` in the Domain assembly
implements the marker — so a new entity that forgets it fails the build rather than leaking
rows across tenants.

▶ [`TenantScopedMarkerTests.cs`](../apps/api/tests/EarlyEagles.Tests.Unit/Tenancy/TenantScopedMarkerTests.cs)

⚠ **Gotcha — composite key + strongly-typed id + EF.** `TenantMember`'s identity is
`(TenantId, ClerkUserId)`. For the query filter to emit a real `tenant_id =` predicate and
for the FK to exist, those must be **independent mapped columns** — but EF can only map a
value-object key to a *single* converted column. Resolution: `TenantMember` keeps
`Entity<TenantMemberId>` (a test requires it) with scalar `TenantId`/`ClerkUserId` as the
real key, and the value-object `Id` is *derived*. To keep `Id` correct for DB-loaded rows
too, we rely on **EF Core constructor binding**: the private ctor's parameters match the
mapped columns, so EF calls it on materialization. This avoids making `Entity<TId>.Id`
virtual (which would trip `CA2214`, "virtual call in constructor").

▶ [`TenantMember.cs`](../apps/api/src/EarlyEagles.Domain/Tenants/TenantMember.cs)

### 9.2 Packages & the DbContext

Add to **Infrastructure**:

```xml
<PackageReference Include="Microsoft.EntityFrameworkCore" Version="10.0.11" />
<!-- Pin Relational to match: Npgsql 10.0.3 references 10.0.4, which otherwise
     wins assembly resolution and trips MSB3277. -->
<PackageReference Include="Microsoft.EntityFrameworkCore.Relational" Version="10.0.11" />
<PackageReference Include="Microsoft.EntityFrameworkCore.Design" Version="10.0.11" PrivateAssets="all" />
<PackageReference Include="Npgsql.EntityFrameworkCore.PostgreSQL" Version="10.0.3" />
```

`ApplicationDbContext` snapshots `ITenantContext` in its constructor
(`CurrentTenantId = IsResolved ? TenantId : Guid.Empty`) and in `OnModelCreating` loops every
`ITenantScoped` entity, applying a global query filter
`EF.Property<Guid>(e, col) == CurrentTenantId` (`col` = the `TenantId` column, or the PK for
the self-scoped `Tenant`). Unresolved tenant → `Guid.Empty` → tenant-scoped queries read
nothing rather than leak.

▶ [`ApplicationDbContext.cs`](../apps/api/src/EarlyEagles.Infrastructure/Persistence/ApplicationDbContext.cs) ·
[`Persistence/Configurations/`](../apps/api/src/EarlyEagles.Infrastructure/Persistence/Configurations/)

⚠ **Gotcha — the filter must reference the DbContext instance member, not a captured value.**
The EF model is cached per context type, so if the filter closed over a value it would bake
the first request's tenant into every request. Referencing `CurrentTenantId` (a context
member) makes EF re-evaluate it per query. This is verified by a **cross-instance test** that
asserts two contexts with different tenants produce different SQL.

▶ [`TenantQueryFilterTests.cs`](../apps/api/tests/EarlyEagles.Tests.Integration/Persistence/TenantQueryFilterTests.cs)

### 9.3 The write-side guard — `TenantStampingInterceptor`

The query filter only protects **reads**. On insert, nothing yet stopped a handler from
writing a row with the wrong `TenantId` — or none at all. A `SaveChangesInterceptor` closes
that half:

```csharp
public sealed class TenantStampingInterceptor : SaveChangesInterceptor
{
    public override InterceptionResult<int> SavingChanges(
        DbContextEventData eventData, InterceptionResult<int> result)
    {
        Enforce(eventData.Context);
        return base.SavingChanges(eventData, result);
    }
    // SavingChangesAsync does the same — override both.
}
```

`Enforce` walks `ChangeTracker.Entries()`, keeps the `ITenantScoped` ones in
Added/Modified/Deleted state, and resolves the tenant discriminator **the same way the query
filter does** (a `TenantId` property where there is one, the PK for the self-scoped `Tenant`).
Then:

| Situation | Outcome |
|---|---|
| Insert, no tenant id, tenant resolved | **stamped** with the ambient tenant |
| Insert, no tenant id, no tenant resolved | rejected — nothing to stamp from |
| Insert/update/delete naming a different tenant | rejected |
| Update that changes `TenantId` | rejected — rows never move between tenants |
| Any write with an explicit tenant id and no resolved tenant | allowed |

That last row is the write-side twin of `IgnoreQueryFilters()`: migrations, seeding, tenant
provisioning and background jobs run outside a request, so they must name the tenant
themselves. Rejections throw `CrossTenantWriteException` — a bug signal, not a user error,
so it is left unhandled and surfaces as a 500.

The `Tenant` aggregate is exempt on **insert** only: creating a tenant necessarily happens
before that tenant can be ambient. Updates and deletes to it are still constrained.

Register it from `OnConfiguring`, as a **static singleton**:

```csharp
private static readonly TenantStampingInterceptor TenantStamping = new();
private static readonly DomainEventOutboxInterceptor DomainEventOutbox = new();  // see 9.5

protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
{
    optionsBuilder.AddInterceptors(DomainEventOutbox, TenantStamping);
    base.OnConfiguring(optionsBuilder);
}
```

EF calls `OnConfiguring` however the context was built — DI, the design-time factory, or a
test `new`-ing it — so no caller can construct a context without the guard.

▶ [`TenantStampingInterceptor.cs`](../apps/api/src/EarlyEagles.Infrastructure/Persistence/Interceptors/TenantStampingInterceptor.cs) ·
[`CrossTenantWriteException.cs`](../apps/api/src/EarlyEagles.Infrastructure/Persistence/Interceptors/CrossTenantWriteException.cs)

⚠ **Gotchas in this area:**
- Keep the interceptor **stateless** and read the tenant off the context being saved. A
  per-tenant instance would make each `DbContextOptions` distinct and bloat EF's internal
  service-provider cache (EF warns after ~20 providers).
- `ExecuteUpdate` / `ExecuteDelete` never reach `SaveChanges`, so the interceptor cannot see
  them. They *do* honour the global query filter, so they stay inside the ambient tenant
  unless the caller adds `IgnoreQueryFilters()`.
- Changing a **key** property (like `TenantMember.TenantId`) is only legal while the entry is
  `Added`; EF throws the moment you assign it on a tracked, already-persisted entity. That is
  why the "row moves tenants" rule can't be exercised against `TenantMember` today — it will
  matter for the first entity whose `TenantId` isn't part of the key.

### 9.4 Migration tooling

Install `dotnet-ef` as a **local tool** (reproducible in CI):

```bash
cd apps/api
dotnet new tool-manifest                       # creates .config/dotnet-tools.json
dotnet tool install dotnet-ef --version 10.0.11
```

`ApplicationDbContext`'s constructor needs an `ITenantContext`, which the EF CLI cannot
provide — so add a **design-time factory** that supplies an unresolved `TenantContext` and
reads the connection string from `ConnectionStrings__Postgres` (else a placeholder):

▶ [`ApplicationDbContextFactory.cs`](../apps/api/src/EarlyEagles.Infrastructure/Persistence/ApplicationDbContextFactory.cs)

Generate the first migration (it covers **both** tables, because both entities are already
modelled — EF migrations are model deltas, not one-per-table):

```bash
dotnet ef migrations add InitialCreate \
  --project src/EarlyEagles.Infrastructure \
  --startup-project src/EarlyEagles.Infrastructure \
  --output-dir Persistence/Migrations
```

▶ [`Migrations/`](../apps/api/src/EarlyEagles.Infrastructure/Persistence/Migrations/)

Apply and verify against a throwaway Postgres:

```bash
docker run -d --name ee-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_USER=postgres \
  -e POSTGRES_DB=earlyeagles -p 55432:5432 postgres:17
export ConnectionStrings__Postgres="Host=localhost;Port=55432;Database=earlyeagles;Username=postgres;Password=postgres"
dotnet ef database update --project src/EarlyEagles.Infrastructure --startup-project src/EarlyEagles.Infrastructure
docker exec ee-pg psql -U postgres -d earlyeagles -c "\d tenants"
docker exec ee-pg psql -U postgres -d earlyeagles -c "\d tenant_members"
docker rm -f ee-pg
```

You should see `tenants` (`id` PK, unique `slug`, nullable `branding_*`, enum-as-string
`plan`/`status`) and `tenant_members` (composite PK + FK to `tenants(id) ON DELETE CASCADE`).

⚠ **Gotcha — the connection string is a placeholder.** `AddInfrastructure` falls back to a
hardcoded local connection string when `ConnectionStrings:Postgres` is unset. Real
per-environment configuration/secret management is deferred (P0-033.4 / infra).

### 9.5 Domain events → the outbox

An aggregate announces what it did by raising an `IDomainEvent`; something else has to get
that announcement onto the message bus. Publishing it directly from the handler is the
classic **dual write**: the bus call and the database commit can't both be atomic, so a crash
between them either publishes an event for a state change that rolled back, or commits a
state change nobody hears about. The **outbox** removes the second write — the event is
stored as a row in the *same* transaction as the state, and a background poller (P0-050)
delivers it afterwards.

Three pieces:

1. **`IDomainEventDispatcher`** (Application port) — `void Dispatch(Guid tenantId,
   IReadOnlyCollection<IDomainEvent> events)`. Synchronous and void on purpose: it *stages*,
   it does not publish. No bus call, no round trip, nothing to await.
2. **`OutboxDomainEventDispatcher`** (Infrastructure) — maps each event to an `OutboxMessage`
   and `Add`s it to the `ApplicationDbContext` it was constructed over. It never calls
   `SaveChanges`; the rows ride along with whatever transaction the caller already has open.
   The outbox row reuses `IDomainEvent.Id` as its PK, so a message stays traceable to the
   event and a double dispatch of the same instance fails on the unique key instead of
   publishing twice.
3. **`DomainEventOutboxInterceptor`** — on `SavingChanges`, sweeps `ChangeTracker` for
   `IHasDomainEvents`, dispatches each aggregate's buffer, then clears it. Registered from
   `OnConfiguring` *ahead of* `TenantStampingInterceptor`, so the rows it stages still pass
   under the write-side tenant guard.

`IHasDomainEvents` is a non-generic view of the buffer on `AggregateRoot<TId>` — the sweep
can't name a generic base type, so it matches on that interface instead. Raising stays
`protected`; only the aggregate decides what it announces.

Tenant attribution, in order: the aggregate's own `ITenantScoped.TenantId`, else the ambient
tenant (the same fallback the stamping interceptor applies to un-stamped inserts), else throw
— an outbox row belonging to no tenant is never written.

Note the deliberate contrast with `AuditService`, which opens its **own** context on its own
connection so a rolled-back command still leaves a trail. The audit log wants to outlive a
rollback; the outbox must not.

▶ [`IDomainEventDispatcher.cs`](../apps/api/src/EarlyEagles.Application/Abstractions/Messaging/IDomainEventDispatcher.cs) ·
[`OutboxDomainEventDispatcher.cs`](../apps/api/src/EarlyEagles.Infrastructure/Outbox/OutboxDomainEventDispatcher.cs) ·
[`DomainEventOutboxInterceptor.cs`](../apps/api/src/EarlyEagles.Infrastructure/Persistence/Interceptors/DomainEventOutboxInterceptor.cs)

⚠ **Gotchas in this area:**
- Materialise `ChangeTracker.Entries<T>()` before dispatching. Dispatching adds entries to the
  very change tracker you are enumerating.
- Snapshot `DomainEvents` before `ClearDomainEvents()` — it is a read-only *view* over the
  live list, not a copy.
- Serialise the payload against `domainEvent.GetType()`, not the static `IDomainEvent`, or
  every property the event actually carries is silently dropped.
- `OutboxMessage.Create` rejects a non-zero `DateTimeOffset` offset, so the dispatcher
  normalises with `ToUniversalTime()`.

### 9.6 Draining the outbox — `OutboxProcessor`

The dispatcher only ever *writes* rows. `OutboxProcessor` is the `BackgroundService`
that comes along afterwards and reads them back:

```csharp
using var timer = new PeriodicTimer(options.PollInterval);

while (!stoppingToken.IsCancellationRequested)
{
    try
    {
        if (!await timer.WaitForNextTickAsync(stoppingToken)) break;
        await DrainOnceAsync(stoppingToken);
    }
    catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
    catch (Exception exception) { OutboxProcessorLog.PollFailed(logger, exception); }
}
```

One drain = one DI scope: read the pending batch, publish each message through
`IOutboxPublisher`, stamp the outcome on the row, save once. The scope spans the whole drain
rather than just the read, because the messages have to stay **tracked** by the context that
will save their stamps.

```csharp
foreach (var message in pending)
{
    try
    {
        await publisher.PublishAsync(message, cancellationToken);
        message.MarkProcessed(DateTimeOffset.UtcNow);   // leaves the pending index
    }
    catch (Exception exception)
    {
        message.RecordFailure(Describe(exception));     // stays pending, attempt counted
    }
}

await context.SaveChangesAsync(cancellationToken);      // one round trip for the batch
```

Three decisions worth keeping:

- **A failing tick must not end the loop.** Nothing restarts a `BackgroundService` whose
  `ExecuteAsync` returned. Let one exception escape and delivery stops for the rest of the
  process lifetime — silently, because there are no further errors to log after the first.
- **`PeriodicTimer` waits *before* its first tick.** A host that starts and stops inside one
  interval never opens a connection, which is what keeps every `WebApplicationFactory` test
  from touching the database it does not have.
- **The read crosses tenants on purpose.** Each tick takes its own DI scope, so its
  `ApplicationDbContext` has no ambient tenant and the query filter would match *nothing*.
  `PollOnceAsync` opts out with `IgnoreQueryFilters()` — one process delivers for every
  tenant. It is safe here because the processor never answers a request; there is no caller
  to leak to.

Two consequences worth stating out loud:

- **Delivery is at-least-once, on purpose.** The row is stamped only *after* a successful
  publish, so a process that dies in between re-sends on the next tick. A lost event is worse
  than a repeated one, so publishers must tolerate a duplicate.
- **One bad message does not hold up the batch.** It stays pending with `AttemptCount` bumped
  and `LastError` recorded, and the drain moves on — which means later messages can be
  delivered ahead of a failing one, so strict ordering is not preserved across a failure.
  Availability is worth more here than order; dead-lettering poison messages comes with the
  real bus.

The query is shaped to the partial index from the outbox migration
(`... ON (occurred_at) WHERE processed_at IS NULL`): pending only, oldest first, capped at
`BatchSize`. Processed rows come to dominate the table, so the working set stays proportional
to the backlog rather than to history.

`OutboxOptions` (`Outbox` section) carries `Enabled`, `PollInterval` and `BatchSize`, bound
with `.Validate(...).ValidateOnStart()` so a bad interval fails the deploy instead of
surfacing later as a background exception nobody is watching. `Enabled: false` is the
operational kill switch: rows keep accumulating, only delivery pauses.

`IOutboxPublisher` is the transport seam. Which implementation is bound depends on configuration
(P0-050.2.2):

| Configuration | Publisher | Signs in with |
|---|---|---|
| `ServiceBus:FullyQualifiedNamespace` (Azure; `environment.bicep` sets it where Service Bus exists) | `ServiceBusOutboxPublisher` | the app's `TokenCredential` (managed identity). The namespace has SAS keys disabled |
| `ConnectionStrings:ServiceBus` (the local emulator) | `ServiceBusOutboxPublisher` | the emulator's fixed SAS key |
| neither | `LoggingOutboxPublisher` | — |

`ServiceBusOutboxPublisher` maps each row onto the P0-051 contract (§12.9): `MessageId` = row id,
`Subject` = short event name, `EventType` / `TenantId` properties, JSON body. It sends to
`ServiceBus:TopicName` (default `domain-events`) through **one `ServiceBusClient` and one
`ServiceBusSender` for the process**. Both are thread-safe and own the AMQP connection, so
creating them per request would reconnect every time. A failed send throws, and the drain records
it on the row and retries next tick.

The logging fallback is a placeholder: it logs and
reports success, so the publish/stamp path runs on a laptop with no bus. **While it is bound,
events are marked processed without reaching any bus.** Point a local API at the emulator with:

```pwsh
$env:ConnectionStrings__ServiceBus = "Endpoint=sb://localhost;SharedAccessKeyName=RootManageSharedAccessKey;SharedAccessKey=SAS_KEY_VALUE;UseDevelopmentEmulator=true;"
```

**The first consumer (P0-052).** [`PaymentConfirmedHandler`](../apps/api/src/EarlyEagles.Infrastructure/Messaging/PaymentConfirmedHandler.cs)
is a `BackgroundService` that owns a `ServiceBusProcessor` on `domain-events/payments`. The P0-051
filter means it only ever sees `Subject = PaymentConfirmed`. It is registered only when a bus is
configured (same condition as the publisher) and reuses the one `ServiceBusClient`. It settles
messages explicitly (`AutoCompleteMessages = false`): **complete only after the handler returns**,
so a crash mid-handle redelivers, up to `MaxDeliveryCount` (10), then dead-letters. Every consumer
must therefore be idempotent on `MessageId`, which is the outbox row id. Today it logs
(`EventId 1301`); dues tracking (Phase 1) gives it real work in `HandleAsync`.

**More consumers (P1-026.4).** The receive loop lives in the abstract
[`SubscriptionHandler`](../apps/api/src/EarlyEagles.Infrastructure/Messaging/SubscriptionHandler.cs);
a consumer names its `Subscription` and implements `HandleAsync`, calling `LogReceived` first. Adding
one takes four edits that must agree: the subclass, `AddHostedService<…>()` next to the others in
`AddOutboxPublisher`, a subscription with its `Label` filter in `infra/local/servicebus/Config.json`,
and the same `{ name, subject }` in `main.dev.bicep`'s `serviceBusTopics`. The emulator reads its
config only at start, so after editing it run `docker compose --profile bus up -d --force-recreate servicebus`.
Today: `payments` (`PaymentConfirmed` → email) and `payment-reports` (`PaymentReported` → push).

**Running the bus tests.** `OutboxToServiceBusTests` (P0-050.3), `PaymentConfirmedHandlerTests`
(P0-052.2) and `PaymentReportedHandlerTests` (P1-026.4) are marked `[ServiceBusEmulatorFact]` and **skip** unless `EE_SERVICEBUS_EMULATOR`
holds the emulator's connection string. The suite never starts the emulator itself, because
starting it means accepting its licence:

```pwsh
docker compose --profile bus up -d          # after ACCEPT_EULA=Y and MSSQL_SA_PASSWORD in .env
$env:EE_SERVICEBUS_EMULATOR = "Endpoint=sb://localhost;SharedAccessKeyName=RootManageSharedAccessKey;SharedAccessKey=SAS_KEY_VALUE;UseDevelopmentEmulator=true;"
dotnet test apps/api/tests/EarlyEagles.Tests.Integration --filter "FullyQualifiedName~Messaging"
```

⚠ **Gotcha — the emulator caps duplicate detection at 5 minutes.** A topic with
`DuplicateDetectionHistoryTimeWindow` above `PT5M` stops the emulator at startup: the container
exits with code 139 and the log says "Max Duplicate detection window supported 5m". The local
`Config.json` uses `PT5M`; Azure keeps the module's `PT10M`. The tests only re-send within seconds,
so both windows cover them.

⚠ **Gotcha — two tests on one subscription steal each other's messages.** Both bus test classes
read `payments`; run in parallel, one receives the other's message. They share the Postgres
collection, which xUnit runs serially.

⚠ **Gotcha — the emulator's connection string goes nowhere near Azure.** The namespace in Azure
has local auth disabled, so a SAS connection string fails there by design. Azure gets the
namespace name only, and the identity does the rest.

▶ [`OutboxProcessor.cs`](../apps/api/src/EarlyEagles.Infrastructure/Outbox/OutboxProcessor.cs) ·
[`OutboxOptions.cs`](../apps/api/src/EarlyEagles.Infrastructure/Outbox/OutboxOptions.cs) ·
[`IOutboxPublisher.cs`](../apps/api/src/EarlyEagles.Infrastructure/Outbox/IOutboxPublisher.cs)

⚠ **Gotcha — `StartAsync` does not mean `ExecuteAsync` has run.** It only *schedules* the
body; stopping straight afterwards can cancel it before it ever executes, leaving
`ExecuteTask` in the `Canceled` state with nothing logged. A start/stop pair therefore proves
nothing. Tests here wait for a specific log line before asserting or stopping — which is also
a handshake rather than a sleep, so they stay fast and deterministic.

---

### 9.7 Signing in to Azure Postgres with a token (P0-062.2.1)

Azure Postgres has password auth switched off (§12.6), so in Azure the API signs in with a
**Microsoft Entra access token** for its managed identity (§12.18). Locally nothing changes: the
connection string's password still works.

```jsonc
// appsettings / env — Azure only
"ConnectionStrings": { "Postgres": "Host=psql-ee-dev-eus-001.postgres.database.azure.com;Database=earlyeagles;Username=id-ee-api-dev-eus;SslMode=Require" },
"Postgres": { "Authentication": "Entra" }   // default "Password"
```

`AddInfrastructure` registers **one `NpgsqlDataSource`** built by `PostgresDataSourceFactory`, and
`AddDbContext` uses it. In Entra mode the data source gets a periodic password provider. Every
5 minutes it asks the DI `TokenCredential` (`DefaultAzureCredential`) for a token with scope
`https://ossrdbms-aad.database.windows.net/.default`, and that token is the password.

Why build the data source ourselves: EF's `UseNpgsql(cs, o => o.ConfigureDataSource(...))` is
*untracked*, meaning EF doesn't account for the callback when it caches data sources. Npgsql's
docs say to pass a pre-built data source instead.

Entra mode fails fast at startup if the connection string has a `Password` (it would be
silently ignored) or no `Username` (Azure matches the token to a Postgres role by name).

To try it from a laptop against a real server, run `az login`, set `Postgres__Authentication=Entra`,
and set a connection string with your UPN as `Username`. `DefaultAzureCredential` picks up the CLI
login.

▶ Reference: [`PostgresDataSourceFactory.cs`](../apps/api/src/EarlyEagles.Infrastructure/Persistence/PostgresDataSourceFactory.cs)

⚠ **Gotcha — don't cache the token for an hour.** The common sample refreshes every 55 minutes.
The credential only renews a token in its last ~5 minutes, so Npgsql could hold one that expires
partway through that hour, and new connections would fail until the next refresh. A 5-minute
refresh is cheap because the credential serves its in-memory cache.

⚠ **Gotcha — overriding the database in a test.** Re-registering `AddDbContext(o => o.UseNpgsql(cs))`
no longer replaces the connection: EF 10 composes every `AddDbContext` configuration, and the
original one points at the DI data source. Replace the `NpgsqlDataSource` singleton instead
(`CrossTenantEndpointTests` does).

### 9.8 Reading the audit log — the first Mediator query (P0-048.1)

`GET /audit-events?limit=50&cursor=…` returns the ambient tenant's audit log, newest first. It is
the first endpoint that goes through Mediator, so it sets the pattern for reads:

| Layer | File | Role |
|---|---|---|
| Application | `Auditing/ListAuditEventsQuery.cs` (+ `…Validator`, `…Handler`) | `IQuery<AuditEventPage>`; limit 1–100, cursor must decode |
| Application | `Abstractions/Auditing/IAuditLogReader.cs` | the port, so the handler never sees EF |
| Infrastructure | `Auditing/EfAuditLogReader.cs` | EF implementation over the request's `ApplicationDbContext` |
| API | `Auditing/AuditEventsEndpoints.cs` | resolves the tenant, sends the query, returns the page |

Because it is an `IQuery`, `AuditBehavior` and `TransactionBehavior` let it pass: reading the log
doesn't write to it. There is **no tenant parameter anywhere** on the read path; the global query
filter (§9.2) scopes every page, and the integration tests prove it with two tenants.

**Keyset paging.** Each page returns `nextCursor`, an opaque base64url token holding the last
row's `(OccurredAt, Id)`. The next page is everything strictly older:

```csharp
events.Where(e => EF.Functions.LessThan(
    ValueTuple.Create(e.OccurredAt, e.Id),
    ValueTuple.Create(cursor.OccurredAt, cursor.Id)))
  .OrderByDescending(e => e.OccurredAt).ThenByDescending(e => e.Id)
```

Npgsql turns that into a Postgres row-value comparison, `(occurred_at, id) < (@t, @id)`, which
follows the existing `(tenant_id, occurred_at DESC)` index. Offset paging would get slower as the
log grows and skip or repeat rows when new events arrive between pages. The handler fetches
`limit + 1` rows to learn whether another page exists, so it never needs a `COUNT`.

**Tenant admins only (P0-048.2).** The endpoint carries `.RequireAuthorization(TenantPolicies.Admin)`
(§8.6) and is mapped in every environment. No token → 401; a plain member, another club's admin,
or a request with no tenant → 403. The tests sign admin tokens for tenants linked to Clerk
organizations and resolve them through the real `EfTenantLookup`.

▶ Reference: [`ListAuditEventsQueryHandler.cs`](../apps/api/src/EarlyEagles.Application/Auditing/ListAuditEventsQueryHandler.cs),
[`EfAuditLogReader.cs`](../apps/api/src/EarlyEagles.Infrastructure/Auditing/EfAuditLogReader.cs),
[`AuditEventsEndpointTests.cs`](../apps/api/tests/EarlyEagles.Tests.Integration/Auditing/AuditEventsEndpointTests.cs)

⚠ **Gotcha — Mediator scans nothing if `Assemblies` is a variable.** The source generator reads
`options.Assemblies` from the *syntax* at compile time. `[typeof(AssemblyMarker)]` works.
`[applicationAssembly]` compiles fine but registers no handlers, and the first `Send` throws
`MissingMessageHandlerException` at runtime. `AddApplication` shipped with the variable form and
nobody noticed until this first handler.

⚠ **Gotcha — `FindAsync` obeys the tenant filter.** With no tenant resolved, the filter hides
every row, so `db.Tenants.FindAsync(id)` returns `null` for a row that exists. Test seeding that
checks "already there?" must use `IgnoreQueryFilters()`.

⚠ **Gotcha — sort uuids in the database, not in .NET.** `Guid.CompareTo` and Postgres `uuid`
order differ. The tie-break is valid only because the ordering *and* the cursor comparison both
run in SQL. Tests compute the expected order with a SQL `ORDER BY`.

### 9.9 Transactional email — `IEmailSender` (P0-053.1)

Application code sends email through one port, `IEmailSender.SendAsync(EmailMessage)`. The message
has recipients, subject, HTML and optionally plain text, reply-to and an **idempotency key**. It
has no sender: every email goes out as the configured `Resend:From`, so a handler can't send as
anyone else. Call it from outbox consumers rather than request handlers. Then a Resend outage
delays an email instead of failing a request, and a key such as `payment-confirmed/{outboxId}`
stops a redelivered message from sending twice. Resend keeps keys for 24 hours.

Infrastructure registers one of two implementations:

| `Resend:ApiKey` | Registered | Behaviour |
|---|---|---|
| unset | `LoggingEmailSender` | logs the subject and recipient count (event 1501), sends nothing, returns `null` |
| `re_…` | `ResendEmailSender` | `POST https://api.resend.com/emails` with a typed `HttpClient`, returns Resend's email id |

No Resend SDK: one endpoint doesn't justify the dependency. The typed client gets the base
address, `Authorization: Bearer <key>` and a `User-Agent` at registration. The body is snake_case
JSON (`from`, `to`, `subject`, `html`, `text`, `reply_to`), with empty fields left out, and the key
goes in an `Idempotency-Key` header.

A refusal throws `EmailDeliveryException` with the HTTP status, Resend's error `name`
(`validation_error`, `rate_limit_exceeded`, …) and **`IsTransient`**. Rate limits (429), 5xx, a
timeout or an unreachable host are transient: retry later. Anything else (an unverified domain,
a malformed address) will fail again unchanged. The caller's own cancellation is passed through,
not wrapped. Requests with no recipients or more than 50, or with an idempotency key over 256
characters, are refused before anything is sent. Addresses and bodies never reach a log line or
an exception message.

Settings (`Resend__ApiKey` from user-secrets / Key Vault, never appsettings):

```pwsh
dotnet user-secrets set "Resend:ApiKey" "re_..." --project apps/api/src/EarlyEagles.Api
dotnet user-secrets set "Resend:From" "Early Eagles <no-reply@earlyeagles.club>" --project apps/api/src/EarlyEagles.Api
```

A key not starting `re_`, or a key with a missing or unparseable `From`, stops the API at startup.
The first real send is P0-055, after the Resend account (P0-011) and a verified domain.

**Tests.** Unit tests (`Tests.Unit/Email`) cover which sender is registered, the startup checks
and how each Resend answer maps to `EmailDeliveryException`. `ResendRequestShapeTests` (P0-053.2)
boots the real API with a key set and swaps only the network: re-registering the same typed
client adds to its configuration, so

```csharp
services.AddHttpClient<IEmailSender, ResendEmailSender>()
    .ConfigurePrimaryHttpMessageHandler(() => new RecordingHandler(requests));
```

keeps the host's base address, key and `User-Agent` and records what would have gone to Resend.

⚠ **Gotcha — Resend answers 403 (error 1010) to a request without `User-Agent`.** `HttpClient`
sends none by default, and the error looks like a bad key. The registration adds
`EarlyEagles/<version>`.

### 9.10 Web Push subscriptions (P0-068.3)

A browser that allows notifications hands the page a `PushSubscription`: a push service
**endpoint** (FCM for Chrome, Mozilla's for Firefox, Apple's for Safari, WNS for Edge on Windows)
and two keys, `p256dh` and `auth`, that the sender encrypts each message with. The API stores
them in `push_subscriptions` so it can notify the member later (P1-026).

- **Per club.** The row is `ITenantScoped`, like everything else: a club's notifications only
  reach devices registered with that club. The same browser in two clubs is two rows.
- **One row per browser.** `(tenant_id, endpoint)` is unique. If someone else signs in on that
  browser and subscribes, `Renew` hands the row to them instead of notifying both people.
- **The endpoint is a URL the API will POST to.** So the domain only accepts `https` on a named
  host: no IP literals, `localhost` or single-label hosts, and no user info. No real push service
  uses those, and they would point the sender at the API's own network.

**The endpoint (P0-068.3.2).** `POST /push/subscribe` on the club's subdomain (the browser calls
`/api/push/subscribe`, which the web app forwards with `/api` taken off, ADR-0016) takes the
browser's `subscription.toJSON()` unchanged:

```json
{ "endpoint": "https://fcm.googleapis.com/fcm/send/…", "expirationTime": null,
  "keys": { "p256dh": "BNcR…", "auth": "tBHI…" } }
```

It is behind the `TenantMember` policy (no token → 401, a session in another club → 403) and
answers `200 { "id": … }`. A second post from the same browser returns the same id. The command's
validator applies the domain's endpoint and key rules, so a malformed subscription is a 400 that
names the field. The command is audited like every other.

VAPID keys (P0-068.1) aren't needed to *store* a subscription, only to send one, so this part
works before the keys exist.

**Sending (P1-026.3).** `WebPushSender` (Infrastructure/Notifications) is written on the BCL, with no
Web Push package:

- `WebPushEncryption`: RFC 8291 over `aes128gcm`. It uses ECDH with a fresh P-256 key per push,
  `HKDF.DeriveKey` for the key and nonce, and `AesGcm`. Everything goes in one record, so a payload
  is at most 3,993 bytes. Its test reproduces RFC 8291 Appendix A byte for byte.
- `VapidToken`: an ES256 JWT for the push service's origin, valid 12 hours, signed in IEEE P1363
  form. It is sent as `Authorization: vapid t=…, k=<public key>`.
- Answers: 201/200/202 mean delivered. 404/410 mean gone, and the notifier prunes the row.
  Anything else throws, so the bus retries. Pushes carry `TTL: 86400` and `Urgency: normal`.
- `PushServiceHosts`: the sender only POSTs to FCM, Mozilla, Apple and WNS hosts. The endpoint comes
  from a member's browser, so without the list a member could aim the API at any https name,
  including one that resolves inside the network. Anything else, or keys that don't decode, is
  never called and counts as gone.

Settings (`WebPush__PrivateKey` from user-secrets / Key Vault, never appsettings):

| Key | What |
|---|---|
| `WebPush:PublicKey` | base64url uncompressed P-256 point; **the same value** as the web build's `NEXT_PUBLIC_VAPID_PUBLIC_KEY` |
| `WebPush:PrivateKey` | base64url 32-byte scalar; unset means `LoggingPushSender` (logs, sends nothing) |
| `WebPush:Subject` | `mailto:…` or an `https:` URL for push services to reach the operator |

With a private key set, the public key must pair with it and the subject must be valid, or startup
fails (`ValidateOnStart`).

> ⚠ **Gotcha — an off-curve key is a different exception per OS.** Importing a point that isn't on
> P-256 throws `PlatformNotSupportedException` on Windows (CNG) and `CryptographicException` on
> Linux. The sender and the key check catch both.

### 9.11 Feature flags (P1-031)

Every new user-facing capability ships behind a flag, off in production, and tenants opt in.
Flagsmith (P0-012, P0-075) needs an account, so the flags start in configuration, behind a port
Flagsmith can replace:

```json
"FeatureFlags": {
  "Features": {
    "sessions": { "Enabled": false, "Tenants": [ "early-eagles" ] }
  }
}
```

- `IFeatureFlags.IsEnabledAsync(name)` is true when the feature is `Enabled`, or when the
  request's tenant slug is in `Tenants`. A feature that isn't configured is **off**, so production
  (plain `appsettings.json`) has every Phase 1 feature off.
- `appsettings.Development.json` turns `sessions` on for local work. The file is gitignored, so a
  fresh clone has to create it (`FeatureFlags:Features:sessions:Enabled: true`), and tests must not
  rely on it: CI doesn't have it. `SessionApi` sets the flag itself.
- An endpoint opts in with `.RequireFeature(FeatureNames.Sessions)`. While the feature is off it
  answers **404**, as if the endpoint didn't exist.
- A `Tenants` entry that isn't a valid slug fails at startup: it could never match.

To turn a feature on for Early Eagles in an environment, set
`FeatureFlags__Features__sessions__Tenants__0=early-eagles` on the app.

### 9.12 Sessions (P1-001.1, P1-006)

A **session** is one club play date, usually Sunday morning. The admin creates each one; there is
no recurring schedule (owner's call, 2026-11-03).

- **Local wall clock.** `Date` is a `DateOnly` and `StartTime` a `TimeOnly`, stored as Postgres
  `date` and `time`: "Sunday 8 November, 7:00" as the club reads it. The tenant's time zone will
  be added when something needs the actual instant (the RSVP cut-off, P1-001.2).
- **Fee in whole cents.** `int` cents avoids rounding and keeps the currency out of the type for
  now (US dollars for Early Eagles). Default 1500 ($15); 0 means free; above $1,000 is refused as
  a typo.
- **Scheduled until cancelled.** A cancelled session stays as history and can't be edited.

**Creating one (P1-006).** `POST /sessions`, tenant admins only, behind the `sessions` flag:

```json
{ "date": "2026-11-08", "startTime": "07:15", "venue": "Edison Sports Hall", "feeCents": 1500 }
```

`feeCents` is optional and defaults to $15. The answer is 201 with `Location: /sessions/{id}`. Past
dates and two sessions on the same day are allowed: the admin decides.

A body that can't be read (a date like `2026-02-30`, malformed JSON) answers 400 without reaching
the validator. Minimal APIs throw `BadHttpRequestException` for this in Development only, so
`BadRequestExceptionHandler` catches it there; without it Development reports a 500 that
Production never would.

**Listing a week (P1-005).** `GET /sessions?week=2026-W45`, any member. Weeks are ISO 8601: Monday to
Sunday, week 1 can start in December, and some years have a W53. `week` is required because the
server can't yet say what "this week" means for a club: it holds no time zone.

**Editing and cancelling (P1-006.2).** `PUT /sessions/{id}` takes the same body as creating one;
leaving out `feeCents` keeps the current fee. `POST /sessions/{id}/cancel` is safe to repeat.

Handlers refuse with `NotFoundException` (404) or `ConflictException` (409) rather than a result
value, because `AuditBehavior` only records a failure when a command throws. The conflict message
reaches the client, so write it for a person.

### 9.13 RSVPs (P1-001.2)

An `Rsvp` is one member's Yes, No or Maybe for one session. Changing your mind updates the same
row; a unique index keeps it to one per member even if two requests race.

Answers close when the session starts or is cancelled: `Session.AcceptsRsvps(clubLocalNow)`. The
session's date and time are the club's wall clock, so "now" must be too.

**The club's time zone (P1-007.1).** `tenants.time_zone` holds an IANA id, and
`Tenant.ToClubTime(instant)` turns the real time into the club's wall clock. A new tenant starts on
`Tenant.DefaultTimeZoneId` (`America/New_York`, Tenant 0's zone), because Clerk provisions tenants
without one. The P2-009 wizard will ask, through `ChangeTimeZone`.

⚠ **Gotcha — chiseled images have no time zone data.** `aspnet:10.0-noble-chiseled` ships without
`tzdata` and ICU, so `TimeZoneInfo.FindSystemTimeZoneById` throws `TimeZoneNotFoundException` in the
container while every test passes on a laptop. The Dockerfile uses the `-extra` variant for this.

**Answering (P1-007).** `PUT /sessions/{id}/rsvp` with `{"response":"Yes"}` stores or changes the
caller's own answer. After the start on the club's clock, or once cancelled, it returns 409. Two
first answers can race on a double tap: the unique index keeps one, and `EfRsvpRepository` turns the
loser's unique violation into a 409 rather than a 500.

**The club's clock.** Handlers get "now" on the club's wall clock from `IClubClock`. It is a read
port on purpose: an architecture test stops query handlers taking write ports such as
`ITenantRepository`.

**The leaderboard (P1-011).** `GET /leaderboard?period=year`, for members. Attended means an RSVP
Yes on a session that started and wasn't cancelled, so a no-show counts. Paid means a confirmed
payment on a session in the year that wasn't cancelled, even one still to come. The year's sessions
load into memory (about 52), so "started" stays `Session.HasStarted` rather than a copy in SQL.

**The RSVP grid (P1-007.2).** `GET /sessions/{id}/rsvps`, admins only, lists every member against
the session, starting from `tenant_members` so someone who hasn't answered still shows, with a
`null` response.

### 9.14 Session payments (P1-001.3)

A `SessionPayment` tracks money, it never moves it: the member pays by Zelle, then tells the app.

```
Reported ──Confirm──▶ Confirmed (final)
   │  ▲
Reject  ReportAgain
   ▼  │
 Rejected
```

There is one row per member per session, reused when a rejected payment is reported again, so the
audit log holds the history rather than the table. `AmountCents` copies the session's fee when the
member reports. `PaymentReported` and `PaymentConfirmed` travel through the outbox, in the same
transaction as the change.

**One session (P1-005.2).** `GET /sessions/{id}`, any member. Besides the session itself it returns
`rsvpCounts` for the club and `myRsvp` / `myPayment` for the caller, both `null` until they act. A
member sees nobody else's answer or payment here; that is the admin's grid.

**Reporting a payment (P1-008).** `POST /sessions/{id}/payment-report` with `senderName` and
`reference`. The member can only report for themselves: the id comes from the token, not the body.
Reporting twice, or on a cancelled or free session, answers 409 with a message for the member.

**Confirming a payment (P1-009).** `POST /sessions/{id}/payments/{memberId}/confirm`, admins only.
`memberId` is the member's Clerk user id. A double click is safe: the second call changes nothing
and queues no second `PaymentConfirmed`.

**Rejecting a payment (P1-009.2).** `POST /sessions/{id}/payments/{memberId}/reject` with a `reason`,
admins only. The member reads the reason in `myPayment` and can report again. Confirmed stays
confirmed: a mistaken confirmation can't be undone through the API yet.

**Who still owes (P1-009.3).** `GET /sessions/{id}/payments`, admins only. Fees are per session
played, so "unpaid" means a member who said Yes, not every member. The list reads from payments and
answers rather than members, so someone who left the club still shows while their payment is open.

**Emailing the admins (P1-010).** When a `PaymentConfirmed` comes off the bus,
`PaymentConfirmedHandler` logs it and calls `PaymentConfirmedNotifier`, which emails every admin
with an address. Two things to keep in mind when changing it:

- The consumer runs outside any request, so there is no ambient tenant. `EfPaymentEmailDirectory`
  bypasses the query filter and must name the tenant in every read itself.
- Delivery is at-least-once. The email's idempotency key comes from the bus message id, and Resend
  keeps keys for 24 hours.

Without a bus configured the outbox only logs, so this handler never runs.

**Pushing to the admins (P1-026.1).** A reported payment will reach the admins' phones through
`PaymentReportedNotifier`. It builds one `PushMessage` in the shape `public/sw.js` reads
(`{ title, body, url, tag }`, §4.1), with the payment's id as the tag. It sends that message to
every admin device through `IPushSender`. Two rules when changing it:

- Try every device, prune the ones reported gone (404/410), *then* rethrow the first failure, so the
  bus retries. A retry pushes again to devices that already got it. The tag makes the second
  notification replace the first instead of stacking.
- `PaymentReportedHandler` (P1-026.4) reads `domain-events/payment-reports` (`Subject =
  PaymentReported`) and calls the notifier in a fresh scope. A body with no payment or club id is
  completed without pushing; a body that isn't JSON throws and dead-letters. The notifier is
  registered in `AddApplication`; its three ports come from `AddInfrastructure`.
- `EfPaymentPushDirectory` joins the subscriptions to the club's *current* admins, so stepping
  someone down stops their payment pushes without touching their browser. `EfPushSubscriptionPruner`
  deletes with the tenant in the `WHERE`, so a stray id can't reach another club. The delete isn't
  audited, because nobody chose it.

### 9.15 Announcements (P1-001.4)

An `Announcement` is a titled post from an admin to the club; an `AnnouncementComment` is a member's
reply. They are separate aggregates so adding a reply never loads or locks the post.

**Posting (P1-012).** `POST /announcements` with `title` and `body`, admins only.

**Replying (P1-012.2).** `POST /announcements/{id}/comments` with `body`, any member.

**Deleting a comment (P1-012.3).** `DELETE /announcements/{id}/comments/{commentId}`: your own, or
any as an admin. A route policy can't say "your own", so the handler decides and throws
`ForbiddenException`, which maps to 403 and shows up as a failed attempt in the audit log.

**The feed (P1-013).** `GET /announcements?limit=20&cursor=...`, any member. Paging works like the
audit log: `nextCursor` is an opaque token, `null` on the last page, and it shares that token's
format because both are a timestamp and an id. `authorName` is `null` when Clerk has no name or the
author left the club, so the page needs a fallback.

### 9.16 Development seed (P1-004.1)

After applying the migrations to a local database:

```bash
dotnet run --project src/EarlyEagles.Api -- --seed
```

It adds Tenant 0 (`early-eagles`), a sample admin, five sample members and next Sunday's session,
then exits without starting the server. It adds only what is missing, so it is safe to run again,
and it throws outside Development. Nothing in it is a real person: the real members arrive through
Clerk (P1-004.2).

## 10. Testing infrastructure

Three test projects, all xUnit:

- **`Tests.Unit`** — pure domain/behavior tests + the NetArchTest dependency-rule tests +
  the `ITenantScoped` reflection guard. References `Microsoft.Extensions.DependencyInjection`
  and `.Configuration` (for DI-shape tests) and `NetArchTest.Rules`.
- **`Tests.Integration`** — boots the real pipeline via
  `Microsoft.AspNetCore.Mvc.Testing` (`WebApplicationFactory<Program>`) for HTTP-level tests,
  and uses **Testcontainers.PostgreSql** (`4.14.0`) for DB tests.
- **`Tests.Acceptance`** — scaffold only, no tests yet.

**The Testcontainers fixture** starts an ephemeral `postgres:17`, applies the real
`InitialCreate` migration, **seeds two tenants (Alpha + Beta) with members each**, and hands
tests an `ApplicationDbContext` bound to it — shared once per collection. `CreateContext(tenantId, slug)`
gives a context that "operates as" a tenant. This is the tenant-**isolation gate** (P0-034),
which CLAUDE.md calls *the gate* that must stay green before any feature ships.

The gate proof (`TenantIsolationTests`) asserts, against real Postgres, that reading as Alpha
returns only Alpha's rows, a direct PK lookup of Beta's row as Alpha returns null (the filter
is not key-bypassable), `Tenant` is self-scoped, and an `IgnoreQueryFilters()` backstop shows
Beta's data really is in the DB — the filter is what hides it.

The write-side proof (`TenantWriteStampingTests`, 9 tests) is the mirror image: an insert with
no tenant id is stamped with the ambient one and lands where Alpha — and only Alpha — can
read it; inserts, updates and deletes naming another tenant are refused with
`CrossTenantWriteException`; and the deliberate out-of-band paths (explicit tenant id with no
resolved tenant, provisioning a brand-new tenant) still work. Disabling the interceptor
registration fails 6 of the 9 — the three "is allowed" cases stay green, which is how you
know they are not just asserting the guard.

▶ [`PostgresFixture.cs`](../apps/api/tests/EarlyEagles.Tests.Integration/Persistence/PostgresFixture.cs) ·
[`PostgresCollectionDefinition.cs`](../apps/api/tests/EarlyEagles.Tests.Integration/Persistence/PostgresCollectionDefinition.cs) ·
[`TenantIsolationTests.cs`](../apps/api/tests/EarlyEagles.Tests.Integration/Persistence/TenantIsolationTests.cs) ·
[`TenantWriteStampingTests.cs`](../apps/api/tests/EarlyEagles.Tests.Integration/Persistence/TenantWriteStampingTests.cs)

⚠ **Gotchas in this area:**
- xUnit **v2** (`2.9.3`) `IAsyncLifetime` returns `Task`, not `ValueTask` (that's v3).
- `CollectionDefinition` classes trip `CA1711` ("don't end a type name in 'Collection'") —
  name it `...CollectionDefinition` instead, and keep one type per file (`SA1402`).
- The `PostgreSqlBuilder()` parameterless ctor is obsolete in Testcontainers 4.14 — use
  `new PostgreSqlBuilder("postgres:17")`.
- Integration/Testcontainers tests **require a running Docker daemon** (locally and in CI).

Run everything:

```bash
cd apps/api
dotnet test EarlyEagles.slnx
```

---

## 11. Running & verifying locally

Dev runs entirely on your machine ([ADR-0009](./adr/0009-local-dev-no-cloud-dev-environment.md));
there is no cloud dev environment. [`docker-compose.yml`](../docker-compose.yml) at the repo root is
the local stack (P0-059.5):

```bash
docker compose up -d                  # Postgres 17 on localhost:55432 (db earlyeagles, postgres/postgres)
docker compose ps                     # postgres should report (healthy)
docker compose down                   # stop; data survives in the pgdata volume
docker compose down -v                # stop and wipe the database
```

It's published on **55432**, not 5432. Point the API (and `dotnet ef`) at it:

```pwsh
$env:ConnectionStrings__Postgres = "Host=localhost;Port=55432;Database=earlyeagles;Username=postgres;Password=postgres"
```

Without that variable the API falls back to its built-in default, `localhost:5432`, which on a
machine with a native Postgres install is that server, not the container. It's the same
`postgres:17` image the integration tests start through Testcontainers, which use random ports, so
the two never clash.

⚠ **Gotcha — a native Postgres silently takes 5432.** With the Windows `postgresql-x64-*` service
running, a container published on `5432:5432` reports the port as bound, but `localhost:5432`
from Windows still reaches the native server. Migrations, `psql` and the API all succeed against
the wrong database. That's why the compose file uses 55432. Check with
`netstat -ano | findstr :5432`.

To create the schema in the container, from `apps/api` (where the local tool manifest is):

```pwsh
cd apps/api
dotnet tool restore
dotnet ef database update --project src/EarlyEagles.Infrastructure --startup-project src/EarlyEagles.Infrastructure
```

⚠ **Gotcha — `dotnet ef` only works below `apps/api`.** Local tools are found by searching *up* from
the current directory for `.config/dotnet-tools.json`, which is in `apps/api`. From the repo root,
`dotnet ef` fails with *"Cannot find a tool in the manifest file that has a command named
'dotnet-ef'"*.

The Infrastructure project is its own startup project: it has the design-time
`ApplicationDbContextFactory` and the EF Design package, and the Api project doesn't.

**Check the result with psql (P0-033.4).** Any psql client works; the container's own is
`docker compose exec postgres psql -U postgres -d earlyeagles`:

```sql
\dt                                          -- tenants, tenant_members, audit_events, outbox_messages, __EFMigrationsHistory
SELECT "MigrationId" FROM "__EFMigrationsHistory" ORDER BY 1;   -- InitialCreate, AddAuditEvents, AddOutboxMessages
\d audit_events                              -- two triggers: audit_events_reject_update_delete / _reject_truncate
```

Running `dotnet ef database update` a second time prints *No migrations were applied*. To see the
append-only rule hold at the storage layer, try it inside a transaction you roll back. UPDATE,
DELETE and TRUNCATE on `audit_events` each fail with `audit_events is append-only: … is not
allowed`, and deleting a tenant that has audit rows fails on the `ON DELETE RESTRICT` foreign key.

⚠ **Gotcha — `ON DELETE CASCADE` stops at the audit log.** `tenant_members` cascades when a
tenant is deleted; `audit_events` is `RESTRICT`. Deleting a tenant with any audit history fails by
design. Tenant offboarding needs its own retention decision, not a `DELETE FROM tenants`.

**Service Bus emulator** (only for outbox / messaging work, P0-051). It sits behind the `bus` profile
because it needs a SQL Server container and ~2 GB of RAM:

```bash
cp .env.example .env                  # then set ACCEPT_EULA=Y and an MSSQL_SA_PASSWORD
docker compose --profile bus up -d
curl http://localhost:5300/health     # emulator management/health port
```

`ACCEPT_EULA=Y` is your acceptance of the emulator's and SQL Server's licence terms (links in
`.env.example`), so it isn't set for you. Connect from the host with
`Endpoint=sb://localhost;SharedAccessKeyName=RootManageSharedAccessKey;SharedAccessKey=SAS_KEY_VALUE;UseDevelopmentEmulator=true;`.
Entities are declared in [`infra/local/servicebus/Config.json`](../infra/local/servicebus/Config.json):
the `domain-events` topic (duplicate detection on, as in Bicep) and its `payments` subscription,
filtered to `Subject = PaymentConfirmed`. The list and the message contract are in §12.9 (P0-051).

⚠ **Gotcha — the emulator exits right after starting.** Usually `ACCEPT_EULA` isn't `Y`, or
`MSSQL_SA_PASSWORD` is empty or too weak. SQL Server needs 8+ characters with upper case, lower
case, a digit and a symbol, and the emulator can't reach a SQL container that never came up.
Check `docker compose --profile bus logs mssql`.

**Backend** (boots without a database — the DbContext is lazy; only `/ready` touches it):

```bash
dotnet run --project apps/api/src/EarlyEagles.Api --urls http://localhost:5080
```

```bash
curl http://localhost:5080/health   # {"status":"Healthy","version":"1.0.0+<sha>","uptimeSeconds":..}
curl http://localhost:5080/ready    # {"status":"Healthy","checks":[{"name":"postgres","status":"Healthy",...}],...}
                                    # 503 + "Database unreachable." while `docker compose stop postgres`
curl http://localhost:5080/whoami   # 400 "Tenant not resolved" (no subdomain; dev is lenient)
```

`curl -H "Host: <slug>.localhost" http://localhost:5080/whoami` returns that tenant once a row with
that slug exists (created by Clerk's `organization.created` webhook, §8.5, or inserted by hand).
In non-Production, `/swagger` serves the API docs.

**Frontend:** `npm run dev` from the repo root → http://localhost:3000 (sample dashboard).

---

## 12. Infrastructure — Bicep modules

Read [`infra-conventions.md`](./infra-conventions.md) first — names, tags, region and SKUs are
decided there, and an Azure resource cannot be renamed later. Modules are written and
`bicep build`-checked locally; **nothing is deployed** until P0-059.3.

Install the Bicep CLI once (it lives under `~/.azure/bin`, no admin needed):

```bash
az bicep install
az bicep version
```

### 12.1 Shared types — `infra/types.bicep`

The five required tags (§5 of the conventions) are an exported **user-defined type**, so a
module whose `tags` parameter is typed `requiredTags` refuses to compile when a tag is
missing or `env` is not `dev`/`stg`/`prod`. A `*: string` index signature lets the optional
tags (`dataClassification`, `criticality`) through.

```bicep
@export()
type requiredTags = {
  env: environmentCode          // 'dev' | 'stg' | 'prod'
  workload: 'early-eagles'
  owner: string
  costCenter: string
  managedBy: 'bicep'
  *: string
}
```

▶ Reference: [`infra/types.bicep`](../infra/types.bicep)

### 12.2 `resourceGroup.bicep` (P0-057.1)

Resource groups exist at **subscription** scope, so the module sets
`targetScope = 'subscription'` and is called from the (future) subscription-scoped
`main.<env>.bicep`. It takes `name`, `location` and `tags` and hard-codes none of them —
the caller builds `rg-ee-<env>-<region>`. It outputs `name` and `id` so the next modules can
be deployed with `scope: resourceGroup(rg.outputs.name)`.

```bicep
targetScope = 'subscription'
import { requiredTags } from '../types.bicep'

param name string
param location string
param tags requiredTags

resource rg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: name
  location: location
  tags: tags
}
```

▶ Reference: [`infra/modules/resourceGroup.bicep`](../infra/modules/resourceGroup.bicep)

Verify:

```bash
az bicep build --file infra/modules/resourceGroup.bicep --stdout > /dev/null   # no output = no warnings
```

### 12.3 `keyVault.bicep` (P0-057.2)

Resource-group scoped. Takes `name`, `location`, `tags` and `skuName`; the caller builds the
globally-unique name per conventions §3.1:

```bicep
var unique = take(uniqueString(subscription().subscriptionId, environment), 5)
var kvName = 'kv-ee-${environment}-eus-${unique}'   // prod: 20 chars, limit 24
```

Three settings are fixed in the module rather than parameterised, because they must hold in
every environment: `enableRbacAuthorization: true` (access via role assignments to managed
identities in P0-062.3, not vault access policies), `enableSoftDelete: true`, and
`enablePurgeProtection: true`. Outputs are `name`, `id` (the scope for role assignments) and
`uri` (what the API is configured with).

The calling module deploys it into the group from §12.2:

```bicep
module kv 'modules/keyVault.bicep' = {
  scope: resourceGroup(rgName)
  dependsOn: [ rg ]
  params: { name: kvName, location: location, tags: tags, skuName: 'standard' }
}
```

▶ Reference: [`infra/modules/keyVault.bicep`](../infra/modules/keyVault.bicep)

⚠ **Gotcha — purge protection is one-way, and deleted vault names stay reserved.** Once a
vault has purge protection it can never be turned off, and after deletion the vault (and its
name) sits in soft-deleted state for `softDeleteRetentionInDays` (default 90) and **cannot be
purged early**. Redeploying the same name during that window fails; recover it instead
(`az keyvault recover --name <vault>`). This is why the vault name comes from a deterministic
`uniqueString` rather than a random suffix — a teardown/redeploy lands on the same name and
recovery is the fix, not a new vault.

### 12.4 `logAnalytics.bicep` (P0-057.3)

Resource-group scoped, one per environment (`log-ee-<env>-<region>`, no instance suffix).
Takes `name`, `location`, `tags`, `skuName` (`PerGB2018`), `retentionInDays` (30–730) and
`dailyQuotaGb`. Outputs `name`, `id` (linked by App Insights and the Container Apps
environment) and `customerId`.

The cap is the point of this module. `dailyQuotaGb` is required and has `@minValue(1)`, so
a caller cannot omit it or pass Azure's `-1` ("unlimited") — the build fails:

```bicep
@minValue(1)
param dailyQuotaGb int          // no default: every environment must choose
```

`enableLogAccessUsingOnlyResourcePermissions: true` makes access follow the resource that
sent the log, so granting read on one Container App does not expose every table.

▶ Reference: [`infra/modules/logAnalytics.bicep`](../infra/modules/logAnalytics.bicep)

⚠ **Gotcha — hitting the daily cap drops data, it doesn't queue it.** When the cap is
reached, ingestion stops until the daily reset and everything sent in between is discarded
(the cap is also enforced with some lag, so a spike can overshoot it). That is the trade:
a bounded bill for a possible telemetry gap during an incident. Size the cap with headroom
over normal volume, and add an alert on the workspace's cap-reached event when the
alerting work lands (P0-094).

### 12.5 `appInsights.bicep` (P0-057.4)

Resource-group scoped, one per environment (`appi-ee-<env>-<region>`). **Workspace-based**:
it takes the Log Analytics workspace's resource ID and stores telemetry there, so retention
and the daily cap from §12.4 apply — there is no second setting to keep in sync. Passing
the workspace output also gives Bicep the deploy ordering for free:

```bicep
module appi 'modules/appInsights.bicep' = {
  scope: resourceGroup(rgName)
  params: { name: 'appi-ee-${environment}-eus', location: location, tags: tags,
            workspaceId: log.outputs.id }   // implicit dependsOn: log
}
```

The connection string is a `@secure()` output (compiled type `securestring`) so it is kept
out of deployment history and `az deployment … show`. It only permits *sending* telemetry,
but there is no reason to publish it. `disableLocalAuth` defaults to `false`; turn it on
once the OpenTelemetry exporter (P0-089.1) authenticates with the managed identity, after
which the connection string alone is no longer enough to ingest.

▶ Reference: [`infra/modules/appInsights.bicep`](../infra/modules/appInsights.bicep)

### 12.6 `postgresFlexible.bicep` (P0-058.1)

Resource-group scoped (`psql-ee-<env>-<region>-001`). One module creates four things: the
server, its Entra ID administrator, the `earlyeagles` application database, and firewall
rules. Everything that differs between dev and prod is a parameter — `skuName`/`skuTier`,
`storageSizeGB` (≥ 32), `backupRetentionDays` (7–35), `geoRedundantBackup` and
`highAvailabilityMode` — so the prod HA decision lives in `main.prod.bicep`, not here.

Fixed in the module:

- **Entra-only auth.** `passwordAuth: 'Disabled'`, so there is no admin password to pass in
  (and none to leak from a parameter file). The admin is an Entra user/group/service
  principal (`entraAdmin*` params). To connect with `psql`, use a token as the password:

  ```bash
  export PGPASSWORD=$(az account get-access-token --resource-type oss-rdbms --query accessToken -o tsv)
  psql "host=<fqdn> dbname=earlyeagles user=<entra-admin-upn> sslmode=require"
  ```

- **`dataClassification: confidential`** is unioned into the caller's tags.
- **Maintenance window** defaults to Tuesday 07:00 UTC (03:00 US Eastern) — Sunday is when
  the club plays.
- **Postgres 17**, matching the `postgres:17` image used locally and by Testcontainers.

`allowAzureServices` (the `0.0.0.0` "Allow Azure services" rule) defaults **off**: it admits
*any* Azure customer's resources, not just ours. `firewallRules` is a typed array for
operator IPs. Rules deploy with `@batchSize(1)` because the server rejects concurrent
firewall-rule writes.

▶ Reference: [`infra/modules/postgresFlexible.bicep`](../infra/modules/postgresFlexible.bicep)

⚠ **Gotcha — Bicep does not validate the Postgres `version` against the API.** API
`2024-08-01` only accepts versions 11–16, but a template sending `'17'` (or `'99'`) to it
builds cleanly and fails only at deploy time. `2025-08-01` is the first GA API that accepts
17. The module's own `@allowed(['16', '17'])` is the only compile-time guard — check the
[ARM reference](https://learn.microsoft.com/azure/templates/microsoft.dbforpostgresql/flexibleservers)
before bumping either the version or the API.

⚠ **Gotcha — some choices are create-time only or cross-parameter.** `geoRedundantBackup`
can only be set when the server is created, and storage can grow but never shrink. And
`skuTier: 'Burstable'` with any HA mode other than `Disabled` builds fine but is rejected
at deploy — Bicep can't check one parameter against another.

### 12.7 `containerAppsEnv.bicep` (P0-058.2)

Resource-group scoped, one per environment (`cae-ee-<env>-<region>`). It uses the serverless
**Consumption** workload profile (scale-to-zero, pay per use). The Container Apps from
P0-058.3 reference its `id` output as their `managedEnvironmentId`.

Logs go to the §12.4 workspace via the **`azure-monitor`** destination and a diagnostic
setting on the environment, not via the `log-analytics` destination:

```bicep
appLogsConfiguration: { destination: 'azure-monitor' }
...
resource diagnostics 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  scope: environment
  properties: {
    workspaceId: workspaceId
    logs: [ { categoryGroup: 'allLogs', enabled: true } ]   // console + system logs
  }
}
```

`log-analytics` would need the workspace's shared key copied into the environment; this
route has no key to rotate or leak, and it's the only one that works behind Private Link.
Logs land in the `ContainerAppConsoleLogs` / `ContainerAppSystemLogs` tables. Metrics are not
copied into the workspace — they're already in Azure Monitor metrics, and copying them would
spend the daily cap.

Not included: Dapr (nothing in the stack uses it), VNet integration and zone redundancy
(zone redundancy requires a VNet; both are Phase 7 per conventions §9).

▶ Reference: [`infra/modules/containerAppsEnv.bicep`](../infra/modules/containerAppsEnv.bicep)

⚠ **Gotcha — the newest API version may have no Bicep types.** `Microsoft.App/managedEnvironments@2026-07-01`
is GA, but Bicep 0.47.16 ships no type definitions for it. You get `BCP081` ("does not have
types available") and — worse — **every property goes unchecked**, so a typo deploys and
fails (or is silently ignored) in Azure. Pin the newest version the CLI has types for
(`2026-01-01` here); a misspelt property then comes back as `BCP089` with a "did you mean".

⚠ **Gotcha — with `azure-monitor`, the environment's portal *Logs* blade is disabled.**
Query from the Log Analytics workspace instead (same tables). For real-time output use
`az containerapp logs show --follow`; ingested logs arrive several minutes late.

### 12.8 `containerApp.bicep` (P0-058.3)

Resource-group scoped, **one app per module call** — the API today, a worker or migrations
job later, each with its own role segment (`ca-ee-api-dev-eus-001`). Container App names cap
at **32 characters**, enforced with `@maxLength(32)`, so long role names fail the build rather
than the deploy.

Sizing is one input: `cpu` is one of the Consumption sizes (`'0.25'`…`'2'`, strings because
Bicep has no decimal type — converted with `json(cpu)`), and memory is looked up at the fixed
2 GiB-per-vCPU ratio, so an invalid CPU/memory pair can't be sent. `minReplicas` is 0 for
dev/staging (scale-to-zero) and 1 for prod (no cold start on the first request).

Probes are opt-in:

```bicep
module api 'modules/containerApp.bicep' = {
  scope: resourceGroup(rgName)
  params: {
    name: 'ca-ee-api-${environment}-eus-001', location: location, tags: tags
    environmentId: cae.outputs.id
    image: 'mcr.microsoft.com/k8se/quickstart:latest'   // placeholder, port 80
    targetPort: 80, externalIngress: true, cpu: '0.25', minReplicas: 0, maxReplicas: 1
    // livenessPath: '/health', readinessPath: '/ready'  ← once the real API image runs
  }
}
```

Identity is opt-in through one typed param, `identity: { id, clientId }?` (P0-062.1, see §12.18).
Not in the module yet: private-registry credentials and Key Vault secret references
(P0-062.3–.4). Until they land, the image must be publicly pullable and `env` holds only
non-secret values.

▶ Reference: [`infra/modules/containerApp.bicep`](../infra/modules/containerApp.bicep)

⚠ **Gotcha — a probe the image can't pass means the revision never becomes healthy.**
The placeholder image serves `/` on port 80 and nothing else. Setting `/health` or `/ready`
probes against it leaves the revision stuck unhealthy (and failing its traffic). Leave the
probe paths empty until the real API image is deployed, then set them in the same change.

### 12.9 `serviceBus.bicep` (P0-058.4)

Resource-group scoped. Creates the namespace (`sbns-ee-<env>-<region>-<unique>`, globally
unique like Key Vault) and whatever topics and subscriptions the caller passes as a typed
list — choosing them is P0-051's job:

```bicep
topics: [
  { name: 'domain-events', subscriptions: [ { name: 'payments' }, { name: 'audit-mirror', maxDeliveryCount: 5 } ] }
]
```

The module flattens that into one resource per subscription with a lambda
(`flatten(map(range(0, length(topics)), i => ...))`), keeping each subscription's parent
pointed at its own topic instance.

Fixed in the module:

- **`skuName` is `Standard` or `Premium`.** Basic has queues but no topics, and the outbox
  publishes to a topic — so Basic can't be passed at all.
- **`disableLocalAuth: true`.** No SAS keys, so no connection string exists. The API
  authenticates with Entra ID (`DefaultAzureCredential` → managed identity in Azure, your
  `az login` locally) and gets *Azure Service Bus Data Sender/Receiver* in P0-062.3.
- **Duplicate detection on every topic** (`duplicateDetectionWindow`, default `PT10M`).
  The outbox drain is at-least-once: if the process dies after publishing but before
  stamping the row, the next tick sends it again. The broker drops the repeat **if both
  sends carry the same `MessageId`**, so `ServiceBusOutboxPublisher` (P0-050.2.2) must set
  `MessageId` to the outbox row's id. Consumers must still be idempotent — a restart slower
  than the window gets past it.

The output `fullyQualifiedNamespace` (`<name>.servicebus.windows.net`) is what the Service Bus
client is constructed with.

▶ Reference: [`infra/modules/serviceBus.bicep`](../infra/modules/serviceBus.bicep)

⚠ **Gotcha — duplicate detection can't be added to an existing topic.** Service Bus
only accepts `requiresDuplicateDetection` when a topic is created; changing it later
means deleting and recreating the topic (and losing its messages and subscriptions). That's
why it's on from the first deploy even though nothing publishes yet.

**The topic list and the message contract (P0-051).** There is **one topic, `domain-events`**,
for every domain event, and one subscription per consumer. A subscription that names a
`subject` only receives messages whose `Subject` matches. Today that's one subscription,
`payments` (`subject: 'PaymentConfirmed'`) for the P0-052 handler. The same list is declared
twice and must stay in step:

| Where | Used by |
|---|---|
| [`infra/local/servicebus/Config.json`](../infra/local/servicebus/Config.json) | the local emulator (`docker compose --profile bus`) |
| `serviceBusTopics` default in [`main.dev.bicep`](../infra/main.dev.bicep) | sandbox deploys (P0-059.3); staging/prod pass theirs when they get Service Bus (P0-086/087) |

Every message the outbox publishes (P0-050.2.2) carries:

| Property | Value | Why |
|---|---|---|
| `MessageId` | outbox row id | duplicate detection drops re-sends |
| `Subject` | short event name, e.g. `PaymentConfirmed` | subscription routing (correlation filter) |
| `ApplicationProperties["EventType"]` | full CLR name | consumers that need the exact type |
| `ApplicationProperties["TenantId"]` | owning tenant | consumers re-establish tenant context |
| body / `ContentType` | the outbox payload / `application/json` | |

Routing on `Subject` rather than the full type name means moving an event class to another
namespace doesn't silently break a filter, and a correlation filter is cheaper for the broker
than a SQL one.

⚠ **Gotcha — a second rule filters nothing.** Every new subscription gets a `$Default` rule
that matches everything, and a subscription's rules are OR-ed. Adding a rule called `subject`
next to it would still deliver every message. The module writes the filter **as `$Default`**,
replacing the match-all.

⚠ **Gotcha — module paths must be relative.** A `module x 'D:/…/resourceGroup.bicep'`
reference fails with `BCP189: module reference scheme "D" is not recognized` — Bicep reads
the drive letter as a registry scheme (`br:`, `ts:`). Always reference modules relative to
the calling file.

### 12.10 `redis.bicep` (P0-058.5)

Resource-group scoped. **Azure Managed Redis** (`Microsoft.Cache/redisEnterprise`), not the
classic Azure Cache for Redis (`Microsoft.Cache/redis`) — the classic tiers stopped accepting new
instances on 2026-10-01 ([ADR-0008](./adr/0008-azure-managed-redis.md)). Two resources: the
cache (`amr-ee-<env>-<region>-<unique>`, a DNS name so it takes the §3.1 suffix) and its one
database, which must be named `default`.

```bicep
module redis 'modules/redis.bicep' = {
  name: 'redis'
  scope: resourceGroup(rgName)
  params: { name: 'amr-ee-dev-eus-${unique}', location: location, tags: tags,
            skuName: 'Balanced_B0', highAvailability: false }
}
```

`highAvailability` has no default on purpose — every environment file has to say whether it
wants a replica (off in dev/stg, on in prod per conventions §7).

Fixed in the module:

- **Access keys disabled** on the database. There is no password; the API connects with an Entra
  token (`Microsoft.Azure.StackExchangeRedis`). Access is granted with an **access-policy
  assignment** on the database (P0-062.3), not an Azure RBAC role.
- **TLS only, port 10000.** Not 6380 like the classic product.
- **No persistence.** Cache and locks only — durable state belongs in Postgres.
- **`clusteringPolicy` defaults to `NoCluster`**: one endpoint, so multi-key commands and Lua
  lock scripts behave like a plain Redis.

▶ Reference: [`infra/modules/redis.bicep`](../infra/modules/redis.bicep)

⚠ **Gotcha — clustering policy is (mostly) create-time.** `NoCluster` can later be switched to
`OSSCluster`/`EnterpriseCluster` in place; the reverse, or switching between the two clustered
policies, means deleting the database. That's why the default is the one that can still move.

⚠ **Gotcha — "Azure Cache for Redis" tutorials are now the wrong product.** Most samples still
show `Microsoft.Cache/redis` with `sku: { name: 'Basic', family: 'C', capacity: 0 }`. It builds
fine and fails at deploy with a creation-blocked error. Use `Microsoft.Cache/redisEnterprise`.

### 12.11 ~~`containerRegistry.bicep`~~ (P0-058.6) — removed

Built as one Basic Azure Container Registry shared by all environments, then **removed by
[ADR-0010](./adr/0010-ghcr-instead-of-acr.md)**: images now live on GitHub Container Registry
(`ghcr.io/razibur/early-eagles-api`), where private image storage and bandwidth are currently free.
CI pushes with its built-in `GITHUB_TOKEN`. The Container App pulls with a `read:packages`
token kept in Key Vault (P0-062.4); Container Apps can't use a managed identity against GHCR.
The module is recoverable from commit `208637a` if GitHub ever starts charging.

### 12.12 `main.dev.bicep` — the dev environment (P0-059.1)

> **Since [ADR-0009](./adr/0009-local-dev-no-cloud-dev-environment.md), dev runs locally** (`docker
> compose`, P0-059.5) and this template is deployed only as a throwaway sandbox smoke test.
> `EE_SANDBOX` now defaults to `true`; set it to `false` only to stand up a cloud dev on purpose.

The first file that *uses* the modules. Subscription-scoped: it creates `rg-ee-dev-eus` and
deploys every per-environment module into it.

```
resourceGroup ─┬─ logAnalytics ─┬─ appInsights
               │                └─ containerAppsEnv ── containerApp (api)
               ├─ keyVault
               ├─ postgresFlexible
               ├─ serviceBus
               └─ redis
```

What goes where:

- **In the file:** what makes it *dev*. The env code, region, every resource name (§3) and the
  §7 dev sizes (Postgres B1ms Burstable, Redis B0 without HA, Container App scaling 0→1, …).
- **In the parameter file (P0-059.2):** what's specific to *this* deployment. Tag `owner`/
  `costCenter`, the Postgres Entra admin, operator IPs for `psql`, and the Log Analytics daily cap,
  which is required and has no default.

Module deployments are named `<top-level deployment name>-<module>` (since P0-060.1 with an `-env` level in between; e.g.
`ee-dev-20261006-1430-env-psql`), so the per-run history §6 asks for is kept at every level.

Deliberately not wired yet: pulling the private image from ghcr.io (P0-062.4, [ADR-0010](./adr/0010-ghcr-instead-of-acr.md)), role assignments for the API identity (P0-062.2–.4; the identity itself landed in P0-062.1, §12.18), app env vars and health probes
(with the real API image, P0-084), and Service Bus topics (P0-051 passes `serviceBusTopics`).

▶ Reference: [`infra/main.dev.bicep`](../infra/main.dev.bicep)

⚠ **Gotcha — a sandbox deploy can squat the real Key Vault name.** Purge protection is on
everywhere, so a deleted vault's name stays reserved for its whole soft-delete retention (90 days).
If a throwaway deploy used `kv-ee-dev-eus-<suffix>`, tearing it down would block the real dev vault
for three months. `sandbox = true` deploys to `rg-ee-sandbox-eus`, seeds the suffix with
`dev-sandbox` (new Key Vault/Service Bus/Redis names), adds `-sbx` to the Postgres name and sets the
vault's retention to 7 days.

⚠ **Gotcha — `scope: resourceGroup(rg.outputs.name)` doesn't compile (`BCP120`).** A module's scope has to be
known when the deployment starts, so it can't come from another module's output. Scope by the
`resourceGroupName` variable and add `dependsOn: [rg]` instead. Modules that already consume an
output (App Insights, the Container Apps env, the app) get the dependency implicitly.

### 12.13 `main.dev.bicepparam` — dev values (P0-059.2)

Shared dev values are committed (`owner`, `costCenter`, a **1 GB/day** log cap). Values tied to a
person or machine come from environment variables, so set them in the shell before building or
deploying:

```pwsh
az login                                   # into the project tenant/subscription
$env:EE_PG_ADMIN_OBJECT_ID = az ad signed-in-user show --query id -o tsv
$env:EE_PG_ADMIN_NAME      = az ad signed-in-user show --query userPrincipalName -o tsv
$env:EE_OPERATOR_IP        = (Invoke-RestMethod https://api.ipify.org)   # optional: lets you psql in
# $env:EE_SANDBOX          = 'false'                                      # default is 'true' (ADR-0009)

az bicep build-params --file infra/main.dev.bicepparam   # sanity check
```

The two `EE_PG_ADMIN_*` variables have no default: if either is missing, Bicep stops with `BCP427`
before anything is sent to Azure. The operator IP is optional. Without it Postgres has no
firewall rules, which is fine until you want to `psql` in from your machine.

Three more optional variables, in every environment's param file (added with P0-063), cover the
values that change per deploy rather than per person:

| Variable | Default | For |
|---|---|---|
| `EE_API_IMAGE` | the public placeholder | the real image, e.g. `ghcr.io/razibur/early-eagles-api:<tag>` (CI sets it, P0-084) |
| `EE_API_PORT` | `80` | the port that image listens on |
| `EE_PG_ALLOW_AZURE_SERVICES` | `false` | opens Postgres to Azure-hosted services once the API really connects |

They're environment variables rather than edits to the committed files, so a deploy never
leaves a diff behind. The full order of operations, from first deploy to the real image, is the
[deploy-infra runbook](./runbooks/deploy-infra.md).

▶ Reference: [`infra/main.dev.bicepparam`](../infra/main.dev.bicepparam)

⚠ **Gotcha — a guest account's UPN isn't its email.** A Microsoft account (e.g. an outlook.com
address) invited into a tenant has a UPN like `name_outlook.com#EXT#@tenant.onmicrosoft.com`. Use
the value `az ad signed-in-user show` returns, not the email address. It's also the user name
`psql` expects.

### 12.14 ~~`main.shared.bicep`~~ (P0-059.4) — removed

Deployed the shared registry's resource group (`rg-ee-shared-eus`). Removed together with the
registry by [ADR-0010](./adr/0010-ghcr-instead-of-acr.md), along with the `shared` environment
code in `types.bicep`. Recoverable from commit `8cf194d`.

### 12.15 `environment.bicep` — one wiring for every environment (P0-060.1)

Once a second environment was coming, `main.dev.bicep`'s body moved into
[`infra/environment.bicep`](../infra/environment.bicep): the module graph from §12.12, every
resource name, the tag object and the sandbox logic. Each `main.<env>.bicep` is now a thin caller
that fixes two things:

- `environment`: `'dev'`, `'stg'` or `'prod'`.
- `sizing`: a typed `environmentSizing` object holding the §7 column for that environment.

```bicep
import { environmentSizing } from 'environment.bicep'

var sizing environmentSizing = {
  logRetentionInDays: 30
  postgres: { skuName: 'Standard_B1ms', skuTier: 'Burstable', storageSizeGB: 32,
              backupRetentionDays: 7, highAvailabilityMode: 'Disabled', geoRedundantBackup: 'Disabled' }
  redis:    { skuName: 'Balanced_B0', highAvailability: false }
  api:      { cpu: '0.25', minReplicas: 0, maxReplicas: 1 }
}
```

The environments can now differ only in the values they pass, never in how resources are wired.
The parameter files are untouched: `main.dev.bicep` kept exactly the same parameters.

How the refactor was checked: compile `main.dev.bicep` before and after, then compare each
module's inner template (identical) and parameters (equal once the `sizing` references are
resolved). Nested deployment names gain one level, e.g. `ee-dev-20261006-1430-env-psql`.

▶ Reference: [`infra/environment.bicep`](../infra/environment.bicep)

### 12.16 `main.staging.bicep` (P0-060.2)

The second caller of `environment.bicep`: `environment: 'stg'` and the §7 stg sizing, which today
matches dev. Staging is production-shaped in **topology** (same modules, same wiring, its own
resource group `rg-ee-stg-eus`), not in size. Resize it here if a load test ever needs it.

It takes the same parameters as dev except `sandbox`, which is hard-wired off: there's one shared
`rg-ee-sandbox-eus`, and throwaway deploys go through `main.dev.bicep`.
`main.staging.bicepparam` mirrors the dev file, with the same `EE_PG_ADMIN_*` /
`EE_OPERATOR_IP` variables (§12.13).

```pwsh
az deployment sub create --name ee-stg-$(Get-Date -Format yyyyMMdd-HHmm) --location eastus `
  --template-file infra/main.staging.bicep --parameters infra/main.staging.bicepparam
```

▶ Reference: [`infra/main.staging.bicep`](../infra/main.staging.bicep)

### 12.17 `main.prod.bicep` — and the minimum-cost posture (P0-061)

The owner's call for this platform is **as close to free as possible** (conventions §7, cost
posture). Prod therefore uses the dev sizes: Burstable `B1ms` Postgres with **no HA**, an API that
**scales to zero** (max 2 replicas, so the first request after idle has a few seconds of cold
start), 30-day logs and a 1 GB/day cap.

To make that possible, `environment.bicep` treats **Redis and Service Bus as optional**: they're
deployed only when the environment's `sizing` includes them.

```bicep
var sizing environmentSizing = {
  // …postgres, api, logRetentionInDays…
  serviceBus: { skuName: 'Standard' }     // present → deployed; leave out → not deployed
  // redis: { skuName: 'Balanced_B0', highAvailability: false }
}
```

Today **no environment has Redis** (nothing uses it), and **only dev has Service Bus** (the outbox
work, P0-051, needs it). When a resource is off, its outputs come back empty (`''` / `0`).
Turning one on is adding the block back, not a module change.

```pwsh
az deployment sub create --name ee-prod-$(Get-Date -Format yyyyMMdd-HHmm) --location eastus `
  --template-file infra/main.prod.bicep --parameters infra/main.prod.bicepparam
```

▶ Reference: [`infra/main.prod.bicep`](../infra/main.prod.bicep)

⚠ **Gotcha — reading an output of a conditional module.** `redis.outputs.hostName` fails the
build with `BCP318` ("may be null at the start of the deployment") when the module has an `if`. Use the safe-access form
`redis.?outputs.?hostName ?? ''`, which compiles to `tryGet(...)` + `coalesce(...)`.

### 12.18 `userAssignedIdentity.bicep` — the API's managed identity (P0-062.1)

The API authenticates to Azure (Postgres, Key Vault, Service Bus) as a **managed identity**, so
no password or connection-string secret exists for those services. `environment.bicep` creates
one per environment, `id-ee-api-<env>-eus` (CAF abbreviation `id`, conventions §4), and attaches
it to the Container App:

```bicep
module apiIdentity 'modules/userAssignedIdentity.bicep' = {
  scope: resourceGroup(resourceGroupName)
  dependsOn: [rg]
  params: { name: 'id-ee-api-${environment}-eus', location: location, tags: tags }
}

module api 'modules/containerApp.bicep' = {
  params: {
    // …
    identity: { id: apiIdentity.outputs.id, clientId: apiIdentity.outputs.clientId }
  }
}
```

**User-assigned rather than system-assigned.** A system-assigned identity only exists once the
app does. The app's first revision has to pull its private image with a token that the identity
reads from Key Vault (P0-062.4), so the identity and its access have to come first. A
user-assigned identity also keeps its role assignments if the app is deleted and recreated.
There's one identity per role (api now, later worker / migrations), so each gets only the access
it needs.

The module outputs `id`, `principalId` (the object that role assignments in P0-062.2/.3 grant
to) and `clientId`. The Container App sets **`AZURE_CLIENT_ID`** to the client ID, so
`DefaultAzureCredential` in the API picks this identity without guessing. The entry points
re-export `apiIdentityPrincipalId` and `apiIdentityClientId`.

`identity` is a nullable typed object, not two loose strings, so an id without its client ID is a
build error (`BCP035`). Leaving it out compiles to `identity: { type: 'None' }`.

▶ Reference: [`infra/modules/userAssignedIdentity.bicep`](../infra/modules/userAssignedIdentity.bicep)

⚠ **Gotcha — `DefaultAzureCredential` with a user-assigned identity needs `AZURE_CLIENT_ID`.**
Without it, the managed-identity credential asks IMDS for *the* identity and gets an error when
the identity isn't system-assigned (or when more than one is attached). The module sets it
whenever an identity is passed; don't remove it from `env`.

### 12.19 The identity's Postgres role — `infra/sql/api-role/` (P0-062.2.2)

Bicep can create the identity and the server, but **not a role inside Postgres**. That's
data-plane SQL, and ARM doesn't run it. Two scripts, run once per environment by the server's
Entra administrator after deploy:

| Script | Database | Does |
|---|---|---|
| [`01-create-principal.sql`](../infra/sql/api-role/01-create-principal.sql) | `postgres` | `pgaadauth_create_principal_with_oid(name, principalId, 'service', false, false)`: a role named after the identity, bound to its object ID. Azure only. Skips if the role exists. |
| [`02-grants.sql`](../infra/sql/api-role/02-grants.sql) | `earlyeagles` | CONNECT, schema USAGE, SELECT/INSERT/UPDATE/DELETE on all tables, and the same as **default privileges** for tables future migrations create |

```pwsh
psql "host=<server> dbname=postgres user=<entra-admin> sslmode=require" `
  -v role_name=id-ee-api-dev-eus -v principal_id=<apiIdentityPrincipalId> `
  -f infra/sql/api-role/01-create-principal.sql
psql "host=<server> dbname=earlyeagles user=<entra-admin> sslmode=require" `
  -v role_name=id-ee-api-dev-eus -f infra/sql/api-role/02-grants.sql
```

**No DDL.** The API never calls `Migrate`; migrations run as the admin. So the API role can't
`CREATE`, `ALTER`, `DROP` or `TRUNCATE`, and it isn't allowed to read `__EFMigrationsHistory`.
`audit_events` gets **SELECT + INSERT only**. Its trigger already rejects UPDATE/DELETE, and
withholding the privileges too means dropping the trigger alone doesn't reopen the table.

Both scripts are idempotent, and they fail with a non-zero exit when a `-v` variable is missing
(`RAISE EXCEPTION` under `ON_ERROR_STOP`, because psql's `\quit` exits 0).

**Testing locally** (no `pgaadauth` there): copy the migrated database
(`CREATE DATABASE x TEMPLATE earlyeagles`), create a stand-in `CREATE ROLE … LOGIN PASSWORD …`,
then run `02-grants.sql` against the copy.

⚠ **Gotcha — default privileges are per creator.** `ALTER DEFAULT PRIVILEGES` only applies to
tables created by the role it names (`FOR ROLE`). The script uses the role running it unless you
pass `-v migration_owner=<role>`. If migrations ever run as a different role (a migrations
identity, say), re-run the script with that role. Otherwise new tables arrive with no grants,
and the API gets `permission denied` on its first query against them.

⚠ **Gotcha — `principal_id` is the object ID, not the client ID.** Use the
`apiIdentityPrincipalId` output. `AZURE_CLIENT_ID` is the other one.

**Wiring the app (P0-062.2.3).** `environment.bicep` gives the API two plain env vars (nothing in
them is secret):

```bicep
env: [
  { name: 'Postgres__Authentication', value: 'Entra' }
  { name: 'ConnectionStrings__Postgres'
    value: 'Host=${psql.outputs.fqdn};Database=${psql.outputs.databaseName};Username=${apiIdentity.outputs.name};SslMode=VerifyFull' }
]
```

`Username` is the identity's name, taken from the module output rather than retyped, and the
entry points export it as `apiIdentityName`. Pass that output as `role_name` to the SQL scripts,
so the role and the connection string always agree. There's no `Password`. The API fetches a
token instead (§9, P0-062.2.1), and refuses to start in Entra mode if a password is present.

⚠ **Gotcha — Npgsql's `SslMode=Require` doesn't check the certificate.** It encrypts, but it
accepts any server certificate. `VerifyFull` also checks the chain and the host name. Azure
Postgres certificates chain to public roots in the .NET container image's trust store, so it
needs no extra setup.

### 12.20 The identity's access to Key Vault, Service Bus and Redis (P0-062.3)

Every data service here has its keys or passwords turned off (Key Vault RBAC, Service Bus
`disableLocalAuth`, Redis `accessKeysAuthentication: 'Disabled'`), so an identity can only get
in through an explicit grant. Each grant lives **in the module that owns the resource**, as a
list of principal IDs, and `environment.bicep` passes the API identity:

| Module | Param | Grant | Scope |
|---|---|---|---|
| `keyVault.bicep` | `secretsUserPrincipalIds` | RBAC **Key Vault Secrets User** (read secrets only) | the vault |
| `serviceBus.bicep` | `dataSenderPrincipalIds` / `dataReceiverPrincipalIds` | RBAC **Azure Service Bus Data Sender / Receiver** | the namespace |
| `redis.bicep` | `dataAccessPrincipalIds` | Redis **access-policy assignment** to `default` (not RBAC) | the database |

Putting the grant inside the module means it's deployed exactly when the resource is. Service
Bus exists only in dev today, and Redis nowhere, so their grants follow automatically. It also
needs no `existing` lookups. The role assignment itself:

```bicep
resource secretsUsers 'Microsoft.Authorization/roleAssignments@2022-04-01' = [
  for principalId in secretsUserPrincipalIds: {
    name: guid(vault.id, principalId, keyVaultSecretsUserRoleId)
    scope: vault
    properties: {
      roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', keyVaultSecretsUserRoleId)
      principalId: principalId
      principalType: 'ServicePrincipal'
    }
  }
]
```

The API gets both Service Bus roles because it both publishes (the outbox drain) and consumes
(the P0-052 handlers). When a separate worker exists, the receiver role moves to its identity.

⚠ **Gotcha — set `principalType` on role assignments for a new identity.** Without it, ARM
looks the principal up in Entra ID. An identity created seconds earlier in the same deployment
often hasn't replicated yet, and the assignment fails with `PrincipalNotFound`. With
`ServicePrincipal` set, the lookup is skipped.

⚠ **Gotcha — role assignment names must be GUIDs, and stable.** Use
`guid(scope, principal, role)`. A random or changing name makes a redeploy try to create a
second assignment of the same role, which fails with `RoleAssignmentExists`.

⚠ **Gotcha — verify built-in role IDs; don't trust memory.** They're the same in every tenant,
but they're 36 hex characters. My remembered Service Bus Data Receiver ID was off by one
character, and nothing in Bicep would have caught that before a failed deploy. The source of
truth is Microsoft's built-in roles reference, or `az role definition list --name "<role>"`.

⚠ **Gotcha — Redis data access isn't RBAC.** Azure RBAC on `redisEnterprise` covers the control
plane only. Data access is a `databases/accessPolicyAssignments` child. The client signs in with
the identity's **object ID as the user name** and an Entra token as the password.

### 12.21 Pulling the private `ghcr.io` image (P0-062.4)

Images live on GitHub Container Registry ([ADR-0010](./adr/0010-ghcr-instead-of-acr.md)), and
they're private. Container Apps can use a managed identity only with ACR, so for GHCR the app
pulls with a **GitHub token scoped to `read:packages` only**. The token sits in Key Vault, and
the app reads it **as its managed identity**:

```bicep
// containerApp.bicep (with `registry` set)
secrets: [
  { name: 'registry-password', keyVaultUrl: registry.passwordKeyVaultSecretUrl, identity: identity.id }
]
registries: [
  { server: 'ghcr.io', username: 'razibur', passwordSecretRef: 'registry-password' }
]
```

`environment.bicep` attaches the registry **only when `apiImage` starts with `ghcr.io/`**. The
public placeholder image needs none, and referencing a secret that doesn't exist yet would fail
the deploy. Because the secret URL comes from `kv.outputs.uri`, the app deploys after the vault,
and so after the identity's Secrets User grant (§12.20).

**Before the first `ghcr.io` deploy of an environment** (operator, once):

1. Create a GitHub **classic** personal access token with **only `read:packages`**, and give it
   an expiry. GitHub Packages doesn't accept fine-grained tokens.
2. Give yourself permission to write secrets. The vault uses RBAC, and Owner/Contributor
   include **no data access**:
   ```pwsh
   $kv = az keyvault show -g rg-ee-dev-eus -n <vault> --query id -o tsv
   az role assignment create --role "Key Vault Secrets Officer" --scope $kv `
     --assignee (az ad signed-in-user show --query id -o tsv)
   ```
3. Store the token. Read it from a file so it doesn't land in your shell history, and record the
   expiry so it shows up in the portal:
   ```pwsh
   az keyvault secret set --vault-name <vault> --name ghcr-pull-token `
     --file token.txt --expires 2027-10-26T00:00:00Z
   Remove-Item token.txt
   ```
4. Deploy with `apiImage = 'ghcr.io/razibur/early-eagles-api:<tag>'`.

**Rotating** means `az keyvault secret set` with a new token. The app's reference has **no
version**, so Container Apps picks up the new value (it re-reads Key Vault references
periodically, and a new revision always reads the latest). No redeploy is needed. Rotation goes
in the infra runbook (P0-063).

⚠ **Gotcha — a registry without an identity can't read the password.** The module calls
`fail('… registry requires identity …')` in that case, inside `identity ?? fail(…)`, so the
deployment fails validation with that message. `??` short-circuits, so `fail` only runs when the
identity really is missing.

⚠ **Gotcha — first deploy right after the grant can still fail the pull.** An RBAC assignment can
take a few minutes to take effect. If the first revision reports it can't read the Key Vault
secret, wait and redeploy; nothing needs changing.

---

## 12A. Continuous integration — GitHub Actions

Three workflows run on every PR to `main` and every push to `main`. None has a `paths:` filter: a
path-filtered required check never reports on PRs outside its filter and blocks the merge forever.

| Workflow | Jobs | What runs |
|---|---|---|
| [`backend.yml`](../.github/workflows/backend.yml) (P0-078.1, P0-079) | `build + unit tests` · `integration tests (tenant-isolation gate)` | Release build with warnings-as-errors and the Unit project, then the Integration project against Testcontainers Postgres (Docker is preinstalled on `ubuntu-latest`). The Service Bus emulator tests skip because `EE_SERVICEBUS_EMULATOR` isn't set. |
| [`web.yml`](../.github/workflows/web.yml) (P0-078.2, P1-029.6) | `lint + build` · `browser tests (Playwright)` · `journey (web + API + Postgres)` | `npm ci` at the root (one lockfile for every workspace), `npm run lint`, `npm run build`, then `npm run test:e2e` on the runner's Google Chrome plus a downloaded WebKit for the iphone project (P0-070.5), with the HTML report uploaded as an artifact for 14 days. The journey job runs `npm --workspace web run test:journey` with the .NET SDK and a `postgres:17` service container, passed in as `EE_JOURNEY_POSTGRES`. It needs no secrets: the sign-in key pair is made fresh for each run. It uploads `playwright-report-journey` |
| [`security.yml`](../.github/workflows/security.yml) (P0-081, P0-082) | `secrets (gitleaks)` · `sast (semgrep)` | gitleaks over the full git history, and Semgrep CE's `p/default` rules over C#, TypeScript, Dockerfiles and workflows. Also runs weekly. Any finding fails the job. See below. |

Validate workflow files locally before pushing; the image bundles shellcheck for the `run:` steps:

```bash
MSYS_NO_PATHCONV=1 docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:1.7.7 -no-color
```

**Every action is pinned to a commit SHA**, e.g.
`uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`. A tag like `@v4` can be
moved by whoever controls the action's repo, which is how the `tj-actions` and `trivy-action`
compromises spread. Dependabot understands the `# vX.Y.Z` comment and bumps the SHA and the comment
together. Semgrep fails the build on an unpinned `uses:`.

**Security scanning (P0-081, P0-082).** On a private repo, GitHub's secret scanning and CodeQL are
paid, so [ADR-0012](./adr/0012-gitleaks-and-semgrep-instead-of-github-advanced-security.md) runs free
tools instead. Both are pinned container images (tag + digest) and need no account.

| Job | Tool | Notes |
|---|---|---|
| `secrets (gitleaks)` | gitleaks 8.30.1, `git` mode, `fetch-depth: 0` | built-in rules plus [`.gitleaks.toml`](../.gitleaks.toml), whose only allowlist covers the public Azure role IDs in the Bicep files |
| `sast (semgrep)` | Semgrep CE 1.180.0, `--config p/default --error --metrics=off` | the first scan found 18 unpinned actions and a Dockerfile without `USER`; both fixed, now 0 findings |

The local commands, what to do when a job fails (rotate a real secret *before* removing it), and an
optional pre-commit hook are in [`runbooks/security-scanning.md`](./runbooks/security-scanning.md).

⚠ **Gotcha — gitleaks allowlist conditions are OR'd.** An `[[allowlists]]` entry with both `paths`
and `regexes` skips a finding when *either* matches. An entry for `infra/*.bicep` therefore
silenced a planted Stripe key in a Bicep file. Use `condition = "AND"`, or (as here) a specific
regex on its own. Anchoring that regex with `^…$` under `regexTarget = "line"` matched nothing.
Always re-run the planted-secret check after editing the file.

⚠ **Gotcha — gitleaks ignores placeholder-looking keys.** A test value like `sk_live_…abcd0123456789`
isn't reported. Plant a random string when testing the rules.

**Public repo: branch protection, push protection, CodeQL (P0-015, ADR-0013).** On 2026-10-28 the
repo was made public, where these are free:

- **Branch protection on `main`**, enforced for admins too. Every change needs a PR, which must be up
  to date with `main` and green on the six required checks: both `backend` jobs, both `web` jobs,
  `secrets (gitleaks)` and `sast (semgrep)`.
- **GitHub secret scanning with push protection.**
- **Dependabot alerts and security updates.**
- **CodeQL** ([`codeql.yml`](../.github/workflows/codeql.yml)) for C# (build mode `none`, so no SDK
  setup), JavaScript/TypeScript and the workflows themselves. It's advisory for now.

Branch protection was set through the REST API (`PUT /repos/{owner}/{repo}/branches/main/protection`),
and checked by pushing an empty commit straight to `main`, which GitHub rejected (*protected branch
hook declined*). Merge PRs with rebase (CONTRIBUTING.md).

⚠ **Gotcha — branch protection on a private repo needs a paid plan.** On GitHub Free, both the
protection and rulesets APIs return `403 Upgrade to GitHub Pro or make this repository public`.

**First Dependabot alerts (2026-10-28).** Turning on alerts showed Next.js 16.2.6 with several
critical remote-code-execution advisories (image optimization, `use cache`, `next/og`). It was upgraded
to **16.4.1**, which fixes all of them and was exactly 14 days old. `npm audit fix` (no `--force`)
cleared the transitive ones within their ranges. What remains are 3 low-severity issues in the shadcn
CLI's `deepmerge`, which has no fix and isn't run by the app. `shadcn` is a runtime dependency only
because `globals.css` imports `shadcn/tailwind.css`.

**Dependency updates (P0-080).** [`.github/dependabot.yml`](../.github/dependabot.yml) covers NuGet
(`/apps/api`), npm (the root lockfile, every workspace) and GitHub Actions. It runs weekly on Monday
06:00 US Eastern, groups minor and patch bumps into one PR per ecosystem (majors stay separate), and
uses **`cooldown: default-days: 14`**, so a release must be two weeks old before it's proposed: the
same rule used by hand. Commit prefixes are `deps(api)`, `deps(web)` and `deps(ci)`. Security
advisories are not delayed by the schedule. The file validates against SchemaStore's
`dependabot-2.0` schema.

The first batch of PRs (2026-10-28) showed three major upgrades that can't land yet. Each is now an
`ignore` entry with the reason and the condition for revisiting it:

| Package | Why it fails | Revisit when |
|---|---|---|
| `typescript` 7 | `next build` fails on the native compiler | Next.js supports TS 7 |
| `eslint` 10 | `eslint-plugin-react` (via `eslint-config-next`) calls the removed `context.getFilename()` | `eslint-config-next` supports ESLint 10 |
| `Microsoft.OpenApi` 3 | ASP.NET Core 10's OpenAPI source generator emits code that only compiles against 2.x (`CS0200` on `IOpenApiMediaType.Example`) | .NET 11 |

**The API image (P0-084).** [`apps/api/Dockerfile`](../apps/api/Dockerfile) is a two-stage build: the
.NET 10 SDK restores (project files first, so the layer is cached) and publishes, then the result is
copied into **`mcr.microsoft.com/dotnet/aspnet:10.0-noble-chiseled-extra`**. That image has no shell and no
package manager, carries `tzdata` and ICU (the club time zone needs them), runs as the non-root `app` user (uid 1654) and listens on **8080**. The commit is
passed in as `SOURCE_REVISION` → `-p:SourceRevisionId`, so `/health` reports `1.0.0+<sha>` even though
the build context has no `.git`. The Dockerfile also states `USER $APP_UID`: the base image already
defaults to that user, but saying so keeps it true if the base changes.

```bash
docker build -f apps/api/Dockerfile -t early-eagles-api --build-arg SOURCE_REVISION=$(git rev-parse HEAD) .
docker run --rm -p 5090:8080 -e "ConnectionStrings__Postgres=Host=host.docker.internal;Port=55432;Database=earlyeagles;Username=postgres;Password=postgres" early-eagles-api
```

[`api-image.yml`](../.github/workflows/api-image.yml) builds and pushes it to
`ghcr.io/razibur/early-eagles-api` with the built-in `GITHUB_TOKEN` (`packages: write`). It runs on
`workflow_run` after **`backend` succeeds on `main`**, so an image only exists for a commit that passed
the unit tests and the tenant-isolation gate.

⚠ **Gotcha — `workflow_run`'s `branches:` filter matches the head branch *name*.** A fork PR from a
branch called `main` matches `branches: [main]` too. Since the repo went public, that would have let
a green `backend` run on fork code trigger an image build with `packages: write`. The job's `if:` now
also requires `workflow_run.event == 'push'` and `head_repository.full_name == github.repository`.
`actions/checkout` v7 refuses fork PR checkouts under `workflow_run` as well, but the workflow
shouldn't depend on that. It checks out that exact commit and tags it
`sha-<commit>`, plus the moving `main` tag. There is no `latest`. The GitHub Actions cache keeps the
restore layer between runs.

Verified locally: the image builds, runs as uid 1654, `/health` reports the HEAD commit, and `/ready`
is healthy against the compose Postgres.

⚠ **Gotcha — the build context is the repo root.** The analyzer severities live in
`apps/api/.editorconfig`, which inherits the root `.editorconfig`. With `apps/api` as the context, the
first build failed on hundreds of `SA1633` errors that the local build has switched off. The
allow-list in [`apps/api/Dockerfile.dockerignore`](../apps/api/Dockerfile.dockerignore) keeps the
root context down to ~245 KB. BuildKit reads `<Dockerfile>.dockerignore` next to the Dockerfile.

⚠ **Gotcha — `libgssapi_krb5.so.2: cannot open shared object file`.** Npgsql prefers Kerberos (GSS)
encryption by default and loads that library on every connection, and the chiseled image doesn't
have it. `PostgresDataSourceFactory` now sets `GssEncryptionMode.Disable` unless the connection
string mentions GSS. Nothing in the platform uses Kerberos.

⚠ **Gotcha — "Failed to determine the https port for redirect".** This is expected in the container.
TLS ends at the Container Apps ingress, and the app serves plain HTTP on 8080.

**SBOM on release (P0-083).** [`sbom.yml`](../.github/workflows/sbom.yml) runs when a GitHub release
is published, or by hand with `workflow_dispatch`. It attaches two CycloneDX files to the release
and keeps them as a 90-day artifact:

| File | Tool | Scope |
|---|---|---|
| `api.cdx.json` | CycloneDX .NET 6.3.1 (`--recursive --exclude-test-projects`) | the API and every NuGet package it pulls in (66 components today) |
| `web.cdx.json` | `@cyclonedx/cyclonedx-npm` 6.0.1 (`--workspace web --omit dev`) | the web app's runtime npm tree (376 today; Playwright, ESLint and the like omitted) |

Both were generated locally with the same flags before the workflow was written.

⚠ **Gotcha — `cyclonedx-npm` fails on `npm ls` noise.** `npm ls` reports other operating systems'
optional native packages as "unmet" and exits non-zero. `--ignore-npm-errors` is the tool's switch
for that. CI starts from `npm ci`, so there's no extraneous local clutter either.

⚠ **Gotcha — Git Bash rewrites `/repo` into a Windows path.** Without `MSYS_NO_PATHCONV=1`, Docker
receives `-w C:/Program Files/Git/repo` and refuses to start.

**First run on GitHub (2026-10-28).** The first push of `main` passed `backend` (1m25s) and `web`
(2m04s), then `api-image` pushed `ghcr.io/razibur/early-eagles-api:sha-f0b063d`. Dependabot opened its
first PRs within minutes; majors come one per PR and need reading before merge.

## 13. Not-yet-built (and where it goes)

Everything below is **planned, not built** — see [`Implementation-Plan.md`](../Implementation-Plan.md)
for the task breakdown and [`Plan.md`](../Plan.md) for the full stack/roadmap.

| Area | Status | Where it plugs in |
|---|---|---|
| **Service Bus end-to-end runs** (P0-050.3, P0-052.2, P0-026.2.2) | done locally (2026-11-02) | green against the compose emulator; CI still skips them (no `EE_SERVICEBUS_EMULATOR` there) |
| **Web Push** (P0-068) | subscribe built | `push_subscriptions` table and `POST /push/subscribe` (P0-068.3, P0-068.4, §9.10); the worker shows pushes and handles taps (P0-068.2.1, §4.1); `/account` turns them on per device (P0-068.2.2, §4.1); the VAPID keys (P0-068.1) and the real-key check (P0-068.2.3) are next; sending is P1-026 (notifier, directory, sender and bus handler are in, P1-026.1–.4; the real-key check, P1-026.5, is next) |
| **Clerk auth** (B2B Orgs = tenants) | started | the signed webhook endpoint provisions tenants from `organization.created` and members from `organizationMembership.created` (§8.5); and keeps each member's profile in step with `user.updated` (P0-036.4–.5); and accepts Clerk session tokens as JWT bearer, with the active organization read from them (P0-035.2–.3, §8.6); and grants `tenant-admin` / `member` only on the session's own club (P0-038.1); `TenantMember` / `TenantAdmin` policies (P0-038.2) |
| **Email (Resend)** | sender built | `IEmailSender` with a Resend and a logging implementation (P0-053.1, §9.9); the first real send waits for the account (P0-011, P0-055) |
| **Stripe Billing** | started | signed webhook endpoint (P0-043.1, P0-044, §8.7); tenant Stripe ids (P0-045.1); checkout → `SubscriptionStarted` (P0-043.2); failed payment → past due (P0-043.4); subscription events → suspend / reactivate / end on Free (P0-043.3); price → plan through `Stripe:Prices` (P0-045.2; empty until the dashboard prices, P0-042; a new subscription's plan waits for its first `updated`, see §8.7); checkout UI Phase 2. Tenant *subscription* billing only — **not** member dues |
| **SignalR / Redis / Service Bus** | later phases | realtime, cache/locks (Azure Managed Redis, [ADR-0008](./adr/0008-azure-managed-redis.md)), messaging |
| **Cloud + IaC** | conventions written | **Azure** + **Bicep** (`infra/`), per [ADR-0002](./adr/0002-enterprise-saas-reframe.md). Naming, tagging, region and SKU rules are settled in [`infra-conventions.md`](./infra-conventions.md); the P0-057 modules (resource group, Key Vault, Log Analytics, App Insights), the P0-058.1–.5 modules (Postgres, Container Apps environment, Container App, Service Bus, Redis; the registry was dropped for ghcr.io per ADR-0010) and the shared tag type exist (§12), every planned module, the shared `environment.bicep` wiring, the dev, staging and prod entry points with their parameter files exist (§12.12–12.17), sized for minimum cost, the API has a user-assigned managed identity (§12.18; role assignments P0-062.2–.4 next), and nothing is deployed. |
| **CD to Azure** (P0-086/087/088) | waits on Azure | CI, image push, Dependabot and SBOMs exist (§12A); staging/prod deploys and the migration runner need the subscription and an OIDC identity |

**On Vercel specifically:** the operative stack ([ADR-0002](./adr/0002-enterprise-saas-reframe.md))
targets **Azure**, not Vercel. The Next.js frontend *could* deploy to Vercel, but that is not
the chosen path and no Vercel config exists in the repo. If a future ADR adopts Vercel for the
web tier, document it there first — **do not** introduce a deployment target without an ADR.

---

## Appendix A — version pin table

Exact versions currently in the repo (source of truth = the `.csproj`/`package.json` files):

| Package / tool | Version |
|---|---|
| .NET SDK / runtime | 10.0.x (LTS) |
| ASP.NET Core OpenAPI | 10.0.7 |
| Swashbuckle.AspNetCore.SwaggerUI | 10.2.1 |
| Microsoft.OpenApi | 2.7.5 (pinned over a transitive CVE) |
| Microsoft.Bcl.Cryptography | 10.0.16 (pinned over a transitive CVE: GHSA-jhxf-6qff-p2jg, via JwtBearer → IdentityModel 8.19.2) |
| Mediator.Abstractions / SourceGenerator | 3.0.* |
| FluentValidation (+ DI ext) | 12.1.1 |
| Riok.Mapperly | 4.3.1 |
| Microsoft.EntityFrameworkCore (+ Relational, Design) | 10.0.11 |
| Npgsql.EntityFrameworkCore.PostgreSQL | 10.0.3 |
| Azure.Identity | 1.21.0 |
| Azure.Messaging.ServiceBus | 7.21.0 |
| Azure.Monitor.OpenTelemetry.AspNetCore (OpenTelemetry 1.15.x) | 1.6.0 |
| OpenTelemetry.Exporter.OpenTelemetryProtocol · Npgsql.OpenTelemetry | 1.15.3 · 10.0.3 |
| Microsoft.Extensions.Hosting.Abstractions / Options.ConfigurationExtensions | 10.0.11 |
| Microsoft.Extensions.Diagnostics.HealthChecks.Abstractions | 10.0.11 |
| dotnet-ef (local tool) | 10.0.11 |
| StyleCop.Analyzers | 1.2.0-beta.556 |
| NetArchTest.Rules | 1.3.2 |
| xunit / runner | 2.9.3 / 3.1.4 |
| Microsoft.NET.Test.Sdk | 17.14.1 |
| Microsoft.AspNetCore.Authentication.JwtBearer | 10.0.13 |
| Microsoft.Extensions.Http (typed `HttpClient`, Infrastructure) | 10.0.13 |
| Stripe.net (pins Stripe API `2026-10-28.endive`) | 53.1.0 |
| Microsoft.AspNetCore.Mvc.Testing | 10.0.9 |
| Testcontainers.PostgreSql | 4.14.0 |
| Next.js / React | 16.4.1 / 19.2.4 |
| @playwright/test (web e2e, uses installed Chrome) | 1.64.0 |
| @tanstack/react-query | 5.104.2 |
| @clerk/nextjs | 7.9.26 (exact) |
| zustand | 5.0.15 |
| Tailwind CSS | v4 |
| Node.js | ≥ 22 · npm 11 |
| Postgres (dev/test image) | postgres:17 |
| Bicep CLI | 0.47.16 |
| `Microsoft.Resources/resourceGroups` API | 2024-03-01 |
| `Microsoft.KeyVault/vaults` API | 2024-11-01 |
| `Microsoft.OperationalInsights/workspaces` API | 2023-09-01 |
| `Microsoft.Insights/components` API | 2020-02-02 |
| `Microsoft.DBforPostgreSQL/flexibleServers` (+ children) API | 2025-08-01 |
| Azure Postgres major version | 17 |
| `Microsoft.App/managedEnvironments` API | 2026-01-01 (newest with Bicep types) |
| `Microsoft.Insights/diagnosticSettings` API | 2021-05-01-preview |
| `Microsoft.App/containerApps` API | 2026-01-01 |
| `Microsoft.ServiceBus/namespaces` (+ topics, subscriptions) API | 2024-01-01 |
| `Microsoft.ManagedIdentity/userAssignedIdentities` API | 2024-11-30 |
| gitleaks (CI image) | 8.30.1 |
| Semgrep CE (CI image) | 1.180.0 |
| actionlint (local workflow lint) | 1.7.7 |

---

## Appendix B — the gotcha catalogue

A quick index of the traps documented above, for when you hit the symptom:

| Symptom | Cause | Fix |
|---|---|---|
| `NETSDK1045: does not support targeting .NET 10.0` | .NET 10 SDK missing / broken install | install SDK 10.0.x into `Program Files` (elevated) |
| `corepack enable` fails on Windows | Node in `Program Files` needs admin | use npm 11, or enable pnpm from an elevated shell |
| `MSB3277` EF Core Relational version conflict | Npgsql 10.0.3 references Relational 10.0.4 | pin `Microsoft.EntityFrameworkCore.Relational` 10.0.11 |
| `CA2214` when deriving `Id` from a composite key | virtual member called in base ctor | keep scalars as the key; use EF **constructor binding** for `Id` |
| Query filter uses the wrong tenant across requests | filter captured a value; model is cached | reference the DbContext member (`CurrentTenantId`) in the filter |
| `CA1711` on a `*Collection` xUnit class | reserved suffix | rename to `*CollectionDefinition` |
| xUnit `IAsyncLifetime` signature mismatch | v2 uses `Task`, not `ValueTask` | return `Task` |
| Generated EF migration breaks the strict build | warnings-as-errors + StyleCop | our migrations happen to be clean; if not, mark them generated |
| `/whoami` returns 400 even with a subdomain | no `tenants` row with that slug, or the tenant is deactivated | create the tenant (Clerk webhook, §8.5); deactivated tenants never resolve (§8.3) |
| Package downgrade error after adding EF | test project pinned an older `Microsoft.Extensions.*` | bump the transitive pin to match (10.0.11) |
| Domain events never reach the outbox | payload serialised as `IDomainEvent`, or the buffer cleared before it was read | serialise the runtime type; snapshot `DomainEvents` first |
| `BackgroundService` test fails only in a full run | `StartAsync` schedules `ExecuteAsync`; stopping first cancels it before the body runs | wait for a log-line signal before asserting or stopping |
| `az bicep build` → `Bicep CLI not found` | Bicep is not bundled with az | `az bicep install` |
| `BCP189: module reference scheme "D" is not recognized` | absolute Windows path in a `module` reference | reference modules by relative path |
| Key Vault redeploy fails: name already in use | previous vault is soft-deleted and purge-protected | `az keyvault recover --name <vault>` |
| Logs stop arriving partway through the day | Log Analytics daily cap reached; ingestion paused until reset | expected; raise `dailyQuotaGb` if normal volume hits it |
| Postgres deploy rejects `version: '17'` though Bicep built it | API version older than `2025-08-01` | use `2025-08-01`+; Bicep doesn't validate the enum |
| `BCP081: does not have types available` | API version newer than the Bicep CLI's type library; properties go unchecked | pin the newest version the CLI has types for |
| Container Apps environment has no *Logs* blade in the portal | logs destination is `azure-monitor` | query the Log Analytics workspace directly |
| The install card never appears | the device was already asked, the cookie choice is still open, or Chrome hasn't judged the app installable | delete `ee-install-card`, decide cookies, check DevTools → Application → Manifest (§4.1) |
| The browser's `POST /api/push/subscribe` is a 404 | the API route carried its own `/api`, and the forwarder strips `/api`, so it reached `/api/api/push/subscribe` | API routes never start with `/api`; the subscribe route is `/push/subscribe` (P0-068.3.3) |
| “Turn on notifications” still says “Not yet” after setting the key | `NEXT_PUBLIC_*` values are inlined by `next build` | set `NEXT_PUBLIC_VAPID_PUBLIC_KEY` before building, then rebuild (§4.1) |
| Users keep running an old service worker after a deploy | `/sw.js` came from a cache | keep `updateViaCache: "none"` + `no-cache` on `/sw.js` (§4.1) |
| `npm run build`: `'textTransform' does not exist in type …XAxisTickContentProps` | CSS-only property passed as an SVG attribute in a Recharts `tick` object | move it into `tick.style` (§4.1) |
| DevTools says the app isn't installable: *incognito* | private / automation profile | test in a normal profile (§4.2) |
| `MissingMessageHandlerException` though the handler exists | `options.Assemblies` set from a variable; the generator scanned nothing | use `[typeof(AssemblyMarker)]` (§9.8) |
| `FindAsync` returns null for a row that exists | tenant query filter, no tenant resolved | `IgnoreQueryFilters()` for setup code (§9.8) |
| `/ready` hangs ~15 s when the DB host is unresponsive | Npgsql connect timeout, no check timeout | register the check with `timeout:` (§7) |
| New Container App revision never becomes healthy | liveness/readiness probe on a path the image doesn't serve | leave `livenessPath`/`readinessPath` empty for placeholder images |
| Service Bus rejects a connection string / SAS token (auth failure) | namespace has SAS keys disabled | authenticate with Entra (`DefaultAzureCredential`) + a data role |
| Redis deploy fails: creation blocked / SKU unavailable | `Microsoft.Cache/redis` (Azure Cache for Redis) — closed to new instances since 2026-10-01 | use `Microsoft.Cache/redisEnterprise` (Azure Managed Redis), ADR-0008 |
| Redis client can't connect on 6380 / rejects the access key | Azure Managed Redis listens on **10000** and has access keys disabled | port 10000 + Entra token via `Microsoft.Azure.StackExchangeRedis` |
| Real dev deploy fails: Key Vault name already in use, but nothing is in `rg-ee-dev-eus` | an earlier throwaway deploy used the real name; the deleted vault is purge-protected | deploy throwaways with `sandbox = true`; otherwise wait out retention or recover the vault |
| `BCP427: Environment variable "EE_PG_ADMIN_OBJECT_ID" does not exist` | `main.dev.bicepparam` reads the Postgres admin from the shell | set `EE_PG_ADMIN_OBJECT_ID` / `EE_PG_ADMIN_NAME` (§12.13) |
| `BCP318: The value of type "module | null" may be null` | reading an output of a module that has an `if` | use `mod.?outputs.?x ?? <fallback>` |
| API in Azure gets `ManagedIdentityCredential authentication unavailable` / no identity found | user-assigned identity attached but `AZURE_CLIENT_ID` not set | pass `identity` to `containerApp.bicep` — it sets the variable (§12.18) |
| Container App can't pull the `ghcr.io` image (`UNAUTHORIZED`) | image is private; the app has no registry credentials, or the `read:packages` token expired | wire / rotate the token (P0-062.4, [ADR-0010](./adr/0010-ghcr-instead-of-acr.md)) |
| Service Bus emulator container exits (139) right after start; log: "Max Duplicate detection window supported 5m" | a topic in `Config.json` asks for more than `PT5M` | set `DuplicateDetectionHistoryTimeWindow` to `PT5M` or less locally (Azure allows longer) |
| `docker compose up` fails with `iptables … DOCKER-ISOLATION-STAGE-1 does not exist`, or host ports don't reach containers | Rancher Desktop's VM networking (seen 2026-10) | use Docker Desktop (verified on engine 29.8.2: network, health check and migrations over 55432 all work) |
| Migrations / `psql` "succeed" but the container DB is empty | a native Windows Postgres owns `localhost:5432` and took the connection | use the compose port 55432 + `ConnectionStrings__Postgres` (§11) |
| `dotnet ef`: startup project doesn't reference `Microsoft.EntityFrameworkCore.Design` | Api project used as startup | `--startup-project apps/api/src/EarlyEagles.Infrastructure` |
| Service Bus emulator container exits immediately | `ACCEPT_EULA` not `Y`, or `MSSQL_SA_PASSWORD` empty/weak, so SQL Server never starts | set both in `.env` (§11); `docker compose --profile bus logs mssql` |
| Telemetry test fails now and then in CI: `Assert.Single() … did not contain any matching items` for the request span | the client gets the response before ASP.NET Core stops the request activity (on `HttpContext` dispose) | wait for the span (`WaitForSpanAsync`, 5 s) instead of asserting straight after the call |
| A fork PR could trigger a `workflow_run` job meant for `main` | `branches:` on `workflow_run` filters by head branch name, not repository | also check `workflow_run.event == 'push'` and `head_repository.full_name` (§12A) |
| CodeQL `js/bad-code-sanitization` on the theme boot script | values interpolated (`JSON.stringify`) into code injected via `dangerouslySetInnerHTML` | keep the script a plain literal; the reload e2e test guards the duplicated storage key (§4.5) |
| Webhook redelivery → 500, duplicate key on `IX_tenants_clerk_organization_id` | the request's `ApplicationDbContext` was created before the tenant was set, so the filter hid the existing row | platform reads use their own context; set the tenant before touching the request's (§8.5) |
| Background poller reads zero rows forever | its scope has no ambient tenant, so the query filter matches nothing | `IgnoreQueryFilters()` on the drain query |
| gitleaks misses a planted secret | an allowlist with `paths` + `regexes` (OR'd), or a placeholder-looking test value | `condition = "AND"` or regex only; plant a random value (§12A) |
| Signed-in admin gets no `tenantRole` on their own club | the tenant row has no `clerk_organization_id` (seed data), or the session's active organization is another club | link the tenant (webhook, §8.5); switch the active org in Clerk (§8.6) |
| A new page answers 404 in `next dev`, though its `app/<route>/page.tsx` exists | a long-running dev server (here, two days old) missed the new route folder on Windows | restart `next dev`; check `.next/dev/server/app/` lists the route |
| Swagger UI's *Authorize* token isn't sent / generated client omits the token | the operation has no `security` requirement | it comes from `BearerSecurityRequirementOperationTransformer`; guard the endpoint with `RequireAuthorization` (§7) |
| Role from a v2 session token is `admin`, webhook role is `org:admin` | v2's compact `o.rol` omits the prefix | read it through `ClerkActiveOrganization.From`, which restores it (§8.6) |
| `--seed-journey` says it runs in Testing only, though `ASPNETCORE_ENVIRONMENT=Testing` is set | `dotnet run` applied `launchSettings.json`, whose profile sets `Development` | add `--no-launch-profile` (§8) |
| `--seed-journey` says it drops only a database whose name contains 'journey' | the connection string points at another database, e.g. your dev `earlyeagles` (P1-029.4) | point it at `earlyeagles_journey`; the journey's database is dropped on every run |
| journey spec: `getaddrinfo ENOTFOUND journey.localhost` | Playwright's `request` client uses Node's resolver, which doesn't map `*.localhost` on Windows | call `/api/*` from the page with `fetch` (§8) |
| journey spec: an answer shown after the click is gone after `reload()` | the reload cancelled the in-flight PUT; the page had only updated optimistically (P1-029.5) | `await page.waitForResponse(...)` for the write, and check `ok()`, before reloading (§8) |
| `the reserved names are exactly the API's` fails in `tenant-subdomain.spec.ts` | `ReservedSlugs.cs` and `apps/web/lib/tenancy/reserved-slugs.ts` differ (P2-010.2) | make the web copy match the API's list, same order |
| an API response has `"status":3` where the web expects `"Taken"` | the enum property has no `JsonStringEnumConverter<T>` attribute (P2-010.4) | add `[property: JsonConverter(typeof(JsonStringEnumConverter<T>))]` to the record parameter |
| API won't start: `Clerk:TestSigningKey is for the journey test only` | the journey test's key reached a host that isn't `ASPNETCORE_ENVIRONMENT=Testing` (P1-029.1) | remove the setting; it belongs only to the journey run |
| Every Clerk session token → 401 though the signature is right | `Clerk:AuthorizedParties` missing the web origin the token's `azp` names (e.g. `http://localhost:3000`) | add the exact origin, no trailing slash (§8.6) |
| Resend → 403 with error 1010 though the API key is right | the request has no `User-Agent` header | send one; the typed client registration adds `EarlyEagles/<version>` (§9.9) |
| Every Stripe webhook → 400 "Unsupported Stripe API version" | the dashboard endpoint sends another API release train than Stripe.net pins | set the endpoint's API version to the one in the error, or upgrade Stripe.net (§8.7) |
| Stripe webhooks → 400 "Invalid webhook signature" locally | `stripe listen` signs with its own session secret, not the dashboard endpoint's | use the `whsec_` the CLI prints (§8.7) |
| `invoice.payment_failed` leaves the tenant active; log event 1608 "no tenant is billed to customer" | the tenant never recorded that customer (checkout made outside the platform, see the row below) | link the tenant to the customer first (§8.7) |
| Stripe checkout paid but the tenant has no `stripe_customer_id`; log event 1606 | the session had no `client_reference_id`, or not the tenant id (e.g. a Payment Link or a dashboard checkout) | create sessions through the platform, which sets it (P2-008); link the tenant by hand (§8.7) |
| A cancelled subscription leaves the tenant on its paid plan; log event 1610 "not its current subscription" | the event names an older subscription than `stripe_subscription_id` (the tenant resubscribed, or was linked by hand to another one) | expected for old subscriptions; if the id is the live one, fix the tenant's recorded id (§8.7) |
| A paid subscription leaves the tenant on Free; log event 1613 "no price in Stripe:Prices" | the dashboard price isn't mapped in `Stripe:Prices` | add `Stripe__Prices__<price_id>=Pro` and restart; the next `customer.subscription.updated` sets the plan (§8.7) |
| A new subscription leaves the tenant on Free though its price is mapped; log event 1611 on `customer.subscription.created` | `created` arrived before `checkout.session.completed` linked the subscription | expected until P2-008 closes the gap; any later `updated` sets the plan (§8.7) |
| A "bad setting stops the host" test passes locally but fails on CI with `ObjectDisposedException: IServiceProvider` | `WebApplicationFactory` races a host that fails to start: the app's thread can dispose it before the factory reads it | test the `ValidateOnStart` checks through `AddInfrastructure` + `IStartupValidator.Validate()` instead (`StartupSettingsValidationTests`) |
| `secrets (gitleaks)` flags a made-up key in a test | gitleaks scans all of history, so editing the test doesn't clear it | allowlist that exact value in `.gitleaks.toml`, then run the planted-secret check (runbook §4) |
| `TimeZoneNotFoundException` in the container only | plain chiseled images have no `tzdata` | use the `-chiseled-extra` image (§ club time zone, P1-007.1) |
| A test passes locally but gets 404 on CI | it relies on a flag from the gitignored `appsettings.Development.json` | set the flag in the test host (`UseSetting`), as `SessionApi` does |
| `security` → `sast` fails: `github-actions-mutable-action-tag` | a new `uses:` with a tag instead of a SHA | pin the full commit SHA with a `# vX.Y.Z` comment (§12A) |
| iphone e2e: page shows "This page couldn't load" after a tap; trace has `undefined is not an object (evaluating 'e.date.split')` | WebKit stopped routing fetches to `page.route` once the service worker took control; the echo API answered | `serviceWorkers: "block"` on the iphone project (§4.6) |
| iphone e2e: click times out, "… from <section role="dialog"> subtree intercepts pointer events" | the cookie banner / install card covers the target on the short iPhone screen | start as a returning visitor (iphone-setup); keep `--floating-card-space` padding (§4.6) |

---

*Keep this document current: when a build step, version, or setup gotcha changes, update the
relevant section and Appendix A/B in the same change. See [PROGRESS.md](../PROGRESS.md) for
live task status.*
