import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../services/firebase';
import { DEVELOPER_EMAILS, DEVELOPER_ROLE } from '../config';

const AuthContext = createContext();
export const useAuth = () => useContext(AuthContext);

const isDeveloperEmail = (email) =>
  DEVELOPER_EMAILS.includes((email || '').trim().toLowerCase());

/**
 * Developer identity requires BOTH the hardcoded email anchor AND a Firestore
 * `users/{uid}.role === 'developer'` — same rule as the Flutter app.
 */
async function verifyDeveloper(user) {
  try {
    if (!isDeveloperEmail(user.email)) {
      return false;
    }
    const snap = await getDoc(doc(db, 'users', user.uid));
    return (
      snap.exists() &&
      (snap.data().role || '').toString().toLowerCase() === DEVELOPER_ROLE
    );
  } catch {
    return false;
  }
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isDeveloper, setIsDeveloper] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (u) {
        const dev = await verifyDeveloper(u);
        // Force a fresh token so a newly-granted 'developer' custom claim is
        // picked up without requiring a manual re-login.
        if (dev) {
          try {
            await u.getIdToken(true);
          } catch {
            /* ignore */
          }
        }
        setUser(u);
        setIsDeveloper(dev);
      } else {
        setUser(null);
        setIsDeveloper(false);
      }
      setLoading(false);
    });
    return unsub;
  }, []);

  const login = async (email, password) => {
    if (!isDeveloperEmail(email)) {
      return 'Access denied.';
    }
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      const dev = await verifyDeveloper(cred.user);
      if (!dev) {
        await signOut(auth);
        return 'Access denied.';
      }
      // Refresh the token so the developer custom claim is present for
      // Firestore rule checks (analytics reads, credit writes).
      try {
        await cred.user.getIdToken(true);
      } catch {
        /* ignore */
      }
      return null;
    } catch (e) {
      if (e.code === 'auth/too-many-requests') {
        return 'Too many attempts. Please try later.';
      }
      if (e.code === 'auth/network-request-failed') {
        return 'No internet connection.';
      }
      return 'Invalid credentials.';
    }
  };

  const resetPassword = async (email) => {
    if (!isDeveloperEmail(email)) {
      return 'Access denied.';
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
      return null;
    } catch (e) {
      if (e.code === 'auth/too-many-requests') {
        return 'Too many attempts. Please try later.';
      }
      if (e.code === 'auth/network-request-failed') {
        return 'No internet connection.';
      }
      return 'Unable to send reset email.';
    }
  };

  const logout = () => signOut(auth);

  return (
    <AuthContext.Provider
      value={{ user, isDeveloper, loading, login, resetPassword, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
};
