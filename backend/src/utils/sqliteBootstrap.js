const fs = require('fs');
const path = require('path');

/**
 * Ensures all SQLite tables, indexes, and internal _PendingSync outbox exist
 * in the local desktop database.
 */
const ensureSqliteSchema = async (sqliteClient) => {
  const sqlPath = path.resolve(__dirname, '../../prisma/sqlite-init.sql');
  if (!fs.existsSync(sqlPath)) {
    throw new Error(`SQLite initialization script not found at ${sqlPath}`);
  }

  const rawSql = fs.readFileSync(sqlPath, 'utf8');

  const withoutComments = rawSql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  const idempotentSql = withoutComments
    .replace(/CREATE TABLE "/g, 'CREATE TABLE IF NOT EXISTS "')
    .replace(/CREATE UNIQUE INDEX "/g, 'CREATE UNIQUE INDEX IF NOT EXISTS "')
    .replace(/CREATE INDEX "/g, 'CREATE INDEX IF NOT EXISTS "');

  const statements = idempotentSql
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  await sqliteClient.$executeRawUnsafe('PRAGMA foreign_keys = ON;');
  await sqliteClient.$queryRawUnsafe('PRAGMA journal_mode = WAL;');

  for (const stmt of statements) {
    await sqliteClient.$executeRawUnsafe(`${stmt};`);
  }

  // Persistent outbox queue for offline writes (never collides with Prisma models)
  await sqliteClient.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "_PendingSync" (
      "seq" INTEGER PRIMARY KEY AUTOINCREMENT,
      "id" TEXT NOT NULL,
      "model" TEXT NOT NULL,
      "operation" TEXT NOT NULL,
      "payloadJson" TEXT NOT NULL,
      "createdAt" TEXT NOT NULL
    );
  `);
};

module.exports = { ensureSqliteSchema };
