const router = require('express').Router();
const controller = require('../controllers/setting.controller');

router.get('/', controller.getSettings);
router.put('/', controller.updateSettings);
router.get('/backup', controller.exportBackup);
router.post('/restore', controller.restoreBackup);
router.get('/backups', controller.listBackups);
router.post('/backups/create', controller.createLocalBackup);
router.post('/backups/restore-file', controller.restoreLocalBackupFile);
router.get('/backups/download/:filename', controller.downloadBackupFile);

module.exports = router;
