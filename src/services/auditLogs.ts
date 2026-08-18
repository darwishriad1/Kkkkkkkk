import { apiClient } from './api';
import { AuditLog } from '../types';
import { supabaseAuditLogs } from '../lib/supabase';

export const auditLogsService = {
  async addLog(log: Partial<AuditLog>): Promise<AuditLog> {
    // 1. Direct Save to Supabase
    const saved = await supabaseAuditLogs.create(log);

    // 2. Sync via API
    apiClient.post<AuditLog>('/api/journal-records', saved).catch(() => {});

    return saved;
  },

  async clearLogs(): Promise<{ success: boolean }> {
    await supabaseAuditLogs.clear();
    apiClient.post<{ success: boolean }>('/api/journal-records/clear').catch(() => {});
    return { success: true };
  }
};
