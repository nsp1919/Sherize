import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';

// Same Firebase project as the rest of the Sherize apps.
const firebaseConfig = {
  apiKey: 'AIzaSyCrHTxLg2USbEkmBj41mN9U88zcrTBM1V0',
  authDomain: 'sherize-bpo.firebaseapp.com',
  projectId: 'sherize-bpo',
  storageBucket: 'sherize-bpo.firebasestorage.app',
  messagingSenderId: '1008144551131',
  appId: '1:1008144551131:web:b48994be5a8d14475e90fe',
  measurementId: 'G-W6SJQTEJM3',
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const functions = getFunctions(app);
export default app;
