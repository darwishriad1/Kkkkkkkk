import { apiClient } from './api';
import { Notification } from '../types';
import { supabaseNotifications } from '../lib/supabase';

export const notificationsService = {
  async createNotification(notification: Partial<Notification>): Promise<Notification> {
    // 1. Direct Save to Supabase
    const saved = await supabaseNotifications.create(notification);

    // 2. Sync via API
    apiClient.post<Notification>('/api/notifications', saved).catch(() => {});

    return saved;
  },

  async markAsRead(id: string): Promise<void> {
    await supabaseNotifications.markAsRead(id);
    apiClient.put<Notification>(`/api/notifications/${id}`, { isRead: true }).catch(() => {});
  },

  async markAllAsRead(): Promise<void> {
    await supabaseNotifications.markAllAsRead();
    apiClient.post('/api/notifications/read-all').catch(() => {});
  }
};
