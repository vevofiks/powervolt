import api from './axios';

/** Database Keep-Alive & Dual-DB (Auto / Local / Cloud) API helpers */
export const dbApi = {
  refresh: () => api.get('/db/refresh'),
  getStatus: () => api.get('/db/status'),
  getConfig: () => api.get('/db/config'),
  testConnection: (payload) => api.post('/db/test', payload),
  switchMode: (payload) => api.post('/db/switch', payload),
  flushPending: () => api.post('/db/flush'),
  syncDatabases: (direction) => api.post('/db/sync', { direction }),
};
