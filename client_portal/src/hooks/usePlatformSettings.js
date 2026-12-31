import { useState, useEffect } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../services/firebase';

// Client-portal view of the global platform settings (owned by the super admin).
// Only the keys the client portal cares about are defaulted here.
const DEFAULTS = {
  // When false, the super admin has hidden all payment/budget info from clients
  // (closed-platform mode). Defaults to true so the portal stays as-is unless
  // the super admin explicitly turns it off.
  clientPaymentsVisible: true,
};

export function usePlatformSettings() {
  const [settings, setSettings] = useState(DEFAULTS);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'platform_settings', 'main'),
      (snap) => setSettings(snap.exists() ? { ...DEFAULTS, ...snap.data() } : DEFAULTS),
      () => setSettings(DEFAULTS) // on error, fall back to defaults (show as-is)
    );
    return () => unsub();
  }, []);

  return settings;
}

// Convenience: is the money/payment UI visible to this client?
export function useClientPaymentsVisible() {
  const settings = usePlatformSettings();
  return settings.clientPaymentsVisible !== false;
}
