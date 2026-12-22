import api from './axios';

export const settingApi = {
  get: () => api.get('/settings'),
  update: (data) => api.put('/settings', data),
  backup: () => api.get('/settings/backup'),
  restore: (payload) => api.post('/settings/restore', payload),
  listBackups: () => api.get('/settings/backups'),
  createLocalBackup: () => api.post('/settings/backups/create'),
  restoreBackupFile: (filename) => api.post('/settings/backups/restore-file', { filename }),
};
