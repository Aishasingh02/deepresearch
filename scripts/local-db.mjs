// A local PostgreSQL with data in .data/postgres. Press Ctrl+C to stop.
//   npm run local      database, migrations and the app in one terminal
//   npm run db:local   database only
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { connect } from "node:net";
import EmbeddedPostgres from "embedded-postgres";

const startApp = process.argv.includes("--app");
const port = Number(process.env.LOCAL_DB_PORT ?? 5432);
const databaseDir = ".data/postgres";
const pg = new EmbeddedPostgres({
  databaseDir,
  user: "research",
  password: "research",
  port,
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => {},
});

const inUse = await new Promise((resolve) => {
  const socket = connect(port, "127.0.0.1")
    .on("connect", () => (socket.destroy(), resolve(true)))
    .on("error", () => resolve(false));
});

// An earlier run may have left the database running; reuse it.
if (!inUse) {
  if (!existsSync(`${databaseDir}/PG_VERSION`)) await pg.initialise();
  await pg.start();
  try {
    await pg.createDatabase("deep_research");
  } catch (error) {
    if (!String(error).includes("already exists")) throw error;
  }
}
console.log("PostgreSQL is running on port", port);

const stop = async (code = 0) => {
  if (!inUse) await pg.stop();
  process.exit(code);
};
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop());

if (startApp) {
  try {
    for (const args of [["generate"], ["migrate", "deploy"]]) {
      execFileSync(process.execPath, ["node_modules/prisma/build/index.js", ...args], { stdio: "inherit" });
    }
    spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev"], { stdio: "inherit" }).on("exit", (code) => stop(code ?? 0));
  } catch {
    await stop(1);
  }
} else {
  setInterval(() => {}, 60_000);
}
