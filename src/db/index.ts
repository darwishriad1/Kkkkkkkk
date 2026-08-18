import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import pkg from 'pg';
import fs from 'fs';
import path from 'path';
import * as schema from './schema.ts';
import { adminDb } from '../lib/firebase-admin.ts';
import { syncRowToSupabase, pullAllDataFromSupabase, getSupabaseConfig } from '../server/supabaseService.ts';
import { 
  initialUsers, 
  initialUnits, 
  initialSoldiers, 
  generateInitialAttendance, 
  initialAuditLogs, 
  initialNotifications, 
  initialSettings 
} from '../data/mockData.ts';

const { Pool } = pkg;

export const isSqlConfigured = Boolean(
  (process.env.SUPABASE_DB_URL && process.env.SUPABASE_DB_URL.trim() !== '') ||
  (process.env.DATABASE_URL && process.env.DATABASE_URL.trim() !== '') ||
  (process.env.SQL_HOST && 
   process.env.SQL_HOST.trim() !== '' && 
   process.env.SQL_HOST !== 'localhost' && 
   process.env.SQL_HOST !== '127.0.0.1')
);

// --- In-Memory & Local Disk + Firestore + Supabase Persistence Layer ---
const SECONDARY_DB_DIR = path.join(process.cwd(), 'data');
const SECONDARY_DB_FILE = path.join(SECONDARY_DB_DIR, 'secondary_redundant_db.json');

type TableName = 
  | 'users' 
  | 'units' 
  | 'soldiers' 
  | 'attendance' 
  | 'sickLeaves' 
  | 'auditLogs' 
  | 'notifications' 
  | 'systemSettings' 
  | 'surveys' 
  | 'soldierRequests';

interface MemoryStore {
  users: any[];
  units: any[];
  soldiers: any[];
  attendance: any[];
  sickLeaves: any[];
  auditLogs: any[];
  notifications: any[];
  systemSettings: any[];
  surveys: any[];
  soldierRequests: any[];
}

const memoryStore: MemoryStore = {
  users: [],
  units: [],
  soldiers: [],
  attendance: [],
  sickLeaves: [],
  auditLogs: [],
  notifications: [],
  systemSettings: [],
  surveys: [],
  soldierRequests: []
};

function initializeMemoryStore() {
  try {
    if (!fs.existsSync(SECONDARY_DB_DIR)) {
      fs.mkdirSync(SECONDARY_DB_DIR, { recursive: true });
    }

    let loadedFromDisk = false;
    if (fs.existsSync(SECONDARY_DB_FILE)) {
      try {
        const raw = fs.readFileSync(SECONDARY_DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && parsed.data) {
          Object.keys(memoryStore).forEach((key) => {
            const k = key as TableName;
            if (Array.isArray(parsed.data[k])) {
              memoryStore[k] = parsed.data[k];
            }
          });
          loadedFromDisk = true;
        }
      } catch (err) {
        console.warn('Could not read secondary_redundant_db.json:', err);
      }
    }

    if (memoryStore.units.length === 0) {
      initialUnits.forEach(un => memoryStore.units.push({ ...un }));
    }

    if (memoryStore.soldiers.length === 0) {
      initialSoldiers.forEach(s => memoryStore.soldiers.push({ ...s }));
    }

    if (memoryStore.attendance.length === 0) {
      const initAtt = generateInitialAttendance();
      initAtt.forEach(a => memoryStore.attendance.push({ ...a }));
    }

    if (memoryStore.auditLogs.length === 0 && initialAuditLogs) {
      initialAuditLogs.forEach(l => memoryStore.auditLogs.push({ ...l }));
    }

    if (memoryStore.notifications.length === 0 && initialNotifications) {
      initialNotifications.forEach(n => memoryStore.notifications.push({ ...n }));
    }

    if (memoryStore.systemSettings.length === 0 && initialSettings) {
      memoryStore.systemSettings.push({ id: 1, ...initialSettings });
    }

    saveMemoryStoreToDisk();
    hydrateFromFirestore();
  } catch (err) {
    console.error('Error initializing memory store:', err);
  }
}

let saveTimeout: NodeJS.Timeout | null = null;
function saveMemoryStoreToDisk() {
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    try {
      if (!fs.existsSync(SECONDARY_DB_DIR)) {
        fs.mkdirSync(SECONDARY_DB_DIR, { recursive: true });
      }
      const state = {
        isActiveStandby: true,
        autoMirrorEnabled: true,
        autoMirrorIntervalMinutes: 10,
        lastSyncTimestamp: new Date().toISOString(),
        totalSyncedRecords: Object.values(memoryStore).reduce((acc, arr) => acc + arr.length, 0),
        data: memoryStore
      };
      fs.writeFileSync(SECONDARY_DB_FILE, JSON.stringify(state, null, 2), 'utf-8');
    } catch (e) {
      console.warn('Could not write secondary_redundant_db.json:', e);
    }
  }, 300);
}

// Background sync to Firestore and Supabase Cloud
async function syncRecordToFirestore(table: TableName, record: any, isDelete = false) {
  // Sync to Supabase in parallel
  syncRowToSupabase(table, record, isDelete).catch(() => {});

  if (!adminDb || !record) return;
  try {
    const docId = String(record.id || (record.soldierId && record.date ? `att_${record.soldierId}_${record.date}` : Date.now()));
    const collectionRef = adminDb.collection(table);
    if (isDelete) {
      await collectionRef.doc(docId).delete().catch(() => {});
    } else {
      await collectionRef.doc(docId).set(record, { merge: true }).catch(() => {});
    }
  } catch (e) {
    // Graceful silent fallback
  }
}

async function hydrateFromSupabase() {
  const config = getSupabaseConfig();
  if (!config.isConfigured) return;

  try {
    const res = await pullAllDataFromSupabase();
    if (res.success && res.data) {
      let hydratedCount = 0;
      Object.keys(res.data).forEach((key) => {
        const k = key as TableName;
        const rows = res.data[k];
        if (Array.isArray(rows) && rows.length > 0) {
          memoryStore[k] = rows;
          hydratedCount += rows.length;
        }
      });
      if (hydratedCount > 0) {
        console.log(`[Supabase Primary] Successfully hydrated ${hydratedCount} records from Supabase Cloud.`);
        saveMemoryStoreToDisk();
      }
    }
  } catch (err) {
    console.warn('[Supabase Hydration Note]:', (err as any)?.message || err);
  }
}

async function hydrateFromFirestore() {
  // Try Supabase first if configured
  await hydrateFromSupabase();

  if (!adminDb) return;
  try {
    const collections: TableName[] = ['users', 'units', 'soldiers', 'attendance', 'sickLeaves', 'auditLogs', 'notifications', 'surveys', 'soldierRequests', 'systemSettings'];
    for (const col of collections) {
      try {
        const snapshot = await adminDb.collection(col).get();
        if (!snapshot.empty) {
          const docs: any[] = [];
          snapshot.forEach(doc => {
            const data = doc.data();
            if (data) docs.push(data);
          });
          if (docs.length > 0) {
            // Merge into memory store
            const currentMap = new Map<string, any>();
            memoryStore[col].forEach(item => {
              const key = item.id || (item.soldierId && item.date ? `${item.soldierId}_${item.date}` : JSON.stringify(item));
              currentMap.set(String(key), item);
            });
            docs.forEach(doc => {
              const key = doc.id || (doc.soldierId && doc.date ? `${doc.soldierId}_${doc.date}` : JSON.stringify(doc));
              currentMap.set(String(key), doc);
            });
            memoryStore[col] = Array.from(currentMap.values());
          }
        }
      } catch (e) {
        // collection might not exist yet
      }
    }
    saveMemoryStoreToDisk();
  } catch (e) {
    console.warn('Firestore hydration note:', (e as any)?.message || e);
  }
}

initializeMemoryStore();

// --- AST / Condition Matching Helpers ---
function getRecordField(record: any, fieldName: string): any {
  if (!record || !fieldName) return undefined;
  
  if (record[fieldName] !== undefined) return record[fieldName];
  
  // Convert camelCase to snake_case
  const snake = fieldName.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
  if (record[snake] !== undefined) return record[snake];
  
  // Convert snake_case to camelCase
  const camel = fieldName.replace(/_([a-z])/g, (_, g) => g.toUpperCase());
  if (record[camel] !== undefined) return record[camel];

  return undefined;
}

function resolveColumnName(col: any): string {
  if (typeof col === 'string') return col;
  if (!col) return '';
  if (col.name) return String(col.name);
  if (col._?.name) return String(col._.name);
  if (col.fieldName) return String(col.fieldName);
  if (col.key) return String(col.key);
  return String(col);
}

function matchCondition(record: any, condition: any): boolean {
  if (!condition) return true;
  
  // Check if condition is a function / custom predicate
  if (typeof condition === 'function') {
    return Boolean(condition(record));
  }

  // Handle Drizzle SQL or expressions
  if (condition.queryChunks) {
    const chunks = condition.queryChunks;
    return evaluateChunks(record, chunks);
  }

  // Handle plain objects { field: val }
  if (typeof condition === 'object') {
    for (const [key, val] of Object.entries(condition)) {
      const recVal = getRecordField(record, key);
      if (recVal !== val) return false;
    }
    return true;
  }

  return true;
}

function evaluateChunks(record: any, chunks: any[]): boolean {
  if (!chunks || chunks.length === 0) return true;

  // Check for logical operators in chunks
  // Drizzle builds expressions like: [col, ' = ', param] or [sql_sub, ' and ', sql_sub]
  const strChunks = chunks.map(c => {
    if (typeof c === 'string') return c.trim();
    if (c?.value !== undefined) return String(c.value);
    return '';
  });

  // Check for 'or' chunk
  const hasOr = strChunks.some(s => s.toLowerCase() === 'or');
  if (hasOr) {
    // Evaluate OR sub-expressions
    const subClauses: any[][] = [];
    let current: any[] = [];
    for (const chunk of chunks) {
      if (typeof chunk === 'string' && chunk.trim().toLowerCase() === 'or') {
        if (current.length > 0) subClauses.push(current);
        current = [];
      } else {
        current.push(chunk);
      }
    }
    if (current.length > 0) subClauses.push(current);
    return subClauses.some(sub => evaluateSingleClause(record, sub));
  }

  // Check for 'and' chunk
  const hasAnd = strChunks.some(s => s.toLowerCase() === 'and');
  if (hasAnd) {
    const subClauses: any[][] = [];
    let current: any[] = [];
    for (const chunk of chunks) {
      if (typeof chunk === 'string' && chunk.trim().toLowerCase() === 'and') {
        if (current.length > 0) subClauses.push(current);
        current = [];
      } else {
        current.push(chunk);
      }
    }
    if (current.length > 0) subClauses.push(current);
    return subClauses.every(sub => evaluateSingleClause(record, sub));
  }

  return evaluateSingleClause(record, chunks);
}

function evaluateSingleClause(record: any, chunks: any[]): boolean {
  if (!chunks || chunks.length === 0) return true;

  let colName = '';
  let op = '=';
  let targetVal: any = undefined;
  let hasTargetVal = false;

  for (const chunk of chunks) {
    if (!chunk) continue;

    // Check if chunk is a nested SQL expression
    if (chunk.queryChunks) {
      const res = evaluateChunks(record, chunk.queryChunks);
      if (!res) return false;
      continue;
    }

    // Check if chunk is a Column
    if (chunk.name || chunk._?.name || chunk.table) {
      colName = resolveColumnName(chunk);
      continue;
    }

    // Check if chunk is operator string
    if (typeof chunk === 'string') {
      const trimmed = chunk.trim().toLowerCase();
      if (trimmed === '=' || trimmed === '==' || trimmed === 'eq') op = '=';
      else if (trimmed === '!=' || trimmed === '<>' || trimmed === 'ne') op = '!=';
      else if (trimmed === 'like' || trimmed === 'ilike') op = 'ilike';
      else if (trimmed === 'in') op = 'in';
      else if (trimmed === 'not in') op = 'not in';
      else if (trimmed === '>=') op = '>=';
      else if (trimmed === '<=') op = '<=';
      else if (trimmed === '>') op = '>';
      else if (trimmed === '<') op = '<';
      else if (trimmed === 'is null') op = 'is null';
      else if (trimmed === 'is not null') op = 'is not null';
      continue;
    }

    // Check for Param / value
    if (chunk.value !== undefined) {
      targetVal = chunk.value;
      hasTargetVal = true;
      continue;
    }

    // Array value (e.g. from inArray)
    if (Array.isArray(chunk)) {
      targetVal = chunk;
      hasTargetVal = true;
      continue;
    }
  }

  if (!colName) return true;

  const actualVal = getRecordField(record, colName);

  if (op === 'is null') return actualVal === null || actualVal === undefined;
  if (op === 'is not null') return actualVal !== null && actualVal !== undefined;

  if (!hasTargetVal) return true;

  if (op === '=') {
    if (actualVal === targetVal) return true;
    if (String(actualVal).toLowerCase() === String(targetVal).toLowerCase()) return true;
    return false;
  }
  if (op === '!=') {
    return String(actualVal).toLowerCase() !== String(targetVal).toLowerCase();
  }
  if (op === 'ilike' || op === 'like') {
    const pattern = String(targetVal).replace(/%/g, '').toLowerCase().trim();
    return String(actualVal || '').toLowerCase().includes(pattern);
  }
  if (op === 'in') {
    if (Array.isArray(targetVal)) {
      const strVals = targetVal.map(v => String(v).toLowerCase());
      return strVals.includes(String(actualVal).toLowerCase());
    }
    return false;
  }
  if (op === 'not in') {
    if (Array.isArray(targetVal)) {
      const strVals = targetVal.map(v => String(v).toLowerCase());
      return !strVals.includes(String(actualVal).toLowerCase());
    }
    return true;
  }
  if (op === '>=') return actualVal >= targetVal;
  if (op === '<=') return actualVal <= targetVal;
  if (op === '>') return actualVal > targetVal;
  if (op === '<') return actualVal < targetVal;

  return true;
}

function resolveTableName(table: any): TableName {
  if (typeof table === 'string') {
    const t = table.toLowerCase();
    if (t.includes('user')) return 'users';
    if (t.includes('unit')) return 'units';
    if (t.includes('soldier_request') || t.includes('soldierrequest')) return 'soldierRequests';
    if (t.includes('soldier')) return 'soldiers';
    if (t.includes('sick_leave') || t.includes('sickleave')) return 'sickLeaves';
    if (t.includes('attendance')) return 'attendance';
    if (t.includes('audit')) return 'auditLogs';
    if (t.includes('notif')) return 'notifications';
    if (t.includes('survey')) return 'surveys';
    if (t.includes('setting')) return 'systemSettings';
    return 'users';
  }

  const rawName = table._?.name || table.name || table._?.config?.name || '';
  const s = String(rawName).toLowerCase();
  if (s === 'users') return 'users';
  if (s === 'units') return 'units';
  if (s === 'soldiers') return 'soldiers';
  if (s === 'attendance') return 'attendance';
  if (s === 'sick_leaves' || s === 'sickleaves') return 'sickLeaves';
  if (s === 'audit_logs' || s === 'auditlogs') return 'auditLogs';
  if (s === 'notifications') return 'notifications';
  if (s === 'system_settings' || s === 'systemsettings') return 'systemSettings';
  if (s === 'surveys') return 'surveys';
  if (s === 'soldier_requests' || s === 'soldierrequests') return 'soldierRequests';

  return 'users';
}

// --- Query Builder Implementation ---
class MemoryQueryBuilder {
  private selectedFields: any = null;
  private tableName: TableName = 'users';
  private whereCondition: any = null;
  private limitCount: number | null = null;
  private offsetCount: number | null = null;
  private isCountQuery = false;

  constructor(selectedFields?: any) {
    this.selectedFields = selectedFields;
    if (selectedFields && typeof selectedFields === 'object') {
      const keys = Object.keys(selectedFields);
      if (keys.some(k => k.toLowerCase().includes('count') || k === 'val')) {
        this.isCountQuery = true;
      }
    }
  }

  from(table: any) {
    this.tableName = resolveTableName(table);
    return this;
  }

  where(condition: any) {
    this.whereCondition = condition;
    return this;
  }

  limit(n: number) {
    this.limitCount = n;
    return this;
  }

  offset(n: number) {
    this.offsetCount = n;
    return this;
  }

  orderBy(...args: any[]) {
    return this;
  }

  async execute(): Promise<any[]> {
    const list = memoryStore[this.tableName] || [];
    let filtered = list.filter(item => matchCondition(item, this.whereCondition));

    if (this.isCountQuery) {
      return [{ count: filtered.length, val: filtered.length }];
    }

    if (this.offsetCount !== null && this.offsetCount > 0) {
      filtered = filtered.slice(this.offsetCount);
    }

    if (this.limitCount !== null && this.limitCount > 0) {
      filtered = filtered.slice(0, this.limitCount);
    }

    if (this.selectedFields && typeof this.selectedFields === 'object') {
      return filtered.map(item => {
        const res: any = {};
        for (const [key, col] of Object.entries(this.selectedFields)) {
          const colName = resolveColumnName(col) || key;
          res[key] = getRecordField(item, colName);
        }
        return res;
      });
    }

    return filtered.map(item => ({ ...item }));
  }

  then(resolve: (value: any) => void, reject?: (reason: any) => void) {
    return this.execute().then(resolve, reject);
  }
}

class MemoryInsertBuilder {
  private tableName: TableName = 'users';
  private recordsToInsert: any[] = [];

  constructor(table: any) {
    this.tableName = resolveTableName(table);
  }

  values(val: any | any[]) {
    if (Array.isArray(val)) {
      this.recordsToInsert = val;
    } else if (val) {
      this.recordsToInsert = [val];
    }
    return this;
  }

  onConflictDoNothing() {
    return this;
  }

  onConflictDoUpdate(config?: any) {
    return this;
  }

  async execute(): Promise<any> {
    const list = memoryStore[this.tableName];
    for (const rec of this.recordsToInsert) {
      if (!rec) continue;
      const recId = rec.id || (rec.soldierId && rec.date ? `att_${rec.soldierId}_${rec.date}` : `rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`);
      const fullRec = { ...rec, id: recId };

      const existingIndex = list.findIndex(item => {
        if (item.id && fullRec.id && item.id === fullRec.id) return true;
        if (this.tableName === 'attendance' && item.soldierId === fullRec.soldierId && item.date === fullRec.date) return true;
        return false;
      });

      if (existingIndex >= 0) {
        list[existingIndex] = { ...list[existingIndex], ...fullRec };
      } else {
        list.push(fullRec);
      }

      syncRecordToFirestore(this.tableName, fullRec, false);
    }

    saveMemoryStoreToDisk();
    return this.recordsToInsert;
  }

  then(resolve: (value: any) => void, reject?: (reason: any) => void) {
    return this.execute().then(resolve, reject);
  }
}

class MemoryUpdateBuilder {
  private tableName: TableName = 'users';
  private updateValues: any = {};
  private whereCondition: any = null;

  constructor(table: any) {
    this.tableName = resolveTableName(table);
  }

  set(values: any) {
    this.updateValues = values;
    return this;
  }

  where(condition: any) {
    this.whereCondition = condition;
    return this;
  }

  async execute(): Promise<any> {
    const list = memoryStore[this.tableName];
    let updatedCount = 0;

    for (let i = 0; i < list.length; i++) {
      if (matchCondition(list[i], this.whereCondition)) {
        list[i] = { ...list[i], ...this.updateValues };
        syncRecordToFirestore(this.tableName, list[i], false);
        updatedCount++;
      }
    }

    saveMemoryStoreToDisk();
    return { count: updatedCount };
  }

  then(resolve: (value: any) => void, reject?: (reason: any) => void) {
    return this.execute().then(resolve, reject);
  }
}

class MemoryDeleteBuilder {
  private tableName: TableName = 'users';
  private whereCondition: any = null;

  constructor(table: any) {
    this.tableName = resolveTableName(table);
  }

  where(condition: any) {
    this.whereCondition = condition;
    return this;
  }

  async execute(): Promise<any> {
    const list = memoryStore[this.tableName];
    const remaining: any[] = [];
    const deleted: any[] = [];

    for (const item of list) {
      if (this.whereCondition ? matchCondition(item, this.whereCondition) : true) {
        deleted.push(item);
        syncRecordToFirestore(this.tableName, item, true);
      } else {
        remaining.push(item);
      }
    }

    memoryStore[this.tableName] = remaining;
    saveMemoryStoreToDisk();
    return { count: deleted.length };
  }

  then(resolve: (value: any) => void, reject?: (reason: any) => void) {
    return this.execute().then(resolve, reject);
  }
}

// Create in-memory database adapter
const memoryDb = {
  select(fields?: any) {
    return new MemoryQueryBuilder(fields);
  },
  insert(table: any) {
    return new MemoryInsertBuilder(table);
  },
  update(table: any) {
    return new MemoryUpdateBuilder(table);
  },
  delete(table: any) {
    return new MemoryDeleteBuilder(table);
  },
  async transaction(callback: (tx: any) => Promise<any>) {
    return await callback(memoryDb);
  }
};

// SQL Pool only if SQL is explicitly configured
export const createPool = () => {
  if (!isSqlConfigured) {
    return null;
  }
  try {
    const connString = process.env.SUPABASE_DB_URL || process.env.DATABASE_URL;
    if (connString && connString.trim() !== '') {
      const p = new Pool({
        connectionString: connString,
        ssl: { rejectUnauthorized: false },
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 60000,
        max: 20
      });
      p.on('error', (err: any) => {
        console.warn('Supabase Postgres pool notification:', err?.message || err);
      });
      return p;
    }

    const p = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER || process.env.SQL_ADMIN_USER,
      password: process.env.SQL_PASSWORD || process.env.SQL_ADMIN_PASSWORD,
      database: process.env.SQL_DB_NAME,
      ssl: process.env.SQL_HOST?.includes('supabase') ? { rejectUnauthorized: false } : undefined,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 60000,
      max: 20
    });
    p.on('error', (err: any) => {
      console.warn('Postgres pool notification:', err?.message || err);
    });
    return p;
  } catch {
    return null;
  }
};

export const pool = createPool();

// Auto-initialize PostgreSQL tables and ensure column parity if connected
async function initPostgresTables(p: any) {
  if (!p) return;
  try {
    const client = await p.connect();
    try {
      await client.query(`
        -- 1. Users
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          uid TEXT,
          name TEXT,
          email TEXT,
          username TEXT,
          password TEXT,
          role TEXT DEFAULT 'soldier',
          unit_id TEXT,
          soldier_id TEXT
        );
        ALTER TABLE users ADD COLUMN IF NOT EXISTS name TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS uid TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS password TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS unit_id TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS soldier_id TEXT;

        ALTER TABLE users DROP CONSTRAINT IF EXISTS users_uid_key;
        ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_key;
        ALTER TABLE users DROP CONSTRAINT IF EXISTS users_username_key;

        ALTER TABLE users ALTER COLUMN uid DROP NOT NULL;
        ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
        ALTER TABLE users ALTER COLUMN name DROP NOT NULL;
        ALTER TABLE users ALTER COLUMN role DROP NOT NULL;
        ALTER TABLE users ALTER COLUMN username DROP NOT NULL;
        ALTER TABLE users ALTER COLUMN password DROP NOT NULL;

        UPDATE users SET name = full_name WHERE name IS NULL AND full_name IS NOT NULL;
        UPDATE users SET password = password_hash WHERE password IS NULL AND password_hash IS NOT NULL;
        UPDATE users SET soldier_id = military_number WHERE soldier_id IS NULL AND military_number IS NOT NULL;

        -- 2. Units
        CREATE TABLE IF NOT EXISTS units (
          id TEXT PRIMARY KEY,
          name TEXT,
          parent_id TEXT,
          commander_id TEXT,
          commander_name TEXT,
          type TEXT,
          location TEXT,
          approved_strength INTEGER,
          status TEXT,
          code TEXT
        );
        ALTER TABLE units ADD COLUMN IF NOT EXISTS commander_id TEXT;
        ALTER TABLE units ADD COLUMN IF NOT EXISTS commander_name TEXT;
        ALTER TABLE units ADD COLUMN IF NOT EXISTS type TEXT;
        ALTER TABLE units ADD COLUMN IF NOT EXISTS approved_strength INTEGER;
        ALTER TABLE units ADD COLUMN IF NOT EXISTS status TEXT;
        ALTER TABLE units ADD COLUMN IF NOT EXISTS code TEXT;
        DO $$ BEGIN ALTER TABLE units ALTER COLUMN name DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE units DROP CONSTRAINT IF EXISTS units_parent_id_fkey; EXCEPTION WHEN OTHERS THEN NULL; END $$;

        -- 3. Soldiers
        CREATE TABLE IF NOT EXISTS soldiers (
          id TEXT PRIMARY KEY,
          military_number TEXT,
          full_name TEXT,
          rank TEXT,
          unit_id TEXT,
          is_active BOOLEAN DEFAULT true,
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
          military_status TEXT DEFAULT 'على رأس العمل',
          medical_history TEXT,
          promotion_history TEXT,
          assignments_history TEXT,
          custodies_history TEXT,
          attachments TEXT,
          photo_url TEXT,
          has_account BOOLEAN DEFAULT false,
          account_username TEXT,
          account_password TEXT,
          assigned_tasks TEXT,
          allow_profile_edit BOOLEAN DEFAULT true
        );
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS full_name TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS address TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS emergency_contact TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS qualification TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS specialization TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS battalion TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS company TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS platoon TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS military_status TEXT DEFAULT 'على رأس العمل';
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS medical_history TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS promotion_history TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS assignments_history TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS custodies_history TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS attachments TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS photo_url TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS has_account BOOLEAN DEFAULT false;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS account_username TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS account_password TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS assigned_tasks TEXT;
        ALTER TABLE soldiers ADD COLUMN IF NOT EXISTS allow_profile_edit BOOLEAN DEFAULT true;

        DO $$ BEGIN ALTER TABLE soldiers ALTER COLUMN name DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldiers ALTER COLUMN full_name DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldiers ALTER COLUMN military_number DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldiers ALTER COLUMN rank DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldiers ALTER COLUMN unit_id DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldiers ALTER COLUMN is_active DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldiers ALTER COLUMN military_status DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldiers ALTER COLUMN status DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldiers ALTER COLUMN avatar_url DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldiers ALTER COLUMN province DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldiers DROP CONSTRAINT IF EXISTS soldiers_military_number_key; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldiers DROP CONSTRAINT IF EXISTS soldiers_unit_id_fkey; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldiers DROP CONSTRAINT IF EXISTS soldiers_unit_id_units_id_fk; EXCEPTION WHEN OTHERS THEN NULL; END $$;

        UPDATE soldiers SET full_name = name WHERE full_name IS NULL AND name IS NOT NULL;
        UPDATE soldiers SET address = province WHERE address IS NULL AND province IS NOT NULL;
        UPDATE soldiers SET photo_url = avatar_url WHERE photo_url IS NULL AND avatar_url IS NOT NULL;
        UPDATE soldiers SET military_status = status WHERE military_status IS NULL AND status IS NOT NULL;

        -- 4. Attendance
        CREATE TABLE IF NOT EXISTS attendance (
          id TEXT PRIMARY KEY,
          soldier_id TEXT,
          date TEXT,
          status_code TEXT,
          recorded_by TEXT,
          updated_at TEXT
        );
        ALTER TABLE attendance ADD COLUMN IF NOT EXISTS status_code TEXT;
        DO $$ BEGIN ALTER TABLE attendance ALTER COLUMN soldier_id DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE attendance ALTER COLUMN date DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE attendance ALTER COLUMN status_code DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE attendance ALTER COLUMN status DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE attendance ALTER COLUMN recorded_by DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE attendance ALTER COLUMN updated_at DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_soldier_id_fkey; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_soldier_id_soldiers_id_fk; EXCEPTION WHEN OTHERS THEN NULL; END $$;

        UPDATE attendance SET status_code = status WHERE status_code IS NULL AND status IS NOT NULL;

        -- 5. Sick Leaves
        CREATE TABLE IF NOT EXISTS sick_leaves (
          id TEXT PRIMARY KEY,
          soldier_id TEXT,
          start_date TEXT,
          end_date TEXT,
          illness_type TEXT,
          duration INTEGER,
          doctor_name TEXT,
          status TEXT DEFAULT 'نشط',
          hospital TEXT,
          notes TEXT
        );
        ALTER TABLE sick_leaves ADD COLUMN IF NOT EXISTS illness_type TEXT;
        ALTER TABLE sick_leaves ADD COLUMN IF NOT EXISTS duration INTEGER;
        ALTER TABLE sick_leaves ADD COLUMN IF NOT EXISTS hospital TEXT;
        DO $$ BEGIN ALTER TABLE sick_leaves ALTER COLUMN soldier_id DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE sick_leaves ALTER COLUMN start_date DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE sick_leaves ALTER COLUMN end_date DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE sick_leaves ALTER COLUMN illness_type DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE sick_leaves ALTER COLUMN duration DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE sick_leaves ALTER COLUMN doctor_name DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE sick_leaves ALTER COLUMN diagnosis DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE sick_leaves ALTER COLUMN duration_days DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE sick_leaves DROP CONSTRAINT IF EXISTS sick_leaves_soldier_id_fkey; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE sick_leaves DROP CONSTRAINT IF EXISTS sick_leaves_soldier_id_soldiers_id_fk; EXCEPTION WHEN OTHERS THEN NULL; END $$;

        UPDATE sick_leaves SET illness_type = diagnosis WHERE illness_type IS NULL AND diagnosis IS NOT NULL;
        UPDATE sick_leaves SET duration = duration_days WHERE duration IS NULL AND duration_days IS NOT NULL;
        UPDATE sick_leaves SET hospital = hospital_name WHERE hospital IS NULL AND hospital_name IS NOT NULL;

        -- 6. Audit Logs
        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          user_name TEXT,
          user_role TEXT DEFAULT 'admin',
          action_type TEXT,
          table_name TEXT,
          details TEXT,
          timestamp TEXT
        );
        ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS user_id TEXT;
        ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS user_name TEXT;
        ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS user_role TEXT DEFAULT 'admin';
        ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS action_type TEXT;
        ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS table_name TEXT;
        ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS details TEXT;
        ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS timestamp TEXT;

        DO $$ BEGIN ALTER TABLE audit_logs ALTER COLUMN action DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE audit_logs ALTER COLUMN entity_type DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE audit_logs ALTER COLUMN created_at DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE audit_logs ALTER COLUMN user_id DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE audit_logs ALTER COLUMN user_name DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE audit_logs ALTER COLUMN user_role DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE audit_logs ALTER COLUMN action_type DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE audit_logs ALTER COLUMN table_name DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE audit_logs ALTER COLUMN details DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE audit_logs ALTER COLUMN timestamp DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_user_id_fkey; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_user_id_users_id_fk; EXCEPTION WHEN OTHERS THEN NULL; END $$;

        UPDATE audit_logs SET action_type = action WHERE action_type IS NULL AND action IS NOT NULL;
        UPDATE audit_logs SET table_name = entity_type WHERE table_name IS NULL AND entity_type IS NOT NULL;
        UPDATE audit_logs SET timestamp = created_at::text WHERE timestamp IS NULL AND created_at IS NOT NULL;

        -- 7. Notifications
        CREATE TABLE IF NOT EXISTS notifications (
          id TEXT PRIMARY KEY,
          soldier_id TEXT,
          target_soldier_id TEXT,
          military_number TEXT,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          is_read BOOLEAN DEFAULT false NOT NULL,
          type TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        -- 8. System Settings
        CREATE TABLE IF NOT EXISTS system_settings (
          id INTEGER PRIMARY KEY,
          warning_threshold INTEGER DEFAULT 70 NOT NULL,
          daily_reminder_enabled BOOLEAN DEFAULT true NOT NULL,
          daily_reminder_time TEXT DEFAULT '08:00' NOT NULL,
          auto_backup_enabled BOOLEAN DEFAULT true NOT NULL,
          hijri_support BOOLEAN DEFAULT true NOT NULL,
          high_contrast_mode BOOLEAN DEFAULT false,
          print_settings TEXT
        );

        -- 9. Surveys
        CREATE TABLE IF NOT EXISTS surveys (
          id TEXT PRIMARY KEY,
          title TEXT,
          category TEXT DEFAULT 'تحديث بيانات',
          description TEXT,
          instructions TEXT,
          target_scope TEXT DEFAULT 'all',
          target_id TEXT,
          deadline TEXT,
          is_recurring BOOLEAN DEFAULT false,
          frequency TEXT DEFAULT 'مرة واحدة',
          auto_reminder BOOLEAN DEFAULT true,
          fields_needed TEXT,
          status TEXT DEFAULT 'نشط',
          created_by TEXT,
          created_at TEXT
        );
        ALTER TABLE surveys ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'تحديث بيانات';
        ALTER TABLE surveys ADD COLUMN IF NOT EXISTS instructions TEXT;
        ALTER TABLE surveys ADD COLUMN IF NOT EXISTS target_scope TEXT DEFAULT 'all';
        ALTER TABLE surveys ADD COLUMN IF NOT EXISTS target_id TEXT;
        ALTER TABLE surveys ADD COLUMN IF NOT EXISTS deadline TEXT;
        ALTER TABLE surveys ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN DEFAULT false;
        ALTER TABLE surveys ADD COLUMN IF NOT EXISTS frequency TEXT DEFAULT 'مرة واحدة';
        ALTER TABLE surveys ADD COLUMN IF NOT EXISTS auto_reminder BOOLEAN DEFAULT true;
        ALTER TABLE surveys ADD COLUMN IF NOT EXISTS fields_needed TEXT;
        ALTER TABLE surveys ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'نشط';
        DO $$ BEGIN ALTER TABLE surveys ALTER COLUMN title DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE surveys ALTER COLUMN description DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE surveys ALTER COLUMN created_at DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;

        -- 10. Soldier Requests
        CREATE TABLE IF NOT EXISTS soldier_requests (
          id TEXT PRIMARY KEY,
          survey_id TEXT,
          soldier_id TEXT,
          soldier_name TEXT,
          soldier_rank TEXT,
          military_number TEXT,
          unit_id TEXT,
          request_type TEXT,
          title TEXT,
          description TEXT,
          proposed_data TEXT,
          attachments TEXT,
          status TEXT DEFAULT 'new',
          rejection_reason TEXT,
          review_notes TEXT,
          history_logs TEXT,
          submitted_at TEXT,
          reviewed_at TEXT,
          reviewed_by TEXT
        );
        ALTER TABLE soldier_requests ADD COLUMN IF NOT EXISTS survey_id TEXT;
        ALTER TABLE soldier_requests ADD COLUMN IF NOT EXISTS soldier_name TEXT;
        ALTER TABLE soldier_requests ADD COLUMN IF NOT EXISTS soldier_rank TEXT;
        ALTER TABLE soldier_requests ADD COLUMN IF NOT EXISTS military_number TEXT;
        ALTER TABLE soldier_requests ADD COLUMN IF NOT EXISTS unit_id TEXT;
        ALTER TABLE soldier_requests ADD COLUMN IF NOT EXISTS proposed_data TEXT;
        ALTER TABLE soldier_requests ADD COLUMN IF NOT EXISTS attachments TEXT;
        ALTER TABLE soldier_requests ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
        ALTER TABLE soldier_requests ADD COLUMN IF NOT EXISTS review_notes TEXT;
        ALTER TABLE soldier_requests ADD COLUMN IF NOT EXISTS history_logs TEXT;
        ALTER TABLE soldier_requests ADD COLUMN IF NOT EXISTS submitted_at TEXT;
        DO $$ BEGIN ALTER TABLE soldier_requests ALTER COLUMN soldier_id DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldier_requests ALTER COLUMN soldier_name DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldier_requests ALTER COLUMN request_type DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldier_requests ALTER COLUMN title DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldier_requests ALTER COLUMN description DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldier_requests ALTER COLUMN submitted_at DROP NOT NULL; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldier_requests DROP CONSTRAINT IF EXISTS soldier_requests_soldier_id_fkey; EXCEPTION WHEN OTHERS THEN NULL; END $$;
        DO $$ BEGIN ALTER TABLE soldier_requests DROP CONSTRAINT IF EXISTS soldier_requests_survey_id_fkey; EXCEPTION WHEN OTHERS THEN NULL; END $$;
      `);
      console.log('[PostgreSQL Schema] Initialized/verified tables in PostgreSQL database successfully.');
    } finally {
      client.release();
    }
  } catch (err: any) {
    console.warn('[PostgreSQL Schema] Table check notice:', err?.message || err);
  }
}

if (pool) {
  initPostgresTables(pool).catch(() => {});
}

// Proxies for resilient query execution with seamless fallback
function createQueryProxy(drizzleBuilder: any, memoryBuilder: any): any {
  let dBuilder = drizzleBuilder;
  let mBuilder = memoryBuilder;

  const target: any = {
    then(resolve: (val: any) => void, reject?: (reason: any) => void) {
      return this.execute().then(resolve, reject);
    },
    catch(reject: (reason: any) => void) {
      return this.execute().catch(reject);
    },
    async execute() {
      if (dBuilder) {
        try {
          return await dBuilder;
        } catch {
          // Graceful fallback to memory/Firestore store
        }
      }
      return await mBuilder.execute();
    }
  };

  return new Proxy(target, {
    get(t, prop: string | symbol) {
      if (prop in t) {
        return t[prop];
      }
      if (typeof prop === 'string') {
        return (...args: any[]) => {
          let nextD = dBuilder;
          let nextM = mBuilder;
          if (dBuilder && typeof dBuilder[prop] === 'function') {
            try {
              nextD = dBuilder[prop](...args);
            } catch {
              nextD = null;
            }
          }
          if (mBuilder && typeof mBuilder[prop] === 'function') {
            try {
              nextM = mBuilder[prop](...args);
            } catch {
              // ignore
            }
          }
          return createQueryProxy(nextD, nextM);
        };
      }
      return undefined;
    }
  });
}

function createInsertProxy(drizzleBuilder: any, memoryBuilder: any): any {
  let dBuilder = drizzleBuilder;
  let mBuilder = memoryBuilder;

  const target: any = {
    then(resolve: (val: any) => void, reject?: (reason: any) => void) {
      return this.execute().then(resolve, reject);
    },
    catch(reject: (reason: any) => void) {
      return this.execute().catch(reject);
    },
    async execute() {
      // Always persist to local memory / Firestore / secondary store
      try {
        await mBuilder.execute();
      } catch {
        // ignore
      }

      if (dBuilder) {
        try {
          return await dBuilder;
        } catch {
          // Handled gracefully and synced to local/Firestore storage
        }
      }
      return { count: 1 };
    }
  };

  return new Proxy(target, {
    get(t, prop: string | symbol) {
      if (prop in t) return t[prop];
      if (typeof prop === 'string') {
        return (...args: any[]) => {
          let nextD = dBuilder;
          let nextM = mBuilder;
          if (dBuilder && typeof dBuilder[prop] === 'function') {
            try { nextD = dBuilder[prop](...args); } catch { nextD = null; }
          }
          if (mBuilder && typeof mBuilder[prop] === 'function') {
            try { nextM = mBuilder[prop](...args); } catch {}
          }
          return createInsertProxy(nextD, nextM);
        };
      }
      return undefined;
    }
  });
}

function createUpdateProxy(drizzleBuilder: any, memoryBuilder: any): any {
  let dBuilder = drizzleBuilder;
  let mBuilder = memoryBuilder;

  const target: any = {
    then(resolve: (val: any) => void, reject?: (reason: any) => void) {
      return this.execute().then(resolve, reject);
    },
    catch(reject: (reason: any) => void) {
      return this.execute().catch(reject);
    },
    async execute() {
      try {
        await mBuilder.execute();
      } catch {
        // ignore
      }

      if (dBuilder) {
        try {
          return await dBuilder;
        } catch {
          // Handled gracefully and updated in memory/Firestore store
        }
      }
      return { count: 1 };
    }
  };

  return new Proxy(target, {
    get(t, prop: string | symbol) {
      if (prop in t) return t[prop];
      if (typeof prop === 'string') {
        return (...args: any[]) => {
          let nextD = dBuilder;
          let nextM = mBuilder;
          if (dBuilder && typeof dBuilder[prop] === 'function') {
            try { nextD = dBuilder[prop](...args); } catch { nextD = null; }
          }
          if (mBuilder && typeof mBuilder[prop] === 'function') {
            try { nextM = mBuilder[prop](...args); } catch {}
          }
          return createUpdateProxy(nextD, nextM);
        };
      }
      return undefined;
    }
  });
}

function createDeleteProxy(drizzleBuilder: any, memoryBuilder: any): any {
  let dBuilder = drizzleBuilder;
  let mBuilder = memoryBuilder;

  const target: any = {
    then(resolve: (val: any) => void, reject?: (reason: any) => void) {
      return this.execute().then(resolve, reject);
    },
    catch(reject: (reason: any) => void) {
      return this.execute().catch(reject);
    },
    async execute() {
      try {
        await mBuilder.execute();
      } catch {
        // ignore
      }

      if (dBuilder) {
        try {
          return await dBuilder;
        } catch {
          // Handled gracefully and deleted from memory/Firestore store
        }
      }
      return { count: 1 };
    }
  };

  return new Proxy(target, {
    get(t, prop: string | symbol) {
      if (prop in t) return t[prop];
      if (typeof prop === 'string') {
        return (...args: any[]) => {
          let nextD = dBuilder;
          let nextM = mBuilder;
          if (dBuilder && typeof dBuilder[prop] === 'function') {
            try { nextD = dBuilder[prop](...args); } catch { nextD = null; }
          }
          if (mBuilder && typeof mBuilder[prop] === 'function') {
            try { nextM = mBuilder[prop](...args); } catch {}
          }
          return createDeleteProxy(nextD, nextM);
        };
      }
      return undefined;
    }
  });
}

function createResilientDb(rawDrizzle: any, fallbackDb: any) {
  if (!rawDrizzle) return fallbackDb;

  return {
    select(fields?: any) {
      const drizzleQuery = rawDrizzle ? rawDrizzle.select(fields) : null;
      const memoryQuery = fallbackDb.select(fields);
      return createQueryProxy(drizzleQuery, memoryQuery);
    },
    insert(table: any) {
      const drizzleQuery = rawDrizzle ? rawDrizzle.insert(table) : null;
      const memoryQuery = fallbackDb.insert(table);
      return createInsertProxy(drizzleQuery, memoryQuery);
    },
    update(table: any) {
      const drizzleQuery = rawDrizzle ? rawDrizzle.update(table) : null;
      const memoryQuery = fallbackDb.update(table);
      return createUpdateProxy(drizzleQuery, memoryQuery);
    },
    delete(table: any) {
      const drizzleQuery = rawDrizzle ? rawDrizzle.delete(table) : null;
      const memoryQuery = fallbackDb.delete(table);
      return createDeleteProxy(drizzleQuery, memoryQuery);
    },
    async transaction(callback: any) {
      try {
        if (rawDrizzle && rawDrizzle.transaction) {
          return await rawDrizzle.transaction(callback);
        }
      } catch (err) {
        console.warn('[Resilient DB] Transaction failed, falling back to memory DB:', err);
      }
      return await fallbackDb.transaction(callback);
    },
    execute(query: any) {
      if (rawDrizzle && rawDrizzle.execute) {
        return rawDrizzle.execute(query).catch((err: any) => {
          console.warn('[Resilient DB] Raw execute query notification:', err?.message || err);
          return [];
        });
      }
      return Promise.resolve([]);
    }
  };
}

const rawDrizzle = isSqlConfigured && pool ? drizzle(pool, { schema }) : null;

// Export unified, resilient db
export const db: any = createResilientDb(rawDrizzle, memoryDb);



