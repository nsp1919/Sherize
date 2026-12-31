import { useEffect, useRef, useState } from 'react';
import { AlertCircle, LoaderCircle, Play } from 'lucide-react';
import { auth } from '../services/firebase';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL
  || 'https://us-central1-sherize-bpo.cloudfunctions.net/api').replace(/\/+$/, '');

function callIdFrom(recordingUrl) {
  try {
    return new URL(recordingUrl).searchParams.get('callId');
  } catch {
    return null;
  }
}

const AuthenticatedAudio = ({ callId, recordingUrl, style }) => {
  const [audioUrl, setAudioUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestController = useRef(null);
  const resolvedCallId = callId || callIdFrom(recordingUrl);

  useEffect(() => () => requestController.current?.abort(), []);

  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  const loadRecording = async () => {
    if (!resolvedCallId || loading) return;

    setLoading(true);
    setError('');
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    try {
      const user = auth.currentUser;
      if (!user) throw new Error('Please sign in again to play this recording.');

      const token = await user.getIdToken();
      const response = await fetch(
        `${API_BASE_URL}/recording?callId=${encodeURIComponent(resolvedCallId)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        },
      );

      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || 'Recording could not be loaded.');
      }

      setAudioUrl(URL.createObjectURL(await response.blob()));
    } catch (loadError) {
      if (loadError.name === 'AbortError') return;
      setError(loadError.message || 'Recording could not be loaded.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  if (!resolvedCallId) {
    return <span style={{ color: '#94a3b8' }}>Unavailable</span>;
  }

  if (audioUrl) {
    return <audio controls autoPlay preload="metadata" src={audioUrl} style={style} />;
  }

  return (
    <button
      type="button"
      onClick={loadRecording}
      disabled={loading}
      title={error || 'Play call recording'}
      aria-label={error ? `Retry recording: ${error}` : 'Play call recording'}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
        minWidth: 92, height: 30, padding: '0 10px', borderRadius: 6,
        border: `1px solid ${error ? '#fecaca' : '#bfdbfe'}`,
        background: error ? '#fef2f2' : '#eff6ff',
        color: error ? '#b91c1c' : '#1d4ed8', cursor: loading ? 'wait' : 'pointer',
        fontSize: 12, fontWeight: 600,
      }}
    >
      {loading
        ? <LoaderCircle size={14} style={{ animation: 'spin 1s linear infinite' }} />
        : error ? <AlertCircle size={14} /> : <Play size={14} fill="currentColor" />}
      {loading ? 'Loading' : error ? 'Retry' : 'Play'}
    </button>
  );
};

export default AuthenticatedAudio;