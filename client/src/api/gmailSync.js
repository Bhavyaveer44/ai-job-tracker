import api from './axiosInstance';

export const getGmailSync = () => api.get('/api/gmail-sync').then(r => r.data);

export const createGmailSyncKey = () => api.post('/api/gmail-sync/key').then(r => r.data.key);

export const disconnectGmailSync = () => api.delete('/api/gmail-sync').then(r => r.data);

export const apiUrl = api.defaults.baseURL.replace(/\/+$/, '');
