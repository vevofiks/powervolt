import api from './axios';

const CREDIT_NOTE_URL = '/credit-notes';

export const creditNoteApi = {
  getAll: (params) => api.get(CREDIT_NOTE_URL, { params }),
  getNextCreditNoteNo: (date) => api.get(`${CREDIT_NOTE_URL}/next-number`, { params: { date } }),
  getById: (id) => api.get(`${CREDIT_NOTE_URL}/${id}`),
  create: (data) => api.post(CREDIT_NOTE_URL, data),
  update: (id, data) => api.put(`${CREDIT_NOTE_URL}/${id}`, data),
  delete: (id) => api.delete(`${CREDIT_NOTE_URL}/${id}`),
  updatePaymentStatus: (id, status) => api.patch(`${CREDIT_NOTE_URL}/${id}/payment-status`, { paymentStatus: status }),
};
