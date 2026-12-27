import { createApp } from './create-app.ts';
import { assertRuntimeConfig, config } from './config/env.ts';
import { connectToMongoDB, disconnectFromMongoDB } from './config/db.ts';
import { isStripeConfigured } from './services/stripe.ts';

async function start() {
  assertRuntimeConfig();
  await connectToMongoDB();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`Bechedaw API listening on http://localhost:${config.port}`);
    console.log(`Environment: ${config.nodeEnv} | Database: ${config.mongoDb}`);
    console.log(
      `Integrations: Stripe ${isStripeConfigured() ? 'configured' : 'NOT configured (checkout disabled)'} | Gemini ${
        config.geminiApiKey ? `configured (${config.geminiModel})` : 'NOT configured (fallback replies)'
      }`,
    );
    console.log(`Allowed origins: ${config.corsOrigins.join(', ')}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down gracefully...`);
    const forceExit = setTimeout(() => process.exit(0), 8_000);
    forceExit.unref();
    server.close(async () => {
      await disconnectFromMongoDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error('Failed to start Bechedaw API:', message);
  process.exit(1);
});
