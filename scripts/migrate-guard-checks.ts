import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const migrateScript = fileURLToPath(new URL("./migrate.mjs", import.meta.url));
const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const dummyDatabaseUrl = "postgres://127.0.0.1:1/curb_check_guard_should_not_connect";

type MigrateResult = {
  status: number | null;
  stdout: string;
  stderr: string;
};

function runMigrate(env: Record<string, string | undefined>): MigrateResult {
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  delete childEnv.DATABASE_URL;
  delete childEnv.DATABASE_URL_UNPOOLED;
  delete childEnv.VERCEL;
  delete childEnv.VERCEL_ENV;
  for (const [key, value] of Object.entries(env)) {
    if (value == null) delete childEnv[key];
    else childEnv[key] = value;
  }
  const result = spawnSync(process.execPath, [migrateScript], {
    cwd: repoRoot,
    env: childEnv,
    encoding: "utf8",
    timeout: 10_000,
  });
  if (result.error) throw result.error;
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function combinedOutput(result: MigrateResult): string {
  return `${result.stdout}\n${result.stderr}`;
}

let failed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`ok  ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`fail  ${name}`);
    console.error(error);
  }
}

check("Vercel preview skips migrations before any database connection", () => {
  const result = runMigrate({
    VERCEL: "1",
    VERCEL_ENV: "preview",
    DATABASE_URL: dummyDatabaseUrl,
    DATABASE_URL_UNPOOLED: dummyDatabaseUrl,
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /skipping migrations because VERCEL_ENV is preview/);
  assert.doesNotMatch(combinedOutput(result), /DATABASE_URL_UNPOOLED or DATABASE_URL is required on Vercel/);
  assert.doesNotMatch(combinedOutput(result), /ECONNREFUSED|connect ECONNREFUSED|password authentication/i);
});

check("Vercel preview skips even when the database URL is missing", () => {
  const result = runMigrate({
    VERCEL: "1",
    VERCEL_ENV: "preview",
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /skipping migrations because VERCEL_ENV is preview/);
  assert.doesNotMatch(combinedOutput(result), /DATABASE_URL_UNPOOLED or DATABASE_URL is required on Vercel/);
});

check("Vercel development skips migrations before any database connection", () => {
  const result = runMigrate({
    VERCEL: "1",
    VERCEL_ENV: "development",
    DATABASE_URL: dummyDatabaseUrl,
  });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /skipping migrations because VERCEL_ENV is development/);
  assert.doesNotMatch(combinedOutput(result), /ECONNREFUSED|connect ECONNREFUSED|password authentication/i);
});

check("Vercel production still requires a database URL", () => {
  const result = runMigrate({
    VERCEL: "1",
    VERCEL_ENV: "production",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /DATABASE_URL_UNPOOLED or DATABASE_URL is required on Vercel/);
  assert.doesNotMatch(combinedOutput(result), /skipping migrations/);
});

check("Vercel with missing VERCEL_ENV fails without connecting", () => {
  const result = runMigrate({
    VERCEL: "1",
    DATABASE_URL: dummyDatabaseUrl,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /VERCEL is set but VERCEL_ENV is missing or empty/);
  assert.doesNotMatch(combinedOutput(result), /DATABASE_URL_UNPOOLED or DATABASE_URL is required on Vercel/);
  assert.doesNotMatch(combinedOutput(result), /ECONNREFUSED|connect ECONNREFUSED|password authentication/i);
});

check("Vercel with empty VERCEL_ENV fails without connecting", () => {
  const result = runMigrate({
    VERCEL: "1",
    VERCEL_ENV: "   ",
    DATABASE_URL: dummyDatabaseUrl,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /VERCEL is set but VERCEL_ENV is missing or empty/);
  assert.doesNotMatch(combinedOutput(result), /ECONNREFUSED|connect ECONNREFUSED|password authentication/i);
});

check("non-Vercel builds keep the previous no-database behaviour", () => {
  const result = runMigrate({});
  assert.equal(result.status, 0);
  assert.match(result.stdout, /migrate: nothing to do/);
  assert.doesNotMatch(combinedOutput(result), /skipping migrations/);
  assert.doesNotMatch(combinedOutput(result), /VERCEL_ENV/);
});

if (failed) {
  console.error(`\n${failed} migrate guard check(s) failed`);
  process.exit(1);
}
console.log("\nall migrate guard checks passed");
