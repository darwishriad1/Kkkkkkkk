import { apiClient } from './api';
import { User } from '../types';
import { supabaseUsers } from '../lib/supabase';
import { syncToSecondaryDB } from './supabaseSecondary';

export const usersService = {
  async createUser(user: Partial<User>): Promise<User> {
    // 1. Direct Save to Supabase
    const saved = await supabaseUsers.create(user);

    // 2. Sync via API
    apiClient.post<User>('/api/users', saved).catch(() => {});

    syncToSecondaryDB('users', 'upsert', saved);
    return saved;
  },

  async updateUser(id: string, user: Partial<User>): Promise<User> {
    // 1. Direct Update in Supabase
    const updated = await supabaseUsers.update(id, user);

    // 2. Sync via API
    apiClient.put<User>(`/api/users/${id}`, updated).catch(() => {});

    syncToSecondaryDB('users', 'upsert', updated, id);
    return updated;
  },

  async deleteUser(id: string): Promise<{ success: boolean }> {
    // 1. Direct Delete from Supabase
    await supabaseUsers.delete(id);

    // 2. Sync via API
    apiClient.delete<{ success: boolean }>(`/api/users/${id}`).catch(() => {});

    syncToSecondaryDB('users', 'delete', null, id);
    return { success: true };
  }
};
