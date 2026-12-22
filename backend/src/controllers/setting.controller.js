const settingService = require('../services/setting.service');
const backupManager = require('../utils/backupManager');
const ApiResponse = require('../utils/ApiResponse');

const getSettings = async (req, res, next) => {
  try {
    const data = await settingService.get();
    res.json(ApiResponse.success(data));
  } catch (error) {
    next(error);
  }
};

const updateSettings = async (req, res, next) => {
  try {
    const data = await settingService.update(req.body);
    res.json(ApiResponse.success(data, 'Settings updated successfully'));
  } catch (error) {
    next(error);
  }
};

const exportBackup = async (req, res, next) => {
  try {
    const data = await settingService.exportBackup();
    res.json(ApiResponse.success(data));
  } catch (error) {
    next(error);
  }
};

const restoreBackup = async (req, res, next) => {
  try {
    const stats = await settingService.restoreBackup(req.body);
    res.json(ApiResponse.success(stats, 'Backup restored cleanly without collisions'));
  } catch (error) {
    next(error);
  }
};

const listBackups = async (_req, res, next) => {
  try {
    const result = backupManager.listBackups();
    res.json(ApiResponse.success(result));
  } catch (error) {
    next(error);
  }
};

const createLocalBackup = async (_req, res, next) => {
  try {
    const result = await backupManager.createLocalBackupSnapshot('manual');
    res.status(201).json(ApiResponse.created(result, 'Local backup snapshot saved'));
  } catch (error) {
    next(error);
  }
};

const restoreLocalBackupFile = async (req, res, next) => {
  try {
    const stats = await backupManager.restoreFromLocalFile(req.body?.filename);
    res.json(ApiResponse.success(stats, 'Snapshot restored cleanly without collisions'));
  } catch (error) {
    next(error);
  }
};

const downloadBackupFile = async (req, res, next) => {
  try {
    const filePath = backupManager.resolveSafeBackupPath(req.params.filename);
    res.download(filePath);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getSettings,
  updateSettings,
  exportBackup,
  restoreBackup,
  listBackups,
  createLocalBackup,
  restoreLocalBackupFile,
  downloadBackupFile,
};
