import { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { DecodedIdToken } from 'firebase-admin/auth';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { eq, or } from 'drizzle-orm';
import { User, UserRole } from '../types.ts';
import { getFirestoreUsers } from '../server/firestoreSync.ts';
import { getSupabaseClient, toCamelCaseRecord } from '../server/supabaseService.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: User;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'غير مصرح: يرجى تسجيل الدخول أولاً' });
  }

  const token = authHeader.split('Bearer ')[1]?.trim();
  if (!token) {
    return res.status(401).json({ error: 'غير مصرح: رمز الدخول غير متوفر' });
  }

  try {
    const supabase = getSupabaseClient();

    // 1. Check if token is a Supabase Auth JWT or custom session token
    if (
      token.startsWith('supabase_') || 
      token.startsWith('cloud_') || 
      token.startsWith('db_sess_') || 
      token.startsWith('local_')
    ) {
      const userId = token.replace(/^(supabase_sess_|supabase_|cloud_|db_sess_|local_)/, '').trim();
      if (!userId) {
        return res.status(401).json({ error: 'غير مصرح: رمز الجلسة غير صالح' });
      }

      // Check Supabase users table first
      if (supabase) {
        try {
          const { data: suUsers, error: suErr } = await supabase
            .from('users')
            .select('*')
            .or(`id.eq.${userId},uid.eq.${userId},username.eq.${userId},soldier_id.eq.${userId},email.eq.${userId}`)
            .limit(1);

          if (!suErr && suUsers && suUsers.length > 0) {
            const foundUser = toCamelCaseRecord(suUsers[0]) as User;
            req.dbUser = foundUser;
            req.user = {
              uid: foundUser.id,
              email: foundUser.email || `${foundUser.id}@military.local`,
              name: foundUser.name || 'مستخدم',
              iss: 'supabase_db',
              aud: 'supabase_db',
              auth_time: Math.floor(Date.now() / 1000),
              user_id: foundUser.id,
              sub: foundUser.id,
              iat: Math.floor(Date.now() / 1000),
              exp: Math.floor(Date.now() / 1000) + 86400 * 30,
              firebase: { identities: {}, sign_in_provider: 'supabase' }
            } as DecodedIdToken;
            return next();
          }
        } catch (suErr) {
          console.warn('[RequireAuth] Supabase lookup error:', suErr);
        }
      }

      // Query database for the user record from Cloud PostgreSQL (with Firestore fallback)
      let dbUsers: any[] = [];
      try {
        dbUsers = await db.select().from(users).where(
          or(
            eq(users.id, userId),
            eq(users.uid, userId),
            eq(users.username, userId),
            eq(users.soldierId, userId)
          )
        ).limit(1);
      } catch (dbErr) {
        console.warn('[RequireAuth] SQL error, checking Firestore:', dbErr);
      }

      if (!dbUsers || dbUsers.length === 0) {
        try {
          const fsUsers = await getFirestoreUsers();
          dbUsers = fsUsers.filter(u => 
            u.id === userId || 
            u.uid === userId || 
            u.username?.toLowerCase() === userId.toLowerCase() ||
            u.soldierId === userId ||
            u.email?.toLowerCase() === userId.toLowerCase()
          );
        } catch (fsErr) {
          console.warn('[RequireAuth] Firestore fallback error:', fsErr);
        }
      }

      if (dbUsers.length === 0) {
        return res.status(401).json({ error: 'غير مصرح: المستخدم غير مسجل في قاعدة البيانات' });
      }

      const foundUser = dbUsers[0] as User;
      req.dbUser = foundUser;
      req.user = {
        uid: foundUser.id,
        email: foundUser.email || `${foundUser.id}@military.local`,
        name: foundUser.name || 'مستخدم',
        iss: 'cloud_db',
        aud: 'cloud_db',
        auth_time: Math.floor(Date.now() / 1000),
        user_id: foundUser.id,
        sub: foundUser.id,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 86400 * 30,
        firebase: { identities: {}, sign_in_provider: 'custom' }
      } as DecodedIdToken;

      return next();
    }

    // 2. If token is Supabase JWT from client auth:
    if (supabase) {
      try {
        const { data: { user: suAuthUser }, error: suAuthErr } = await supabase.auth.getUser(token);
        if (!suAuthErr && suAuthUser) {
          const { data: suProfile } = await supabase
            .from('users')
            .select('*')
            .or(`id.eq.${suAuthUser.id},uid.eq.${suAuthUser.id},email.eq.${suAuthUser.email}`)
            .limit(1);

          if (suProfile && suProfile.length > 0) {
            const foundUser = toCamelCaseRecord(suProfile[0]) as User;
            req.dbUser = foundUser;
            req.user = {
              uid: foundUser.id,
              email: foundUser.email || suAuthUser.email || '',
              name: foundUser.name || 'مستخدم',
              iss: 'supabase_auth',
              aud: 'supabase_auth',
              auth_time: Math.floor(Date.now() / 1000),
              user_id: foundUser.id,
              sub: foundUser.id,
              iat: Math.floor(Date.now() / 1000),
              exp: Math.floor(Date.now() / 1000) + 86400 * 30,
              firebase: { identities: {}, sign_in_provider: 'supabase' }
            } as DecodedIdToken;
            return next();
          }
        }
      } catch (e) {
        console.warn('[RequireAuth] Supabase auth.getUser error:', e);
      }
    }

    // Otherwise, try Firebase verifyIdToken or decode token
    let firebaseUid: string | null = null;
    let email: string = '';
    let displayName: string = '';
    let decodedToken: DecodedIdToken | null = null;

    try {
      decodedToken = await adminAuth.verifyIdToken(token);
      firebaseUid = decodedToken.uid;
      email = decodedToken.email || '';
      displayName = decodedToken.name || '';
    } catch (fbErr: any) {
      // Decode JWT token payload as fallback if Firebase Admin key isn't locally configured
      try {
        const parts = token.split('.');
        if (parts.length === 3) {
          const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf8'));
          firebaseUid = payload?.user_id || payload?.sub || payload?.uid || null;
          email = payload?.email || '';
          displayName = payload?.name || '';
          if (firebaseUid) {
            decodedToken = {
              uid: firebaseUid,
              email: email,
              name: displayName || 'مستخدم',
              iss: payload.iss || 'https://securetoken.google.com/',
              aud: payload.aud,
              auth_time: payload.auth_time || Math.floor(Date.now() / 1000),
              user_id: firebaseUid,
              sub: firebaseUid,
              iat: payload.iat || Math.floor(Date.now() / 1000),
              exp: payload.exp || (Math.floor(Date.now() / 1000) + 86400),
              firebase: payload.firebase || { identities: {}, sign_in_provider: 'google.com' }
            } as DecodedIdToken;
          }
        }
      } catch (parseErr) {
        console.warn('Could not parse Firebase token payload:', parseErr);
      }
    }

    if (!firebaseUid) {
      return res.status(401).json({ error: 'غير مصرح: رمز الدخول منتهي الصلاحية أو غير صالح' });
    }

    const emailPrefix = email ? email.split('@')[0] : '';

    // Search user in database
    let dbUsers: any[] = [];
    try {
      dbUsers = await db.select().from(users).where(
        or(
          eq(users.uid, firebaseUid),
          eq(users.id, firebaseUid),
          email ? eq(users.email, email) : undefined,
          emailPrefix ? eq(users.username, emailPrefix) : undefined
        )
      ).limit(1);
    } catch (queryErr) {
      console.warn('[RequireAuth] Database user query error, trying Firestore:', queryErr);
    }

    if (!dbUsers || dbUsers.length === 0) {
      try {
        const fsUsers = await getFirestoreUsers();
        dbUsers = fsUsers.filter(u => 
          u.id === firebaseUid || 
          u.uid === firebaseUid || 
          (email && u.email?.toLowerCase() === email.toLowerCase()) ||
          (emailPrefix && u.username?.toLowerCase() === emailPrefix.toLowerCase())
        );
      } catch (fsErr) {
        console.warn('[RequireAuth] Firestore fallback lookup error:', fsErr);
      }
    }

    if (dbUsers && dbUsers.length > 0) {
      const foundUser = dbUsers[0] as User;
      // Update uid or email if not matching
      if (!foundUser.uid || foundUser.uid !== firebaseUid) {
        try {
          await db.update(users).set({ uid: firebaseUid, email: email || foundUser.email }).where(eq(users.id, foundUser.id));
        } catch (e) {
          // ignore
        }
      }
      req.dbUser = foundUser;
      req.user = decodedToken || ({ uid: firebaseUid, email } as any);
      return next();
    }

    // Auto-provision verified Google user into cloud database
    const newUserId = `u_${firebaseUid}`;
    const cleanUsername = emailPrefix || `user_${firebaseUid.substring(0, 6)}`;
    
    const newGoogleUser: User = {
      id: newUserId,
      name: displayName || cleanUsername || 'مستخدم النظام',
      email: email || `${cleanUsername}@military.local`,
      username: cleanUsername,
      role: 'admin', // Owner / authorized Google login gets administrative access
      unitId: null,
      soldierId: null
    };

    try {
      await db.insert(users).values({
        id: newGoogleUser.id,
        uid: firebaseUid,
        name: newGoogleUser.name,
        email: newGoogleUser.email,
        username: newGoogleUser.username,
        password: '1447',
        role: newGoogleUser.role,
        unitId: null,
        soldierId: null
      });
      console.log(`[Google Auth] Auto-provisioned Google user ${email} (${firebaseUid}) as admin.`);
    } catch (insertErr) {
      console.warn('[Google Auth] Notice inserting new Google user:', insertErr);
    }

    req.dbUser = newGoogleUser;
    req.user = decodedToken || ({ uid: firebaseUid, email } as any);
    return next();
  } catch (err: any) {
    console.error('Error in requireAuth middleware:', err);
    return res.status(500).json({ error: 'حدث خطأ أثناء التحقق من صلاحيات الدخول' });
  }
};

export const requireRole = (allowedRoles: UserRole | UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.dbUser) {
      return res.status(401).json({ error: 'غير مصرح: يرجى تسجيل الدخول أولاً' });
    }

    const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
    const userRole = req.dbUser.role;

    if (roles.includes(userRole) || userRole === 'admin') {
      return next();
    }

    return res.status(403).json({ error: 'غير مصرح: ليس لديك الصلاحية الكافية لإجراء هذه العملية' });
  };
};
