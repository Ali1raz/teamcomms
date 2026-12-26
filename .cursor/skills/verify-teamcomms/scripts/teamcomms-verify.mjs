#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "../../../..");
const TMP_ROOT = "/tmp/teamcomms-verify";
const TOOLS_DIR = path.join(TMP_ROOT, "tools");
const POINTER = path.join(TMP_ROOT, "current");
const PLAYWRIGHT_VERSION = "1.57.0";
const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const BROWSER_HEADERS = {
  "user-agent": BROWSER_UA,
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
};

function readEnvFile() {
  const file = path.join(ROOT, ".env");
  const values = {};
  if (!fs.existsSync(file)) return values;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    values[match[1]] = value;
  }
  return values;
}

const DOTENV = readEnvFile();
function envValue(key) {
  return process.env[key] ?? DOTENV[key];
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const [key, inline] = arg.slice(2).split("=", 2);
    if (inline !== undefined) {
      flags[key] = inline;
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
      flags[key] = argv[++i];
    } else {
      flags[key] = true;
    }
  }
  return { positional, flags };
}

function fail(message, details) {
  console.error(`[verify] ${message}`);
  if (details) console.error(details);
  process.exit(1);
}

function sanitizeDbName(runId) {
  const raw = `teamcomms_verify_${runId}`
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_");
  if (raw.length <= 60) return raw;
  const hash = crypto
    .createHash("sha1")
    .update(runId)
    .digest("hex")
    .slice(0, 8);
  return `${raw.slice(0, 51)}_${hash}`;
}

function loadState(runIdFlag) {
  const runId =
    runIdFlag && runIdFlag !== true ? String(runIdFlag) : readPointer();
  if (!runId)
    fail("No active verification run. Run `teamcomms-verify launch` first.");
  const file = stateFile(runId);
  if (!fs.existsSync(file)) fail(`No state for run "${runId}" at ${file}.`);
  return { ...JSON.parse(fs.readFileSync(file, "utf8")), stateFile: file };
}

function readPointer() {
  if (!fs.existsSync(POINTER)) return null;
  const runId = fs.readFileSync(POINTER, "utf8").trim();
  return runId || null;
}

function stateFile(runId) {
  return path.join(TMP_ROOT, "runs", runId, "state.json");
}

function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function resolveBrowser() {
  const candidates = [
    envValue("TEAMCOMMS_VERIFY_BROWSER"),
    "/usr/bin/brave-browser",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/microsoft-edge",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function ensurePlaywright({ quiet = false } = {}) {
  const requireFromTools = createRequire(path.join(TOOLS_DIR, "package.json"));
  try {
    return requireFromTools("playwright-core");
  } catch {}
  fs.mkdirSync(TOOLS_DIR, { recursive: true });
  if (!fs.existsSync(path.join(TOOLS_DIR, "package.json"))) {
    fs.writeFileSync(
      path.join(TOOLS_DIR, "package.json"),
      JSON.stringify({ name: "teamcomms-verify-tools", private: true }, null, 2)
    );
  }
  const result = spawnSync(
    "pnpm",
    [
      "install",
      "--prefix",
      TOOLS_DIR,
      "--no-save",
      "--no-audit",
      "--no-fund",
      "--silent",
      `playwright-core@${PLAYWRIGHT_VERSION}`,
    ],
    { encoding: "utf8", timeout: 180_000 }
  );
  if (result.status !== 0) {
    if (quiet) return null;
    fail(
      `Could not install playwright-core@${PLAYWRIGHT_VERSION} into ${TOOLS_DIR}.`,
      `${result.stdout ?? ""}\n${result.stderr ?? ""}`
    );
  }
  return createRequire(path.join(TOOLS_DIR, "package.json"))("playwright-core");
}

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : null;
      server.close(() => (port ? resolve(port) : reject(new Error("No port"))));
    });
  });
}

async function adminQuery(query) {
  const baseUrl = envValue("DATABASE_URL");
  if (!baseUrl) fail("DATABASE_URL is not set in the environment or .env.");
  const pg = createRequire(path.join(ROOT, "package.json"))("pg");
  const url = new URL(baseUrl);
  url.pathname = "/postgres";
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    return await client.query(query);
  } finally {
    await client.end();
  }
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function browserHeadersWithCookie(cookie) {
  return cookie ? { ...BROWSER_HEADERS, cookie } : BROWSER_HEADERS;
}

function logTail(file, lines = 25) {
  if (!fs.existsSync(file)) return "";
  return fs.readFileSync(file, "utf8").split(/\r?\n/).slice(-lines).join("\n");
}

async function stopServer(state) {
  const pid = state.pid;
  if (!pidAlive(pid)) return;
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {}
  }
  for (let i = 0; i < 30; i++) {
    if (!pidAlive(pid)) return;
    await sleep(200);
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
}

async function stopRun(runId) {
  const file = stateFile(runId);
  if (!fs.existsSync(file)) fail(`No state for run "${runId}" at ${file}.`);
  const state = JSON.parse(fs.readFileSync(file, "utf8"));
  await stopServer(state);
  try {
    await adminQuery(`DROP DATABASE IF EXISTS "${state.dbName}" WITH (FORCE);`);
  } catch (error) {
    console.error(
      `[verify] could not drop database ${state.dbName}: ${error.message}`
    );
  }
  if (readPointer() === runId) fs.rmSync(POINTER, { force: true });
  fs.rmSync(file, { force: true });
  return state;
}

async function seedDatabase(databaseUrl, state) {
  const pg = createRequire(path.join(ROOT, "package.json"))("pg");
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("SET TIME ZONE 'UTC'");
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt") VALUES
        ($1, $2, $3, true, now(), now()),
        ($4, $5, $6, true, now(), now())`,
      [
        "verify-owner",
        "verify-owner@example.test",
        "Verify Owner",
        "verify-member",
        "verify-member@example.test",
        "Verify Member",
      ]
    );
    await client.query(
      `INSERT INTO organization (id, name, slug, description, "createdAt") VALUES
        ('verify-org', 'Verify Org', 'verify-org', 'Verification fixture organization', now()),
        ('verify-org-2', 'Verify Second Org', 'verify-second-org', 'Second verification fixture organization', now())`
    );
    await client.query(
      `INSERT INTO member (id, "organizationId", "userId", role, "createdAt") VALUES
        ('verify-member-owner-1', 'verify-org', 'verify-owner', 'owner', now()),
        ('verify-member-member-1', 'verify-org', 'verify-member', 'member', now()),
        ('verify-member-owner-2', 'verify-org-2', 'verify-owner', 'owner', now())`
    );
    await client.query(
      `INSERT INTO team (id, name, slug, "organizationId", "createdAt", "updatedAt") VALUES
        ('verify-team', 'Verify Team', 'verify-team', 'verify-org', now(), now())`
    );
    await client.query(
      `INSERT INTO "teamMember" (id, "teamId", "userId", "createdAt") VALUES
        ('verify-team-member-owner', 'verify-team', 'verify-owner', now())`
    );
    await client.query(
      `INSERT INTO channel (id, name, slug, "organizationId", "createdAt", "updatedAt") VALUES
        ('verify-channel', 'general', 'general', 'verify-org', now(), now())`
    );
    await client.query(
      `INSERT INTO message (id, content, "createdAt", "updatedAt", "userId", "channelId") VALUES
        ('verify-message', $1, now(), now(), 'verify-owner', 'verify-channel')`,
      [
        JSON.stringify({
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Seeded verification message" }],
            },
          ],
        }),
      ]
    );
    await client.query(
      `INSERT INTO invitation (id, "organizationId", email, role, status, "expiresAt", "createdAt", "inviterId", "teamId") VALUES
        ('verify-invite', 'verify-org', 'invitee@example.test', 'member', 'pending', now() + interval '7 days', now(), 'verify-owner', null)`
    );
    await client.query(
      `INSERT INTO session (id, "expiresAt", token, "createdAt", "updatedAt", "userId", "activeOrganizationId", "activeTeamId") VALUES
        ('verify-session', now() + interval '7 days', $1, now(), now(), 'verify-owner', 'verify-org', null)`,
      [state.sessionToken]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

async function launch(flags) {
  const runId =
    flags["run-id"] && flags["run-id"] !== true
      ? String(flags["run-id"])
      : `run-${Date.now().toString(36)}`;

  const existingFile = stateFile(runId);
  if (fs.existsSync(existingFile)) {
    await stopRun(runId);
  }

  const secret = envValue("BETTER_AUTH_SECRET");
  if (!secret)
    fail("BETTER_AUTH_SECRET is not set in the environment or .env.");
  const baseDatabaseUrl = envValue("DATABASE_URL");
  if (!baseDatabaseUrl)
    fail("DATABASE_URL is not set in the environment or .env.");

  const runDir = path.join(TMP_ROOT, "runs", runId);
  const proofsDir = path.join(runDir, "proofs");
  fs.mkdirSync(proofsDir, { recursive: true });

  const dbName = sanitizeDbName(runId);
  await adminQuery(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE);`);
  await adminQuery(`CREATE DATABASE "${dbName}";`);

  const verifyUrl = new URL(baseDatabaseUrl);
  verifyUrl.pathname = `/${dbName}`;

  const push = spawnSync("pnpm", ["exec", "prisma", "db", "push"], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: verifyUrl.toString() },
    encoding: "utf8",
    timeout: 120_000,
  });
  if (push.status !== 0) {
    await adminQuery(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE);`).catch(
      () => {}
    );
    fail(
      "prisma db push failed for the verification database.",
      `${push.stdout}\n${push.stderr}`
    );
  }

  const sessionToken = `verify-${crypto.randomBytes(24).toString("hex")}`;
  const cookieValue = `${sessionToken}.${crypto
    .createHmac("sha256", secret)
    .update(sessionToken)
    .digest("base64")}`;
  const cookieName = "better-auth.session_token";

  try {
    await seedDatabase(verifyUrl.toString(), { sessionToken });
  } catch (error) {
    await adminQuery(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE);`).catch(
      () => {}
    );
    fail(`Seeding the verification database failed: ${error.message}`);
  }

  const port =
    flags.port && flags.port !== true ? Number(flags.port) : await freePort();
  const baseUrl = `http://localhost:${port}`;
  const serverLog = path.join(runDir, "server.log");
  const logFd = fs.openSync(serverLog, "a");
  const child = spawn("pnpm", ["dev", "--port", String(port)], {
    cwd: ROOT,
    env: {
      ...process.env,
      DATABASE_URL: verifyUrl.toString(),
      NEXT_PUBLIC_BETTER_AUTH_URL: baseUrl,
      NEXT_PUBLIC_PARTYKIT_HOST:
        envValue("NEXT_PUBLIC_PARTYKIT_HOST") ?? "http://localhost:8787",
    },
    detached: true,
    stdio: ["ignore", logFd, logFd],
  });
  child.unref();
  fs.closeSync(logFd);

  const state = {
    runId,
    dbName,
    databaseUrl: verifyUrl.toString(),
    port,
    baseUrl,
    pid: child.pid,
    startedAt: new Date().toISOString(),
    cookieName,
    cookieValue,
    fixtures: {
      ownerId: "verify-owner",
      ownerEmail: "verify-owner@example.test",
      memberId: "verify-member",
      memberEmail: "verify-member@example.test",
      orgId: "verify-org",
      orgName: "Verify Org",
      org2Id: "verify-org-2",
      org2Name: "Verify Second Org",
      teamId: "verify-team",
      teamName: "Verify Team",
      channelId: "verify-channel",
      channelName: "general",
      messageId: "verify-message",
      messageText: "Seeded verification message",
      inviteId: "verify-invite",
      inviteEmail: "invitee@example.test",
    },
    paths: {
      runDir,
      proofsDir,
      serverLog,
    },
  };

  const pendingFile = stateFile(runId);
  fs.mkdirSync(path.dirname(pendingFile), { recursive: true });
  fs.writeFileSync(pendingFile, JSON.stringify(state, null, 2));
  fs.writeFileSync(POINTER, runId);

  const deadline = Date.now() + 90_000;
  let ready = false;
  let lastError = "";
  while (Date.now() < deadline) {
    if (!pidAlive(child.pid)) {
      await stopRun(runId).catch(() => {});
      fail(
        `Next dev server exited during startup. Log tail:\n${logTail(serverLog)}`
      );
    }
    try {
      const home = await fetch(baseUrl, {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(15_000),
      });
      if (home.status !== 200) {
        lastError = `GET / returned ${home.status}`;
      } else {
        const orgs = await fetch(`${baseUrl}/organizations`, {
          headers: browserHeadersWithCookie(`${cookieName}=${cookieValue}`),
          signal: AbortSignal.timeout(30_000),
        });
        const body = await orgs.text();
        if (orgs.status === 200 && body.includes("Verify Org")) {
          ready = true;
          break;
        }
        lastError = `GET /organizations returned ${orgs.status}`;
      }
    } catch (error) {
      lastError = error.message;
    }
    await sleep(1000);
  }
  if (!ready) {
    await stopRun(runId).catch(() => {});
    fail(
      `Verification server did not become ready: ${lastError}`,
      `Log tail:\n${logTail(serverLog)}`
    );
  }

  const playwright = ensurePlaywright({ quiet: true });
  const browser = resolveBrowser();
  if (!playwright || !browser) {
    console.error(
      `[verify] browser tooling incomplete (playwright-core: ${Boolean(playwright)}, chromium-based browser: ${browser ?? "none"}). Browser commands will retry install.`
    );
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        runId,
        baseUrl,
        proofsDir,
        serverLog,
        browser,
        urls: {
          home: `${baseUrl}/`,
          organizations: `${baseUrl}/organizations`,
          org: `${baseUrl}/organizations/verify-org`,
          org2: `${baseUrl}/organizations/verify-org-2`,
          team: `${baseUrl}/organizations/verify-org/team/verify-team`,
          channel: `${baseUrl}/organizations/verify-org/channel/verify-channel`,
          saved: `${baseUrl}/organizations/verify-org/saved`,
          invitations: `${baseUrl}/organizations/verify-org/invitations`,
        },
      },
      null,
      2
    )
  );
}

async function doctor(flags) {
  const state = loadState(flags["run-id"]);
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail });

  add("process", pidAlive(state.pid), `pid ${state.pid}`);
  let homeStatus = 0;
  let orgsStatus = 0;
  let orgsBody = "";
  try {
    const home = await fetch(state.baseUrl, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(30_000),
    });
    homeStatus = home.status;
    add("home", homeStatus === 200, `GET / returned ${homeStatus}`);
  } catch (error) {
    add("home", false, error.message);
  }
  try {
    const orgs = await fetch(`${state.baseUrl}/organizations`, {
      headers: browserHeadersWithCookie(
        `${state.cookieName}=${state.cookieValue}`
      ),
      signal: AbortSignal.timeout(30_000),
    });
    orgsStatus = orgs.status;
    orgsBody = await orgs.text();
    add(
      "auth-session",
      orgsStatus === 200 && orgsBody.includes(state.fixtures.orgName),
      `GET /organizations returned ${orgsStatus}; fixture org present: ${orgsBody.includes(state.fixtures.orgName)}`
    );
  } catch (error) {
    add("auth-session", false, error.message);
  }
  try {
    const pg = createRequire(path.join(ROOT, "package.json"))("pg");
    const client = new pg.Client({ connectionString: state.databaseUrl });
    await client.connect();
    try {
      const orgs = await client.query(
        "SELECT id, name FROM organization WHERE id IN ('verify-org','verify-org-2') ORDER BY id"
      );
      add(
        "database",
        orgs.rowCount === 2,
        `seed organizations: ${orgs.rows.map((r) => r.name).join(", ") || "none"}`
      );
      const session = await client.query(
        `SELECT "expiresAt" > (now() AT TIME ZONE 'UTC') AS valid FROM session WHERE id = 'verify-session'`
      );
      add(
        "session-row",
        session.rows[0]?.valid === true,
        session.rows[0]?.valid
          ? "session row valid"
          : "session row missing or expired"
      );
    } finally {
      await client.end();
    }
  } catch (error) {
    add("database", false, error.message);
  }
  const browser = resolveBrowser();
  add(
    "browser-binary",
    Boolean(browser),
    browser ?? "no Chromium-based browser found"
  );
  const playwright = ensurePlaywright({ quiet: true });
  add(
    "playwright-core",
    Boolean(playwright),
    playwright
      ? `installed in ${TOOLS_DIR}`
      : "not installed yet (browser command installs it)"
  );

  const ok = checks.every((check) => check.ok);
  console.log(
    JSON.stringify(
      {
        ok,
        runId: state.runId,
        baseUrl: state.baseUrl,
        proofsDir: state.paths.proofsDir,
        checks,
      },
      null,
      2
    )
  );
  if (!ok) process.exit(1);
}

async function stop(flags) {
  const state = loadState(flags["run-id"]);
  const stopped = await stopRun(state.runId);
  console.log(
    JSON.stringify(
      {
        ok: true,
        stoppedRun: stopped.runId,
        droppedDatabase: stopped.dbName,
        proofsKeptAt: stopped.paths.proofsDir,
      },
      null,
      2
    )
  );
}

function urls(flags) {
  const state = loadState(flags["run-id"]);
  const base = state.baseUrl;
  const org = state.fixtures.orgId;
  console.log(
    JSON.stringify(
      {
        runId: state.runId,
        baseUrl: base,
        fixtures: state.fixtures,
        urls: {
          home: `${base}/`,
          organizations: `${base}/organizations`,
          org: `${base}/organizations/${org}`,
          org2: `${base}/organizations/${state.fixtures.org2Id}`,
          team: `${base}/organizations/${org}/team/${state.fixtures.teamId}`,
          channel: `${base}/organizations/${org}/channel/${state.fixtures.channelId}`,
          saved: `${base}/organizations/${org}/saved`,
          invitations: `${base}/organizations/${org}/invitations`,
        },
        proofsDir: state.paths.proofsDir,
      },
      null,
      2
    )
  );
}

async function db(flags) {
  const state = loadState(flags["run-id"]);
  const query =
    flags.query && flags.query !== true ? String(flags.query) : null;
  if (!query)
    fail('Pass --query "SELECT ..." to read the verification database.');
  const pg = createRequire(path.join(ROOT, "package.json"))("pg");
  const client = new pg.Client({ connectionString: state.databaseUrl });
  await client.connect();
  await client.query("BEGIN READ ONLY");
  try {
    const result = await client.query(query);
    console.log(
      JSON.stringify({ rows: result.rows, rowCount: result.rowCount }, null, 2)
    );
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    await client.end();
  }
}

function parseValue(raw) {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (/^-?\d+$/.test(raw)) return Number(raw);
  return raw;
}

function tokenizeStep(line) {
  const tokens = [];
  let i = 0;
  while (i < line.length) {
    while (i < line.length && /\s/.test(line[i])) i++;
    if (i >= line.length) break;
    let token = "";
    while (i < line.length && !/\s/.test(line[i])) {
      if (line[i] === '"' || line[i] === "'") {
        const quote = line[i++];
        while (i < line.length && line[i] !== quote) {
          if (line[i] === "\\" && i + 1 < line.length) {
            i++;
          }
          token += line[i++];
        }
        i++;
      } else {
        token += line[i++];
      }
    }
    tokens.push(token);
  }
  if (!tokens.length) return null;
  const action = tokens.shift();
  const step = { action };
  const kvRe = /^([A-Za-z][A-Za-z0-9]*)=(.*)$/s;
  for (const token of tokens) {
    const match = token.match(kvRe);
    if (!match) {
      step.value = token;
      continue;
    }
    step[match[1]] = parseValue(match[2]);
  }
  return step;
}

function parseSteps(flags) {
  let raw = null;
  if (flags["steps-file"] && flags["steps-file"] !== true) {
    raw = fs.readFileSync(
      path.resolve(ROOT, String(flags["steps-file"])),
      "utf8"
    );
  } else if (flags.steps && flags.steps !== true) {
    raw = String(flags.steps);
  } else if (typeof flags.steps === "string") {
    raw = flags.steps;
  }
  if (raw == null) {
    const file = path.join(process.cwd(), ".teamcomms-steps");
    if (!fs.existsSync(file))
      fail("Pass --steps '<dsl>' or --steps-file <path>.");
    raw = fs.readFileSync(file, "utf8");
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  }
  return trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map(tokenizeStep)
    .filter(Boolean);
}

async function browser(flags) {
  const action = flags._action;
  if (action !== "run") fail("Supported browser subcommand: `browser run`.");
  const state = loadState(flags["run-id"]);
  const steps = parseSteps(flags);
  if (!steps.length) fail("No browser steps supplied.");

  const playwright = ensurePlaywright();
  const executablePath = resolveBrowser();
  if (!executablePath) {
    fail(
      "No Chromium-based browser found. Set TEAMCOMMS_VERIFY_BROWSER or install brave-browser/chromium/google-chrome."
    );
  }

  const timeout =
    flags.timeout && flags.timeout !== true ? Number(flags.timeout) : 30_000;
  const artifacts = [];
  const pageErrors = [];
  const rpcErrors = [];
  const consoleErrors = [];

  const provePath = (value) => {
    if (path.isAbsolute(value)) return value;
    return path.join(state.paths.proofsDir, value);
  };

  const browserInstance = await playwright.chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });
  let page;
  try {
    const context = await browserInstance.newContext({
      userAgent: BROWSER_UA,
      viewport: { width: 1440, height: 900 },
      locale: "en-US",
    });
    if (!flags.anonymous) {
      await context.addCookies([
        {
          name: state.cookieName,
          value: state.cookieValue,
          domain: "localhost",
          path: "/",
          httpOnly: true,
          sameSite: "Lax",
          secure: false,
        },
      ]);
    }
    await context.addInitScript(() => {
      const hide = () => {
        if (document.getElementById("teamcomms-verify-hide-dev-overlay"))
          return;
        const style = document.createElement("style");
        style.id = "teamcomms-verify-hide-dev-overlay";
        style.textContent = "nextjs-portal{display:none!important}";
        (document.head ?? document.documentElement).appendChild(style);
      };
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", hide);
      } else {
        hide();
      }
    });

    page = await context.newPage();
    page.on("pageerror", (error) =>
      pageErrors.push(error.message.slice(0, 500))
    );
    page.on("console", (message) => {
      if (message.type() === "error") {
        const text = message.text();
        if (
          !/WebSocket connection|Websocket Error Event|Failed to load resource.*8787/i.test(
            text
          )
        ) {
          if (!consoleErrors.includes(text.slice(0, 300)))
            consoleErrors.push(text.slice(0, 300));
        }
      }
    });
    page.on("response", (response) => {
      if (response.url().includes("/rpc/") && response.status() >= 400) {
        rpcErrors.push(
          `${response.request().method()} ${new URL(response.url()).pathname} -> ${response.status()}`
        );
      }
    });

    const locatorFor = (step) => {
      let locator;
      if (step.selector) {
        locator = page.locator(String(step.selector));
      } else if (step.role) {
        locator = page.getByRole(String(step.role), {
          name: step.name !== undefined ? String(step.name) : undefined,
          exact: step.exact === true,
        });
      } else if (step.label) {
        locator = page.getByLabel(String(step.label), {
          exact: step.exact === true,
        });
      } else if (step.placeholder) {
        locator = page.getByPlaceholder(String(step.placeholder), {
          exact: step.exact === true,
        });
      } else if (step.testId) {
        locator = page.getByTestId(String(step.testId));
      } else if (step.text) {
        locator = page.getByText(String(step.text), {
          exact: step.exact === true,
        });
      } else {
        throw new Error(
          "Step needs selector, role, label, placeholder, testId, or text."
        );
      }
      if (step.nth !== undefined) return locator.nth(Number(step.nth));
      return locator;
    };

    const capture = async (name, { aria = false, fullPage = false } = {}) => {
      const target = provePath(name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (aria) {
        const snapshotTarget = flags.ariaTarget
          ? page.locator(String(flags.ariaTarget))
          : page.locator("body");
        fs.writeFileSync(target, await snapshotTarget.ariaSnapshot());
      } else {
        await page.screenshot({ path: target, fullPage });
      }
      artifacts.push(target);
      return target;
    };

    const waitForHydration = async () => {
      await page
        .waitForFunction(
          () => {
            if (document.readyState === "loading") return false;
            const nodes = document.querySelectorAll(
              "main button, main input, main textarea, main select, main [role='tab'], main [role='combobox']"
            );
            if (!nodes.length) return document.readyState === "complete";
            for (const node of nodes) {
              const keys = Object.keys(node);
              if (
                !keys.some(
                  (key) =>
                    key.startsWith("__reactProps$") ||
                    key.startsWith("__reactFiber$")
                )
              ) {
                return false;
              }
            }
            return true;
          },
          null,
          { timeout: 30_000 }
        )
        .catch(() => {});
      await page.waitForTimeout(250);
    };

    const startPath =
      flags.start && flags.start !== true ? String(flags.start) : "/";
    const startUrl = /^https?:/.test(startPath)
      ? startPath
      : `${state.baseUrl}${startPath.startsWith("/") ? "" : "/"}${startPath}`;
    const first = await page.goto(startUrl, {
      waitUntil: "domcontentloaded",
      timeout: timeout + 30_000,
    });
    if (!first)
      throw new Error(`Navigation to ${startUrl} returned no response.`);
    if (first.status() >= 400)
      throw new Error(`Navigation to ${startUrl} returned ${first.status()}.`);
    await page.waitForLoadState("load", { timeout: 15_000 }).catch(() => {});
    await waitForHydration();

    const waitForInteractive = async (locator) => {
      try {
        const handle = await locator
          .first()
          .elementHandle({ timeout: Math.min(timeout, 10_000) });
        if (!handle) return;
        const isReact = (node) =>
          Object.keys(node).some(
            (key) =>
              key.startsWith("__reactProps$") || key.startsWith("__reactFiber$")
          );
        let current = handle;
        let hydrated = false;
        for (let depth = 0; depth < 4 && current; depth++) {
          if (await current.evaluate(isReact)) {
            hydrated = true;
            break;
          }
          const parent = await current.evaluateHandle(
            (node) => node.parentElement
          );
          const parentElement = parent.asElement();
          if (!parentElement) {
            await parent.dispose().catch(() => {});
            break;
          }
          if (current !== handle) await current.dispose().catch(() => {});
          current = parentElement;
        }
        if (!hydrated) {
          await page
            .waitForFunction(
              (node) => {
                for (
                  let el = node, i = 0;
                  el && i < 4;
                  el = el.parentElement, i++
                ) {
                  if (
                    Object.keys(el).some(
                      (key) =>
                        key.startsWith("__reactProps$") ||
                        key.startsWith("__reactFiber$")
                    )
                  ) {
                    return true;
                  }
                }
                return false;
              },
              handle,
              { timeout: 10_000 }
            )
            .catch(() => {});
        }
        await handle.dispose().catch(() => {});
      } catch {}
      await page.waitForTimeout(60);
    };

    const executed = [];
    const logs = [];
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index];
      if (step.action === "goto") {
        const target = /^https?:/.test(step.path)
          ? step.path
          : `${state.baseUrl}${step.path.startsWith("/") ? "" : "/"}${step.path}`;
        await page.goto(target, {
          waitUntil: "domcontentloaded",
          timeout: timeout + 30_000,
        });
        await page
          .waitForLoadState("load", { timeout: 15_000 })
          .catch(() => {});
        await waitForHydration();
      } else if (step.action === "click") {
        const locator = locatorFor(step);
        await waitForInteractive(locator);
        await locator.click({ timeout });
        await page.waitForTimeout(150);
      } else if (step.action === "fill") {
        const locator = locatorFor(step);
        await waitForInteractive(locator);
        await locator.fill(String(step.value ?? ""));
      } else if (step.action === "type") {
        const locator = locatorFor(step);
        await waitForInteractive(locator);
        await locator.click({ timeout });
        await locator.pressSequentially(String(step.text ?? step.value ?? ""), {
          delay: 5,
        });
      } else if (step.action === "press") {
        if (step.selector || step.role || step.label || step.text) {
          const locator = locatorFor(step);
          await waitForInteractive(locator);
          await locator.press(String(step.key));
        } else {
          await page.keyboard.press(String(step.key));
        }
      } else if (step.action === "check") {
        const locator = locatorFor(step);
        await waitForInteractive(locator);
        await locator.check({ timeout });
      } else if (step.action === "uncheck") {
        const locator = locatorFor(step);
        await waitForInteractive(locator);
        await locator.uncheck({ timeout });
      } else if (step.action === "selectOption") {
        const locator = locatorFor(step);
        await waitForInteractive(locator);
        await locator.selectOption(String(step.option ?? step.value));
      } else if (step.action === "waitFor") {
        await locatorFor(step).waitFor({ state: "visible", timeout });
      } else if (step.action === "waitForText") {
        await page
          .getByText(String(step.text), { exact: step.exact === true })
          .first()
          .waitFor({ state: "visible", timeout });
      } else if (step.action === "expectText") {
        const text = String(step.text);
        const found = await page
          .getByText(text, { exact: step.exact === true })
          .count();
        if (found === 0) throw new Error(`Expected text not found: "${text}"`);
      } else if (step.action === "expectAbsentText") {
        const text = String(step.text);
        const deadline = Date.now() + timeout;
        let stillFound = false;
        do {
          stillFound =
            (await page
              .getByText(text, { exact: step.exact === true })
              .count()) > 0;
          if (!stillFound) break;
          await page.waitForTimeout(250);
        } while (Date.now() < deadline);
        if (stillFound)
          throw new Error(`Text should be absent but is visible: "${text}"`);
      } else if (step.action === "expectUrl") {
        await page.waitForURL(
          (url) => url.href.includes(String(step.contains)),
          { timeout }
        );
      } else if (step.action === "reload") {
        await page.reload({
          waitUntil: "domcontentloaded",
          timeout: timeout + 30_000,
        });
        await page
          .waitForLoadState("load", { timeout: 15_000 })
          .catch(() => {});
        await waitForHydration();
      } else if (step.action === "back") {
        await page.goBack({ waitUntil: "domcontentloaded" });
        await waitForHydration();
      } else if (step.action === "screenshot") {
        await capture(String(step.path), { fullPage: step.fullPage === true });
      } else if (step.action === "aria") {
        await capture(String(step.path), { aria: true });
      } else if (step.action === "sleep") {
        await page.waitForTimeout(Number(step.ms ?? step.value ?? 500));
      } else if (step.action === "evaluate") {
        const result = await page.evaluate(String(step.script));
        logs.push({ step: index + 1, result });
      } else {
        throw new Error(`Unknown step action: ${step.action}`);
      }
      executed.push({ step: index + 1, action: step.action, ok: true });
    }

    if (flags.screenshot && flags.screenshot !== true) {
      await page.waitForTimeout(250);
      await capture(String(flags.screenshot), {
        fullPage: flags["full-page"] === true,
      });
    }
    if (flags.aria && flags.aria !== true) {
      await capture(String(flags.aria), { aria: true });
    }

    const title = await page.title();
    const bodyText = (await page.locator("body").innerText()).slice(0, 6000);
    console.log(
      JSON.stringify(
        {
          ok: pageErrors.length === 0,
          runId: state.runId,
          url: page.url(),
          title,
          stepsExecuted: executed.length,
          bodyText,
          pageErrors,
          rpcErrors,
          consoleErrors,
          logs,
          artifacts,
        },
        null,
        2
      )
    );
    if (pageErrors.length) process.exitCode = 1;
  } catch (error) {
    try {
      if (page) {
        const stamp = Date.now();
        const failPng = provePath(`failures/${stamp}.png`);
        const failAria = provePath(`failures/${stamp}.aria.txt`);
        fs.mkdirSync(path.dirname(failPng), { recursive: true });
        await page
          .screenshot({ path: failPng, fullPage: false })
          .catch(() => {});
        fs.writeFileSync(
          failAria,
          await page
            .locator("body")
            .ariaSnapshot()
            .catch(() => "")
        );
        const bodyText = await page
          .locator("body")
          .innerText()
          .catch(() => "");
        console.error(`[verify] step failed: ${error.message}`);
        console.error(`[verify] failure artifacts: ${failPng} ${failAria}`);
        console.error(`[verify] page URL: ${page.url()}`);
        console.error(`[verify] page text:\n${bodyText.slice(0, 1500)}`);
      }
    } catch {}
    console.error(error.stack ?? error.message);
    process.exitCode = 1;
  } finally {
    await browserInstance.close().catch(() => {});
  }
}

async function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv[0] === "--help" || argv[0] === "help") {
    console.log(`Usage:
  teamcomms-verify launch [--run-id <id>] [--port <n>]
  teamcomms-verify doctor [--run-id <id>]
  teamcomms-verify urls [--run-id <id>]
  teamcomms-verify db --query "<read-only SQL>" [--run-id <id>]
  teamcomms-verify browser run --start <path|url> (--steps "<dsl>" | --steps-file <file>) [--anonymous] [--screenshot <file>] [--aria <file>] [--run-id <id>]
  teamcomms-verify stop [--run-id <id>]`);
    return;
  }
  const command = argv[0];
  const { positional, flags } = parseArgs(argv.slice(1));
  if (command === "launch") return launch(flags);
  if (command === "doctor") return doctor(flags);
  if (command === "stop") return stop(flags);
  if (command === "urls") return urls(flags);
  if (command === "db") return db(flags);
  if (command === "browser") {
    flags._action = positional[0];
    return browser(flags);
  }
  fail(`Unknown command: ${command}`);
}

main().catch((error) => {
  console.error(error.stack ?? error.message);
  process.exit(1);
});
