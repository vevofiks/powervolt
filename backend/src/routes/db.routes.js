const router = require('express').Router();
const prisma = require('../models/prisma');
const authMiddleware = require('../middlewares/auth');
const { isDesktopMode } = require('../utils/dbConfig');
const { pingDatabase, pingServer } = require('../utils/dbKeepAlive');

const handleRefresh = async (req, res) => {
  const dbResult = await pingDatabase();
  const dbState = await prisma.__getDbState();

  const serverUrl = req.query.url || process.env.BACKEND_URL || process.env.SERVER_URL;
  let serverResult = null;

  if (serverUrl) {
    serverResult = await pingServer(serverUrl);
  }

  if (dbResult.success) {
    return res.json({
      success: true,
      statusCode: 200,
      message: dbState.effectiveStorage === 'both'
        ? 'Online — Storing in both Cloud & Local'
        : dbState.mode === 'local'
        ? 'Local SQLite database is active'
        : 'Offline — Storing safely in Local SQLite',
      dbDurationMs: dbResult.durationMs,
      ...dbState,
      serverPing: serverResult,
      timestamp: dbResult.timestamp
    });
  } else {
    return res.status(500).json({
      success: false,
      statusCode: 500,
      message: 'Failed to refresh database connection',
      error: dbResult.message,
      ...dbState,
      timestamp: dbResult.timestamp
    });
  }
};

router.get('/refresh', handleRefresh);
router.post('/refresh', handleRefresh);
router.get('/status', handleRefresh);

router.get('/config', async (_req, res, next) => {
  try {
    if (isDesktopMode() && typeof prisma.__checkCloudReachable === 'function') {
      await prisma.__checkCloudReachable();
    }
    const state = await prisma.__getDbState();
    res.json({
      success: true,
      statusCode: 200,
      data: {
        ...state,
        isDesktop: isDesktopMode(),
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/test', authMiddleware, async (req, res, next) => {
  try {
    const { mode = 'cloud', cloudUrl } = req.body || {};
    const result = await prisma.__testDbConnection(mode, cloudUrl);
    res.json({
      success: true,
      statusCode: 200,
      message: `${mode === 'local' ? 'Local SQLite' : 'Cloud PostgreSQL'} connection succeeded (${result.durationMs}ms)`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

router.post('/switch', authMiddleware, async (req, res, next) => {
  try {
    const { mode, cloudUrl } = req.body || {};
    if (!mode || !['auto', 'local', 'cloud'].includes(mode)) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: 'Database mode must be "auto", "local", or "cloud".',
      });
    }
    const nextState = await prisma.__switchDbMode({ mode, cloudUrl });
    res.json({
      success: true,
      statusCode: 200,
      message: nextState.mode === 'auto'
        ? 'Smart Auto mode enabled (Offline → Local, Online → Both)'
        : `Switched to ${nextState.mode === 'local' ? 'Local Database Only' : 'Cloud Database Only'}`,
      data: {
        ...nextState,
        isDesktop: isDesktopMode(),
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/flush', authMiddleware, async (_req, res, next) => {
  try {
    const online = await prisma.__checkCloudReachable(true);
    if (!online) {
      return res.status(503).json({
        success: false,
        statusCode: 503,
        message: 'Cloud database is currently offline. Local changes remain queued safely.',
      });
    }
    const result = await prisma.__flushPendingSync();
    const state = await prisma.__getDbState();
    res.json({
      success: true,
      statusCode: 200,
      message: `Synced ${result.flushed} queued change(s) to Cloud without clashes.`,
      data: { ...result, state },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/sync', authMiddleware, async (req, res, next) => {
  try {
    const { direction = 'local-to-cloud' } = req.body || {};
    if (!['local-to-cloud', 'cloud-to-local'].includes(direction)) {
      return res.status(400).json({
        success: false,
        statusCode: 400,
        message: 'direction must be "local-to-cloud" or "cloud-to-local".',
      });
    }
    const stats = await prisma.__syncDatabases(direction);
    res.json({
      success: true,
      statusCode: 200,
      message: `Sync (${direction}) completed without collisions`,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/ping-server', async (req, res) => {
  const port = process.env.PORT || 5000;
  const targetUrl = req.query.url || process.env.BACKEND_URL || `http://localhost:${port}/health`;
  const result = await pingServer(targetUrl);
  res.json({ success: result.success, result });
});

module.exports = router;
