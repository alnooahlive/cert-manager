import pool from './db';
import app from './server';
import { hashPassword } from './auth';
import { runMigrations } from './migration-runner';
import { env, validateRuntimeConfig } from './config/env';
import { log } from './logger';

async function bootstrap() {
  try {
    await runMigrations(pool);
    // Seed admin only when missing. Manual password changes survive deployments.
    const adminEmail = env.ADMIN_EMAIL;
    const adminPassword = env.ADMIN_PASSWORD;
    const existing = await pool.query('SELECT id FROM users WHERE email=$1', [adminEmail]);
    if (existing.rows.length === 0) {
      const hash = await hashPassword(adminPassword);
      await pool.query('INSERT INTO users(email,password_hash) VALUES($1,$2)', [adminEmail, hash]);
      log.info('Admin user seeded', { email: adminEmail });
    }
    if (env.ADMIN_RESET_PASSWORD === 'true') {
      const hash = await hashPassword(adminPassword);
      await pool.query('UPDATE users SET password_hash=$1 WHERE email=$2', [hash, adminEmail]);
      log.info('Admin password reset by env flag');
    }
  } catch (e) {
    log.error('Bootstrap error', { error: String(e) });
  }
}

async function main() {
  // Validate runtime configuration
  try {
    validateRuntimeConfig();
  } catch (e) {
    log.fatal('Runtime configuration validation failed', { error: String(e) });
    process.exit(1);
  }

  await bootstrap();
  const port = env.PORT;
  const server = app.listen(port, () => {
    log.info('Server started', { port, env: env.NODE_ENV });
  });
  const shutdown = (sig: string) => {
    log.info(`Received ${sig}, shutting down`);
    server.close(() => {
      pool.end().then(() => {
        log.info('Database pool closed');
        process.exit(0);
      });
    });
    // Force exit after 10s
    setTimeout(() => {
      log.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10000);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main();
