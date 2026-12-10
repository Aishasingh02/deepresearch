// End-to-end test of the built application: real PostgreSQL, real HTTP, stand-in
// Gemini and Tavily servers. Run "npm run build" first.
//   node tests/e2e/run.mjs            run the checks
//   node tests/e2e/run.mjs --serve    keep the app running for manual inspection
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { startStubApis } from "../helpers/stub-apis.mjs";

const serve = process.argv.includes("--serve");
if (!existsSync(".next/BUILD_ID")) throw new Error('No production build found. Run "npm run build" first.');

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const dataDir = mkdtempSync(join(tmpdir(), "dra-e2e-"));
const dbPort = await freePort();
const database = new EmbeddedPostgres({
  databaseDir: join(dataDir, "pg"),
  user: "e2e",
  password: "e2e",
  port: dbPort,
  persistent: false,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => {},
});
const DATABASE_URL = `postgresql://e2e:e2e@127.0.0.1:${dbPort}/e2e`;
let stub;
let app;
let sql;
const appPort = serve ? 3111 : await freePort();
const BASE = `http://127.0.0.1:${appPort}`;
const appLog = [];

async function startApp() {
  app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(appPort), "-H", "127.0.0.1"], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      DATABASE_URL,
      AUTH_SECRET: "e2e-secret-e2e-secret-e2e-secret-e2e",
      AUTH_URL: BASE,
      GEMINI_API_KEY: "stub-key",
      GEMINI_BASE_URL: `${stub.url}/v1beta`,
      GEMINI_MODEL: "stub-model",
      TAVILY_API_KEY: "stub-key",
      TAVILY_BASE_URL: stub.url,
      LLM_INPUT_COST_PER_MTOK: "1",
      LLM_OUTPUT_COST_PER_MTOK: "2",
      RESEARCH_RUNS_PER_HOUR: "100",
      MAX_CONCURRENT_PER_USER: "2",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  app.stdout.on("data", (d) => appLog.push(String(d)));
  app.stderr.on("data", (d) => appLog.push(String(d)));
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${BASE}/login`).then((r) => r.ok, () => false)) return;
    await sleep(200);
  }
  throw new Error("The application did not start.");
}

function killApp() {
  if (!app || app.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    app.once("exit", resolve);
    app.kill("SIGKILL");
  });
}

function client() {
  const jar = new Map();
  const request = async (path, { method = "GET", body, headers = {}, form } = {}) => {
    const response = await fetch(BASE + path, {
      method,
      redirect: "manual",
      headers: {
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
        ...(body ? { "content-type": "application/json" } : {}),
        ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
        ...headers,
      },
      body: form ? new URLSearchParams(form) : body ? JSON.stringify(body) : undefined,
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const at = pair.indexOf("=");
      jar.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return response;
  };
  const json = async (path, options) => {
    const response = await request(path, options);
    return { status: response.status, data: await response.json().catch(() => null) };
  };
  const signIn = async (email, password) => {
    const { data } = await json("/api/auth/csrf");
    await request("/api/auth/callback/credentials", { method: "POST", form: { csrfToken: data.csrfToken, email, password } });
  };
  const signUp = async (email, password = "correct-horse-battery") => {
    const created = await json("/api/register", { method: "POST", body: { email, password, name: "Test" } });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    await signIn(email, password);
  };
  const session = async (id) => (await json(`/api/research/${id}`)).data.session;
  const events = async (id, after = 0) => {
    const response = await request(`/api/research/${id}/events?after=${after}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/event-stream/);
    const text = await response.text(); // resolves when the server sends "end" and closes
    return text
      .split("\n\n")
      .map((block) => ({ event: /^event: (.*)$/m.exec(block)?.[1], data: /^data: (.*)$/m.exec(block)?.[1] }))
      .filter((m) => m.event)
      .map((m) => ({ event: m.event, data: JSON.parse(m.data) }));
  };
  const until = async (id, predicate, label) => {
    for (let i = 0; i < 300; i++) {
      const current = await session(id);
      if (predicate(current)) return current;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${label}`);
  };
  const research = async (query, extra = {}) => {
    const { status, data } = await json("/api/research", { method: "POST", body: { query, mode: "STANDARD", ...extra } });
    assert.equal(status, 201, JSON.stringify(data));
    assert.equal(data.startError, null);
    return data.id;
  };
  return { request, json, signIn, signUp, session, events, until, research };
}

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}

async function runChecks() {
  const alice = client();
  const mallory = client();
  const anonymous = client();
  let id;

  await check("private APIs and pages require sign-in", async () => {
    assert.equal((await anonymous.json("/api/research")).status, 401);
    // With a loading skeleton, Next streams a 200 and redirects inside the response.
    const page = await anonymous.request("/history");
    const target = page.headers.get("location") ?? (await page.text());
    assert.match(target, /\/login\?callbackUrl=%2Fhistory/);
  });

  await check("registration, validation and sign-in", async () => {
    await alice.signUp("alice@example.com");
    await mallory.signUp("mallory@example.com");
    assert.equal((await alice.json("/api/research")).status, 200);
    const duplicate = await anonymous.json("/api/register", {
      method: "POST",
      body: { email: "ALICE@example.com", password: "correct-horse-battery" },
    });
    assert.equal(duplicate.status, 409);
    const short = await alice.json("/api/research", { method: "POST", body: { query: "x", mode: "STANDARD" } });
    assert.equal(short.status, 400);
  });

  await check("cross-origin writes are rejected", async () => {
    const result = await alice.json("/api/research", {
      method: "POST",
      body: { query: "forged request from elsewhere", mode: "QUICK" },
      headers: { origin: "https://evil.example" },
    });
    assert.equal(result.status, 403);
  });

  await check("research runs two rounds and streams real events", async () => {
    id = await alice.research("Compare the stub models on accuracy and licensing");
    const messages = await alice.events(id);
    const types = messages.filter((m) => m.event === "research").map((m) => m.data.type);
    for (const type of ["run.started", "plan.created", "task.completed", "source.added", "findings.extracted",
      "citations.validated", "report.completed", "run.completed"]) {
      assert.ok(types.includes(type), `missing ${type}: ${types.join(",")}`);
    }
    const seqs = messages.filter((m) => m.event === "research").map((m) => m.data.seq);
    assert.deepEqual(seqs, seqs.map((_, i) => i + 1));
    assert.deepEqual(messages.at(-1), { event: "end", data: { status: "COMPLETED" } });
    const replay = await alice.events(id, seqs.at(-2));
    assert.equal(replay.filter((m) => m.event === "research").length, 1);
  });

  await check("report, sources and findings are persisted and grounded", async () => {
    const s = await alice.session(id);
    assert.equal(s.status, "COMPLETED");
    assert.equal(s.title, "Stub model comparison");
    assert.equal(s.iteration, 2);
    assert.equal(s.stopReason, "coverage_sufficient");
    assert.ok(s.sources.length >= 4);
    assert.ok(s.findings.length >= 4 && s.findings.every((f) => f.evidence.length > 0));
    assert.match(s.report.markdown, /## References/);
    assert.doesNotMatch(s.report.markdown, /invented\.example|S99/);
    assert.equal(s.report.validation.removedUrls, 1);
    assert.equal(s.report.validation.removedUnknownCitations, 1);
    for (const source of s.sources.filter((x) => x.citationNumber)) assert.ok(s.report.markdown.includes(source.url));
    assert.ok(s.usage.llmCalls > 0 && s.usage.searchCalls === 3);
    assert.ok(s.estimatedCostUsd > 0);
    const source = await alice.json(`/api/research/${id}/sources/1`);
    assert.ok(source.data.source.evidence.length > 0);
    const download = await alice.request(`/api/research/${id}/report?format=md`);
    assert.match(download.headers.get("content-disposition"), /stub-model-comparison\.md/);
  });

  await check("pages render for the owner with security headers", async () => {
    for (const path of ["/", "/history", "/settings", `/research/${id}`, `/research/${id}/report`]) {
      const response = await alice.request(path);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get("content-security-policy"), /frame-ancestors 'none'/);
      const html = await response.text();
      if (path !== "/settings") assert.match(html, /Stub model comparison/, path);
    }
  });

  await check("other users cannot see or change the session", async () => {
    for (const [path, options] of [
      [`/api/research/${id}`],
      [`/api/research/${id}/report`],
      [`/api/research/${id}/sources`],
      [`/api/research/${id}/sources/1`],
      [`/api/research/${id}/events`],
      [`/api/research/${id}`, { method: "PATCH", body: { title: "hijacked" } }],
      [`/api/research/${id}`, { method: "DELETE" }],
      [`/api/research/${id}/cancel`, { method: "POST" }],
      [`/api/research/${id}/resume`, { method: "POST" }],
    ]) {
      assert.equal((await mallory.json(path, options)).status, 404, `${options?.method ?? "GET"} ${path}`);
    }
    assert.equal((await mallory.json("/api/research")).data.sessions.length, 0);
    const page = await (await mallory.request(`/research/${id}/report`)).text();
    assert.match(page, /NEXT_HTTP_ERROR_FALLBACK;404|This page or research session does not exist/);
    assert.doesNotMatch(page, /Stub model|stub-site/);
  });

  await check("rename and search history", async () => {
    assert.equal((await alice.json(`/api/research/${id}`, { method: "PATCH", body: { title: "My comparison" } })).status, 200);
    const { data } = await alice.json("/api/research?q=my%20comp");
    assert.equal(data.sessions[0].title, "My comparison");
  });

  await check("identical searches are served from the cache", async () => {
    const second = await alice.research("Compare the stub models once more");
    const s = await alice.until(second, (x) => x.status === "COMPLETED", "cached run");
    assert.equal(s.usage.cacheHits, 3);
    assert.equal(s.usage.searchCalls, 0);
  });

  await check("cancel stops a run and resume completes it", async () => {
    stub.setDelay(700);
    const run = await alice.research("Cancel and resume this stub research");
    await alice.until(run, (x) => x.plan !== null, "plan");
    assert.equal((await alice.json(`/api/research/${run}/cancel`, { method: "POST" })).status, 202);
    const cancelled = await alice.until(run, (x) => x.status === "CANCELLED", "cancellation");
    assert.equal(cancelled.report, null);
    const callsAtCancel = stub.count("/gemini");
    await sleep(1500);
    assert.equal(stub.count("/gemini"), callsAtCancel, "work continued after cancel");

    stub.setDelay(0);
    assert.equal((await alice.json(`/api/research/${run}/resume`, { method: "POST" })).status, 202);
    await alice.until(run, (x) => x.status === "COMPLETED", "resume");
  });

  await check("a provider failure is reported safely and is resumable", async () => {
    stub.failNext("/gemini", 401, 1);
    const run = await alice.research("This stub research fails at first");
    const failed = await alice.until(run, (x) => x.status === "FAILED", "failure");
    assert.match(failed.errorMessage, /Check GEMINI_API_KEY/);
    assert.doesNotMatch(failed.errorMessage, /stub failure/);
    await alice.json(`/api/research/${run}/resume`, { method: "POST" });
    await alice.until(run, (x) => x.status === "COMPLETED", "retry");
  });

  await check("a killed server leaves research that resumes from its checkpoint", async () => {
    stub.setDelay(900);
    const run = await alice.research("Survive a server crash please");
    await alice.until(run, (x) => x.stage === "SEARCH" || x.stage === "EXTRACT", "searching");
    await killApp();
    stub.setDelay(0);
    // Age the heartbeat instead of waiting for it to go stale.
    await sql.query(`UPDATE "ResearchSession" SET "heartbeatAt" = (now() AT TIME ZONE 'utc') - interval '10 minutes' WHERE id = $1`, [run]);
    await startApp();
    assert.equal((await alice.session(run)).status, "INTERRUPTED");
    const understandCalls = () => sql.query(`SELECT count(*)::int AS n FROM "ResearchEvent" WHERE "sessionId" = $1 AND type = 'stage.started' AND payload->>'stage' = 'UNDERSTAND'`, [run]);
    await alice.json(`/api/research/${run}/resume`, { method: "POST" });
    await alice.until(run, (x) => x.status === "COMPLETED", "recovery");
    assert.equal((await understandCalls()).rows[0].n, 1, "completed steps were repeated");
  });

  await check("deleting removes the data and checkpoints", async () => {
    stub.setDelay(700);
    const run = await alice.research("Delete this while it is running");
    await alice.until(run, (x) => x.plan !== null, "plan");
    assert.equal((await alice.json(`/api/research/${run}`, { method: "DELETE" })).status, 200);
    stub.setDelay(0);
    await sleep(1500);
    assert.equal((await alice.json(`/api/research/${run}`)).status, 404);
    for (const table of ['"ResearchSession" WHERE id', '"ResearchEvent" WHERE "sessionId"', "langgraph.checkpoints WHERE thread_id"]) {
      const { rows } = await sql.query(`SELECT count(*)::int AS n FROM ${table} = $1`, [run]);
      assert.equal(rows[0].n, 0, table);
    }
    // Completed runs drop their checkpoints too.
    const { rows } = await sql.query("SELECT count(*)::int AS n FROM langgraph.checkpoints");
    assert.equal(rows[0].n, 0);
  });

  await check("changing the password revokes existing sessions", async () => {
    const other = client();
    await other.signIn("mallory@example.com", "correct-horse-battery");
    assert.equal((await other.json("/api/research")).status, 200);
    const changed = await mallory.json("/api/settings/password", {
      method: "POST",
      body: { currentPassword: "correct-horse-battery", newPassword: "another-long-password" },
    });
    assert.equal(changed.status, 200);
    assert.equal((await other.json("/api/research")).status, 401);
  });
}

async function cleanup() {
  await killApp();
  await sql?.end().catch(() => {});
  await stub?.close();
  await database.stop().catch(() => {});
  rmSync(dataDir, { recursive: true, force: true });
}

try {
  await database.initialise();
  await database.start();
  await database.createDatabase("e2e");
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL },
    stdio: "pipe",
  });
  sql = new pg.Client({ connectionString: DATABASE_URL });
  await sql.connect();
  // STUB_DELAY_MS slows the stand-ins down so progress can be watched with --serve.
  stub = await startStubApis({ delayMs: Number(process.env.STUB_DELAY_MS ?? 0) });
  await startApp();

  if (serve) {
    console.log(`Serving with stand-in providers at ${BASE}. Press Ctrl+C to stop.`);
    process.on("SIGINT", () => cleanup().then(() => process.exit(0)));
    await new Promise(() => {});
  } else {
    await runChecks();
    console.log(`\n${passed} end-to-end checks passed.`);
  }
} catch (error) {
  console.error(error);
  console.error("\n--- application log (tail) ---\n", appLog.join("").slice(-5000));
  process.exitCode = 1;
} finally {
  if (!serve) await cleanup();
}
