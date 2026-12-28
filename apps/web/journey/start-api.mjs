// Starts the real API for the full-stack journey (P1-029.4); the journey's
// Playwright config runs it as a web server.
//
//   1. Postgres: EE_JOURNEY_POSTGRES when set (CI's service container), else
//      the repo's docker compose Postgres, started here and waited on.
//   2. Builds the API, then `--seed-journey`: drops the journey database,
//      migrates it and seeds the journey's club (JourneySeeder.cs).
//   3. Runs the API in the Testing environment until Playwright stops it.
//
// The API's settings come from the environment the config passes in. Always
// with --no-launch-profile: launchSettings.json would otherwise force
// ASPNETCORE_ENVIRONMENT=Development, and --seed-journey refuses that.
import { spawn, spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import path from "node:path"

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, "../../..")
const project = path.join(repoRoot, "apps/api/src/EarlyEagles.Api")
const defaultPostgres = "Host=localhost;Port=55432;Database=earlyeagles_journey;Username=postgres;Password=postgres"

function run(command, args) {
  const result = spawnSync(command, args, { cwd: repoRoot, stdio: "inherit", env: process.env })
  if (result.status !== 0) {
    console.error(`[journey] ${command} ${args.join(" ")} failed (${result.status ?? result.error})`)
    process.exit(1)
  }
}

if (!process.env.EE_JOURNEY_POSTGRES) {
  console.log("[journey] starting the docker compose Postgres")
  run("docker", ["compose", "up", "-d", "--wait", "postgres"])
}
process.env.ConnectionStrings__Postgres = process.env.EE_JOURNEY_POSTGRES || defaultPostgres

const dotnet = ["run", "--project", project, "--no-launch-profile", "--no-build"]
console.log("[journey] building the API")
run("dotnet", ["build", project, "-v", "q", "-nologo"])
console.log("[journey] recreating and seeding the journey database")
run("dotnet", [...dotnet, "--", "--seed-journey"])

console.log("[journey] starting the API")
const api = spawn("dotnet", dotnet, { cwd: repoRoot, stdio: "inherit", env: process.env })
api.on("exit", (code) => process.exit(code ?? 1))
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => api.kill(signal))
