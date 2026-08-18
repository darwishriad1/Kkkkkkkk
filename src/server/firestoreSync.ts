import { adminDb } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users, soldiers, units } from '../db/schema.ts';
import { eq } from 'drizzle-orm';

export interface CloudUserRecord {
  id: string;
  name: string;
  username?: string | null;
  email?: string | null;
  password?: string | null;
  role: string;
  unitId?: string | null;
  soldierId?: string | null;
  uid?: string | null;
}

export async function syncSqlUsersToFirestore(): Promise<void> {
  try {
    if (!adminDb) return;
    const sqlUsers = await db.select().from(users);
    if (!sqlUsers || sqlUsers.length === 0) return;

    const batch = adminDb.batch();
    for (const u of sqlUsers) {
      if (!u.id) continue;
      const userRef = adminDb.collection('users').doc(u.id);
      batch.set(userRef, {
        id: u.id,
        uid: u.uid || u.id,
        name: u.name,
        username: u.username || null,
        email: u.email || null,
        password: u.password || null,
        role: u.role,
        unitId: u.unitId || null,
        soldierId: u.soldierId || null,
        updatedAt: new Date().toISOString()
      }, { merge: true });
    }
    await batch.commit();
    console.log(`[Firestore Sync] Successfully synchronized ${sqlUsers.length} users to Firebase Firestore.`);
  } catch (err: any) {
    console.warn('[Firestore Sync] Warning syncing users to Firestore:', err?.message || err);
  }
}

export async function getFirestoreUsers(): Promise<CloudUserRecord[]> {
  try {
    if (!adminDb) return [];
    const snapshot = await adminDb.collection('users').get();
    const result: CloudUserRecord[] = [];
    snapshot.forEach(doc => {
      const data = doc.data() as CloudUserRecord;
      if (data && data.id) {
        result.push(data);
      }
    });
    return result;
  } catch (err: any) {
    console.warn('[Firestore Fallback] Warning reading users from Firestore:', err?.message || err);
    return [];
  }
}
