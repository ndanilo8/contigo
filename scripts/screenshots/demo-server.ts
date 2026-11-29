// `pnpm demo` — stand up the screenshot pipeline's fictional demo instance
// (ephemeral local S3 store + scratch SQLite + `astro dev` with HMR) and keep it
// running until Ctrl-C, so UI work can be checked against the exact data
// the README screenshots use. Nothing here touches the owner's .env bucket
// or data/contigo.db (same guards as capture.ts). Optional: pass an ISO
// instant as argv[2] to freeze the server clock (CONTIGO_FAKE_NOW), e.g.
//   pnpm demo 2026-08-21T21:00:00Z   # anniversary mode
import { join } from 'node:path';
import * as infra from './infra';
import { seedDemo } from './seed-demo';

const fakeNow = process.argv[2];

async function main() {
  const dir = infra.scratchDir();
  const db = join(dir, 'demo.db');
  let server: Awaited<ReturnType<typeof infra.startServer>> | null = null;
  let cleaning: Promise<void> | null = null;
  const cleanup = () =>
    (cleaning ??= (async () => {
      if (server) await infra.stopServer(server);
      infra.stopStore();
      infra.cleanupDir(dir);
    })());
  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.once(sig, () => {
      console.log(`\n${sig} — cleaning up`);
      setTimeout(() => process.exit(sig === 'SIGINT' ? 130 : 143), 10_000).unref();
      void cleanup().then(() => process.exit(sig === 'SIGINT' ? 130 : 143));
    });
  }
  try {
    infra.startStore();
    await infra.waitForStoreAndCreateBucket();
    infra.migrate(db);
    server = await infra.startServer(db);
    const facts = await seedDemo(db, new Date());
    if (fakeNow) {
      await infra.stopServer(server);
      server = await infra.startServer(db, fakeNow);
    }
    console.log(`\n✔ demo ready at ${infra.BASE}  (passphrase: ${facts.passphrase}; Sofia: demo-amore)`);
    console.log(`  birthday mode:    pnpm demo ${facts.birthdayFakeNow}`);
    console.log(`  anniversary mode: pnpm demo ${facts.anniversaryFakeNow}`);
    console.log('  Ctrl-C to stop. Edits under src/ hot-reload.');
    await new Promise(() => {}); // run until signalled
  } catch (e) {
    await cleanup();
    throw e;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
