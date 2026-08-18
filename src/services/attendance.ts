import { apiClient } from './api';
import { AttendanceRecord, AttendanceStatusCode } from '../types';
import { supabaseAttendance } from '../lib/supabase';
import { syncToSecondaryDB } from './supabaseSecondary';
import { offlineSyncService } from './offlineSyncService';

export const attendanceService = {
  async saveAttendanceRecord(
    soldierId: string,
    date: string,
    statusCode: AttendanceStatusCode,
    meta?: { soldierName?: string; soldierNames?: string[]; recordedBy?: string; summary?: string }
  ): Promise<AttendanceRecord> {
    const recordedBy = meta?.recordedBy || 'admin';
    const cleanDate = date.split('T')[0];

    // 1. Direct Save to Supabase PostgreSQL
    const savedRecord = await supabaseAttendance.saveRecord(soldierId, cleanDate, statusCode, recordedBy);

    // 2. Synchronize via API and Offline Caches
    apiClient.post<AttendanceRecord>('/api/attendance', { soldierId, date: cleanDate, statusCode, recordedBy }).catch(() => {});
    syncToSecondaryDB('attendance', 'upsert', savedRecord);
    offlineSyncService.cacheAttendanceRecords([savedRecord]).catch(() => {});

    return savedRecord;
  },

  async bulkSaveAttendance(
    records: { soldierId: string; date: string; statusCode: AttendanceStatusCode; id?: string; recordedBy?: string }[],
    meta?: { summary?: string; soldierNames?: string[] }
  ) {
    if (!records || records.length === 0) {
      return { success: true, count: 0 };
    }

    // 1. Direct Bulk Save to Supabase PostgreSQL
    await supabaseAttendance.bulkSave(records);

    // 2. Synchronize via API and offline caches
    apiClient.post<{ success: boolean; count: number }>('/api/attendance/bulk', { records }).catch(() => {});
    records.forEach(rec => syncToSecondaryDB('attendance', 'upsert', rec));
    offlineSyncService.cacheAttendanceRecords(records).catch(() => {});

    return { success: true, count: records.length };
  }
};
