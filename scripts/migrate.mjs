import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const onVercel = process.env.VERCEL === "1" || Boolean(process.env.VERCEL);
if (onVercel) {
  const vercelEnv = process.env.VERCEL_ENV?.trim() ?? "";
  if (vercelEnv === "") {
    console.error("migrate: VERCEL is set but VERCEL_ENV is missing or empty");
    process.exit(1);
  }
  if (vercelEnv !== "production") {
    console.log(
      `migrate: skipping migrations because VERCEL_ENV is ${vercelEnv}; migrations run only when VERCEL_ENV is production`,
    );
    process.exit(0);
  }
}

const pooled = process.env.DATABASE_URL?.trim() ?? "";
const unpooled = process.env.DATABASE_URL_UNPOOLED?.trim() ?? "";
const url = unpooled || pooled;
const files = (await readdir("migrations").catch(() => []))
  .filter((f) => f.endsWith(".sql"))
  .sort();
if (url === "" || files.length === 0) {
  if (onVercel && url === "") {
    console.error("migrate: DATABASE_URL_UNPOOLED or DATABASE_URL is required on Vercel");
    process.exit(1);
  }
  console.log("migrate: nothing to do");
  process.exit(0);
}
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query("set lock_timeout = '60s'");
  await client.query("select pg_advisory_lock(7272741)");
  await client.query(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set((await client.query("select name from schema_migrations")).rows.map((r) => r.name));
  const pending = files.filter((f) => !done.has(f));
  if (pending.length === 0) {
    console.log(`migrate: already applied ${files.join(", ")}`);
  }
  for (const file of pending) {
    await client.query("begin");
    try {
      await client.query(await readFile(`migrations/${file}`, "utf8"));
      await client.query("insert into schema_migrations (name) values ($1)", [file]);
      await client.query("commit");
      console.log(`migrate: applied ${file}`);
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  }
} finally {
  await client.end();
}
