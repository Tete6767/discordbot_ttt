import 'dotenv/config';
import http from 'node:http';
import { Client, Events, GatewayIntentBits } from 'discord.js';
import { MongoClient } from 'mongodb';
import { Store } from './store.js';
import { TicketService, safeError } from './tickets.js';
import { setupBot } from './bot.js';

const required = ['DISCORD_TOKEN', 'GUILD_ID', 'MONGODB_URI'];
const missing = required.filter(key => !process.env[key]?.trim());
if (missing.length) {
  console.error(`Missing environment variables: ${missing.join(', ')}. See .env.example / README.md`);
  process.exit(1);
}
if (!/^\d{17,20}$/.test(process.env.GUILD_ID) || !/^mongodb(\+srv)?:\/\//.test(process.env.MONGODB_URI)) {
  console.error('GUILD_ID must be a Discord server ID; MONGODB_URI must be a MongoDB connection string.');
  process.exit(1);
}

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  allowedMentions: { parse: [], repliedUser: false } });
const mongo = new MongoClient(process.env.MONGODB_URI, {
  serverSelectionTimeoutMS: 10_000, connectTimeoutMS: 10_000,
  writeConcern: { w: 'majority' },
});
let db;
let initialized = false;
let stopping = false;
let timer;
let disposeBot;

// Render needs an HTTP listener, while Discord uses its own outgoing Gateway.
const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.url === '/healthz') {
    try {
      if (!initialized || !client.isReady() || stopping) throw new Error('Not ready');
      await db.command({ ping: 1 }, { timeoutMS: 3000 });
      res.writeHead(200).end(JSON.stringify({ status: 'ok' }));
    } catch { res.writeHead(503).end(JSON.stringify({ status: 'unavailable' })); }
  } else if (req.url === '/') {
    res.writeHead(200).end(JSON.stringify({ service: 'TTT Ticket Bot', health: '/healthz' }));
  } else res.writeHead(404).end(JSON.stringify({ error: 'Not found' }));
});

async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  disposeBot?.();
  const deadline = setTimeout(() => process.exit(code), 10_000);
  deadline.unref();
  client.destroy();
  server.close();
  await mongo.close().catch(() => {});
  process.exit(code);
}

process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
client.on(Events.Error, error => console.error('Discord connection:', safeError(error)));
client.on(Events.ShardError, error => console.error('Discord gateway:', safeError(error)));

try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(process.env.PORT || 3000), '0.0.0.0', resolve);
  });
  await mongo.connect();
  db = mongo.db(process.env.MONGODB_DB || 'ttt_ticket');
  const store = new Store(db);
  await store.init(process.env.GUILD_ID);
  const ready = new Promise(resolve => client.once(Events.ClientReady, resolve));
  await client.login(process.env.DISCORD_TOKEN);
  await ready;
  const guild = await client.guilds.fetch(process.env.GUILD_ID);
  const service = new TicketService(store, guild);
  // Recover unfinished creations/deletions before accepting new requests.
  await service.reconcile();
  disposeBot = setupBot(client, store, service, guild.id);
  initialized = true;
  timer = setInterval(() => service.reconcile().catch(error => {
    console.error('Reconciliation failed:', safeError(error));
  }), 60_000);
  console.log(`TTT Ticket Bot ready: ${client.user.tag}; guild ${guild.id}; health /healthz`);
} catch (error) {
  console.error('Startup failed:', safeError(error));
  console.error('Check environment, MongoDB Network Access, Discord token/intents, and bot membership.');
  await stop(1);
}
