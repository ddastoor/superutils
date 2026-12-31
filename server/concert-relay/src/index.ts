// Production CLI entrypoint for the Program Builder Concert Relay Server.
import { createRelayServer } from './relay-core.js';

const host = (process.env.HOST || '127.0.0.1').trim();
const port = Number(process.env.PORT || 8787);
const dataDir = (process.env.RELAY_DATA_DIR || '/var/lib/concert-relay').trim();
const adminSecret = (process.env.RELAY_ADMIN_SECRET || '').trim();

if (!adminSecret || adminSecret.length < 16) {
  console.error('FATAL: RELAY_ADMIN_SECRET environment variable must be set (min 16 characters, recommended 64 hex chars).');
  process.exit(1);
}

const relay = createRelayServer({ host, port, dataDir, adminSecret });

relay.start().then(({ host: h, port: p }) => {
  console.log(`Program Builder Concert Relay listening on http://${h}:${p} (dataDir=${dataDir})`);
}).catch((err) => {
  console.error('Failed to start Concert Relay:', err);
  process.exit(1);
});

const shutdown = (sig: string) => {
  console.log(`Received ${sig}, shutting down Concert Relay cleanly…`);
  relay.stop().finally(() => process.exit(0));
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
