import React from 'react';
import NovantixCredit from './NovantixCredit';

/**
 * Branded splash / loading screen shown while the auth session is being
 * restored. Displays the app logo, a spinner, and the Novantix credit.
 */
const SplashScreen = () => {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--slate-50)',
      }}
    >
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '24px',
        }}
      >
        <img
          src="/logo.png"
          alt="Sherize"
          style={{ width: '72px', height: '72px', borderRadius: '16px', objectFit: 'cover' }}
        />
        <div
          style={{
            width: '28px',
            height: '28px',
            border: '3px solid var(--slate-200)',
            borderTopColor: 'var(--color-primary)',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite',
          }}
        />
      </div>

      <div style={{ paddingBottom: '32px' }}>
        <NovantixCredit />
      </div>

      <style>{`@keyframes spin { 100% { transform: rotate(360deg); } }`}</style>
    </div>
  );
};

export default SplashScreen;
