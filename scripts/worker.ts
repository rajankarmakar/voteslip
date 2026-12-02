// Slip PDF worker: makes queued slip parts (lib/slips/worker.ts) until stopped.
//   bun run worker            (local; one process is plenty)
// In production `bun start` (scripts/start.ts) runs several of these, sized to the server.
// Needs the react-server condition (package.json "worker" script) so `server-only` imports load.
import { runOnePart } from "../lib/slips/worker";

const name = process.env.SLIP_WORKER_NAME ?? "worker";
const log = (m: string) => console.log(`[${name}] ${m}`);
const IDLE_MS = 2_000;
const ERROR_MS = 10_000;

let stopping = false;
for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => (stopping = true));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

log("started");
while (!stopping) {
  try {
    const r = await runOnePart(log);
    if (r === "idle") await sleep(IDLE_MS);
  } catch (e) {
    // database or storage unreachable: wait, then try again
    log(`error: ${(e as Error).message}`);
    await sleep(ERROR_MS);
  }
}
log("stopped");
process.exit(0);
