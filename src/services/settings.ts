import { apiClient } from './api';
import { SystemSettings } from '../types';
import { supabaseSettings } from '../lib/supabase';

export const settingsService = {
  async fetchSettings(): Promise<SystemSettings | null> {
    const fromSupabase = await supabaseSettings.get();
    if (fromSupabase) return fromSupabase;
    return apiClient.get<SystemSettings>('/api/settings').catch(() => null);
  },

  async updateSettings(settings: SystemSettings): Promise<SystemSettings> {
    // 1. Direct Save to Supabase
    const saved = await supabaseSettings.update(settings);

    // 2. Sync via API
    apiClient.put<SystemSettings>('/api/settings', saved).catch(() => {});

    return saved;
  }
};
