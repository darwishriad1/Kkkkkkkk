import { apiClient } from './api';
import {
  User,
  Unit,
  Soldier,
  AttendanceRecord,
  AuditLog,
  Notification,
  SystemSettings,
  SoldierActionRequest
} from '../types';
import { 
  getSupabaseClient,
  supabaseSoldiers,
  supabaseUnits,
  supabaseAttendance,
  supabaseAuditLogs,
  supabaseNotifications,
  supabaseSoldierRequests,
  supabaseUsers,
  supabaseSettings
} from '../lib/supabase';

export function sanitizeAuditLog(l: any): AuditLog {
  let details = '';
  if (typeof l?.details === 'string') {
    details = l.details;
  } else if (l?.details && typeof l.details === 'object') {
    details = l.details.details || l.details.message || l.details.text || JSON.stringify(l.details);
  } else if (l?.details !== undefined && l?.details !== null) {
    details = String(l.details);
  }

  return {
    id: String(l?.id || `log_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`),
    userId: String(l?.userId || l?.user_id || ''),
    userName: String(l?.userName || l?.user_name || 'مستخدم'),
    userRole: String(l?.userRole || l?.user_role || 'admin'),
    actionType: (l?.actionType || l?.action_type || l?.action || 'تعديل') as any,
    tableName: String(l?.tableName || l?.table_name || l?.entity_type || 'سجل'),
    details,
    timestamp: String(l?.timestamp || l?.created_at || new Date().toISOString())
  };
}

export const appDataService = {
  async fetchUsers(): Promise<User[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const data = await supabaseUsers.getAll();
      if (data && data.length > 0) return data;
    }
    return apiClient.get<User[]>('/api/users').catch(() => []);
  },

  async fetchUnits(): Promise<Unit[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const data = await supabaseUnits.getAll();
      if (data && data.length > 0) return data;
    }
    return apiClient.get<Unit[]>('/api/units').catch(() => []);
  },

  async fetchSoldiers(): Promise<Soldier[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const data = await supabaseSoldiers.getAll();
      if (data && data.length > 0) return data;
    }
    return apiClient.get<Soldier[]>('/api/soldiers').catch(() => []);
  },

  async fetchAttendance(): Promise<AttendanceRecord[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const data = await supabaseAttendance.getAll();
      if (data && data.length > 0) return data;
    }
    return apiClient.get<AttendanceRecord[]>('/api/attendance').catch(() => []);
  },

  async fetchJournalRecords(): Promise<AuditLog[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const data = await supabaseAuditLogs.getAll();
      if (data && data.length > 0) return data;
    }
    const raw = await apiClient.get<any[]>('/api/journal-records').catch(() => []);
    return Array.isArray(raw) ? raw.map(sanitizeAuditLog) : [];
  },

  async fetchNotifications(): Promise<Notification[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const data = await supabaseNotifications.getAll();
      if (data && data.length > 0) return data;
    }
    return apiClient.get<Notification[]>('/api/notifications').catch(() => []);
  },

  async fetchSettings(): Promise<SystemSettings | null> {
    const sb = getSupabaseClient();
    if (sb) {
      const data = await supabaseSettings.get();
      if (data) return data;
    }
    return apiClient.get<SystemSettings>('/api/settings').catch(() => null);
  },

  async fetchSoldierRequests(): Promise<SoldierActionRequest[]> {
    const sb = getSupabaseClient();
    if (sb) {
      const data = await supabaseSoldierRequests.getAll();
      if (data && data.length > 0) return data;
    }
    return apiClient.get<SoldierActionRequest[]>('/api/soldier-requests').catch(() => []);
  },

  async fetchAllData() {
    const [
      users,
      units,
      soldiers,
      attendance,
      journalRecords,
      notifications,
      settings,
      soldierRequests,
    ] = await Promise.all([
      this.fetchUsers(),
      this.fetchUnits(),
      this.fetchSoldiers(),
      this.fetchAttendance(),
      this.fetchJournalRecords(),
      this.fetchNotifications(),
      this.fetchSettings(),
      this.fetchSoldierRequests(),
    ]);

    return {
      users: Array.isArray(users) ? users : [],
      units: Array.isArray(units) ? units : [],
      soldiers: Array.isArray(soldiers) ? soldiers : [],
      attendance: Array.isArray(attendance) ? attendance : [],
      auditLogs: Array.isArray(journalRecords) ? journalRecords.map(sanitizeAuditLog) : [],
      notifications: Array.isArray(notifications) ? notifications : [],
      settings,
      soldierRequests: Array.isArray(soldierRequests) ? soldierRequests : [],
    };
  }
};
