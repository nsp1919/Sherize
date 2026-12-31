import React, { createContext, useContext, useState, useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../services/firebase';

// Roles permitted to access the admin dashboard.
const ADMIN_ROLES = ['admin', 'super_admin', 'task_review_admin', 'kyc_admin', 'payment_admin'];

const AuthContext = createContext();

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const userDoc = await getDoc(doc(db, 'users', user.uid));
          const role = userDoc.exists() ? userDoc.data().role : null;
          if (ADMIN_ROLES.includes(role)) {
            setIsAdmin(true);
            setCurrentUser({ uid: user.uid, email: user.email, ...userDoc.data() });
          } else {
            // Authenticated but not an admin — deny and sign out.
            setIsAdmin(false);
            setCurrentUser(null);
            await auth.signOut();
          }
        } catch (error) {
          console.error('Error resolving admin role:', error);
          setIsAdmin(false);
          setCurrentUser(null);
          await auth.signOut();
        }
      } else {
        setCurrentUser(null);
        setIsAdmin(false);
      }
      setLoading(false);
    });

    return unsubscribe;
  }, []);

  const value = { currentUser, isAdmin, loading };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};
