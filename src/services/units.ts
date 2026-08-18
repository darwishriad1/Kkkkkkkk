import { apiClient } from './api';
import { Unit } from '../types';
import { supabaseUnits } from '../lib/supabase';
import { syncToSecondaryDB } from './supabaseSecondary';

export const unitsService = {
  async createUnit(unit: Partial<Unit>): Promise<Unit> {
    // 1. Direct Save to Supabase
    const saved = await supabaseUnits.create(unit);

    // 2. Sync via API in background
    apiClient.post<Unit>('/api/units', saved).catch(err => {
      console.warn('API sync notice for unit creation:', err?.message || err);
    });

    syncToSecondaryDB('units', 'upsert', saved);
    return saved;
  },

  async updateUnit(id: string, unit: Partial<Unit>): Promise<Unit> {
    // 1. Direct Update in Supabase
    const updated = await supabaseUnits.update(id, unit);

    // 2. Sync via API in background
    apiClient.put<Unit>(`/api/units/${id}`, updated).catch(err => {
      console.warn('API sync notice for unit update:', err?.message || err);
    });

    syncToSecondaryDB('units', 'upsert', updated, id);
    return updated;
  },

  async deleteUnit(id: string): Promise<{ success: boolean }> {
    // 1. Direct Delete from Supabase
    await supabaseUnits.delete(id);

    // 2. Sync via API in background
    apiClient.delete<{ success: boolean }>(`/api/units/${id}`).catch(err => {
      console.warn('API sync notice for unit deletion:', err?.message || err);
    });

    syncToSecondaryDB('units', 'delete', null, id);
    return { success: true };
  }
};
