import api from './axiosInstance';

export const getDiscoveries = () =>
  api.get('/api/discovery').then(response => response.data);

export const getDiscoverySources = () =>
  api.get('/api/discovery/sources').then(response => response.data);

export const addDiscoverySource = (source) =>
  api.post('/api/discovery/sources', source).then(response => response.data);

export const deleteDiscoverySource = (id) =>
  api.delete(`/api/discovery/sources/${id}`).then(response => response.data);

export const searchDiscoveries = ({ what, where, page = 1 }) =>
  api.get('/api/discovery/search', {
    params: { what, where, page },
  }).then(response => response.data);

export const updateDiscovery = (id, status) =>
  api.patch(`/api/discovery/${id}`, { status }).then(response => response.data);

export const confirmDiscoveryApplied = (id) =>
  api.post(`/api/discovery/${id}/confirm-applied`).then(response => response.data);
