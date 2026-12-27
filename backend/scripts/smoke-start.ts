import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { MongoMemoryServer } from "mongodb-memory-server";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
async function availablePort() {
  const reservation = createServer();
  await new Promise<void>((done, reject) => { reservation.once("error", reject); reservation.listen(0, "127.0.0.1", done); });
  const address = reservation.address();
  assert(address && typeof address !== "string");
  await new Promise<void>((done, reject) => reservation.close(error => error ? reject(error) : done()));
  return address.port;
}
function containsStack(value: unknown): boolean {
  return !!value && typeof value === "object" && Object.entries(value).some(([key, item]) => key.toLowerCase() === "stack" || containsStack(item));
}
// The probe may send extra requests to the running server before it shuts down.
export async function smokeStart({ geminiKey = true, probe }: { geminiKey?: boolean; probe?: (base: string) => Promise<void> } = {}) {
  // This harness never accepts a database URL. It always creates its own isolated DB.
  const mongo = await MongoMemoryServer.create({
    binary: { downloadDir: resolve(root, ".cache/mongodb-binaries") },
    instance: { dbName: "archive_production_smoke" },
  });
  const cache = resolve(root, ".cache");
  await mkdir(cache, { recursive: true });
  const workingDirectory = await mkdtemp(resolve(cache, "smoke-start-"));
  let child: ReturnType<typeof spawn> | undefined;
  let closed: Promise<number | null> | undefined;
  let stdout = "", stderr = "";
  try {
    const port = await availablePort();
    const secret = "synthetic-compiled-production-smoke-secret-at-least-32-characters";
    const environment: NodeJS.ProcessEnv = { ...process.env,
      NODE_ENV: "production", PORT: String(port), TRUST_PROXY: "1", WORKER_ENABLED: "false",
      MONGODB_URI: mongo.getUri("archive_production_smoke"), JWT_SECRET: secret, JWT_SECRET_USER: secret,
      CLOUD_NAME: "smoke-cloud", API_KEY: "synthetic-key", API_SECRET: "synthetic-secret", GEMINI_API_KEY: "synthetic-gemini",
      CORS_ORIGINS: "http://127.0.0.1", PUBLIC_APP_URL: "http://127.0.0.1",
      CLOUDINARY_FOLDER: "smoke", BCRYPT_COST: "4", JWT_TTL: "7d", UPLOAD_MAX_BYTES: "10485760",
    };
    delete environment.NODE_OPTIONS;
    if (!geminiKey) delete environment.GEMINI_API_KEY;
    // Windows ChildProcess.kill terminates rather than delivering Unix signals.
    // A test-only preload triggers the server's real SIGTERM listener via private IPC.
    const control = "data:text/javascript," + encodeURIComponent("process.on('message', message => { if (message === 'shutdown') { process.emit('SIGTERM', 'SIGTERM'); process.disconnect(); } });");
    child = spawn(process.execPath, ["--import", control, resolve(root, "dist/server.js")], {
      cwd: workingDirectory, env: environment, windowsHide: true, stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    closed = new Promise((done, reject) => { child!.once("close", done); child!.once("error", reject); });
    child.stdout!.on("data", chunk => { stdout += String(chunk); });
    child.stderr!.on("data", chunk => { stderr += String(chunk); });
    const base = `http://127.0.0.1:${port}`;
    let health = 0;
    // A deadline rather than a number of attempts: refused connections fail at once, so
    // attempts run out quickly while a busy machine is still loading the server's modules.
    for (const deadline = Date.now() + 45_000; Date.now() < deadline;) {
      if (child.exitCode !== null) throw new Error(`Compiled server exited before readiness: ${stdout} ${stderr}`);
      try { health = (await fetch(base + "/healthz", { signal: AbortSignal.timeout(1000) })).status; } catch { /* wait for this test child only */ }
      if (health === 200) break;
      await delay(100);
    }
    assert.equal(health, 200, "Compiled process did not become healthy");
    const ready = await fetch(base + "/readyz");
    assert.equal(ready.status, 200);
    const invalid = await fetch(base + "/api/v1/signin", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" });
    const missing = await fetch(base + "/api/v1/does-not-exist");
    assert.equal(invalid.status, 400);
    assert.equal(missing.status, 404);
    for (const response of [invalid, missing]) {
      const body: unknown = await response.json();
      assert(!containsStack(body), "Production response contains a stack");
    }
    await probe?.(base);
    child.send("shutdown");
    const exitCode = await Promise.race([closed, delay(10_000, undefined, { ref: false }).then(() => { throw new Error("Compiled server did not shut down gracefully"); })]);
    assert.equal(exitCode, 0);
    assert.equal(stderr.trim(), "", "Compiled process wrote unexpected stderr");
    const records = stdout.trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>);
    assert(records.length >= 4 && records.every(record => typeof record.level === "number"));
    assert(records.every(record => !containsStack(record)), "Production log contains a stack");
    assert(!stdout.includes(secret), "Production log contains a secret");
    const warnings = records.filter(record => record.level === 40 && record.category === "config").map(record => record.msg);
    return { health, ready: ready.status, invalidJson: invalid.status, missingRoute: missing.status, exitCode, jsonLogRecords: records.length, warnings };
  } finally {
    if (child && child.exitCode === null) {
      if (child.connected) child.send("shutdown");
      await Promise.race([closed?.catch(() => {}), delay(3000, undefined, { ref: false })]);
      if (child.exitCode === null) { child.kill("SIGKILL"); await closed?.catch(() => {}); }
    }
    await mongo.stop();
    if (!workingDirectory.startsWith(cache + sep)) throw new Error("Unexpected smoke cleanup path");
    await rm(workingDirectory, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  smokeStart().then(result => { console.log(JSON.stringify({ smoke: "compiled-production-startup", ...result })); })
    .catch(error => { console.error(error); process.exitCode = 1; });
}
