import { createClient, SupabaseClient, RealtimeChannel } from '@supabase/supabase-js';
import { 
  Soldier, 
  Unit, 
  AttendanceRecord, 
  AuditLog, 
  Notification, 
  SystemSettings, 
  SoldierActionRequest,
  User,
  Survey,
  AttendanceStatusCode
} from '../types';

// Default Supabase project configuration
const env = (import.meta as any).env || {};
const DEFAULT_SUPABASE_URL = env.VITE_SUPABASE_URL || '';
const DEFAULT_SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY || '';

let client: SupabaseClient | null = null;
let realtimeChannel: RealtimeChannel | null = null;
let isConnected = false;
let lastPingTime: number | null = null;
let connectionListeners: Array<(status: 'connected' | 'disconnected' | 'connecting' | 'error', latencyMs?: number) => void> = [];

/**
 * Get or initialize the Supabase client
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (client) return client;

  // Retrieve stored configuration or use environment defaults
  const storedUrl = localStorage.getItem('supabase_project_url') || DEFAULT_SUPABASE_URL;
  const storedKey = localStorage.getItem('supabase_anon_key') || DEFAULT_SUPABASE_ANON_KEY;

  if (storedUrl && storedKey) {
    try {
      client = createClient(storedUrl, storedKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
        realtime: {
          params: {
            eventsPerSecond: 20
          }
        }
      });
      return client;
    } catch (err) {
      console.warn('[Supabase Client] Failed to initialize Supabase client:', err);
      return null;
    }
  }

  return null;
}

/**
 * Re-initialize Supabase client with new credentials
 */
export function configureSupabaseClient(url: string, anonKey: string): SupabaseClient {
  const cleanUrl = url.trim();
  const cleanKey = anonKey.trim();

  localStorage.setItem('supabase_project_url', cleanUrl);
  localStorage.setItem('supabase_anon_key', cleanKey);

  // Close existing realtime channel if open
  if (realtimeChannel) {
    realtimeChannel.unsubscribe();
    realtimeChannel = null;
  }

  client = createClient(cleanUrl, cleanKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    realtime: {
      params: {
        eventsPerSecond: 20
      }
    }
  });

  return client;
}

/**
 * Test real-time connection to Supabase
 */
export async function testSupabaseClientConnection(): Promise<{
  success: boolean;
  message: string;
  latencyMs?: number;
  url?: string;
}> {
  const sb = getSupabaseClient();
  const url = localStorage.getItem('supabase_project_url') || DEFAULT_SUPABASE_URL;

  if (!sb) {
    return {
      success: false,
      message: 'لم يتم ضبط بيانات الربط بـ Supabase (Project URL ومفتاح API).'
    };
  }

  const start = Date.now();
  try {
    const { error } = await sb.from('soldiers').select('id').limit(1);
    const latencyMs = Date.now() - start;

    if (error && error.code !== 'PGRST116') {
      if (error.code === '42P01' || error.message?.includes('does not exist')) {
        isConnected = true;
        notifyConnectionStatus('connected', latencyMs);
        return {
          success: true,
          message: 'تم الاتصال بخادم Supabase بنجاح (الجداول قيد الإنشاء).',
          latencyMs,
          url
        };
      }
      isConnected = false;
      notifyConnectionStatus('error');
      return {
        success: false,
        message: `خطأ من خادم Supabase: ${error.message}`,
        url
      };
    }

    isConnected = true;
    lastPingTime = Date.now();
    notifyConnectionStatus('connected', latencyMs);
    return {
      success: true,
      message: 'تم الاتصال بقاعدة بيانات Supabase بنجاح واستجابة فورية.',
      latencyMs,
      url
    };
  } catch (e: any) {
    isConnected = false;
    notifyConnectionStatus('error');
    return {
      success: false,
      message: `فشل الاتصال: ${e.message || 'خطأ غير معروف'}`,
      url
    };
  }
}

/**
 * Subscribe to connection status changes
 */
export function onConnectionStatusChange(
  listener: (status: 'connected' | 'disconnected' | 'connecting' | 'error', latencyMs?: number) => void
): () => void {
  connectionListeners.push(listener);
  return () => {
    connectionListeners = connectionListeners.filter(l => l !== listener);
  };
}

function notifyConnectionStatus(status: 'connected' | 'disconnected' | 'connecting' | 'error', latencyMs?: number) {
  connectionListeners.forEach(listener => {
    try {
      listener(status, latencyMs);
    } catch {
      // ignore listener error
    }
  });
}

/**
 * Setup Realtime listeners for all system tables
 */
export function setupSupabaseRealtime(handlers: {
  onSoldiersChange?: (payload: any) => void;
  onUnitsChange?: (payload: any) => void;
  onAttendanceChange?: (payload: any) => void;
  onNotificationsChange?: (payload: any) => void;
  onRequestsChange?: (payload: any) => void;
  onUsersChange?: (payload: any) => void;
  onAnyChange?: (table: string, eventType: string, newRecord: any, oldRecord: any) => void;
}): () => void {
  const sb = getSupabaseClient();
  if (!sb) return () => {};

  if (realtimeChannel) {
    realtimeChannel.unsubscribe();
  }

  const channel = sb.channel('military-system-realtime-changes');

  channel
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'soldiers' },
      (payload) => {
        handlers.onSoldiersChange?.(payload);
        handlers.onAnyChange?.('soldiers', payload.eventType, payload.new, payload.old);
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'units' },
      (payload) => {
        handlers.onUnitsChange?.(payload);
        handlers.onAnyChange?.('units', payload.eventType, payload.new, payload.old);
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'attendance' },
      (payload) => {
        handlers.onAttendanceChange?.(payload);
        handlers.onAnyChange?.('attendance', payload.eventType, payload.new, payload.old);
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'notifications' },
      (payload) => {
        handlers.onNotificationsChange?.(payload);
        handlers.onAnyChange?.('notifications', payload.eventType, payload.new, payload.old);
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'soldier_requests' },
      (payload) => {
        handlers.onRequestsChange?.(payload);
        handlers.onAnyChange?.('soldier_requests', payload.eventType, payload.new, payload.old);
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'users' },
      (payload) => {
        handlers.onUsersChange?.(payload);
        handlers.onAnyChange?.('users', payload.eventType, payload.new, payload.old);
      }
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        isConnected = true;
        notifyConnectionStatus('connected');
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
        isConnected = false;
        notifyConnectionStatus('disconnected');
      }
    });

  realtimeChannel = channel;

  return () => {
    channel.unsubscribe();
    if (realtimeChannel === channel) {
      realtimeChannel = null;
    }
  };
}

/**
 * Military Number & Soldier Data Validation & De-duplication
 */
export function validateAndDeduplicateSoldiers(rawSoldiers: any[]): {
  validSoldiers: Soldier[];
  duplicateMilitaryNumbers: string[];
  fixedCount: number;
} {
  const validSoldiers: Soldier[] = [];
  const seenMilNums = new Set<string>();
  const duplicateMilitaryNumbers: string[] = [];
  let fixedCount = 0;

  for (const raw of rawSoldiers) {
    if (!raw) continue;

    const id = String(raw.id || `soldier_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`);
    let milNum = String(raw.militaryNumber || raw.military_number || '').trim();
    const fullName = String(raw.fullName || raw.full_name || raw.name || 'فرد بدون اسم').trim();
    const rank = String(raw.rank || 'جندي').trim();
    const unitId = String(raw.unitId || raw.unit_id || 'default_unit').trim();

    if (!milNum) {
      milNum = id;
      fixedCount++;
    }

    if (seenMilNums.has(milNum)) {
      duplicateMilitaryNumbers.push(milNum);
      milNum = `${milNum}-${Math.floor(1000 + Math.random() * 9000)}`;
      fixedCount++;
    }

    seenMilNums.add(milNum);

    const soldier: Soldier = {
      id,
      militaryNumber: milNum,
      fullName,
      rank,
      unitId,
      isActive: raw.isActive !== undefined ? Boolean(raw.isActive) : (raw.is_active !== undefined ? Boolean(raw.is_active) : true),
      nationalId: raw.nationalId || raw.national_id || '',
      birthDate: raw.birthDate || raw.birth_date || '',
      bloodType: raw.bloodType || raw.blood_type || '',
      phoneNumber: raw.phoneNumber || raw.phone_number || '',
      address: raw.address || '',
      emergencyContact: raw.emergencyContact || raw.emergency_contact || '',
      qualification: raw.qualification || '',
      specialization: raw.specialization || raw.role || '',
      joinDate: raw.joinDate || raw.join_date || '',
      battalion: raw.battalion || '',
      company: raw.company || '',
      platoon: raw.platoon || '',
      militaryStatus: raw.militaryStatus || raw.military_status || 'على رأس العمل',
      medicalHistory: raw.medicalHistory || raw.medical_history || '',
      promotionHistory: typeof raw.promotionHistory === 'string' ? raw.promotionHistory : (raw.promotion_history ? JSON.stringify(raw.promotion_history) : ''),
      assignmentsHistory: typeof raw.assignmentsHistory === 'string' ? raw.assignmentsHistory : (raw.assignments_history ? JSON.stringify(raw.assignments_history) : ''),
      custodiesHistory: typeof raw.custodiesHistory === 'string' ? raw.custodiesHistory : (raw.custodies_history ? JSON.stringify(raw.custodies_history) : ''),
      attachments: typeof raw.attachments === 'string' ? raw.attachments : (raw.attachments ? JSON.stringify(raw.attachments) : ''),
      photoUrl: raw.photoUrl || raw.photo_url || raw.avatar_url || null,
      hasAccount: Boolean(raw.hasAccount || raw.has_account),
      accountUsername: raw.accountUsername || raw.account_username || null,
      accountPassword: raw.accountPassword || raw.account_password || null,
      assignedTasks: raw.assignedTasks || raw.assigned_tasks || null,
      allowProfileEdit: raw.allowProfileEdit !== undefined ? Boolean(raw.allowProfileEdit) : true
    };

    validSoldiers.push(soldier);
  }

  return {
    validSoldiers,
    duplicateMilitaryNumbers,
    fixedCount
  };
}

/**
 * Direct Full Restore from Supabase PostgreSQL Cloud
 */
export async function directRestoreFromSupabase(): Promise<{
  success: boolean;
  message: string;
  data?: {
    units: Unit[];
    soldiers: Soldier[];
    attendance: AttendanceRecord[];
    auditLogs: AuditLog[];
    notifications: Notification[];
    settings?: SystemSettings | null;
    soldierRequests: SoldierActionRequest[];
    users: User[];
  };
  stats?: {
    soldiersCount: number;
    unitsCount: number;
    attendanceCount: number;
    duplicatesDetected: number;
  };
}> {
  const sb = getSupabaseClient();
  if (!sb) {
    throw new Error('بيانات الاتصال بـ Supabase غير مضبوطة. يرجى إدخال الرابط والمفتاح في الإعدادات.');
  }

  try {
    const [
      { data: rawUnits },
      { data: rawSoldiers },
      { data: rawAttendance },
      { data: rawLogs },
      { data: rawNotifs },
      { data: rawReqs },
      { data: rawUsers },
      { data: rawSettings }
    ] = await Promise.all([
      sb.from('units').select('*').limit(5000),
      sb.from('soldiers').select('*').limit(20000),
      sb.from('attendance').select('*').limit(50000),
      sb.from('audit_logs').select('*').order('timestamp', { ascending: false }).limit(2000),
      sb.from('notifications').select('*').limit(1000),
      sb.from('soldier_requests').select('*').limit(2000),
      sb.from('users').select('*').limit(1000),
      sb.from('system_settings').select('*').limit(1)
    ]);

    const { validSoldiers, duplicateMilitaryNumbers } = validateAndDeduplicateSoldiers(rawSoldiers || []);

    const units: Unit[] = (rawUnits || []).map((r: any) => ({
      id: String(r.id),
      name: String(r.name || 'تشكيل بدون اسم'),
      parentId: r.parentId || r.parent_id || null,
      commanderId: r.commanderId || r.commander_id || null,
      commanderName: r.commanderName || r.commander_name || null,
      type: r.type || null,
      location: r.location || null,
      approvedStrength: r.approvedStrength || r.approved_strength || null,
      status: r.status || 'نشط',
      code: r.code || null
    }));

    const attendance: AttendanceRecord[] = (rawAttendance || []).map((r: any) => ({
      id: String(r.id),
      soldierId: String(r.soldierId || r.soldier_id),
      date: String(r.date ? r.date.split('T')[0] : new Date().toISOString().split('T')[0]),
      statusCode: (r.statusCode || r.status_code || r.status || 'ح') as any,
      recordedBy: String(r.recordedBy || r.recorded_by || 'admin'),
      updatedAt: String(r.updatedAt || r.updated_at || new Date().toISOString())
    }));

    const auditLogs: AuditLog[] = (rawLogs || []).map((r: any) => {
      let detailsStr = '';
      if (typeof r.details === 'string') {
        detailsStr = r.details;
      } else if (r.details && typeof r.details === 'object') {
        detailsStr = r.details.details || r.details.message || JSON.stringify(r.details);
      } else if (r.details !== undefined && r.details !== null) {
        detailsStr = String(r.details);
      }
      return {
        id: String(r.id),
        userId: String(r.userId || r.user_id || 'system'),
        userName: String(r.userName || r.user_name || 'مستخدم'),
        userRole: String(r.userRole || r.user_role || 'admin'),
        actionType: (r.actionType || r.action_type || 'تعديل') as any,
        tableName: String(r.tableName || r.table_name || 'سجل'),
        details: detailsStr,
        timestamp: String(r.timestamp || r.created_at || new Date().toISOString())
      };
    });

    const notifications: Notification[] = (rawNotifs || []).map((r: any) => ({
      id: String(r.id),
      title: String(r.title || 'إشعار'),
      message: String(r.message || ''),
      isRead: Boolean(r.isRead || r.is_read),
      type: (r.type || 'info') as any,
      createdAt: String(r.createdAt || r.created_at || new Date().toISOString())
    }));

    const soldierRequests: SoldierActionRequest[] = (rawReqs || []).map((r: any) => ({
      id: String(r.id),
      surveyId: r.surveyId || r.survey_id || null,
      soldierId: String(r.soldierId || r.soldier_id),
      soldierName: String(r.soldierName || r.soldier_name || ''),
      soldierRank: r.soldierRank || r.soldier_rank || '',
      militaryNumber: r.militaryNumber || r.military_number || '',
      unitId: r.unitId || r.unit_id || '',
      requestType: (r.requestType || r.request_type || 'general') as any,
      title: String(r.title || 'طلب فردي'),
      description: String(r.description || ''),
      proposedData: r.proposedData || r.proposed_data || {},
      attachments: r.attachments || null,
      status: (r.status || 'new') as any,
      rejectionReason: r.rejectionReason || r.rejection_reason || null,
      reviewNotes: r.reviewNotes || r.review_notes || null,
      submittedAt: String(r.submittedAt || r.submitted_at || r.created_at || new Date().toISOString()),
      reviewedAt: r.reviewedAt || r.reviewed_at || undefined,
      reviewedBy: r.reviewedBy || r.reviewed_by || undefined
    }));

    const users: User[] = (rawUsers || []).map((r: any) => ({
      id: String(r.id),
      uid: r.uid || r.id,
      name: String(r.name || r.full_name || 'مستخدم'),
      email: String(r.email || ''),
      username: r.username || null,
      role: (r.role || 'data_writer') as any,
      unitId: r.unitId || r.unit_id || null,
      soldierId: r.soldierId || r.soldier_id || null,
      canManageSettings: Boolean(r.canManageSettings || r.can_manage_settings),
      canManageReadinessSettings: Boolean(r.canManageReadinessSettings || r.can_manage_readiness_settings)
    }));

    let settings: SystemSettings | null = null;
    if (rawSettings && rawSettings.length > 0) {
      const s = rawSettings[0];
      settings = {
        warningThreshold: Number(s.warningThreshold || s.warning_threshold) || 70,
        dailyReminderEnabled: s.dailyReminderEnabled !== undefined ? Boolean(s.dailyReminderEnabled) : (s.daily_reminder_enabled !== undefined ? Boolean(s.daily_reminder_enabled) : true),
        dailyReminderTime: s.dailyReminderTime || s.daily_reminder_time || '08:30',
        autoBackupEnabled: s.autoBackupEnabled !== undefined ? Boolean(s.autoBackupEnabled) : (s.auto_backup_enabled !== undefined ? Boolean(s.auto_backup_enabled) : true),
        hijriSupport: s.hijriSupport !== undefined ? Boolean(s.hijriSupport) : (s.hijri_support !== undefined ? Boolean(s.hijri_support) : true),
        highContrastMode: Boolean(s.highContrastMode || s.high_contrast_mode),
        printSettings: s.printSettings || s.print_settings || undefined
      };
    }

    return {
      success: true,
      message: `تم جلب البيانات بنجاح من Supabase (${validSoldiers.length} فرد، ${units.length} تشكيل).`,
      data: {
        units,
        soldiers: validSoldiers,
        attendance,
        auditLogs,
        notifications,
        settings,
        soldierRequests,
        users
      },
      stats: {
        soldiersCount: validSoldiers.length,
        unitsCount: units.length,
        attendanceCount: attendance.length,
        duplicatesDetected: duplicateMilitaryNumbers.length
      }
    };
  } catch (error: any) {
    console.error('Direct restore from Supabase error:', error);
    throw error;
  }
}

// ----------------------------------------------------
// DIRECT SUPABASE CLIENT API SERVICES
// ----------------------------------------------------

export const supabaseSoldiers = {
  async getAll(): Promise<Soldier[]> {
    const sb = getSupabaseClient();
    if (!sb) return [];
    const { data, error } = await sb.from('soldiers').select('*').limit(20000);
    if (error) {
      console.warn('supabaseSoldiers.getAll error:', error.message);
      return [];
    }
    const { validSoldiers } = validateAndDeduplicateSoldiers(data || []);
    return validSoldiers;
  },

  async create(soldier: Partial<Soldier>): Promise<Soldier> {
    const sb = getSupabaseClient();
    const id = soldier.id || `soldier_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const row = {
      id,
      military_number: soldier.militaryNumber || id,
      full_name: soldier.fullName || 'فرد جديد',
      rank: soldier.rank || 'جندي',
      unit_id: soldier.unitId || 'default',
      is_active: soldier.isActive !== undefined ? soldier.isActive : true,
      national_id: soldier.nationalId || null,
      birth_date: soldier.birthDate || null,
      blood_type: soldier.bloodType || null,
      phone_number: soldier.phoneNumber || null,
      address: soldier.address || null,
      emergency_contact: soldier.emergencyContact || null,
      qualification: soldier.qualification || null,
      specialization: soldier.specialization || null,
      join_date: soldier.joinDate || null,
      battalion: soldier.battalion || null,
      company: soldier.company || null,
      platoon: soldier.platoon || null,
      military_status: soldier.militaryStatus || 'على رأس العمل',
      medical_history: soldier.medicalHistory || null,
      promotion_history: typeof soldier.promotionHistory === 'string' ? soldier.promotionHistory : (soldier.promotionHistory ? JSON.stringify(soldier.promotionHistory) : null),
      assignments_history: typeof soldier.assignmentsHistory === 'string' ? soldier.assignmentsHistory : (soldier.assignmentsHistory ? JSON.stringify(soldier.assignmentsHistory) : null),
      custodies_history: typeof soldier.custodiesHistory === 'string' ? soldier.custodiesHistory : (soldier.custodiesHistory ? JSON.stringify(soldier.custodiesHistory) : null),
      attachments: typeof soldier.attachments === 'string' ? soldier.attachments : (soldier.attachments ? JSON.stringify(soldier.attachments) : null),
      photo_url: soldier.photoUrl || null,
      has_account: soldier.hasAccount || false,
      account_username: soldier.accountUsername || null,
      account_password: soldier.accountPassword || null,
      assigned_tasks: soldier.assignedTasks || null,
      allow_profile_edit: soldier.allowProfileEdit !== undefined ? soldier.allowProfileEdit : true
    };

    if (sb) {
      const { error } = await sb.from('soldiers').upsert(row);
      if (error) console.warn('Supabase create soldier warning:', error.message);
    }

    return { ...soldier, id } as Soldier;
  },

  async update(id: string, soldier: Partial<Soldier>): Promise<Soldier> {
    const sb = getSupabaseClient();
    const row: any = {};
    if (soldier.militaryNumber !== undefined) row.military_number = soldier.militaryNumber;
    if (soldier.fullName !== undefined) row.full_name = soldier.fullName;
    if (soldier.rank !== undefined) row.rank = soldier.rank;
    if (soldier.unitId !== undefined) row.unit_id = soldier.unitId;
    if (soldier.isActive !== undefined) row.is_active = soldier.isActive;
    if (soldier.nationalId !== undefined) row.national_id = soldier.nationalId;
    if (soldier.birthDate !== undefined) row.birth_date = soldier.birthDate;
    if (soldier.bloodType !== undefined) row.blood_type = soldier.bloodType;
    if (soldier.phoneNumber !== undefined) row.phone_number = soldier.phoneNumber;
    if (soldier.address !== undefined) row.address = soldier.address;
    if (soldier.emergencyContact !== undefined) row.emergency_contact = soldier.emergencyContact;
    if (soldier.qualification !== undefined) row.qualification = soldier.qualification;
    if (soldier.specialization !== undefined) row.specialization = soldier.specialization;
    if (soldier.joinDate !== undefined) row.join_date = soldier.joinDate;
    if (soldier.battalion !== undefined) row.battalion = soldier.battalion;
    if (soldier.company !== undefined) row.company = soldier.company;
    if (soldier.platoon !== undefined) row.platoon = soldier.platoon;
    if (soldier.militaryStatus !== undefined) row.military_status = soldier.militaryStatus;
    if (soldier.medicalHistory !== undefined) row.medical_history = soldier.medicalHistory;
    if (soldier.promotionHistory !== undefined) row.promotion_history = typeof soldier.promotionHistory === 'string' ? soldier.promotionHistory : JSON.stringify(soldier.promotionHistory);
    if (soldier.assignmentsHistory !== undefined) row.assignments_history = typeof soldier.assignmentsHistory === 'string' ? soldier.assignmentsHistory : JSON.stringify(soldier.assignmentsHistory);
    if (soldier.custodiesHistory !== undefined) row.custodies_history = typeof soldier.custodiesHistory === 'string' ? soldier.custodiesHistory : JSON.stringify(soldier.custodiesHistory);
    if (soldier.attachments !== undefined) row.attachments = typeof soldier.attachments === 'string' ? soldier.attachments : JSON.stringify(soldier.attachments);
    if (soldier.photoUrl !== undefined) row.photo_url = soldier.photoUrl;
    if (soldier.hasAccount !== undefined) row.has_account = soldier.hasAccount;
    if (soldier.accountUsername !== undefined) row.account_username = soldier.accountUsername;
    if (soldier.accountPassword !== undefined) row.account_password = soldier.accountPassword;
    if (soldier.assignedTasks !== undefined) row.assigned_tasks = soldier.assignedTasks;
    if (soldier.allowProfileEdit !== undefined) row.allow_profile_edit = soldier.allowProfileEdit;

    if (sb) {
      const { error } = await sb.from('soldiers').update(row).eq('id', id);
      if (error) console.warn('Supabase update soldier warning:', error.message);
    }

    return { ...soldier, id } as Soldier;
  },

  async delete(id: string): Promise<{ success: boolean }> {
    const sb = getSupabaseClient();
    if (sb) {
      const { error } = await sb.from('soldiers').delete().eq('id', id);
      if (error) console.warn('Supabase delete soldier warning:', error.message);
    }
    return { success: true };
  }
};

export const supabaseUnits = {
  async getAll(): Promise<Unit[]> {
    const sb = getSupabaseClient();
    if (!sb) return [];
    const { data, error } = await sb.from('units').select('*').limit(5000);
    if (error) return [];
    return (data || []).map((r: any) => ({
      id: String(r.id),
      name: String(r.name || ''),
      parentId: r.parentId || r.parent_id || null,
      commanderId: r.commanderId || r.commander_id || null,
      commanderName: r.commanderName || r.commander_name || null,
      type: r.type || null,
      location: r.location || null,
      approvedStrength: r.approvedStrength || r.approved_strength || null,
      status: r.status || 'نشط',
      code: r.code || null
    }));
  },

  async create(unit: Partial<Unit>): Promise<Unit> {
    const sb = getSupabaseClient();
    const id = unit.id || `unit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const row = {
      id,
      name: unit.name || 'تشكيل جديد',
      parent_id: unit.parentId || null,
      commander_id: unit.commanderId || null,
      commander_name: unit.commanderName || null,
      type: unit.type || null,
      location: unit.location || null,
      approved_strength: unit.approvedStrength || null,
      status: unit.status || 'نشط',
      code: unit.code || null
    };

    if (sb) {
      await sb.from('units').upsert(row);
    }

    return { ...unit, id } as Unit;
  },

  async update(id: string, unit: Partial<Unit>): Promise<Unit> {
    const sb = getSupabaseClient();
    const row: any = {};
    if (unit.name !== undefined) row.name = unit.name;
    if (unit.parentId !== undefined) row.parent_id = unit.parentId;
    if (unit.commanderId !== undefined) row.commander_id = unit.commanderId;
    if (unit.commanderName !== undefined) row.commander_name = unit.commanderName;
    if (unit.type !== undefined) row.type = unit.type;
    if (unit.location !== undefined) row.location = unit.location;
    if (unit.approvedStrength !== undefined) row.approved_strength = unit.approvedStrength;
    if (unit.status !== undefined) row.status = unit.status;
    if (unit.code !== undefined) row.code = unit.code;

    if (sb) {
      await sb.from('units').update(row).eq('id', id);
    }

    return { ...unit, id } as Unit;
  },

  async delete(id: string): Promise<{ success: boolean }> {
    const sb = getSupabaseClient();
    if (sb) {
      await sb.from('units').delete().eq('id', id);
    }
    return { success: true };
  }
};

export const supabaseAttendance = {
  async getAll(): Promise<AttendanceRecord[]> {
    const sb = getSupabaseClient();
    if (!sb) return [];
    const { data, error } = await sb.from('attendance').select('*').limit(50000);
    if (error) return [];
    return (data || []).map((r: any) => ({
      id: String(r.id),
      soldierId: String(r.soldierId || r.soldier_id),
      date: String(r.date ? r.date.split('T')[0] : new Date().toISOString().split('T')[0]),
      statusCode: (r.statusCode || r.status_code || 'ح') as AttendanceStatusCode,
      recordedBy: String(r.recordedBy || r.recorded_by || 'admin'),
      updatedAt: String(r.updatedAt || r.updated_at || new Date().toISOString())
    }));
  },

  async saveRecord(soldierId: string, date: string, statusCode: AttendanceStatusCode, recordedBy = 'admin'): Promise<AttendanceRecord> {
    const sb = getSupabaseClient();
    const cleanDate = date.split('T')[0];
    const id = `att_${soldierId}_${cleanDate}`;
    const updatedAt = new Date().toISOString();

    const record: AttendanceRecord = {
      id,
      soldierId,
      date: cleanDate,
      statusCode,
      recordedBy,
      updatedAt
    };

    if (sb) {
      await sb.from('attendance').upsert({
        id,
        soldier_id: soldierId,
        date: cleanDate,
        status_code: statusCode,
        recorded_by: recordedBy,
        updated_at: updatedAt
      });
    }

    return record;
  },

  async bulkSave(records: { soldierId: string; date: string; statusCode: AttendanceStatusCode; id?: string; recordedBy?: string }[]) {
    const sb = getSupabaseClient();
    if (!records || records.length === 0) return { success: true, count: 0 };

    const rows = records.map(r => {
      const cleanDate = (r.date || new Date().toISOString()).split('T')[0];
      return {
        id: r.id || `att_${r.soldierId}_${cleanDate}`,
        soldier_id: r.soldierId,
        date: cleanDate,
        status_code: r.statusCode,
        recorded_by: r.recordedBy || 'admin',
        updated_at: new Date().toISOString()
      };
    });

    if (sb) {
      // Chunk upserts in batches of 500
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500);
        await sb.from('attendance').upsert(chunk);
      }
    }

    return { success: true, count: records.length };
  }
};

export const supabaseNotifications = {
  async getAll(): Promise<Notification[]> {
    const sb = getSupabaseClient();
    if (!sb) return [];
    const { data, error } = await sb.from('notifications').select('*').limit(1000);
    if (error) return [];
    return (data || []).map((r: any) => ({
      id: String(r.id),
      title: String(r.title || ''),
      message: String(r.message || ''),
      isRead: Boolean(r.isRead || r.is_read),
      type: (r.type || 'info') as any,
      createdAt: String(r.createdAt || r.created_at || new Date().toISOString())
    }));
  },

  async create(notif: Partial<Notification>): Promise<Notification> {
    const sb = getSupabaseClient();
    const id = notif.id || `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const fullNotif: Notification = {
      id,
      title: notif.title || 'إشعار',
      message: notif.message || '',
      isRead: notif.isRead || false,
      type: notif.type || 'info',
      createdAt: notif.createdAt || new Date().toISOString()
    };

    if (sb) {
      await sb.from('notifications').upsert({
        id: fullNotif.id,
        title: fullNotif.title,
        message: fullNotif.message,
        is_read: fullNotif.isRead,
        type: fullNotif.type,
        created_at: fullNotif.createdAt
      });
    }

    return fullNotif;
  },

  async markAsRead(id: string): Promise<{ success: boolean }> {
    const sb = getSupabaseClient();
    if (sb) {
      await sb.from('notifications').update({ is_read: true }).eq('id', id);
    }
    return { success: true };
  },

  async markAllAsRead(): Promise<{ success: boolean }> {
    const sb = getSupabaseClient();
    if (sb) {
      await sb.from('notifications').update({ is_read: true }).eq('is_read', false);
    }
    return { success: true };
  }
};

export const supabaseAuditLogs = {
  async getAll(): Promise<AuditLog[]> {
    const sb = getSupabaseClient();
    if (!sb) return [];
    const { data, error } = await sb.from('audit_logs').select('*').order('timestamp', { ascending: false }).limit(2000);
    if (error) return [];
    return (data || []).map((r: any) => ({
      id: String(r.id),
      userId: String(r.userId || r.user_id || 'system'),
      userName: String(r.userName || r.user_name || 'مستخدم'),
      userRole: String(r.userRole || r.user_role || 'admin'),
      actionType: (r.actionType || r.action_type || 'تعديل') as any,
      tableName: String(r.tableName || r.table_name || 'سجل'),
      details: typeof r.details === 'object' ? JSON.stringify(r.details) : String(r.details || ''),
      timestamp: String(r.timestamp || r.created_at || new Date().toISOString())
    }));
  },

  async create(log: Partial<AuditLog>): Promise<AuditLog> {
    const sb = getSupabaseClient();
    const id = log.id || `log_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const fullLog: AuditLog = {
      id,
      userId: log.userId || 'admin',
      userName: log.userName || 'مستخدم',
      userRole: log.userRole || 'admin',
      actionType: log.actionType || 'تعديل',
      tableName: log.tableName || 'سجل',
      details: log.details || '',
      timestamp: log.timestamp || new Date().toISOString()
    };

    if (sb) {
      await sb.from('audit_logs').upsert({
        id: fullLog.id,
        user_id: fullLog.userId,
        user_name: fullLog.userName,
        user_role: fullLog.userRole,
        action_type: fullLog.actionType,
        table_name: fullLog.tableName,
        details: fullLog.details,
        timestamp: fullLog.timestamp
      });
    }

    return fullLog;
  },

  async clear(): Promise<{ success: boolean }> {
    const sb = getSupabaseClient();
    if (sb) {
      await sb.from('audit_logs').delete().neq('id', 'placeholder_keep_none');
    }
    return { success: true };
  }
};

export const supabaseSoldierRequests = {
  async getAll(): Promise<SoldierActionRequest[]> {
    const sb = getSupabaseClient();
    if (!sb) return [];
    const { data, error } = await sb.from('soldier_requests').select('*').limit(2000);
    if (error) return [];
    return (data || []).map((r: any) => ({
      id: String(r.id),
      surveyId: r.surveyId || r.survey_id || null,
      soldierId: String(r.soldierId || r.soldier_id),
      soldierName: String(r.soldierName || r.soldier_name || ''),
      soldierRank: r.soldierRank || r.soldier_rank || '',
      militaryNumber: r.militaryNumber || r.military_number || '',
      unitId: r.unitId || r.unit_id || '',
      requestType: (r.requestType || r.request_type || 'general') as any,
      title: String(r.title || 'طلب فردي'),
      description: String(r.description || ''),
      proposedData: r.proposedData || r.proposed_data || {},
      attachments: r.attachments || null,
      status: (r.status || 'new') as any,
      rejectionReason: r.rejectionReason || r.rejection_reason || null,
      reviewNotes: r.reviewNotes || r.review_notes || null,
      submittedAt: String(r.submittedAt || r.submitted_at || r.created_at || new Date().toISOString()),
      reviewedAt: r.reviewedAt || r.reviewed_at || undefined,
      reviewedBy: r.reviewedBy || r.reviewed_by || undefined
    }));
  },

  async create(req: Partial<SoldierActionRequest>): Promise<SoldierActionRequest> {
    const sb = getSupabaseClient();
    const id = req.id || `req_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const fullReq: SoldierActionRequest = {
      id,
      soldierId: req.soldierId || '',
      soldierName: req.soldierName || '',
      soldierRank: req.soldierRank || '',
      militaryNumber: req.militaryNumber || '',
      unitId: req.unitId || '',
      requestType: req.requestType || 'general',
      title: req.title || 'طلب فردي',
      description: req.description || '',
      proposedData: req.proposedData || {},
      attachments: req.attachments || null,
      status: req.status || 'new',
      submittedAt: req.submittedAt || new Date().toISOString()
    };

    if (sb) {
      await sb.from('soldier_requests').upsert({
        id: fullReq.id,
        survey_id: req.surveyId || null,
        soldier_id: fullReq.soldierId,
        soldier_name: fullReq.soldierName,
        soldier_rank: fullReq.soldierRank,
        military_number: fullReq.militaryNumber,
        unit_id: fullReq.unitId,
        request_type: fullReq.requestType,
        title: fullReq.title,
        description: fullReq.description,
        proposed_data: fullReq.proposedData,
        attachments: fullReq.attachments,
        status: fullReq.status,
        submitted_at: fullReq.submittedAt
      });
    }

    return fullReq;
  },

  async update(id: string, req: Partial<SoldierActionRequest>): Promise<SoldierActionRequest> {
    const sb = getSupabaseClient();
    const row: any = {};
    if (req.status !== undefined) row.status = req.status;
    if (req.rejectionReason !== undefined) row.rejection_reason = req.rejectionReason;
    if (req.reviewNotes !== undefined) row.review_notes = req.reviewNotes;
    if (req.reviewedAt !== undefined) row.reviewed_at = req.reviewedAt;
    if (req.reviewedBy !== undefined) row.reviewed_by = req.reviewedBy;
    if (req.proposedData !== undefined) row.proposed_data = req.proposedData;

    if (sb) {
      await sb.from('soldier_requests').update(row).eq('id', id);
    }

    return { ...req, id } as SoldierActionRequest;
  },

  async delete(id: string): Promise<{ success: boolean }> {
    const sb = getSupabaseClient();
    if (sb) {
      await sb.from('soldier_requests').delete().eq('id', id);
    }
    return { success: true };
  }
};

export const supabaseUsers = {
  async getAll(): Promise<User[]> {
    const sb = getSupabaseClient();
    if (!sb) return [];
    const { data, error } = await sb.from('users').select('*').limit(1000);
    if (error) return [];
    return (data || []).map((r: any) => ({
      id: String(r.id),
      uid: r.uid || r.id,
      name: String(r.name || r.full_name || 'مستخدم'),
      email: String(r.email || ''),
      username: r.username || null,
      role: (r.role || 'data_writer') as any,
      unitId: r.unitId || r.unit_id || null,
      soldierId: r.soldierId || r.soldier_id || null,
      canManageSettings: Boolean(r.canManageSettings || r.can_manage_settings),
      canManageReadinessSettings: Boolean(r.canManageReadinessSettings || r.can_manage_readiness_settings)
    }));
  },

  async create(user: Partial<User>): Promise<User> {
    const sb = getSupabaseClient();
    const id = user.id || `user_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const fullUser: User = {
      id,
      uid: user.uid || id,
      name: user.name || 'مستخدم جديد',
      email: user.email || `${id}@military.local`,
      username: user.username || null,
      password: user.password || null,
      role: user.role || 'data_writer',
      unitId: user.unitId || null,
      soldierId: user.soldierId || null,
      canManageSettings: user.canManageSettings || false,
      canManageReadinessSettings: user.canManageReadinessSettings || false
    };

    if (sb) {
      await sb.from('users').upsert({
        id: fullUser.id,
        uid: fullUser.uid,
        name: fullUser.name,
        email: fullUser.email,
        username: fullUser.username,
        password: fullUser.password,
        role: fullUser.role,
        unit_id: fullUser.unitId,
        soldier_id: fullUser.soldierId,
        can_manage_settings: fullUser.canManageSettings,
        can_manage_readiness_settings: fullUser.canManageReadinessSettings
      });
    }

    return fullUser;
  },

  async update(id: string, user: Partial<User>): Promise<User> {
    const sb = getSupabaseClient();
    const row: any = {};
    if (user.name !== undefined) row.name = user.name;
    if (user.email !== undefined) row.email = user.email;
    if (user.username !== undefined) row.username = user.username;
    if (user.password !== undefined) row.password = user.password;
    if (user.role !== undefined) row.role = user.role;
    if (user.unitId !== undefined) row.unit_id = user.unitId;
    if (user.soldierId !== undefined) row.soldier_id = user.soldierId;
    if (user.canManageSettings !== undefined) row.can_manage_settings = user.canManageSettings;
    if (user.canManageReadinessSettings !== undefined) row.can_manage_readiness_settings = user.canManageReadinessSettings;

    if (sb) {
      await sb.from('users').update(row).eq('id', id);
    }

    return { ...user, id } as User;
  },

  async delete(id: string): Promise<{ success: boolean }> {
    const sb = getSupabaseClient();
    if (sb) {
      await sb.from('users').delete().eq('id', id);
    }
    return { success: true };
  }
};

export const supabaseSettings = {
  async get(): Promise<SystemSettings | null> {
    const sb = getSupabaseClient();
    if (!sb) return null;
    const { data } = await sb.from('system_settings').select('*').limit(1);
    if (!data || data.length === 0) return null;
    const s = data[0];
    return {
      warningThreshold: Number(s.warningThreshold || s.warning_threshold) || 70,
      dailyReminderEnabled: s.dailyReminderEnabled !== undefined ? Boolean(s.dailyReminderEnabled) : (s.daily_reminder_enabled !== undefined ? Boolean(s.daily_reminder_enabled) : true),
      dailyReminderTime: s.dailyReminderTime || s.daily_reminder_time || '08:30',
      autoBackupEnabled: s.autoBackupEnabled !== undefined ? Boolean(s.autoBackupEnabled) : (s.auto_backup_enabled !== undefined ? Boolean(s.auto_backup_enabled) : true),
      hijriSupport: s.hijriSupport !== undefined ? Boolean(s.hijriSupport) : (s.hijri_support !== undefined ? Boolean(s.hijri_support) : true),
      highContrastMode: Boolean(s.highContrastMode || s.high_contrast_mode),
      printSettings: s.printSettings || s.print_settings || undefined
    };
  },

  async update(settings: Partial<SystemSettings>): Promise<SystemSettings> {
    const sb = getSupabaseClient();
    const row = {
      id: 1,
      warning_threshold: settings.warningThreshold !== undefined ? settings.warningThreshold : 70,
      daily_reminder_enabled: settings.dailyReminderEnabled !== undefined ? settings.dailyReminderEnabled : true,
      daily_reminder_time: settings.dailyReminderTime || '08:30',
      auto_backup_enabled: settings.autoBackupEnabled !== undefined ? settings.autoBackupEnabled : true,
      hijri_support: settings.hijriSupport !== undefined ? settings.hijriSupport : true,
      high_contrast_mode: settings.highContrastMode !== undefined ? settings.highContrastMode : false,
      print_settings: settings.printSettings || null
    };

    if (sb) {
      await sb.from('system_settings').upsert(row);
    }

    return {
      warningThreshold: row.warning_threshold,
      dailyReminderEnabled: row.daily_reminder_enabled,
      dailyReminderTime: row.daily_reminder_time,
      autoBackupEnabled: row.auto_backup_enabled,
      hijriSupport: row.hijri_support,
      highContrastMode: row.high_contrast_mode,
      printSettings: row.print_settings || undefined
    };
  }
};
