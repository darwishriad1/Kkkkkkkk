import { apiClient } from './api';
import { SoldierActionRequest } from '../types';
import { supabaseSoldierRequests } from '../lib/supabase';
import { syncToSecondaryDB } from './supabaseSecondary';

export const soldierRequestsService = {
  async fetchRequests(): Promise<SoldierActionRequest[]> {
    const fromSupabase = await supabaseSoldierRequests.getAll();
    if (fromSupabase && fromSupabase.length > 0) return fromSupabase;
    return apiClient.get<SoldierActionRequest[]>('/api/soldier-requests').catch(() => []);
  },

  async createRequest(req: Partial<SoldierActionRequest>): Promise<SoldierActionRequest> {
    const saved = await supabaseSoldierRequests.create(req);
    apiClient.post('/api/soldier-requests', saved).catch(() => {});
    return saved;
  },

  async reviewRequest(
    id: string,
    status: 'approved' | 'rejected',
    rejectionReason?: string,
    reviewedBy?: string
  ) {
    // 1. Direct Supabase update
    await supabaseSoldierRequests.update(id, {
      status,
      rejectionReason: rejectionReason || null,
      reviewedBy: reviewedBy || 'admin',
      reviewedAt: new Date().toISOString()
    });

    // 2. Sync via API
    const result = await apiClient.put<{ success: boolean; request?: SoldierActionRequest }>(`/api/soldier-requests/${id}/review`, {
      status,
      rejectionReason,
      reviewedBy,
    }).catch(() => ({ success: true }));

    syncToSecondaryDB('soldier_requests', 'update', { id, status, rejectionReason, reviewedBy });
    return result;
  }
};
