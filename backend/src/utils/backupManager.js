const fs = require('fs');
const path = require('path');
const { getBackupsDir, loadConfig, isDesktopMode } = require('../utils/dbConfig');
const settingService = require('../services/setting.service');
const ApiError = require('../utils/ApiError');

const MAX_RETAINED_BACKUPS = 30;

const formatStamp = (d = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
};

const pruneOldBackups = (dir) => {
  const files = fs.readdirSync(dir)
    .filter((f) => f.startsWith('powervolt-backup-') && (f.endsWith('.json') || f.endsWith('.db')))
    .map((f) => ({ name: f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);

  for (const old of files.slice(MAX_RETAINED_BACKUPS)) {
    try {
      fs.unlinkSync(path.join(dir, old.name));
    } catch {
      // ignore cleanup error
    }
  }
};

const createLocalBackupSnapshot = async (label = 'manual') => {
  const backupsDir = getBackupsDir();
  fs.mkdirSync(backupsDir, { recursive: true });

  const stamp = formatStamp();
  const safeLabel = String(label).replace(/[^a-z0-9_-]/gi, '');
  const jsonFilename = `powervolt-backup-${safeLabel}-${stamp}.json`;
  const jsonPath = path.join(backupsDir, jsonFilename);

  const snapshot = await settingService.exportBackup();
  fs.writeFileSync(jsonPath, JSON.stringify(snapshot, null, 2), 'utf8');

  let dbFilename = null;
  const cfg = loadConfig();
  if (isDesktopMode() && cfg.localDbPath && fs.existsSync(cfg.localDbPath)) {
    dbFilename = `powervolt-backup-${safeLabel}-${stamp}.db`;
    fs.copyFileSync(cfg.localDbPath, path.join(backupsDir, dbFilename));
  }

  pruneOldBackups(backupsDir);

  return {
    jsonFilename,
    dbFilename,
    backupsDir,
    createdAt: new Date().toISOString(),
    sizeBytes: fs.statSync(jsonPath).size,
  };
};

const listBackups = () => {
  const backupsDir = getBackupsDir();
  if (!fs.existsSync(backupsDir)) {
    return { backupsDir, items: [] };
  }

  const items = fs.readdirSync(backupsDir)
    .filter((f) => f.startsWith('powervolt-backup-') && (f.endsWith('.json') || f.endsWith('.db')))
    .map((f) => {
      const stat = fs.statSync(path.join(backupsDir, f));
      return {
        filename: f,
        type: f.endsWith('.db') ? 'sqlite' : 'json',
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  return { backupsDir, items };
};

const resolveSafeBackupPath = (filename) => {
  if (!filename || typeof filename !== 'string') {
    throw ApiError.badRequest('Backup filename is required');
  }
  const base = path.basename(filename);
  if (base !== filename || (!base.endsWith('.json') && !base.endsWith('.db'))) {
    throw ApiError.badRequest('Invalid backup filename');
  }
  const fullPath = path.join(getBackupsDir(), base);
  if (!fs.existsSync(fullPath)) {
    throw ApiError.notFound('Backup file not found');
  }
  return fullPath;
};

const restoreFromLocalFile = async (filename) => {
  const fullPath = resolveSafeBackupPath(filename);
  if (!fullPath.endsWith('.json')) {
    throw ApiError.badRequest('Only JSON backup snapshots can be restored without colliding.');
  }
  const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  return await settingService.restoreBackup(parsed);
};

const ensureDailyAutoBackup = async () => {
  if (!isDesktopMode()) return null;
  try {
    const backupsDir = getBackupsDir();
    fs.mkdirSync(backupsDir, { recursive: true });
    const todayPrefix = `powervolt-backup-auto-${new Date().toISOString().slice(0, 10)}`;
    const alreadyExists = fs.readdirSync(backupsDir).some((f) => f.startsWith(todayPrefix));
    if (alreadyExists) return null;
    return await createLocalBackupSnapshot('auto');
  } catch (err) {
    console.warn('[BACKUP] Daily auto-backup skipped:', err.message);
    return null;
  }
};

module.exports = {
  createLocalBackupSnapshot,
  listBackups,
  resolveSafeBackupPath,
  restoreFromLocalFile,
  ensureDailyAutoBackup,
};
