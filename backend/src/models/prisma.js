const { PrismaClient } = require('@prisma/client');
const { randomUUID } = require('crypto');
const {
  isDesktopMode,
  loadConfig,
  saveConfig,
  maskConnectionUrl,
  toSqliteUrl,
} = require('../utils/dbConfig');
const { ensureSqliteSchema } = require('../utils/sqliteBootstrap');

let SqlitePrismaClient = null;
try {
  ({ PrismaClient: SqlitePrismaClient } = require('@prisma/client-sqlite'));
} catch {
  SqlitePrismaClient = null;
}

const globalForPrisma = globalThis;

if (!globalForPrisma.__pvDbRuntime) {
  globalForPrisma.__pvDbRuntime = {
    config: loadConfig(),
    cloudClient: null,
    cloudUrl: null,
    localClient: null,
    localDbPath: null,
    localInitialized: false,
    cloudOnline: null, // null | boolean
    lastCloudCheckAt: 0,
    lastCloudError: null,
    lastSyncAt: null,
    flushPromise: null,
    syncInterval: null,
  };
}

const runtime = globalForPrisma.__pvDbRuntime;

const READ_OPS = new Set(['findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate', 'groupBy']);
const WRITE_OPS = new Set(['create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany']);
const NESTED_ITEMS_MODELS = new Set(['salesInvoice', 'purchaseBill', 'serviceInvoice', 'creditNote', 'expense']);

const CHILD_TABLE_MAP = {
  salesInvoice: { childModel: 'salesInvoiceItem', fk: 'invoiceId' },
  purchaseBill: { childModel: 'purchaseBillItem', fk: 'billId' },
  serviceInvoice: { childModel: 'serviceInvoiceItem', fk: 'serviceInvoiceId' },
  creditNote: { childModel: 'creditNoteItem', fk: 'creditNoteId' },
  expense: { childModel: 'expenseItem', fk: 'expenseId' },
};

const getClientLog = () =>
  process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'];

const isConnectionError = (err) => {
  if (!err) return false;
  const code = err.code || '';
  const name = err.name || '';
  const msg = String(err.message || '');
  if (['P1001', 'P1002', 'P1008', 'P1017', 'ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN'].includes(code)) {
    return true;
  }
  if (name === 'PrismaClientInitializationError') return true;
  return /Can't reach database server|Connection terminated|Timed out|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|Server has closed the connection/i.test(msg);
};

const sanitizeCloudUrl = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw.trim();
  if (/^DATABASE_URL\s*=/i.test(s)) {
    s = s.replace(/^DATABASE_URL\s*=\s*/i, '').trim();
  }
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s;
};

const getCloudClient = (overrideUrl) => {
  const url = sanitizeCloudUrl(overrideUrl || runtime.config.cloudUrl || process.env.DATABASE_URL);
  if (!url) {
    throw new Error('Cloud DATABASE_URL is not configured.');
  }

  if (!runtime.cloudClient || runtime.cloudUrl !== url) {
    if (runtime.cloudClient) {
      runtime.cloudClient.$disconnect().catch(() => {});
    }
    runtime.cloudClient = new PrismaClient({
      datasources: { db: { url } },
      log: getClientLog(),
    });
    runtime.cloudUrl = url;
    runtime.cloudOnline = null;
    runtime.lastCloudCheckAt = 0;
  }

  return runtime.cloudClient;
};

const getLocalClient = async () => {
  if (!SqlitePrismaClient) {
    throw new Error('Local SQLite Prisma client (@prisma/client-sqlite) is not generated.');
  }

  const dbPath = runtime.config.localDbPath;
  const sqliteUrl = toSqliteUrl(dbPath);

  if (!runtime.localClient || runtime.localDbPath !== dbPath) {
    if (runtime.localClient) {
      await runtime.localClient.$disconnect().catch(() => {});
    }
    runtime.localClient = new SqlitePrismaClient({
      datasources: { db: { url: sqliteUrl } },
      log: getClientLog(),
    });
    runtime.localDbPath = dbPath;
    runtime.localInitialized = false;
  }

  if (!runtime.localInitialized) {
    await ensureSqliteSchema(runtime.localClient);
    runtime.localInitialized = true;
  }

  return runtime.localClient;
};

const sanitizeSqliteArgs = (val) => {
  if (val === null || val === undefined || typeof val !== 'object') {
    return val;
  }
  if (val instanceof Date || Buffer.isBuffer(val) || val instanceof RegExp) {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map(sanitizeSqliteArgs);
  }
  if (Object.getPrototypeOf(val) !== Object.prototype) {
    return val;
  }

  const cleaned = {};
  for (const [k, v] of Object.entries(val)) {
    if (k === 'mode' && (v === 'insensitive' || v === 'default')) {
      continue;
    }
    if (k === 'skipDuplicates') {
      continue;
    }
    cleaned[k] = sanitizeSqliteArgs(v);
  }
  return cleaned;
};

const serializePayload = (obj) =>
  JSON.stringify(obj, (_key, value) => (value instanceof Date ? { __pvDate: value.toISOString() } : value));

const deserializePayload = (json) =>
  JSON.parse(json, (_key, value) => {
    if (value && typeof value === 'object' && value.__pvDate) {
      return new Date(value.__pvDate);
    }
    return value;
  });

const checkCloudReachable = async (forceCheck = false) => {
  if (!isDesktopMode()) return true;
  runtime.config = loadConfig();
  if (runtime.config.mode === 'local') return false;
  if (!runtime.config.cloudUrl) return false;

  const now = Date.now();
  if (!forceCheck && runtime.cloudOnline !== null && now - runtime.lastCloudCheckAt < 12000) {
    return runtime.cloudOnline;
  }

  try {
    const cloud = getCloudClient();
    await Promise.race([
      cloud.$queryRaw`SELECT 1`,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Cloud DB ping timeout (ETIMEDOUT)')), 10000)),
    ]);
    runtime.cloudOnline = true;
    runtime.lastCloudError = null;
    runtime.lastCloudCheckAt = Date.now();
    return true;
  } catch (err) {
    runtime.cloudOnline = false;
    runtime.lastCloudError = err?.message || 'Cloud DB unreachable';
    runtime.lastCloudCheckAt = Date.now();
    return false;
  }
};

const getPendingSyncCount = async () => {
  if (!isDesktopMode() || !SqlitePrismaClient) return 0;
  try {
    const local = await getLocalClient();
    const rows = await local.$queryRawUnsafe('SELECT COUNT(*) as cnt FROM "_PendingSync"');
    return Number(rows?.[0]?.cnt || 0);
  } catch {
    return 0;
  }
};

const enqueuePendingSync = async (model, operation, payload) => {
  const local = await getLocalClient();
  const id = randomUUID();
  const payloadJson = serializePayload(payload);
  const createdAt = new Date().toISOString();
  await local.$executeRawUnsafe(
    'INSERT INTO "_PendingSync" ("id", "model", "operation", "payloadJson", "createdAt") VALUES (?, ?, ?, ?, ?)',
    id,
    model,
    operation,
    payloadJson,
    createdAt
  );
};

const extractScalarFields = (record) => {
  if (!record || typeof record !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(record)) {
    if (v === null || v === undefined) {
      out[k] = v;
    } else if (v instanceof Date || typeof v !== 'object') {
      out[k] = v;
    }
  }
  return out;
};

/**
 * Mirrors an authoritative Cloud write result into Local SQLite so Local stays an
 * exact clash-free copy of Cloud.
 */
const mirrorCloudWriteToLocal = async (cloud, model, op, args, cloudResult) => {
  if (!SqlitePrismaClient || !isDesktopMode()) return;
  try {
    const local = await getLocalClient();
    const firstArg = args[0] ? sanitizeSqliteArgs(args[0]) : {};

    if (op === 'create' || op === 'update' || op === 'upsert') {
      if (!cloudResult || !cloudResult.id) return;

      let fullRecord = cloudResult;
      if (NESTED_ITEMS_MODELS.has(model) && !Array.isArray(cloudResult.items)) {
        try {
          fullRecord = await cloud[model].findUnique({
            where: { id: cloudResult.id },
            include: { items: true },
          }) || cloudResult;
        } catch {
          fullRecord = cloudResult;
        }
      }

      const scalarData = extractScalarFields(fullRecord);
      await local[model].upsert({
        where: { id: fullRecord.id },
        create: scalarData,
        update: scalarData,
      });

      if (NESTED_ITEMS_MODELS.has(model) && Array.isArray(fullRecord.items)) {
        const map = CHILD_TABLE_MAP[model];
        await local[map.childModel].deleteMany({ where: { [map.fk]: fullRecord.id } });
        for (const item of fullRecord.items) {
          const itemScalars = extractScalarFields(item);
          await local[map.childModel].upsert({
            where: { id: item.id },
            create: itemScalars,
            update: itemScalars,
          });
        }
      }
      return;
    }

    if (op === 'delete') {
      try {
        await local[model].delete({ where: firstArg.where });
      } catch (e) {
        if (e?.code !== 'P2025') throw e;
      }
      return;
    }

    if (op === 'deleteMany') {
      await local[model].deleteMany(firstArg);
      return;
    }

    if (op === 'updateMany') {
      await local[model].updateMany(firstArg);
      return;
    }

    if (op === 'createMany') {
      const rows = Array.isArray(firstArg.data) ? firstArg.data : [];
      for (const row of rows) {
        if (model === 'siteWorker' && row.workSiteId && row.workerId) {
          const exists = await local.siteWorker.findFirst({
            where: { workSiteId: row.workSiteId, workerId: row.workerId },
            select: { id: true },
          });
          if (exists) continue;
        }
        try {
          await local[model].create({ data: row });
        } catch {
          // ignore duplicate in local mirror
        }
      }
    }
  } catch (err) {
    console.warn(`[DB MIRROR] Failed mirroring ${model}.${op} to local SQLite:`, err.message);
  }
};

const makeUniqueValue = async (delegate, field, value, suffixTag) => {
  if (!value) return value;
  const existing = await delegate.findFirst({ where: { [field]: value }, select: { id: true } });
  if (!existing) return value;

  let counter = 1;
  let candidate = `${value}-${suffixTag}`;
  while (await delegate.findFirst({ where: { [field]: candidate }, select: { id: true } })) {
    counter += 1;
    candidate = `${value}-${suffixTag}${counter}`;
  }
  return candidate;
};

/**
 * Replays queued offline mutations from Local SQLite into Cloud PostgreSQL
 * in strict FIFO order without clashing IDs, unique invoice numbers, or stock/balances.
 */
const flushPendingSync = async () => {
  if (!isDesktopMode() || !SqlitePrismaClient) return { flushed: 0, remaining: 0 };
  if (runtime.config.mode === 'local' || !runtime.config.cloudUrl) {
    return { flushed: 0, remaining: await getPendingSyncCount() };
  }
  if (runtime.flushPromise) {
    return runtime.flushPromise;
  }

  runtime.flushPromise = (async () => {
    const local = await getLocalClient();
    const cloud = getCloudClient();
    const pendingRows = await local.$queryRawUnsafe('SELECT * FROM "_PendingSync" ORDER BY "seq" ASC');

    if (!pendingRows || pendingRows.length === 0) {
      return { flushed: 0, remaining: 0 };
    }

    let flushed = 0;
    const renamedNumbers = new Map();

    for (const entry of pendingRows) {
      const payload = deserializePayload(entry.payloadJson);
      const { model, operation } = entry;
      const args = payload.args || [];
      const arg0 = args[0] ? { ...args[0] } : {};

      try {
        if (operation === 'create') {
          const data = { ...(arg0.data || {}) };
          if (payload.createdId && !data.id) data.id = payload.createdId;

          // Deduplicate by UUID
          if (data.id) {
            const exists = await cloud[model].findUnique({ where: { id: data.id }, select: { id: true } });
            if (exists) {
              await local.$executeRawUnsafe('DELETE FROM "_PendingSync" WHERE "seq" = ?', entry.seq);
              flushed += 1;
              continue;
            }
          }

          // Remap reference numbers if a parent document was renamed earlier in the batch
          if (model === 'stockHistory' && data.reference && renamedNumbers.has(data.reference)) {
            data.reference = renamedNumbers.get(data.reference);
          }
          if (model === 'ledgerTransaction' && data.referenceNo && renamedNumbers.has(data.referenceNo)) {
            data.referenceNo = renamedNumbers.get(data.referenceNo);
          }

          // Resolve unique number collisions cleanly without crashing or overwriting Cloud
          if (model === 'salesInvoice' && data.invoiceNo) {
            const resolved = await makeUniqueValue(cloud.salesInvoice, 'invoiceNo', data.invoiceNo, 'OFF');
            if (resolved !== data.invoiceNo) {
              renamedNumbers.set(data.invoiceNo, resolved);
              await local.salesInvoice.update({ where: { id: data.id }, data: { invoiceNo: resolved } }).catch(() => {});
              data.invoiceNo = resolved;
            }
          } else if (model === 'creditNote' && data.creditNoteNo) {
            const resolved = await makeUniqueValue(cloud.creditNote, 'creditNoteNo', data.creditNoteNo, 'OFF');
            if (resolved !== data.creditNoteNo) {
              renamedNumbers.set(data.creditNoteNo, resolved);
              await local.creditNote.update({ where: { id: data.id }, data: { creditNoteNo: resolved } }).catch(() => {});
              data.creditNoteNo = resolved;
            }
          } else if (model === 'purchaseBill' && data.billNo) {
            const resolved = await makeUniqueValue(cloud.purchaseBill, 'billNo', data.billNo, 'OFF');
            if (resolved !== data.billNo) {
              renamedNumbers.set(data.billNo, resolved);
              await local.purchaseBill.update({ where: { id: data.id }, data: { billNo: resolved } }).catch(() => {});
              data.billNo = resolved;
            }
          } else if (model === 'serviceInvoice' && data.invoiceNo) {
            const resolved = await makeUniqueValue(cloud.serviceInvoice, 'invoiceNo', data.invoiceNo, 'OFF');
            if (resolved !== data.invoiceNo) {
              renamedNumbers.set(data.invoiceNo, resolved);
              await local.serviceInvoice.update({ where: { id: data.id }, data: { invoiceNo: resolved } }).catch(() => {});
              data.invoiceNo = resolved;
            }
          } else if (model === 'product' && data.sku) {
            const resolved = await makeUniqueValue(cloud.product, 'sku', data.sku, 'OFF');
            if (resolved !== data.sku) {
              await local.product.update({ where: { id: data.id }, data: { sku: resolved } }).catch(() => {});
              data.sku = resolved;
            }
          } else if (model === 'account' && data.panCardNumber) {
            const taken = await cloud.account.findFirst({ where: { panCardNumber: data.panCardNumber }, select: { id: true } });
            if (taken) data.panCardNumber = null;
          }

          // Preserve local child item UUIDs if any
          if (NESTED_ITEMS_MODELS.has(model) && Array.isArray(payload.createdItems) && data.items?.create) {
            data.items = { create: payload.createdItems };
          }

          await cloud[model].create({ ...arg0, data });
        } else if (operation === 'update') {
          const data = { ...(arg0.data || {}) };
          if (payload.deltas && typeof payload.deltas === 'object') {
            for (const [field, delta] of Object.entries(payload.deltas)) {
              if (typeof delta === 'number' && delta !== 0) {
                data[field] = { increment: delta };
              }
            }
          }
          try {
            const cloudUpdated = await cloud[model].update({ ...arg0, data });
            if (payload.deltas && cloudUpdated?.id) {
              const localPatch = {};
              for (const field of Object.keys(payload.deltas)) {
                if (cloudUpdated[field] !== undefined) localPatch[field] = cloudUpdated[field];
              }
              if (Object.keys(localPatch).length > 0) {
                await local[model].update({ where: { id: cloudUpdated.id }, data: localPatch }).catch(() => {});
              }
            }
          } catch (e) {
            if (e?.code !== 'P2025') throw e;
          }
        } else if (operation === 'upsert') {
          await cloud[model].upsert(arg0);
        } else if (operation === 'delete') {
          try {
            await cloud[model].delete(arg0);
          } catch (e) {
            if (e?.code !== 'P2025') throw e;
          }
        } else if (operation === 'deleteMany') {
          await cloud[model].deleteMany(arg0);
        } else if (operation === 'updateMany') {
          await cloud[model].updateMany(arg0);
        } else if (operation === 'createMany') {
          await cloud[model].createMany(arg0);
        }

        await local.$executeRawUnsafe('DELETE FROM "_PendingSync" WHERE "seq" = ?', entry.seq);
        flushed += 1;
      } catch (err) {
        if (isConnectionError(err)) {
          runtime.cloudOnline = false;
          runtime.lastCloudError = err.message;
          break;
        }
        // Log non-connection conflict and remove bad entry so queue doesn't deadlock
        console.error(`[SYNC REPLAY ERROR] ${model}.${operation} seq=${entry.seq}:`, err.message);
        await local.$executeRawUnsafe('DELETE FROM "_PendingSync" WHERE "seq" = ?', entry.seq);
      }
    }

    if (flushed > 0) {
      runtime.lastSyncAt = new Date().toISOString();
    }

    return {
      flushed,
      remaining: await getPendingSyncCount(),
    };
  })().finally(() => {
    runtime.flushPromise = null;
  });

  return runtime.flushPromise;
};

/**
 * Executes a local write (when offline) and records it in _PendingSync with
 * pre-computed UUIDs and numeric deltas so syncing back online never clashes.
 */
const executeOfflineWrite = async (model, op, args) => {
  const local = await getLocalClient();
  const sanitizedArgs = args.map(sanitizeSqliteArgs);
  const firstArg = sanitizedArgs[0] ? { ...sanitizedArgs[0] } : {};

  let deltas = null;
  if (op === 'update' && firstArg.where && firstArg.data) {
    const deltaFields = [];
    if (typeof firstArg.data.currentStock === 'number') deltaFields.push('currentStock');
    if (typeof firstArg.data.currentBalance === 'number') deltaFields.push('currentBalance');

    if (deltaFields.length > 0) {
      const prev = await local[model].findUnique({ where: firstArg.where }).catch(() => null);
      if (prev) {
        deltas = {};
        for (const f of deltaFields) {
          deltas[f] = firstArg.data[f] - (Number(prev[f]) || 0);
        }
      }
    }
  }

  let createdId = null;
  if (op === 'create') {
    const data = { ...(firstArg.data || {}) };
    if (!data.id) data.id = randomUUID();
    createdId = data.id;

    if (NESTED_ITEMS_MODELS.has(model) && Array.isArray(data.items?.create)) {
      data.items = {
        create: data.items.create.map((item) => ({
          ...item,
          id: item.id || randomUUID(),
        })),
      };
    }
    sanitizedArgs[0] = { ...firstArg, data };
  }

  let result;
  if (op === 'createMany' && model === 'siteWorker') {
    const rows = Array.isArray(firstArg.data) ? firstArg.data : [];
    let count = 0;
    for (const row of rows) {
      const exists = await local.siteWorker.findFirst({
        where: { workSiteId: row.workSiteId, workerId: row.workerId },
        select: { id: true },
      });
      if (!exists) {
        await local.siteWorker.create({ data: row });
        count += 1;
      }
    }
    result = { count };
  } else {
    result = await local[model][op](...sanitizedArgs);
  }

  const queueArgs = args.map((a) => (a && typeof a === 'object' ? { ...a } : a));
  if (op === 'create' && queueArgs[0]?.data) {
    queueArgs[0].data = { ...queueArgs[0].data, id: createdId || result?.id };
    if (NESTED_ITEMS_MODELS.has(model) && Array.isArray(sanitizedArgs[0]?.data?.items?.create)) {
      queueArgs[0].data.items = { create: sanitizedArgs[0].data.items.create };
    }
  }

  await enqueuePendingSync(model, op, {
    args: queueArgs,
    createdId: createdId || result?.id || null,
    createdItems: sanitizedArgs[0]?.data?.items?.create || null,
    deltas,
  });

  return result;
};

const executeModelCall = async (modelName, methodName, args) => {
  // Web / non-desktop always uses direct Cloud PostgreSQL
  if (!isDesktopMode()) {
    const cloud = getCloudClient();
    return cloud[modelName][methodName](...args);
  }

  // Explicit Local-only mode
  if (runtime.config.mode === 'local') {
    const local = await getLocalClient();
    return local[modelName][methodName](...args.map(sanitizeSqliteArgs));
  }

  // Auto or Cloud mode
  const isOnline = await checkCloudReachable();

  if (READ_OPS.has(methodName)) {
    if (isOnline) {
      try {
        await flushPendingSync();
        const cloud = getCloudClient();
        return await cloud[modelName][methodName](...args);
      } catch (err) {
        if (!isConnectionError(err)) throw err;
        runtime.cloudOnline = false;
        runtime.lastCloudError = err.message;
        if (runtime.config.mode === 'cloud') throw err;
      }
    }

    const local = await getLocalClient();
    return local[modelName][methodName](...args.map(sanitizeSqliteArgs));
  }

  if (WRITE_OPS.has(methodName)) {
    if (isOnline) {
      try {
        await flushPendingSync();
        const cloud = getCloudClient();
        const cloudResult = await cloud[modelName][methodName](...args);
        await mirrorCloudWriteToLocal(cloud, modelName, methodName, args, cloudResult);
        return cloudResult;
      } catch (err) {
        if (!isConnectionError(err)) throw err;
        runtime.cloudOnline = false;
        runtime.lastCloudError = err.message;
        if (runtime.config.mode === 'cloud') throw err;
      }
    }

    // Offline -> store in Local SQLite and queue for collision-safe Cloud sync
    return executeOfflineWrite(modelName, methodName, args);
  }

  const client = isOnline ? getCloudClient() : await getLocalClient();
  return client[modelName][methodName](...(isOnline ? args : args.map(sanitizeSqliteArgs)));
};

const createModelProxy = (modelName) =>
  new Proxy(
    {},
    {
      get(_target, methodName) {
        return async (...args) => executeModelCall(modelName, methodName, args);
      },
    }
  );

const modelCache = new Map();

const getDbState = async () => {
  runtime.config = loadConfig();
  const pendingSyncCount = await getPendingSyncCount();
  return {
    mode: runtime.config.mode,
    effectiveStorage:
      !isDesktopMode()
        ? 'cloud'
        : runtime.config.mode === 'local'
        ? 'local'
        : runtime.cloudOnline
        ? 'both'
        : 'local',
    cloudOnline: Boolean(runtime.cloudOnline),
    hasCloudUrl: Boolean(runtime.config.cloudUrl),
    cloudUrlMasked: maskConnectionUrl(runtime.config.cloudUrl),
    localDbPath: runtime.config.localDbPath,
    localSupported: Boolean(SqlitePrismaClient),
    pendingSyncCount,
    lastSyncAt: runtime.lastSyncAt,
    lastCloudError: runtime.lastCloudError,
  };
};

const testDbConnection = async (mode, cloudUrl) => {
  const start = process.hrtime();
  if (mode === 'local') {
    const client = await getLocalClient();
    await client.$queryRaw`SELECT 1`;
    const elapsed = process.hrtime(start);
    return {
      success: true,
      mode: 'local',
      durationMs: parseFloat((elapsed[0] * 1000 + elapsed[1] / 1e6).toFixed(2)),
    };
  }

  const targetUrl = sanitizeCloudUrl(cloudUrl || runtime.config.cloudUrl || '');
  if (!targetUrl) {
    throw new Error('Cloud PostgreSQL URL is required.');
  }

  const tempClient = new PrismaClient({
    datasources: { db: { url: targetUrl } },
    log: ['error'],
  });

  try {
    await tempClient.$queryRaw`SELECT 1`;
    const elapsed = process.hrtime(start);
    return {
      success: true,
      mode: 'cloud',
      durationMs: parseFloat((elapsed[0] * 1000 + elapsed[1] / 1e6).toFixed(2)),
    };
  } finally {
    await tempClient.$disconnect().catch(() => {});
  }
};

const switchDbMode = async ({ mode, cloudUrl }) => {
  const targetMode = ['auto', 'local', 'cloud'].includes(mode) ? mode : 'auto';
  const nextCloudUrl = cloudUrl !== undefined ? sanitizeCloudUrl(cloudUrl) : sanitizeCloudUrl(runtime.config.cloudUrl);

  if (targetMode === 'cloud') {
    await testDbConnection('cloud', nextCloudUrl);
  } else if (targetMode === 'local') {
    await testDbConnection('local');
  } else {
    await testDbConnection('local');
    if (nextCloudUrl) {
      await testDbConnection('cloud', nextCloudUrl);
    }
  }

  runtime.config = saveConfig({
    mode: targetMode,
    cloudUrl: nextCloudUrl,
  });

  runtime.cloudOnline = null;
  runtime.lastCloudCheckAt = 0;

  if (targetMode !== 'local' && nextCloudUrl) {
    const online = await checkCloudReachable(true);
    if (online) {
      await flushPendingSync();
      if (targetMode === 'auto') {
        await syncDatabases('cloud-to-local');
      }
    }
  }

  return await getDbState();
};

/**
 * Collision-safe bidirectional or directional sync between Local SQLite and Cloud PostgreSQL.
 */
const syncDatabases = async (direction = 'local-to-cloud') => {
  const local = await getLocalClient();
  const cloud = getCloudClient();

  // First replay any queued offline writes cleanly
  const flushRes = await flushPendingSync();

  const source = direction === 'cloud-to-local' ? cloud : local;
  const target = direction === 'cloud-to-local' ? local : cloud;
  const suffixTag = direction === 'cloud-to-local' ? 'C' : 'L';

  const stats = {
    direction,
    flushedQueue: flushRes.flushed,
    inserted: {},
    skipped: 0,
    renamedConflicts: 0,
  };

  const countInserted = (key) => {
    stats.inserted[key] = (stats.inserted[key] || 0) + 1;
  };

  const targetSettingCount = await target.setting.count();
  if (targetSettingCount === 0) {
    for (const row of await source.setting.findMany()) {
      await target.setting.create({ data: row });
      countInserted('settings');
    }
  }

  const newlyCreatedAccounts = new Set();
  for (const row of await source.account.findMany()) {
    const exists = await target.account.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    let panCardNumber = row.panCardNumber;
    if (panCardNumber) {
      const panTaken = await target.account.findFirst({ where: { panCardNumber }, select: { id: true } });
      if (panTaken) { panCardNumber = null; stats.renamedConflicts += 1; }
    }
    await target.account.create({ data: { ...row, panCardNumber } });
    newlyCreatedAccounts.add(row.id);
    countInserted('accounts');
  }

  for (const row of await source.customer.findMany()) {
    const exists = await target.customer.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await target.customer.create({ data: row });
    countInserted('customers');
  }

  for (const row of await source.vendor.findMany()) {
    const exists = await target.vendor.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await target.vendor.create({ data: row });
    countInserted('vendors');
  }

  const newlyCreatedProducts = new Set();
  for (const row of await source.product.findMany()) {
    const exists = await target.product.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    let sku = row.sku;
    if (sku) {
      const resolved = await makeUniqueValue(target.product, 'sku', sku, suffixTag);
      if (resolved !== sku) stats.renamedConflicts += 1;
      sku = resolved;
    }
    await target.product.create({ data: { ...row, sku } });
    newlyCreatedProducts.add(row.id);
    countInserted('products');
  }

  for (const row of await source.worker.findMany()) {
    const exists = await target.worker.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await target.worker.create({ data: row });
    countInserted('workers');
  }

  for (const row of await source.workSite.findMany()) {
    const exists = await target.workSite.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await target.workSite.create({ data: row });
    countInserted('workSites');
  }

  for (const row of await source.siteWorker.findMany()) {
    const exists = await target.siteWorker.findFirst({
      where: { OR: [{ id: row.id }, { workSiteId: row.workSiteId, workerId: row.workerId }] },
      select: { id: true },
    });
    if (exists) { stats.skipped += 1; continue; }
    await target.siteWorker.create({ data: row });
    countInserted('siteWorkers');
  }

  for (const row of await source.siteWorkEntry.findMany()) {
    const exists = await target.siteWorkEntry.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await target.siteWorkEntry.create({ data: row });
    countInserted('siteWorkEntries');
  }

  for (const row of await source.workerAllowance.findMany()) {
    const exists = await target.workerAllowance.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await target.workerAllowance.create({ data: row });
    countInserted('workerAllowances');
  }

  for (const row of await source.workerDeduction.findMany()) {
    const exists = await target.workerDeduction.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await target.workerDeduction.create({ data: row });
    countInserted('workerDeductions');
  }

  const stripFk = (arr = [], fk) => arr.map(({ [fk]: _removed, ...rest }) => rest);

  for (const row of await source.salesInvoice.findMany({ include: { items: true } })) {
    const exists = await target.salesInvoice.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    const { items, ...header } = row;
    const invoiceNo = await makeUniqueValue(target.salesInvoice, 'invoiceNo', header.invoiceNo, suffixTag);
    if (invoiceNo !== header.invoiceNo) stats.renamedConflicts += 1;
    await target.salesInvoice.create({ data: { ...header, invoiceNo, items: { create: stripFk(items, 'invoiceId') } } });
    countInserted('salesInvoices');
  }

  for (const row of await source.purchaseBill.findMany({ include: { items: true } })) {
    const exists = await target.purchaseBill.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    const { items, ...header } = row;
    const billNo = await makeUniqueValue(target.purchaseBill, 'billNo', header.billNo, suffixTag);
    if (billNo !== header.billNo) stats.renamedConflicts += 1;
    await target.purchaseBill.create({ data: { ...header, billNo, items: { create: stripFk(items, 'billId') } } });
    countInserted('purchaseBills');
  }

  for (const row of await source.serviceInvoice.findMany({ include: { items: true } })) {
    const exists = await target.serviceInvoice.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    const { items, ...header } = row;
    const invoiceNo = await makeUniqueValue(target.serviceInvoice, 'invoiceNo', header.invoiceNo, suffixTag);
    if (invoiceNo !== header.invoiceNo) stats.renamedConflicts += 1;
    await target.serviceInvoice.create({ data: { ...header, invoiceNo, items: { create: stripFk(items, 'serviceInvoiceId') } } });
    countInserted('serviceInvoices');
  }

  for (const row of await source.creditNote.findMany({ include: { items: true } })) {
    const exists = await target.creditNote.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    const { items, ...header } = row;
    const creditNoteNo = await makeUniqueValue(target.creditNote, 'creditNoteNo', header.creditNoteNo, suffixTag);
    if (creditNoteNo !== header.creditNoteNo) stats.renamedConflicts += 1;
    await target.creditNote.create({ data: { ...header, creditNoteNo, items: { create: stripFk(items, 'creditNoteId') } } });
    countInserted('creditNotes');
  }

  for (const row of await source.expense.findMany({ include: { items: true } })) {
    const exists = await target.expense.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    const { items, ...header } = row;
    await target.expense.create({ data: { ...header, items: { create: stripFk(items, 'expenseId') } } });
    countInserted('expenses');
  }

  for (const row of await source.salaryPayment.findMany()) {
    const exists = await target.salaryPayment.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    let expenseId = row.expenseId;
    if (expenseId) {
      const taken = await target.salaryPayment.findFirst({ where: { expenseId }, select: { id: true } });
      if (taken) expenseId = null;
    }
    await target.salaryPayment.create({ data: { ...row, expenseId } });
    countInserted('salaryPayments');
  }

  const outStockTypes = new Set(['SALE_OUT', 'DAMAGE_OUT']);
  for (const row of await source.stockHistory.findMany({ orderBy: { date: 'asc' } })) {
    const exists = await target.stockHistory.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await target.stockHistory.create({ data: row });
    if (!newlyCreatedProducts.has(row.productId)) {
      const delta = outStockTypes.has(row.type) ? -Math.abs(row.quantity) : Math.abs(row.quantity);
      await target.product.update({
        where: { id: row.productId },
        data: { currentStock: { increment: delta } },
      }).catch(() => {});
    }
    countInserted('stockHistory');
  }

  for (const row of await source.ledgerTransaction.findMany({ orderBy: { date: 'asc' } })) {
    const exists = await target.ledgerTransaction.findUnique({ where: { id: row.id }, select: { id: true } });
    if (exists) { stats.skipped += 1; continue; }
    await target.ledgerTransaction.create({ data: row });
    if (!newlyCreatedAccounts.has(row.accountId)) {
      const delta = (row.credit || 0) - (row.debit || 0);
      if (delta !== 0) {
        await target.account.update({
          where: { id: row.accountId },
          data: { currentBalance: { increment: delta } },
        }).catch(() => {});
      }
    }
    countInserted('ledgerTransactions');
  }

  runtime.lastSyncAt = new Date().toISOString();
  return stats;
};

const startAutoSyncWorker = (intervalMs = 30000) => {
  if (!isDesktopMode()) return;
  if (runtime.syncInterval) clearInterval(runtime.syncInterval);

  let initialPullChecked = false;

  const runTick = async () => {
    runtime.config = loadConfig();
    if (runtime.config.mode === 'local' || !runtime.config.cloudUrl) return;
    const online = await checkCloudReachable(true);
    if (online) {
      await flushPendingSync().catch(() => {});
      if (!initialPullChecked) {
        initialPullChecked = true;
        try {
          const local = await getLocalClient();
          const [prodCount, invCount] = await Promise.all([
            local.product.count(),
            local.salesInvoice.count(),
          ]);
          if (prodCount === 0 && invCount === 0) {
            await syncDatabases('cloud-to-local');
          }
        } catch {
          // ignore initial pull errors
        }
      }
    }
  };

  runTick().catch(() => {});
  runtime.syncInterval = setInterval(() => {
    runTick().catch(() => {});
  }, intervalMs);
  if (runtime.syncInterval.unref) runtime.syncInterval.unref();
};

const prismaProxy = new Proxy(
  {},
  {
    get(_target, prop) {
      if (prop === '__getDbState') return getDbState;
      if (prop === '__switchDbMode') return switchDbMode;
      if (prop === '__testDbConnection') return testDbConnection;
      if (prop === '__syncDatabases') return syncDatabases;
      if (prop === '__flushPendingSync') return flushPendingSync;
      if (prop === '__checkCloudReachable') return checkCloudReachable;
      if (prop === '__startAutoSyncWorker') return startAutoSyncWorker;
      if (prop === '__getLocalClient') return getLocalClient;

      if (typeof prop === 'string' && prop.startsWith('$')) {
        return async (...args) => {
          if (!isDesktopMode()) {
            return getCloudClient()[prop](...args);
          }
          if (runtime.config.mode === 'local') {
            return (await getLocalClient())[prop](...args);
          }
          const online = await checkCloudReachable();
          if (online) {
            try {
              return await getCloudClient()[prop](...args);
            } catch (err) {
              if (!isConnectionError(err) || runtime.config.mode === 'cloud') throw err;
            }
          }
          return (await getLocalClient())[prop](...args);
        };
      }

      if (!modelCache.has(prop)) {
        modelCache.set(prop, createModelProxy(prop));
      }
      return modelCache.get(prop);
    },
  }
);

module.exports = prismaProxy;
