import { apiClient } from './api';
import { Soldier } from '../types';
import { supabaseSoldiers } from '../lib/supabase';
import { syncToSecondaryDB } from './supabaseSecondary';

export const soldiersService = {
  async createSoldier(soldier: Partial<Soldier>): Promise<Soldier> {
    // 1. Direct Save to Supabase
    const saved = await supabaseSoldiers.create(soldier);
    
    // 2. Synchronize via backend API in background
    apiClient.post<Soldier>('/api/soldiers', saved).catch(err => {
      console.warn('API sync notice for soldier creation:', err?.message || err);
    });

    syncToSecondaryDB('soldiers', 'upsert', saved);
    return saved;
  },

  async updateSoldier(id: string, soldier: Partial<Soldier>): Promise<Soldier> {
    // 1. Direct Update in Supabase
    const updated = await supabaseSoldiers.update(id, soldier);

    // 2. Synchronize via backend API in background
    apiClient.put<Soldier>(`/api/soldiers/${id}`, updated).catch(err => {
      console.warn('API sync notice for soldier update:', err?.message || err);
    });

    syncToSecondaryDB('soldiers', 'upsert', updated, id);
    return updated;
  },

  async deleteSoldier(id: string): Promise<{ success: boolean }> {
    // 1. Direct Delete from Supabase
    await supabaseSoldiers.delete(id);

    // 2. Synchronize via backend API in background
    apiClient.delete<{ success: boolean }>(`/api/soldiers/${id}`).catch(err => {
      console.warn('API sync notice for soldier deletion:', err?.message || err);
    });

    syncToSecondaryDB('soldiers', 'delete', null, id);
    return { success: true };
  }
};
