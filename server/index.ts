import { start } from "./start";

const app = await start();

let stopping = false;
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    if (stopping) return;
    stopping = true;
    console.log(`[krikbuzz] ${sig}, shutting down`);
    await app.stop().catch(() => {});
    process.exit(0);
  });
}
