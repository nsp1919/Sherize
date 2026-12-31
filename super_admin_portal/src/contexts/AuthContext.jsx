import React, { createContext, useContext, useState, useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../services/firebase';

const AuthContext = createContext();

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        // Fetch user document to check role
        try {
          const userDoc = await getDoc(doc(db, 'users', user.uid));
          if (userDoc.exists() && userDoc.data().role === 'super_admin') {
            setIsSuperAdmin(true);
            setCurrentUser({ uid: user.uid, email: user.email, ...userDoc.data() });
          } else {
            // Not a super admin
            setIsSuperAdmin(false);
            setCurrentUser(null);
            await auth.signOut(); // Force sign out if not super admin
          }
        } catch (error) {
          // Transient error (network/Firestore hiccup) — do NOT sign the user out.
          // Keep the session; they can retry without re-entering credentials.
          console.error("Error fetching user role:", error);
          setIsSuperAdmin(false);
          setCurrentUser(null);
        }
      } else {
        setCurrentUser(null);
        setIsSuperAdmin(false);
      }
      setLoading(false);
    });

    return unsubscribe;
  }, []);

  const value = {
    currentUser,
    isSuperAdmin,
    loading
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
};
