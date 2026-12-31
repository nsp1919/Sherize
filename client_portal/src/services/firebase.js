import { initializeApp } from "firebase/app";
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, connectAuthEmulator } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { getStorage, connectStorageEmulator } from "firebase/storage";
import { getFunctions, connectFunctionsEmulator } from "firebase/functions";

const firebaseConfig = {
  apiKey: "AIzaSyCrHTxLg2USbEkmBj41mN9U88zcrTBM1V0",
  authDomain: "sherize-bpo.firebaseapp.com",
  projectId: "sherize-bpo",
  storageBucket: "sherize-bpo.firebasestorage.app",
  messagingSenderId: "1008144551131",
  appId: "1:1008144551131:web:b48994be5a8d14475e90fe",
  measurementId: "G-W6SJQTEJM3"
};

if (import.meta.env.VITE_USE_EMULATOR === 'true') {
  Object.assign(firebaseConfig, {
    apiKey: 'demo-only',
    projectId: 'demo-sherize-workflow',
    authDomain: 'demo-sherize-workflow.firebaseapp.com',
    storageBucket: 'demo-sherize-workflow.appspot.com',
  });
}

const app = initializeApp(firebaseConfig);

// Pin persistence to local storage so sessions survive reloads/idle and never auto-logout.
// Falls back from IndexedDB to localStorage if IndexedDB is unavailable.
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
});
export const db = getFirestore(app);
export const storage = getStorage(app);
export const functions = getFunctions(app);

// Connect to local Firebase Emulators when VITE_USE_EMULATOR=true
// Run: cd human_bpo && npm run serve  (starts auth + functions emulators)
if (import.meta.env.VITE_USE_EMULATOR === 'true') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
}

export default app;
