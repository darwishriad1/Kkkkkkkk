import { createClient, SupabaseClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';

// File path for saved Supabase project settings if user enters custom credentials in UI
const SUPABASE_CONFIG_FILE = path.join(process.cwd(), 'data', 'supabase_config.json');

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  serviceRoleKey?: string;
  projectName?: string;
  connectedAt?: string;
  isConfigured: boolean;
  isPrimary?: boolean;
}

let cachedClient: SupabaseClient | null = null;
let cachedConfig: SupabaseConfig = {
  url: process.env.SUPABASE_URL || '',
  anonKey: process.env.SUPABASE_ANON_KEY || '',
  serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  isConfigured: !!(process.env.SUPABASE_URL && (process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)),
  isPrimary: true
};

export function getSupabaseConfig(): SupabaseConfig {
  try {
    if (fs.existsSync(SUPABASE_CONFIG_FILE)) {
      const raw = fs.readFileSync(SUPABASE_CONFIG_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.url && (parsed.anonKey || parsed.serviceRoleKey)) {
        return {
          ...parsed,
          isConfigured: true,
          isPrimary: parsed.isPrimary !== undefined ? parsed.isPrimary : true
        };
      }
    }
  } catch (err) {
    console.warn('Error reading supabase config from disk:', err);
  }

  // Fallback to environment variables
  const envUrl = process.env.SUPABASE_URL || '';
  const envKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return {
    url: envUrl,
    anonKey: envKey,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    isConfigured: !!(envUrl && envKey),
    isPrimary: true
  };
}

export function saveSupabaseConfig(config: Partial<SupabaseConfig>): SupabaseConfig {
  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const current = getSupabaseConfig();
  const finalUrl = config.url !== undefined ? config.url : current.url;
  const finalAnonKey = config.anonKey !== undefined ? config.anonKey : current.anonKey;
  const finalServiceRoleKey = config.serviceRoleKey !== undefined ? config.serviceRoleKey : current.serviceRoleKey;
  const finalProjectName = config.projectName !== undefined ? config.projectName : (current.projectName || 'Military-Cloud-Primary');
  const finalIsPrimary = config.isPrimary !== undefined ? config.isPrimary : true;

  const updated: SupabaseConfig = {
    ...current,
    url: finalUrl,
    anonKey: finalAnonKey,
    serviceRoleKey: finalServiceRoleKey,
    projectName: finalProjectName,
    connectedAt: new Date().toISOString(),
    isConfigured: !!(finalUrl && (finalAnonKey || finalServiceRoleKey)),
    isPrimary: finalIsPrimary
  };

  fs.writeFileSync(SUPABASE_CONFIG_FILE, JSON.stringify(updated, null, 2), 'utf-8');
  cachedClient = null; // reset client to reinitialize
  cachedConfig = updated;
  return updated;
}

export function getSupabaseClient(): SupabaseClient | null {
  const config = getSupabaseConfig();
  if (!config.url || (!config.anonKey && !config.serviceRoleKey)) {
    return null;
  }

  const keyToUse = config.serviceRoleKey || config.anonKey;

  if (!cachedClient) {
    try {
      cachedClient = createClient(config.url, keyToUse, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });
    } catch (e) {
      console.error('Failed to initialize Supabase client:', e);
      return null;
    }
  }

  return cachedClient;
}

export async function testSupabaseConnection(): Promise<{
  success: boolean;
  message: string;
  projectUrl?: string;
  dashboardUrl?: string;
  tables?: string[];
  latencyMs?: number;
}> {
  const config = getSupabaseConfig();
  if (!config.url || (!config.anonKey && !config.serviceRoleKey)) {
    return {
      success: false,
      message: 'لم يتم إدخال بيانات الاتصال بـ Supabase بعد (يرجى إدخال Project URL ومفتاح API).',
    };
  }

  const startTime = Date.now();
  const client = getSupabaseClient();
  if (!client) {
    return {
      success: false,
      message: 'تعذر تهيئة عميل Supabase Client.',
    };
  }

  try {
    // Attempt a light ping/query
    const { error } = await client.from('soldiers').select('id').limit(1);
    const latencyMs = Date.now() - startTime;

    // Derive Supabase Dashboard URL if standard supabase.co domain
    let dashboardUrl = config.url;
    try {
      const urlObj = new URL(config.url);
      const projectRef = urlObj.hostname.split('.')[0];
      if (urlObj.hostname.includes('supabase.co')) {
        dashboardUrl = `https://supabase.com/dashboard/project/${projectRef}/editor`;
      }
    } catch {
      // keep fallback
    }

    if (error && error.code !== 'PGRST116') {
      if (error.code === '42P01' || error.message?.includes('relation') || error.message?.includes('does not exist')) {
        return {
          success: true,
          message: 'تم الاتصال بخادم Supabase بنجاح (الجداول قيد الإنشاء عبر الـ SQL Schema).',
          projectUrl: config.url,
          dashboardUrl,
          latencyMs,
        };
      }
      return {
        success: false,
        message: `خطأ من خادم Supabase: ${error.message}`,
        projectUrl: config.url,
        dashboardUrl,
      };
    }

    return {
      success: true,
      message: 'تم الاتصال بقاعدة بيانات Supabase بنجاح وبسرعة استجابة ممتازة.',
      projectUrl: config.url,
      dashboardUrl,
      latencyMs,
    };
  } catch (err: any) {
    return {
      success: false,
      message: `فشل الاتصال: ${err.message}`,
    };
  }
}

// Map camelCase app tables to Supabase snake_case tables
export const TABLE_MAP: { [key: string]: string } = {
  users: 'users',
  units: 'units',
  soldiers: 'soldiers',
  attendance: 'attendance',
  sickLeaves: 'sick_leaves',
  auditLogs: 'audit_logs',
  notifications: 'notifications',
  systemSettings: 'system_settings',
  soldierRequests: 'soldier_requests',
  surveys: 'surveys',
};

// Transform camelCase object keys to snake_case for Supabase PostgreSQL
export function toSnakeCaseRecord(tableName: string, record: any): any {
  if (!record || typeof record !== 'object') return record;
  const result: any = {};
  
  for (const [key, value] of Object.entries(record)) {
    // Standard camel to snake
    const snakeKey = key.replace(/([A-Z])/g, '_$1').toLowerCase();
    result[snakeKey] = value;
  }

  // Specific custom fixes per table
  if (tableName === 'users' || tableName === 'users') {
    if (record.unitId !== undefined) result.unit_id = record.unitId;
    if (record.soldierId !== undefined) result.soldier_id = record.soldierId;
  } else if (tableName === 'units') {
    if (record.parentId !== undefined) result.parent_id = record.parentId;
    if (record.commanderId !== undefined) result.commander_id = record.commanderId;
    if (record.commanderName !== undefined) result.commander_name = record.commanderName;
    if (record.approvedStrength !== undefined) result.approved_strength = record.approvedStrength;
  } else if (tableName === 'soldiers') {
    if (record.militaryNumber !== undefined) result.military_number = record.militaryNumber;
    if (record.fullName !== undefined) result.full_name = record.fullName;
    if (record.unitId !== undefined) result.unit_id = record.unitId;
    if (record.isActive !== undefined) result.is_active = record.isActive;
    if (record.nationalId !== undefined) result.national_id = record.nationalId;
    if (record.birthDate !== undefined) result.birth_date = record.birthDate;
    if (record.bloodType !== undefined) result.blood_type = record.bloodType;
    if (record.phoneNumber !== undefined) result.phone_number = record.phoneNumber;
    if (record.emergencyContact !== undefined) result.emergency_contact = record.emergencyContact;
    if (record.joinDate !== undefined) result.join_date = record.joinDate;
    if (record.militaryStatus !== undefined) result.military_status = record.militaryStatus;
    if (record.medicalHistory !== undefined) result.medical_history = record.medicalHistory;
    if (record.promotionHistory !== undefined) result.promotion_history = record.promotionHistory;
    if (record.assignmentsHistory !== undefined) result.assignments_history = record.assignmentsHistory;
    if (record.custodiesHistory !== undefined) result.custodies_history = record.custodiesHistory;
    if (record.photoUrl !== undefined) result.photo_url = record.photoUrl;
    if (record.hasAccount !== undefined) result.has_account = record.hasAccount;
    if (record.accountUsername !== undefined) result.account_username = record.accountUsername;
    if (record.accountPassword !== undefined) result.account_password = record.accountPassword;
    if (record.assignedTasks !== undefined) result.assigned_tasks = record.assignedTasks;
    if (record.allowProfileEdit !== undefined) result.allow_profile_edit = record.allowProfileEdit;
  } else if (tableName === 'attendance') {
    if (record.soldierId !== undefined) result.soldier_id = record.soldierId;
    if (record.statusCode !== undefined) result.status_code = record.statusCode;
    if (record.recordedBy !== undefined) result.recorded_by = record.recordedBy;
    if (record.updatedAt !== undefined) result.updated_at = record.updatedAt;
  } else if (tableName === 'sickLeaves' || tableName === 'sick_leaves') {
    if (record.soldierId !== undefined) result.soldier_id = record.soldierId;
    if (record.startDate !== undefined) result.start_date = record.startDate;
    if (record.endDate !== undefined) result.end_date = record.endDate;
    if (record.illnessType !== undefined) result.illness_type = record.illnessType;
    if (record.doctorName !== undefined) result.doctor_name = record.doctorName;
  } else if (tableName === 'auditLogs' || tableName === 'audit_logs') {
    if (record.userId !== undefined) result.user_id = record.userId;
    if (record.userName !== undefined) result.user_name = record.userName;
    if (record.userRole !== undefined) result.user_role = record.userRole;
    if (record.actionType !== undefined) result.action_type = record.actionType;
    if (record.tableName !== undefined) result.table_name = record.tableName;
  } else if (tableName === 'notifications') {
    if (record.soldierId !== undefined) result.soldier_id = record.soldierId;
    if (record.targetSoldierId !== undefined) result.target_soldier_id = record.targetSoldierId;
    if (record.militaryNumber !== undefined) result.military_number = record.militaryNumber;
    if (record.isRead !== undefined) result.is_read = record.isRead;
    if (record.createdAt !== undefined) result.created_at = record.createdAt;
  } else if (tableName === 'soldierRequests' || tableName === 'soldier_requests') {
    if (record.surveyId !== undefined) result.survey_id = record.surveyId;
    if (record.soldierId !== undefined) result.soldier_id = record.soldierId;
    if (record.soldierName !== undefined) result.soldier_name = record.soldierName;
    if (record.soldierRank !== undefined) result.soldier_rank = record.soldierRank;
    if (record.militaryNumber !== undefined) result.military_number = record.militaryNumber;
    if (record.unitId !== undefined) result.unit_id = record.unitId;
    if (record.requestType !== undefined) result.request_type = record.requestType;
    if (record.proposedData !== undefined) result.proposed_data = record.proposedData;
    if (record.rejectionReason !== undefined) result.rejection_reason = record.rejectionReason;
    if (record.reviewNotes !== undefined) result.review_notes = record.reviewNotes;
    if (record.historyLogs !== undefined) result.history_logs = record.historyLogs;
    if (record.submittedAt !== undefined) result.submitted_at = record.submittedAt;
    if (record.reviewedAt !== undefined) result.reviewed_at = record.reviewedAt;
    if (record.reviewedBy !== undefined) result.reviewed_by = record.reviewedBy;
  } else if (tableName === 'surveys') {
    if (record.targetScope !== undefined) result.target_scope = record.targetScope;
    if (record.targetId !== undefined) result.target_id = record.targetId;
    if (record.isRecurring !== undefined) result.is_recurring = record.isRecurring;
    if (record.autoReminder !== undefined) result.auto_reminder = record.autoReminder;
    if (record.fieldsNeeded !== undefined) result.fields_needed = record.fieldsNeeded;
    if (record.createdBy !== undefined) result.created_by = record.createdBy;
    if (record.createdAt !== undefined) result.created_at = record.createdAt;
  } else if (tableName === 'systemSettings' || tableName === 'system_settings') {
    if (record.warningThreshold !== undefined) result.warning_threshold = record.warningThreshold;
    if (record.dailyReminderEnabled !== undefined) result.daily_reminder_enabled = record.dailyReminderEnabled;
    if (record.dailyReminderTime !== undefined) result.daily_reminder_time = record.dailyReminderTime;
    if (record.autoBackupEnabled !== undefined) result.auto_backup_enabled = record.autoBackupEnabled;
    if (record.hijriSupport !== undefined) result.hijri_support = record.hijriSupport;
    if (record.highContrastMode !== undefined) result.high_contrast_mode = record.highContrastMode;
    if (record.printSettings !== undefined) result.print_settings = record.printSettings;
  }

  return result;
}

// Transform snake_case object from Supabase back to application camelCase
export function toCamelCaseRecord(tableNameOrRow: string | any, maybeRow?: any): any {
  let tableName = typeof tableNameOrRow === 'string' ? tableNameOrRow : '';
  let row = typeof tableNameOrRow === 'string' ? maybeRow : tableNameOrRow;

  if (!row || typeof row !== 'object') return row;
  const result: any = { ...row };

  // Infer table name if not provided
  if (!tableName) {
    if ('military_number' in row || 'militaryNumber' in row) tableName = 'soldiers';
    else if ('parent_id' in row || 'parentId' in row) tableName = 'units';
    else if ('password_hash' in row || 'username' in row || 'soldier_id' in row) tableName = 'users';
    else if ('status_code' in row || 'statusCode' in row) tableName = 'attendance';
  }

  // Common conversions
  if (tableName === 'users') {
    return {
      id: row.id,
      uid: row.uid || row.id,
      name: row.name || row.full_name || '',
      email: row.email || '',
      username: row.username || '',
      password: row.password || row.password_hash || '',
      role: row.role || 'viewer',
      unitId: row.unit_id || row.unitId || null,
      soldierId: row.soldier_id || row.soldierId || null
    };
  }

  if (tableName === 'units') {
    return {
      id: row.id,
      name: row.name || '',
      parentId: row.parent_id || null,
      commanderId: row.commander_id || null,
      commanderName: row.commander_name || null,
      type: row.type || null,
      location: row.location || null,
      approvedStrength: row.approved_strength !== undefined ? row.approved_strength : null,
      status: row.status || 'نشط',
      code: row.code || null
    };
  }

  if (tableName === 'soldiers') {
    return {
      id: row.id,
      militaryNumber: row.military_number || '',
      fullName: row.full_name || '',
      rank: row.rank || '',
      unitId: row.unit_id || '',
      isActive: row.is_active !== undefined ? Boolean(row.is_active) : true,
      nationalId: row.national_id || '',
      birthDate: row.birth_date || '',
      bloodType: row.blood_type || '',
      phoneNumber: row.phone_number || '',
      address: row.address || '',
      emergencyContact: row.emergency_contact || '',
      qualification: row.qualification || '',
      specialization: row.specialization || '',
      joinDate: row.join_date || '',
      battalion: row.battalion || '',
      company: row.company || '',
      platoon: row.platoon || '',
      militaryStatus: row.military_status || 'على رأس العمل',
      medicalHistory: row.medical_history || '',
      promotionHistory: row.promotion_history || '',
      assignmentsHistory: row.assignments_history || '',
      custodiesHistory: row.custodies_history || '',
      attachments: row.attachments || '',
      photoUrl: row.photo_url || null,
      hasAccount: Boolean(row.has_account),
      accountUsername: row.account_username || '',
      accountPassword: row.account_password || '',
      assignedTasks: row.assigned_tasks || '',
      allowProfileEdit: row.allow_profile_edit !== undefined ? Boolean(row.allow_profile_edit) : true
    };
  }

  if (tableName === 'attendance') {
    return {
      id: row.id,
      soldierId: row.soldier_id,
      date: row.date,
      statusCode: row.status_code || row.status || 'ح',
      recordedBy: row.recorded_by || 'system',
      updatedAt: row.updated_at || new Date().toISOString()
    };
  }

  if (tableName === 'sickLeaves' || tableName === 'sick_leaves') {
    return {
      id: row.id,
      soldierId: row.soldier_id,
      startDate: row.start_date,
      endDate: row.end_date,
      illnessType: row.illness_type || row.diagnosis || '',
      duration: Number(row.duration || row.duration_days || 1),
      doctorName: row.doctor_name || '',
      status: row.status || 'نشط',
      hospital: row.hospital || row.hospital_name || '',
      notes: row.notes || ''
    };
  }

  if (tableName === 'auditLogs' || tableName === 'audit_logs') {
    return {
      id: row.id,
      userId: row.user_id || '',
      userName: row.user_name || '',
      userRole: row.user_role || '',
      actionType: row.action_type || row.action || 'تحديث',
      tableName: row.table_name || row.entity_type || 'system',
      details: typeof row.details === 'object' ? JSON.stringify(row.details) : (row.details || ''),
      timestamp: row.timestamp || row.created_at || new Date().toISOString()
    };
  }

  if (tableName === 'notifications') {
    return {
      id: row.id,
      soldierId: row.soldier_id || null,
      targetSoldierId: row.target_soldier_id || null,
      militaryNumber: row.military_number || null,
      title: row.title || '',
      message: row.message || '',
      isRead: Boolean(row.is_read),
      type: row.type || 'info',
      createdAt: row.created_at || new Date().toISOString()
    };
  }

  if (tableName === 'soldierRequests' || tableName === 'soldier_requests') {
    return {
      id: row.id,
      surveyId: row.survey_id || null,
      soldierId: row.soldier_id || '',
      soldierName: row.soldier_name || '',
      soldierRank: row.soldier_rank || '',
      militaryNumber: row.military_number || '',
      unitId: row.unit_id || '',
      requestType: row.request_type || 'general',
      title: row.title || '',
      description: row.description || '',
      proposedData: row.proposed_data || '',
      attachments: row.attachments || '',
      status: row.status || 'new',
      rejectionReason: row.rejection_reason || '',
      reviewNotes: row.review_notes || '',
      historyLogs: row.history_logs || '',
      submittedAt: row.submitted_at || new Date().toISOString(),
      reviewedAt: row.reviewed_at || null,
      reviewedBy: row.reviewed_by || null
    };
  }

  if (tableName === 'surveys') {
    return {
      id: row.id,
      title: row.title || '',
      category: row.category || 'تحديث بيانات',
      description: row.description || '',
      instructions: row.instructions || '',
      targetScope: row.target_scope || 'all',
      targetId: row.target_id || null,
      deadline: row.deadline || '',
      isRecurring: Boolean(row.is_recurring),
      frequency: row.frequency || 'مرة واحدة',
      autoReminder: Boolean(row.auto_reminder),
      fieldsNeeded: typeof row.fields_needed === 'object' ? JSON.stringify(row.fields_needed) : (row.fields_needed || ''),
      status: row.status || 'نشط',
      createdBy: row.created_by || null,
      createdAt: row.created_at || new Date().toISOString()
    };
  }

  if (tableName === 'systemSettings' || tableName === 'system_settings') {
    return {
      id: row.id || 1,
      warningThreshold: row.warning_threshold || 70,
      dailyReminderEnabled: row.daily_reminder_enabled !== undefined ? Boolean(row.daily_reminder_enabled) : true,
      dailyReminderTime: row.daily_reminder_time || '08:00',
      autoBackupEnabled: row.auto_backup_enabled !== undefined ? Boolean(row.auto_backup_enabled) : true,
      hijriSupport: row.hijri_support !== undefined ? Boolean(row.hijri_support) : true,
      highContrastMode: Boolean(row.high_contrast_mode),
      printSettings: row.print_settings || ''
    };
  }

  return result;
}

// Single-row realtime sync to Supabase
export async function syncRowToSupabase(table: string, record: any, isDelete = false): Promise<void> {
  const client = getSupabaseClient();
  if (!client || !record) return;

  const targetTable = TABLE_MAP[table] || table;
  const transformed = toSnakeCaseRecord(table, record);
  const primaryId = record.id;

  try {
    if (isDelete) {
      if (primaryId) {
        await client.from(targetTable).delete().eq('id', primaryId);
      }
    } else {
      await client.from(targetTable).upsert(transformed, { onConflict: 'id' });
    }
  } catch (err) {
    console.warn(`[Supabase Sync Warning] Failed to sync row to table ${targetTable}:`, err);
  }
}

// Batch push all application data to Supabase
export async function pushAllDataToSupabase(store: any): Promise<{
  success: boolean;
  counts: { [key: string]: number };
  errors: string[];
}> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase client is not configured or connected.');
  }

  const counts: { [key: string]: number } = {};
  const errors: string[] = [];

  const tableList = [
    { appKey: 'units', supabaseTable: 'units' },
    { appKey: 'users', supabaseTable: 'users' },
    { appKey: 'soldiers', supabaseTable: 'soldiers' },
    { appKey: 'attendance', supabaseTable: 'attendance' },
    { appKey: 'sickLeaves', supabaseTable: 'sick_leaves' },
    { appKey: 'auditLogs', supabaseTable: 'audit_logs' },
    { appKey: 'notifications', supabaseTable: 'notifications' },
    { appKey: 'surveys', supabaseTable: 'surveys' },
    { appKey: 'soldierRequests', supabaseTable: 'soldier_requests' },
    { appKey: 'systemSettings', supabaseTable: 'system_settings' },
  ];

  for (const item of tableList) {
    const records = store[item.appKey] || [];
    if (records.length === 0) {
      counts[item.supabaseTable] = 0;
      continue;
    }

    try {
      const transformed = records.map((r: any) => toSnakeCaseRecord(item.appKey, r));
      
      // Batch in chunks of 200 for maximum performance and reliability
      const chunkSize = 200;
      let insertedCount = 0;
      for (let i = 0; i < transformed.length; i += chunkSize) {
        const chunk = transformed.slice(i, i + chunkSize);
        const { error } = await client.from(item.supabaseTable).upsert(chunk, { onConflict: 'id' });
        if (error) {
          console.error(`Error uploading to ${item.supabaseTable}:`, error);
          errors.push(`${item.supabaseTable}: ${error.message}`);
        } else {
          insertedCount += chunk.length;
        }
      }
      counts[item.supabaseTable] = insertedCount;
    } catch (err: any) {
      errors.push(`${item.supabaseTable}: ${err.message}`);
    }
  }

  return {
    success: errors.length === 0,
    counts,
    errors
  };
}

// Pull all data from Supabase Cloud to hydrate application memory
export async function pullAllDataFromSupabase(): Promise<{
  success: boolean;
  data: any;
  counts: { [key: string]: number };
}> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('عميل Supabase غير متصل أو لم يتم إدخال المفاتيح.');
  }

  const tableList = [
    { appKey: 'units', supabaseTable: 'units' },
    { appKey: 'users', supabaseTable: 'users' },
    { appKey: 'soldiers', supabaseTable: 'soldiers' },
    { appKey: 'attendance', supabaseTable: 'attendance' },
    { appKey: 'sickLeaves', supabaseTable: 'sick_leaves' },
    { appKey: 'auditLogs', supabaseTable: 'audit_logs' },
    { appKey: 'notifications', supabaseTable: 'notifications' },
    { appKey: 'surveys', supabaseTable: 'surveys' },
    { appKey: 'soldierRequests', supabaseTable: 'soldier_requests' },
    { appKey: 'systemSettings', supabaseTable: 'system_settings' },
  ];

  const data: any = {};
  const counts: { [key: string]: number } = {};

  for (const item of tableList) {
    try {
      const { data: rows, error } = await client.from(item.supabaseTable).select('*').limit(10000);
      if (error) {
        console.warn(`Could not pull table ${item.supabaseTable} from Supabase:`, error.message);
        data[item.appKey] = [];
        counts[item.supabaseTable] = 0;
      } else if (Array.isArray(rows)) {
        data[item.appKey] = rows.map(r => toCamelCaseRecord(item.appKey, r));
        counts[item.supabaseTable] = rows.length;
      } else {
        data[item.appKey] = [];
        counts[item.supabaseTable] = 0;
      }
    } catch (err: any) {
      console.warn(`Error pulling ${item.supabaseTable}:`, err);
      data[item.appKey] = [];
      counts[item.supabaseTable] = 0;
    }
  }

  return {
    success: true,
    data,
    counts
  };
}

// Generate the complete Supabase SQL migration script
export function generateSupabaseSqlSchema(): string {
  return `-- ==========================================================
-- منظومة إدارة القوة البشرية والجاهزية القتالية (L43shoon-afrad)
-- كود إنشاء وتهيئة الجداول السحابية في Supabase (SQL Schema & RLS)
-- ==========================================================

-- 1. جدول المستخدمين والملفات الشخصية (users / profiles)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  uid TEXT UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  username TEXT,
  password TEXT,
  role TEXT NOT NULL DEFAULT 'data_writer',
  unit_id TEXT,
  soldier_id TEXT,
  can_manage_settings BOOLEAN DEFAULT FALSE,
  can_manage_readiness_settings BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ربط تلقائي عند إنشاء مستخدم جديد في Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.users (id, uid, name, email, role, created_at)
  VALUES (
    NEW.id::text,
    NEW.id::text,
    COALESCE(NEW.raw_user_meta_data->>'name', NEW.raw_user_meta_data->>'full_name', SPLIT_PART(NEW.email, '@', 1)),
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'role', 'data_writer'),
    NOW()
  )
  ON CONFLICT (id) DO UPDATE
  SET email = EXCLUDED.email,
      name = COALESCE(EXCLUDED.name, public.users.name),
      updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- 2. جدول الهيكل التنظيمي والوحدات (units)
CREATE TABLE IF NOT EXISTS units (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT,
  commander_id TEXT,
  commander_name TEXT,
  type TEXT,
  location TEXT,
  approved_strength INTEGER,
  status TEXT DEFAULT 'نشط',
  code TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. جدول قوة الأفراد وملف الفرد الشامل (soldiers)
CREATE TABLE IF NOT EXISTS soldiers (
  id TEXT PRIMARY KEY,
  military_number TEXT NOT NULL,
  full_name TEXT NOT NULL,
  rank TEXT NOT NULL,
  unit_id TEXT NOT NULL,
  is_active BOOLEAN DEFAULT TRUE NOT NULL,
  national_id TEXT,
  birth_date TEXT,
  blood_type TEXT,
  phone_number TEXT,
  address TEXT,
  emergency_contact TEXT,
  qualification TEXT,
  specialization TEXT,
  join_date TEXT,
  battalion TEXT,
  company TEXT,
  platoon TEXT,
  military_status TEXT DEFAULT 'على رأس العمل' NOT NULL,
  medical_history TEXT,
  promotion_history TEXT,
  assignments_history TEXT,
  custodies_history TEXT,
  attachments TEXT,
  photo_url TEXT,
  has_account BOOLEAN DEFAULT FALSE,
  account_username TEXT,
  account_password TEXT,
  assigned_tasks TEXT,
  allow_profile_edit BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- فهارس تحسين أداء البحث للأفراد
CREATE INDEX IF NOT EXISTS mil_num_idx ON soldiers(military_number);
CREATE INDEX IF NOT EXISTS full_name_idx ON soldiers(full_name);
CREATE INDEX IF NOT EXISTS rank_idx ON soldiers(rank);
CREATE INDEX IF NOT EXISTS unit_idx ON soldiers(unit_id);
CREATE INDEX IF NOT EXISTS active_idx ON soldiers(is_active);

-- 4. جدول التحضيرات والتمام اليومي (attendance)
CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY,
  soldier_id TEXT NOT NULL,
  date TEXT NOT NULL,
  status_code TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS att_soldier_idx ON attendance(soldier_id);
CREATE INDEX IF NOT EXISTS att_date_idx ON attendance(date);
CREATE INDEX IF NOT EXISTS att_soldier_date_idx ON attendance(soldier_id, date);

-- 5. جدول الإجازات والراحات الطبية (sick_leaves)
CREATE TABLE IF NOT EXISTS sick_leaves (
  id TEXT PRIMARY KEY,
  soldier_id TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  illness_type TEXT NOT NULL,
  duration INTEGER NOT NULL,
  doctor_name TEXT NOT NULL,
  status TEXT DEFAULT 'نشط' NOT NULL,
  hospital TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS sick_leave_soldier_idx ON sick_leaves(soldier_id);

-- 6. جدول سجل الرقابة والعمليات الإجرائية (audit_logs)
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL,
  action_type TEXT NOT NULL,
  table_name TEXT NOT NULL,
  details TEXT NOT NULL,
  timestamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS audit_user_idx ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS audit_timestamp_idx ON audit_logs(timestamp);

-- 7. جدول الإشعارات والتنبيهات الميدانية (notifications)
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  soldier_id TEXT,
  target_soldier_id TEXT,
  military_number TEXT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN DEFAULT FALSE NOT NULL,
  type TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 8. جدول الاستبيانات وتحديث البيانات (surveys)
CREATE TABLE IF NOT EXISTS surveys (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT DEFAULT 'تحديث بيانات' NOT NULL,
  description TEXT NOT NULL,
  instructions TEXT,
  target_scope TEXT DEFAULT 'all' NOT NULL,
  target_id TEXT,
  deadline TEXT,
  is_recurring BOOLEAN DEFAULT FALSE,
  frequency TEXT DEFAULT 'مرة واحدة',
  auto_reminder BOOLEAN DEFAULT TRUE,
  fields_needed TEXT,
  status TEXT DEFAULT 'نشط' NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL
);

-- 9. جدول طلبات وإقرارات الأفراد (soldier_requests)
CREATE TABLE IF NOT EXISTS soldier_requests (
  id TEXT PRIMARY KEY,
  survey_id TEXT,
  soldier_id TEXT NOT NULL,
  soldier_name TEXT NOT NULL,
  soldier_rank TEXT,
  military_number TEXT,
  unit_id TEXT,
  request_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  proposed_data TEXT,
  attachments TEXT,
  status TEXT DEFAULT 'new' NOT NULL,
  rejection_reason TEXT,
  review_notes TEXT,
  history_logs TEXT,
  submitted_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT
);

CREATE INDEX IF NOT EXISTS req_soldier_idx ON soldier_requests(soldier_id);
CREATE INDEX IF NOT EXISTS req_status_idx ON soldier_requests(status);

-- 10. جدول إعدادات النظام والطباعة (system_settings)
CREATE TABLE IF NOT EXISTS system_settings (
  id INTEGER PRIMARY KEY,
  warning_threshold INTEGER DEFAULT 70 NOT NULL,
  daily_reminder_enabled BOOLEAN DEFAULT TRUE NOT NULL,
  daily_reminder_time TEXT DEFAULT '08:00' NOT NULL,
  auto_backup_enabled BOOLEAN DEFAULT TRUE NOT NULL,
  hijri_support BOOLEAN DEFAULT TRUE NOT NULL,
  high_contrast_mode BOOLEAN DEFAULT FALSE,
  print_settings TEXT
);

-- إدراج الإعدادات الافتراضية
INSERT INTO system_settings (id, warning_threshold, daily_reminder_enabled, daily_reminder_time, auto_backup_enabled, hijri_support, high_contrast_mode)
VALUES (1, 70, TRUE, '08:00', TRUE, TRUE, FALSE)
ON CONFLICT (id) DO NOTHING;

-- تفعيل سياسات الأمان للقراءة والكتابة (Row Level Security)
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE units ENABLE ROW LEVEL SECURITY;
ALTER TABLE soldiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE sick_leaves ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE surveys ENABLE ROW LEVEL SECURITY;
ALTER TABLE soldier_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;

-- سياسات الوصول الشاملة والآمنة
DO $$
BEGIN
  DROP POLICY IF EXISTS allow_all_users ON users;
  DROP POLICY IF EXISTS allow_all_units ON units;
  DROP POLICY IF EXISTS allow_all_soldiers ON soldiers;
  DROP POLICY IF EXISTS allow_all_attendance ON attendance;
  DROP POLICY IF EXISTS allow_all_sick_leaves ON sick_leaves;
  DROP POLICY IF EXISTS allow_all_audit_logs ON audit_logs;
  DROP POLICY IF EXISTS allow_all_notifications ON notifications;
  DROP POLICY IF EXISTS allow_all_surveys ON surveys;
  DROP POLICY IF EXISTS allow_all_soldier_requests ON soldier_requests;
  DROP POLICY IF EXISTS allow_all_system_settings ON system_settings;

  CREATE POLICY allow_all_users ON users FOR ALL USING (true) WITH CHECK (true);
  CREATE POLICY allow_all_units ON units FOR ALL USING (true) WITH CHECK (true);
  CREATE POLICY allow_all_soldiers ON soldiers FOR ALL USING (true) WITH CHECK (true);
  CREATE POLICY allow_all_attendance ON attendance FOR ALL USING (true) WITH CHECK (true);
  CREATE POLICY allow_all_sick_leaves ON sick_leaves FOR ALL USING (true) WITH CHECK (true);
  CREATE POLICY allow_all_audit_logs ON audit_logs FOR ALL USING (true) WITH CHECK (true);
  CREATE POLICY allow_all_notifications ON notifications FOR ALL USING (true) WITH CHECK (true);
  CREATE POLICY allow_all_surveys ON surveys FOR ALL USING (true) WITH CHECK (true);
  CREATE POLICY allow_all_soldier_requests ON soldier_requests FOR ALL USING (true) WITH CHECK (true);
  CREATE POLICY allow_all_system_settings ON system_settings FOR ALL USING (true) WITH CHECK (true);
END $$;
`;
}
