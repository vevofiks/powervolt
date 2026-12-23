const fs = require('fs');
const path = require('path');

const isDesktopMode = () => process.env.POWERVOLT_DESKTOP === 'true';

const getDefaultLocalDbPath = () => {
  if (process.env.POWERVOLT_LOCAL_DB_PATH) {
    return process.env.POWERVOLT_LOCAL_DB_PATH;
  }
  const baseDir = process.env.POWERVOLT_USER_DATA || path.resolve(__dirname, '../../data');
  return path.join(baseDir, 'local', 'powervolt-local.db');
};

const getBackupsDir = () => {
  if (process.env.POWERVOLT_BACKUPS_DIR) {
    return process.env.POWERVOLT_BACKUPS_DIR;
  }
  const baseDir = process.env.POWERVOLT_USER_DATA || path.resolve(__dirname, '../../data');
  return path.join(baseDir, 'backups');
};

const getConfigPath = () => {
  if (process.env.POWERVOLT_CONFIG_PATH) {
    return process.env.POWERVOLT_CONFIG_PATH;
  }
  const baseDir = process.env.POWERVOLT_USER_DATA || path.resolve(__dirname, '../../data');
  return path.join(baseDir, 'db-config.json');
};

const maskConnectionUrl = (url) => {
  if (!url || typeof url !== 'string') return '';
  try {
    const parsed = new URL(url);
    if (parsed.password) {
      parsed.password = '****';
    }
    return parsed.toString();
  } catch {
    return url.replace(/:([^:@/]+)@/, ':****@');
  }
};

const VALID_MODES = new Set(['auto', 'local', 'cloud']);
const DEFAULT_CLOUD_DATABASE_URL = 'postgresql://neondb_owner:npg_ACxH6MP1uGYZ@ep-wild-glade-apgbaxud.c-7.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require';

const loadConfig = () => {
  const defaultLocalPath = getDefaultLocalDbPath();
  const envCloudUrl = process.env.DATABASE_URL || '';

  // Non-desktop (Render/Web) always runs in cloud mode with env DATABASE_URL
  if (!isDesktopMode()) {
    return {
      mode: 'cloud',
      cloudUrl: envCloudUrl,
      localDbPath: defaultLocalPath,
    };
  }

  const configPath = getConfigPath();
  let fileData = {};
  if (fs.existsSync(configPath)) {
    try {
      fileData = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch {
      fileData = {};
    }
  }

  const cloudUrl = typeof fileData.cloudUrl === 'string' && fileData.cloudUrl.trim()
    ? fileData.cloudUrl.trim()
    : (envCloudUrl || DEFAULT_CLOUD_DATABASE_URL);

  // Default to 'auto' in desktop: online writes to BOTH (Cloud + Local), offline writes to Local + queues sync
  let mode = VALID_MODES.has(fileData.mode) ? fileData.mode : 'auto';
  if (mode === 'cloud' && !cloudUrl) {
    mode = 'auto';
  }

  const localDbPath = fileData.localDbPath || defaultLocalPath;

  return {
    mode,
    cloudUrl,
    localDbPath,
  };
};

const saveConfig = (partial) => {
  const current = loadConfig();
  const requestedMode = partial.mode && VALID_MODES.has(partial.mode) ? partial.mode : current.mode;
  const next = {
    mode: requestedMode,
    cloudUrl: partial.cloudUrl !== undefined ? partial.cloudUrl : current.cloudUrl,
    localDbPath: partial.localDbPath || current.localDbPath,
    updatedAt: new Date().toISOString(),
  };

  if (isDesktopMode()) {
    const configPath = getConfigPath();
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(next, null, 2), 'utf8');
  }

  return next;
};

const toSqliteUrl = (filePath) => {
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  return `file:${resolved.replace(/\\/g, '/')}`;
};

module.exports = {
  isDesktopMode,
  getDefaultLocalDbPath,
  getBackupsDir,
  getConfigPath,
  maskConnectionUrl,
  loadConfig,
  saveConfig,
  toSqliteUrl,
};
