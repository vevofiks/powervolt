const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
require('dotenv').config();

const routes = require('./routes');
const { errorHandler } = require('./middlewares/errorHandler');

const app = express();
const PORT = process.env.PORT || 5000;


const compression = require('compression');
app.use(compression());

// ─────────────────────────────────────────────────────────────
// Allowed Frontend Origins
// ─────────────────────────────────────────────────────────────

const envOrigins = [
  process.env.FRONTEND_URL,
  process.env.CLIENT_URL,
  process.env.ALLOWED_ORIGINS,
]
  .filter(Boolean)
  .flatMap((val) => val.split(',').map((u) => u.trim()));

const allowedOrigins = [
  'https://powervolt-lilac.vercel.app',
  'https://powervolt-eight.vercel.app',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:3000',
  ...envOrigins,
];

const corsOptions = {
  origin: function (origin, callback) {
    // allow requests with no origin (mobile apps, postman, curl)
    if (!origin) return callback(null, true);

    let isVercelDomain = false;
    let isDesktopLocalOrigin = false;
    try {
      const parsed = new URL(origin);
      isVercelDomain = parsed.hostname.endsWith('.vercel.app') || parsed.hostname === 'vercel.app';
      if (process.env.POWERVOLT_DESKTOP === 'true') {
        isDesktopLocalOrigin = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
      }
    } catch (_) {}

    if (allowedOrigins.includes(origin) || isVercelDomain || isDesktopLocalOrigin || process.env.NODE_ENV !== 'production') {
      return callback(null, true);
    }

    return callback(new Error(`CORS not allowed for origin: ${origin}`));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
  maxAge: 86400,
  optionsSuccessStatus: 200, // some legacy browsers choke on 204
};

// ─────────────────────────────────────────────────────────────
// Middleware
// ─────────────────────────────────────────────────────────────

// CORS must come BEFORE helmet so preflight OPTIONS responses
// carry the correct Access-Control-Allow-Origin header.
app.use(cors(corsOptions));

// Explicitly handle preflight for every route so OPTIONS requests
// are short-circuited before any other middleware can interfere.
app.options('*', cors(corsOptions));

app.use(
  helmet({
    crossOriginResourcePolicy: false,
    ...(process.env.SERVE_FRONTEND === 'true' ? { contentSecurityPolicy: false } : {}),
  })
);

// ─── Performance Logging Middleware ───────────────────────────
app.use((req, res, next) => {
  const start = process.hrtime();
  
  res.on('finish', () => {
    const elapsed = process.hrtime(start);
    const durationInMs = (elapsed[0] * 1000 + elapsed[1] / 1e6).toFixed(3);
    
    // Log with color based on status
    let statusColor = '\x1b[32m'; // Green
    if (res.statusCode >= 400) statusColor = '\x1b[33m'; // Yellow
    if (res.statusCode >= 500) statusColor = '\x1b[31m'; // Red
    
    console.log(
      `[\x1b[36m${new Date().toLocaleTimeString()}\x1b[0m] ` +
      `${req.method} ${req.originalUrl} ` +
      `${statusColor}${res.statusCode}\x1b[0m ` +
      `\x1b[35m${durationInMs}ms\x1b[0m`
    );
  });
  next();
});

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// ─────────────────────────────────────────────────────────────
// API Routes
// ─────────────────────────────────────────────────────────────

app.use('/api', routes);

const { startDbKeepAlive, initKeepAlive } = require('./utils/dbKeepAlive');
const prisma = require('./models/prisma');
const { ensureDailyAutoBackup } = require('./utils/backupManager');
const { isDesktopMode } = require('./utils/dbConfig');

// ─────────────────────────────────────────────────────────────
// Health Check
// ─────────────────────────────────────────────────────────────

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'power-volt-api',
    timestamp: new Date().toISOString(),
  });
});

// ─────────────────────────────────────────────────────────────
// CORS Error Handler (must be before global error handler)
// When an origin is rejected, cors() calls next(err). Without
// this, the global errorHandler sends a response with NO
// Access-Control-Allow-Origin header, which the browser flags
// as a CORS failure even though it's actually a 403.
// ─────────────────────────────────────────────────────────────

app.use((err, req, res, next) => {
  if (err.message && err.message.startsWith('CORS not allowed')) {
    return res.status(403).json({
      success: false,
      statusCode: 403,
      message: `Forbidden: ${err.message}`,
    });
  }
  next(err);
});

// ─────────────────────────────────────────────────────────────
// Desktop Static Frontend Serving (when bundled in Electron)
// ─────────────────────────────────────────────────────────────

if (process.env.SERVE_FRONTEND === 'true' && process.env.FRONTEND_DIST_PATH) {
  const distPath = path.resolve(process.env.FRONTEND_DIST_PATH);
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path === '/health') {
        return next();
      }
      return res.sendFile(path.join(distPath, 'index.html'));
    });
  }
}

// ─────────────────────────────────────────────────────────────
// Global Error Handler
// ─────────────────────────────────────────────────────────────

app.use(errorHandler);

// ─────────────────────────────────────────────────────────────
// Start Server
// ─────────────────────────────────────────────────────────────

const startServer = (port = PORT, host) => {
  return new Promise((resolve) => {
    const onListen = (serverInstance) => {
      const addr = serverInstance.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      console.log(`[SERVER] Backend started`);
      console.log(`[SERVER] Port: ${boundPort}`);

      startDbKeepAlive();
      const keepAlive = initKeepAlive();
      console.log(`[SERVER] Keep-alive: ${keepAlive.enabled ? 'enabled' : 'disabled'}`);

      if (isDesktopMode()) {
        if (typeof prisma.__startAutoSyncWorker === 'function') {
          prisma.__startAutoSyncWorker(30000);
        }
        setTimeout(() => {
          ensureDailyAutoBackup().catch(() => {});
        }, 5000);
      }
      resolve({ server: serverInstance, port: boundPort });
    };

    const serverInstance = host
      ? app.listen(port, host, () => onListen(serverInstance))
      : app.listen(port, () => onListen(serverInstance));
  });
};

if (process.env.POWERVOLT_NO_AUTOSTART !== 'true') {
  startServer(PORT);
}

app.startServer = startServer;
module.exports = app;