import React, { useState, useEffect, useRef } from 'react';
import {
  collection, query, onSnapshot, doc, updateDoc, deleteDoc,
  addDoc, setDoc, getDoc, getDocs, writeBatch, serverTimestamp,
  where, getCountFromServer, limit
} from 'firebase/firestore';
import { auth, db, functions } from '../services/firebase';
import { httpsCallable } from 'firebase/functions';
import {
  Search, Plus, PauseCircle, PlayCircle, AlertCircle, X,
  Loader, Upload, FileSpreadsheet, ChevronDown, ChevronUp,
  CheckCircle, Users, Download, Trash2, Eye, Zap, UserMinus
} from 'lucide-react';
import { createPortal } from 'react-dom';
import { leadStateInfo } from './TaskManagement.status';

// Firestore Timestamp (seconds/toDate), string, Date, or missing -> "Not recorded".
function formatDate(ts) {
  if (ts == null || ts === '') return 'Not recorded';
  const d = typeof ts.toDate === 'function' ? ts.toDate()
    : typeof ts.seconds === 'number' ? new Date(ts.seconds * 1000) : new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Not recorded';
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

// Server-authoritative re-sync of a campaign's lead counts. Repairs a stale
// marketplace "per worker" count on existing tasks (sets it to the live number
// of available/pending leads).
const syncCampaignLeadCountsFn = httpsCallable(functions, 'syncCampaignLeadCounts');

// Revokes a task from one employee while keeping their already-completed leads;
// only the unfinished leads they still hold are released back to the pool.
const revokeTaskAssignmentFn = httpsCallable(functions, 'revokeTaskAssignment');
const manageTeamCampaignFn = httpsCallable(functions, 'manageTeamCampaign');

// ─── Constants ────────────────────────────────────────────────────────────────────
const STATUS_BADGE = {
  active: 'badge-success',
  pending_team_leader: 'badge-warning',
  paused: 'badge-warning',
  completed: 'badge-neutral',
  draft: 'badge-neutral',
};

const SAMPLE_CSV = `name,phone,email,notes
Rajesh Kumar,9876543210,rajesh@example.com,VIP lead
Priya Sharma,8765432109,,Callback requested
Ajay Singh,7654321098,ajay@example.com,
Sunita Patel,6543210987,,Hot lead`;

// Generate a short, human-friendly campaign code (CMP-XXXX) so raw Firestore
// document IDs are never shown to users. Verified unique with bounded retries.
async function generateUniqueCampaignCode() {
  for (let i = 0; i < 8; i++) {
    const code = `CMP-${Math.floor(1000 + Math.random() * 9000)}`;
    const dup = await getDocs(query(collection(db, 'campaigns'), where('campaignCode', '==', code), limit(1)));
    if (dup.empty) return code;
  }
  // ponytail: 4-digit space nearly exhausted — widen to 6 digits to stay unique.
  return `CMP-${Math.floor(100000 + Math.random() * 900000)}`;
}

// Friendly task code (TSK-XXXX) shown in the UI instead of the raw composite
// document ID. Verified unique against existing tasks with bounded retries.
async function generateUniqueTaskCode() {
  for (let i = 0; i < 8; i++) {
    const code = `TSK-${Math.floor(1000 + Math.random() * 9000)}`;
    const dup = await getDocs(query(collection(db, 'tasks'), where('taskCode', '==', code), limit(1)));
    if (dup.empty) return code;
  }
  // ponytail: 4-digit space nearly exhausted — widen to 6 digits to stay unique.
  return `TSK-${Math.floor(100000 + Math.random() * 900000)}`;
}

// ─── CSV Parser ───────────────────────────────────────────────────────────────
function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) throw new Error('CSV must have a header row and at least one data row.');

  // Normalize headers
  const rawHeaders = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/\s+/g, '_'));
  
  // Find required columns
  const phoneIdx = rawHeaders.findIndex(h => ['phone', 'mobile', 'contact', 'phone_number', 'mobile_number'].includes(h));
  const nameIdx  = rawHeaders.findIndex(h => ['name', 'full_name', 'customer_name', 'client_name'].includes(h));
  const emailIdx = rawHeaders.findIndex(h => ['email', 'email_address', 'mail'].includes(h));
  const notesIdx = rawHeaders.findIndex(h => ['notes', 'note', 'remarks', 'comment', 'comments'].includes(h));

  if (phoneIdx === -1) throw new Error('CSV must have a "phone" column (also accepts: mobile, contact, phone_number).');

  const leads = [];
  const errors = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // Simple CSV column split (handles quoted fields)
    const cols = splitCSVLine(line);

    const phone = (cols[phoneIdx] || '').trim().replace(/\D/g, ''); // digits only
    const name  = nameIdx  >= 0 ? (cols[nameIdx]  || '').trim() : '';
    const email = emailIdx >= 0 ? (cols[emailIdx] || '').trim() : '';
    const notes = notesIdx >= 0 ? (cols[notesIdx] || '').trim() : '';

    if (!phone || phone.length < 10) {
      errors.push(`Row ${i + 1}: Invalid phone number "${cols[phoneIdx] || ''}"`);
      continue;
    }

    leads.push({ name: name || 'Unknown', phone, email, notes, _row: i + 1 });
  }

  return { leads, errors };
}

function splitCSVLine(line) {
  const result = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { inQuote = !inQuote; continue; }
    if (ch === ',' && !inQuote) { result.push(cur); cur = ''; continue; }
    cur += ch;
  }
  result.push(cur);
  return result;
}

// ─── Lead Upload Modal ────────────────────────────────────────────────────────
const LeadUploadModal = ({ campaign, onClose, teamLeader = false, portalTarget = document.body }) => {
  const currentUser = auth.currentUser;
  const fileRef = useRef();
  const uploadAttempt = useRef(null);
  const [stage, setStage] = useState('upload'); // upload | preview | uploading | done
  const [dragOver, setDragOver] = useState(false);
  const [parsedLeads, setParsedLeads] = useState([]);
  const [parseErrors, setParseErrors] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [uploadedCount, setUploadedCount] = useState(0);
  const [existingCount, setExistingCount] = useState(null);
  const [subTasksCount, setSubTasksCount] = useState(1);

  // Fetch existing lead count for this campaign
  useEffect(() => {
    getCountFromServer(
      query(collection(db, 'campaign_leads'), where('campaignId', '==', campaign.id))
    ).then(snap => setExistingCount(snap.data().count)).catch(() => setExistingCount(null));
  }, [campaign.id]);

  const processFile = (file) => {
    if (!file) return;
    if (!file.name.match(/\.(csv|txt)$/i)) {
      setUploadError('Please upload a CSV file (.csv or .txt).');
      return;
    }
    setUploadError('');
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const { leads, errors } = parseCSV(e.target.result);
        setParsedLeads(leads);
        setParseErrors(errors);
        setSubTasksCount(Math.max(1, Math.ceil(leads.length / 20)));
        setStage('preview');
      } catch (err) {
        setUploadError(err.message);
      }
    };
    reader.readAsText(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    processFile(e.dataTransfer.files[0]);
  };

  const handleUpload = async () => {
    if (parsedLeads.length === 0) return;
    setStage('uploading');
    setUploadError('');
    const batchId = `upload_${Date.now()}`;
    const CHUNK = 400; // stay under 500 Firestore batch limit
    let uploaded = 0;

    try {
      // Split the uploaded leads across the requested number of subtasks
      // (round-robin), so each task owns an exclusive, evenly-sized share.
      const chunks = Array.from({ length: subTasksCount }, () => []);
      parsedLeads.forEach((lead, i) => chunks[i % subTasksCount].push(lead));
      const validChunks = chunks.filter((c) => c.length > 0);

      if (teamLeader) {
        const fingerprint = JSON.stringify([campaign.id, parsedLeads, subTasksCount]);
        if (uploadAttempt.current && uploadAttempt.current.fingerprint !== fingerprint) {
          throw new Error('An upload was already started. Retry with the same file and subtask count, or close this dialog before starting another upload.');
        }
        if (!uploadAttempt.current) uploadAttempt.current = { fingerprint, id: crypto.randomUUID() };
        const attemptId = uploadAttempt.current.id;
        for (let taskIndex = 0; taskIndex < validChunks.length; taskIndex += 1) {
          const taskLeads = validChunks[taskIndex];
          for (let offset = 0; offset < taskLeads.length; offset += 200) {
            const leads = taskLeads.slice(offset, offset + 200).map(({ name, phone, email, notes }) => ({ name, phone, email, notes }));
            await manageTeamCampaignFn({
              action: 'importTaskLeads', campaignId: campaign.id, leads,
              taskRequestId: `${attemptId}_${taskIndex}`,
              requestId: `${attemptId}_${taskIndex}_${offset}`,
            });
            uploaded += leads.length;
            setUploadedCount(uploaded);
            setUploadProgress(Math.round(uploaded / parsedLeads.length * 100));
          }
        }
        setStage('done');
        return;
      }

      // Pre-create a task ref + unique code for each non-empty chunk. Leads are
      // then tagged with their task's id so a worker who accepts a task only
      // ever sees that task's leads (no cross-task overlap).
      const usedCodes = new Set();
      const taskDefs = [];
      for (const chunk of validChunks) {
        let taskCode = await generateUniqueTaskCode();
        while (usedCodes.has(taskCode)) taskCode = await generateUniqueTaskCode();
        usedCodes.add(taskCode);
        taskDefs.push({ taskRef: doc(collection(db, 'tasks')), taskCode, chunk });
      }

      // 1. Create the task documents (totalLeads = that task's real share).
      const taskBatch = writeBatch(db);
      for (const { taskRef, taskCode, chunk } of taskDefs) {
        taskBatch.set(taskRef, {
          title: campaign.name || campaign.title || 'Untitled Task',
          clientName: campaign.clientName || 'Sherize Direct',
          campaignId: campaign.id,
          taskCode,
          description: campaign.description || '',
          payout: Number(campaign.payout || 0),
          totalLeads: chunk.length,
          totalSlots: 1,
          remainingSlots: 1,
          priority: 'medium',
          status: 'pending_team_leader',
          requiresAdminApproval: true,
          createdBy: currentUser?.uid || '',
          createdAt: serverTimestamp(),
        });
      }
      await taskBatch.commit();

      // 2. Write the leads, each tagged with its owning task's id.
      for (const { taskRef, chunk } of taskDefs) {
        for (let i = 0; i < chunk.length; i += CHUNK) {
          const slice = chunk.slice(i, i + CHUNK);
          const batch = writeBatch(db);
          slice.forEach((lead) => {
            const ref = doc(collection(db, 'campaign_leads'));
            batch.set(ref, {
              campaignId: campaign.id,
              campaignName: campaign.name || campaign.title || '',
              taskId: taskRef.id,
              name: lead.name,
              phone: lead.phone,
              email: lead.email || '',
              notes: lead.notes || '',
              status: 'pending',
              assignedTo: null,
              assignedAt: null,
              completedAt: null,
              uploadBatch: batchId,
              uploadedBy: currentUser?.uid || '',
              createdAt: serverTimestamp(),
            });
          });
          await batch.commit();
          uploaded += slice.length;
          setUploadProgress(Math.round((uploaded / parsedLeads.length) * 100));
          setUploadedCount(uploaded);
        }
      }

      // 3. Update the campaign's total lead count.
      try {
        await updateDoc(doc(db, 'campaigns', campaign.id), {
          leadCount: (campaign.leadCount || 0) + parsedLeads.length,
          lastUploadedAt: serverTimestamp(),
        });
      } catch { /* non-critical */ }

      setStage('done');
    } catch (err) {
      console.error('Upload error:', err);
      setUploadError(`Upload failed: ${err.message}`);
      setStage('preview');
    }
  };

  const downloadSample = () => {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample_leads.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return createPortal(
    <div
      onClick={(e) => { if (e.target === e.currentTarget && stage !== 'uploading') onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(10,15,30,0.9)', backdropFilter: 'blur(8px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div className="glass-panel" style={{
        width: '100%', maxWidth: '680px', padding: '36px',
        maxHeight: 'calc(100vh - 48px)', overflowY: 'auto'
      }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
              <FileSpreadsheet size={22} color="var(--accent-primary)" />
              <h2 style={{ margin: 0 }}>Upload Lead Sheet</h2>
            </div>
            <p style={{ margin: 0, fontSize: '13px' }}>
              Campaign: <strong style={{ color: 'var(--text-primary)' }}>{campaign.name || campaign.title}</strong>
              {existingCount !== null && (
                <span style={{ marginLeft: '12px', color: 'var(--text-tertiary)' }}>
                  · {existingCount.toLocaleString()} existing leads
                </span>
              )}
            </p>
          </div>
          {stage !== 'uploading' && (
            <button className="btn-icon" onClick={onClose}><X size={20} /></button>
          )}
        </div>

        {/* ── Stage: Upload ── */}
        {stage === 'upload' && (
          <div>
            {uploadError && (
              <div style={{
                marginBottom: '16px', padding: '12px 16px', borderRadius: '8px',
                background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)',
                color: '#EF4444', fontSize: '13px', display: 'flex', gap: '8px'
              }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{uploadError}</span>
              </div>
            )}

            {/* Drop Zone */}
            <div
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              onClick={() => fileRef.current?.click()}
              style={{
                border: `2px dashed ${dragOver ? 'var(--accent-primary)' : 'var(--border-primary)'}`,
                borderRadius: '12px',
                padding: '48px 24px',
                textAlign: 'center',
                cursor: 'pointer',
                background: dragOver ? 'var(--accent-soft)' : 'var(--fill-subtle)',
                transition: 'all 0.2s ease',
                marginBottom: '24px'
              }}
            >
              <Upload size={36} color={dragOver ? 'var(--accent-primary)' : 'var(--text-tertiary)'}
                style={{ margin: '0 auto 12px' }} />
              <div style={{ fontWeight: 600, fontSize: '15px', color: 'var(--text-primary)', marginBottom: '6px' }}>
                Drop your CSV file here, or click to browse
              </div>
              <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                Supports .csv and .txt files · No size limit
              </div>
              <input
                ref={fileRef} type="file" accept=".csv,.txt"
                style={{ display: 'none' }}
                onChange={(e) => processFile(e.target.files[0])}
              />
            </div>

            {/* Column Guide */}
            <div className="glass-panel" style={{ padding: '16px 20px', marginBottom: '20px' }}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '10px' }}>
                📋 Required CSV Format
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                {[
                  { col: 'phone', req: true, desc: 'Mobile number (10 digits)' },
                  { col: 'name', req: false, desc: 'Customer full name' },
                  { col: 'email', req: false, desc: 'Email address' },
                  { col: 'notes', req: false, desc: 'Agent notes / remarks' },
                ].map(({ col, req, desc }) => (
                  <div key={col} style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    <code style={{
                      color: req ? 'var(--accent-primary)' : 'var(--text-primary)',
                      background: 'var(--accent-soft)', padding: '1px 6px', borderRadius: '4px'
                    }}>{col}</code>
                    {req && <span style={{ color: 'var(--danger)', marginLeft: '2px' }}>*</span>}
                    <span style={{ marginLeft: '6px' }}>{desc}</span>
                  </div>
                ))}
              </div>
            </div>

            <button onClick={downloadSample} className="btn btn-secondary" style={{ width: '100%', justifyContent: 'center' }}>
              <Download size={16} />
              Download Sample CSV Template
            </button>
          </div>
        )}

        {/* ── Stage: Preview ── */}
        {stage === 'preview' && (
          <div>
            {/* Stats Row */}
            <div style={{ display: 'flex', gap: '12px', marginBottom: '20px' }}>
              <div style={{
                flex: 1, padding: '16px', borderRadius: '10px',
                background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.2)',
                textAlign: 'center'
              }}>
                <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--success)' }}>
                  {parsedLeads.length.toLocaleString()}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  Valid leads
                </div>
              </div>
              {parseErrors.length > 0 && (
                <div style={{
                  flex: 1, padding: '16px', borderRadius: '10px',
                  background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)',
                  textAlign: 'center'
                }}>
                  <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--danger)' }}>
                    {parseErrors.length}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                    Skipped rows
                  </div>
                </div>
              )}
            </div>

            {/* Parse errors */}
            {parseErrors.length > 0 && (
              <div style={{
                marginBottom: '16px', padding: '12px 16px', borderRadius: '8px',
                background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.2)',
                fontSize: '12px', color: 'var(--warning)', maxHeight: '100px', overflowY: 'auto'
              }}>
                {parseErrors.slice(0, 5).map((e, i) => <div key={i}>⚠ {e}</div>)}
                {parseErrors.length > 5 && <div>…and {parseErrors.length - 5} more</div>}
              </div>
            )}

            {/* Preview table */}
            <div style={{
              borderRadius: '10px', border: '1px solid var(--border-color)',
              overflow: 'hidden', maxHeight: '260px', overflowY: 'auto', marginBottom: '24px'
            }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: 'var(--fill-subtle)', position: 'sticky', top: 0 }}>
                    {['#', 'Name', 'Phone', 'Email', 'Notes'].map(h => (
                      <th key={h} style={{
                        padding: '10px 14px', textAlign: 'left', fontSize: '11px',
                        fontWeight: 600, color: 'var(--text-secondary)',
                        textTransform: 'uppercase', letterSpacing: '0.05em',
                        borderBottom: '1px solid var(--border-color)'
                      }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parsedLeads.slice(0, 50).map((lead, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid var(--border-color)' }}>
                      <td style={{ padding: '8px 14px', fontSize: '12px', color: 'var(--text-tertiary)' }}>{lead._row}</td>
                      <td style={{ padding: '8px 14px', fontSize: '13px', color: 'var(--text-primary)' }}>{lead.name}</td>
                      <td style={{ padding: '8px 14px', fontSize: '13px', color: 'var(--accent-primary)', fontFamily: 'monospace' }}>{lead.phone}</td>
                      <td style={{ padding: '8px 14px', fontSize: '12px', color: 'var(--text-secondary)' }}>{lead.email || '—'}</td>
                      <td style={{ padding: '8px 14px', fontSize: '12px', color: 'var(--text-secondary)' }}>{lead.notes || '—'}</td>
                    </tr>
                  ))}
                  {parsedLeads.length > 50 && (
                    <tr>
                      <td colSpan={5} style={{ padding: '12px 14px', color: 'var(--text-tertiary)', fontSize: '12px', textAlign: 'center' }}>
                        + {(parsedLeads.length - 50).toLocaleString()} more rows (not shown in preview)
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {uploadError && (
              <div style={{
                marginBottom: '16px', padding: '12px 16px', borderRadius: '8px',
                background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)',
                color: '#EF4444', fontSize: '13px'
              }}>
                {uploadError}
              </div>
            )}

            {/* Sub-tasks input */}
            <div style={{ marginBottom: '24px', padding: '16px', borderRadius: '8px', background: 'var(--fill-subtle)', border: '1px solid var(--border-color)' }}>
              <div style={{ marginBottom: '8px', fontSize: '13px', fontWeight: 600 }}>Create Sub-Tasks</div>
              <p style={{ margin: '0 0 12px 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
                Divide these {parsedLeads.length} leads into smaller tasks for employees. (Recommended: ~20 leads per task)
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <input 
                  type="number" 
                  min="1" 
                  className="input-field" 
                  style={{ width: '100px', margin: 0 }}
                  value={subTasksCount}
                  onChange={(e) => setSubTasksCount(Math.max(1, parseInt(e.target.value) || 1))}
                />
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  ≈ {Math.ceil(parsedLeads.length / subTasksCount)} leads per sub-task
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                onClick={() => { setStage('upload'); setParsedLeads([]); setParseErrors([]); }}
                className="btn btn-secondary" style={{ flex: '0 0 auto' }}
              >
                ← Re-upload
              </button>
              <button
                onClick={handleUpload}
                disabled={parsedLeads.length === 0}
                className="btn btn-primary"
                style={{ flex: 1, justifyContent: 'center' }}
              >
                <Upload size={16} />
                Upload {parsedLeads.length.toLocaleString()} Leads to Campaign
              </button>
            </div>
          </div>
        )}

        {/* ── Stage: Uploading ── */}
        {stage === 'uploading' && (
          <div style={{ textAlign: 'center', padding: '24px 0' }}>
            <div style={{
              width: '64px', height: '64px', borderRadius: '50%',
              background: 'var(--accent-soft)', display: 'flex',
              alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px'
            }}>
              <Loader size={28} color="var(--accent-primary)" style={{ animation: 'spin 1s linear infinite' }} />
            </div>
            <h3 style={{ marginBottom: '6px' }}>Uploading leads…</h3>
            <p style={{ marginBottom: '24px' }}>
              {uploadedCount.toLocaleString()} of {parsedLeads.length.toLocaleString()} leads uploaded
            </p>
            {/* Progress bar */}
            <div style={{
              height: '8px', background: 'var(--bg-tertiary)', borderRadius: '8px', overflow: 'hidden'
            }}>
              <div style={{
                height: '100%', width: `${uploadProgress}%`,
                background: 'var(--accent-primary)', borderRadius: '8px',
                transition: 'width 0.3s ease'
              }} />
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text-tertiary)', marginTop: '10px' }}>
              {uploadProgress}% complete · Do not close this window
            </div>
          </div>
        )}

        {/* ── Stage: Done ── */}
        {stage === 'done' && (
          <div style={{ textAlign: 'center', padding: '24px 0' }}>
            <div style={{
              width: '64px', height: '64px', borderRadius: '50%',
              background: 'rgba(16,185,129,0.1)', display: 'flex',
              alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px'
            }}>
              <CheckCircle size={32} color="var(--success)" />
            </div>
            <h3 style={{ marginBottom: '8px', color: 'var(--success)' }}>Upload Complete!</h3>
            <p style={{ marginBottom: '24px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>{uploadedCount.toLocaleString()} leads</strong> successfully
              uploaded to <strong style={{ color: 'var(--text-primary)' }}>{campaign.name || campaign.title}</strong>.
            </p>
            <div style={{
              padding: '16px', borderRadius: '10px',
              background: 'rgba(16,185,129,0.05)', border: '1px solid rgba(16,185,129,0.15)',
              fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '24px', textAlign: 'left'
            }}>
              <div style={{ fontWeight: 600, color: 'var(--success)', marginBottom: '8px' }}>✓ What happens next</div>
              <div>• Leads are now in Firestore as <code style={{ color: 'var(--accent-primary)' }}>campaign_leads</code> with status <code>pending</code></div>
              <div style={{ marginTop: '4px' }}>• A team leader chooses marketplace visibility or assigns each subtask to selected employees</div>
              <div style={{ marginTop: '4px' }}>• Each lead is assigned one-at-a-time to prevent duplicate calls</div>
            </div>
            <button onClick={onClose} className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }}>
              Done
            </button>
          </div>
        )}
      </div>
    </div>,
    portalTarget
  );
};

// ─── Campaign Details Modal ───────────────────────────────────────────────────
function requeueScheduleInfo(lead, now) {
  if (lead.status !== 'requeue_pending' || !lead.requeueAfter) return null;
  const date = lead.requeueAfter.toDate
    ? lead.requeueAfter.toDate()
    : new Date((lead.requeueAfter.seconds || 0) * 1000);
  const remaining = Math.max(0, date.getTime() - now);
  const totalSeconds = Math.floor(remaining / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const countdown = remaining === 0
    ? 'Due now · waiting for scheduler'
    : `${days ? `${days}d ` : ''}${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const reasons = { callback: 'Callback', no_answer: 'No Answer', qa_rejected: 'QA Rejected' };
  return {
    reason: reasons[lead.requeueReason] || 'Retry',
    time: date.toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }),
    countdown,
  };
}

const CampaignDetailsModal = ({ campaign, onClose, teamLeader = false, employees = [], portalTarget = document.body }) => {
  const [leads, setLeads] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [workerMap, setWorkerMap] = useState({}); // uid -> { name, workerId }
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [assignments, setAssignments] = useState([]);
  const [assignmentsLoading, setAssignmentsLoading] = useState(true);
  const [assignmentsError, setAssignmentsError] = useState('');
  const [revoking, setRevoking] = useState('');
  const [revokeMsg, setRevokeMsg] = useState({ text: '', type: '' });
  const [now, setNow] = useState(Date.now());

  const handleResync = async () => {
    setSyncing(true);
    setSyncMsg('');
    try {
      const res = await syncCampaignLeadCountsFn({ campaignId: campaign.id });
      const pending = res?.data?.pendingLeads;
      setSyncMsg(`Synced — ${pending ?? '?'} pending lead(s) counted.`);
    } catch (e) {
      setSyncMsg(`Failed: ${e.message || e}`);
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    const q = query(collection(db, 'campaign_leads'), where('campaignId', '==', campaign.id));
    const unsub = onSnapshot(q, (snap) => {
      setLeads(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setLoading(false);
    });
    return () => unsub();
  }, [campaign.id]);

  useEffect(() => {
    if (!leads.some(lead => lead.status === 'requeue_pending')) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [leads]);

  // Tasks (subtasks) created for this campaign — surfaces each friendly TSK-XXXX id.
  useEffect(() => {
    const q = query(collection(db, 'tasks'), where('campaignId', '==', campaign.id));
    const unsub = onSnapshot(q, (snap) => {
      setTasks(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  }, [campaign.id]);

  // Employees currently holding this campaign's tasks — drives the revoke list.
  useEffect(() => {
    const q = query(collection(db, 'task_assignments'), where('campaignId', '==', campaign.id));
    const unsub = onSnapshot(q, (snap) => {
      setAssignments(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setAssignmentsLoading(false);
      setAssignmentsError('');
    }, () => {
      setAssignments([]);
      setAssignmentsLoading(false);
      setAssignmentsError('Assigned employees could not be loaded. Reopen the campaign to retry.');
    });
    return () => unsub();
  }, [campaign.id]);

  // Resolve worker UIDs (assignedTo / lastCalledBy / assignment userId) to a readable name + workerId.
  useEffect(() => {
    if (teamLeader) return undefined;
    const uids = [...new Set([
      ...leads.flatMap(l => [l.assignedTo, l.lastCalledBy]),
      ...assignments.map(a => a.userId),
    ].filter(Boolean))];
    const missing = uids.filter(uid => !(uid in workerMap));
    if (missing.length === 0) return;
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(missing.map(async (uid) => {
        try {
          const snap = await getDoc(doc(db, 'users', uid));
          const d = snap.exists() ? snap.data() : {};
          return [uid, { name: d.name || d.fullName || '', workerId: d.employeeId || d.workerId || '' }];
        } catch {
          return [uid, { name: '', workerId: '' }];
        }
      }));
      if (!cancelled) setWorkerMap(prev => ({ ...prev, ...Object.fromEntries(entries) }));
    })();
    return () => { cancelled = true; };
  }, [leads, assignments, workerMap, teamLeader, employees]);

  const workerLabel = (uid, assignment = {}) => {
    if (!uid) return '';
    const employee = teamLeader ? employees.find(item => item.id === uid) : null;
    const w = teamLeader ? { name: employee?.name || employee?.fullName, workerId: employee?.employeeId || employee?.workerId } : workerMap[uid];
    const name = [w?.name, assignment.employeeName].find(value => typeof value === 'string' && value.trim() && value !== uid);
    const employeeId = [w?.workerId, assignment.employeeId].find(value => typeof value === 'string' && value.trim() && value !== uid);
    if (name && employeeId) return `${name} (${employeeId})`;
    return name || employeeId || (w ? 'Employee details unavailable' : 'Loading employee...');
  };

  // Revoke targets come straight from the leads: an employee still holding
  // unfinished leads. Completed leads keep their holder, so they're excluded —
  // revoking never reworks finished calls.
  const HELD_LEAD_STATUSES = ['assigned', 'in_progress', 'requeue_pending'];
  const revocableHolders = Object.values(
    leads.reduce((acc, l) => {
      const uid = l.assignedTo;
      if (!uid || !HELD_LEAD_STATUSES.includes(String(l.status || '').toLowerCase())) return acc;
      const key = `${l.taskId}__${uid}`;
      acc[key] = acc[key] || { key, taskId: l.taskId, uid, held: 0 };
      acc[key].held += 1;
      return acc;
    }, {})
  );

  const handleRevoke = async (holder) => {
    const label = workerLabel(holder.uid);
    if (!window.confirm(`Revoke this task from ${label}? Completed leads stay completed — only their unfinished leads return to the pool.`)) return;
    setRevoking(holder.key);
    setRevokeMsg({ text: '', type: '' });
    try {
      const res = await revokeTaskAssignmentFn({ taskId: holder.taskId, employeeUid: holder.uid });
      const released = res?.data?.released ?? 0;
      const kept = res?.data?.kept ?? 0;
      setRevokeMsg({ text: `Revoked from ${label}. ${released} lead(s) released, ${kept} completed kept.`, type: 'success' });
    } catch (e) {
      setRevokeMsg({ text: `Failed: ${e.message || e}`, type: 'error' });
    } finally {
      setRevoking('');
    }
  };

  // Resolve a lead's raw taskId (doc id) to its friendly TSK-XXXX code.
  const taskCodeById = Object.fromEntries(tasks.map(t => [t.id, t.taskCode || '']));
  const taskById = Object.fromEntries(tasks.map(t => [t.id, t]));

  return createPortal(
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(10,15,30,0.9)', backdropFilter: 'blur(8px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '12px'
      }}
    >
      <div className="glass-panel" style={{
        width: '100%', maxWidth: '1280px', minWidth: 0, padding: '24px',
        maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px' }}>
          <div>
            <h2 style={{ margin: '0 0 8px 0' }}>{campaign.name || campaign.title}</h2>
            <div style={{ display: 'flex', gap: '16px', color: 'var(--text-secondary)', fontSize: '14px', flexWrap: 'wrap' }}>
              <span><strong>Client:</strong> {campaign.clientName || 'Sherize Direct'}</span>
              <span><strong>Payout:</strong> ₹{campaign.payout}</span>
              <span>
                <strong>Status:</strong> 
                <span className={`badge ${STATUS_BADGE[campaign.status] ?? 'badge-neutral'}`} style={{marginLeft: 6}}>
                  {campaign.status?.toUpperCase()}
                </span>
              </span>
              <span><strong>Total Leads:</strong> {campaign.leadCount || 0}</span>
              <span><strong>Created:</strong> {formatDate(campaign.createdAt)}</span>
            </div>
          </div>
          <button className="btn-icon" onClick={onClose}><X size={20} /></button>
        </div>

        <div style={{ marginBottom: '24px' }}>
          <h3 style={{ marginBottom: '8px', fontSize: '15px' }}>Campaign Instructions / Description</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '14px', margin: 0, background: 'var(--fill-subtle)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-color)', whiteSpace: 'pre-wrap' }}>
             {campaign.description || 'No description provided.'}
          </p>
        </div>

        {/* Tasks list — each subtask's friendly Task ID (TSK-XXXX) */}
        <div style={{ marginBottom: '24px' }}>
          <h3 style={{ marginBottom: '12px', fontSize: '15px' }}>Tasks ({tasks.length})</h3>
          {tasks.length === 0 ? (
            <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-secondary)', background: 'var(--fill-subtle)', borderRadius: '8px', border: '1px dashed var(--border-primary)', fontSize: '13px' }}>
              No tasks created yet. Use “Create Subtasks” to split leads into employee tasks.
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {tasks.map(t => {
                // Show the REAL number of leads assigned to this task (by taskId),
                // not the stored `totalLeads` field which can be stale or unset.
                const leadCount = leads.filter(l => l.taskId === t.id).length;
                const currentAssignments = assignments.filter(assignment => assignment.taskId === t.id &&
                  ['active', 'in_progress', 'out_of_tat_processing'].includes(assignment.status));
                return (
                <div key={t.id} role="group" aria-label={`Task ${t.taskCode || t.title || 'details'}`} style={{ display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0, maxWidth: '100%', padding: '8px 12px', borderRadius: '8px', background: 'var(--fill-subtle)', border: '1px solid var(--border-color)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--accent-primary)', fontSize: '13px' }}>
                    {t.taskCode || '(no code)'}
                  </span>
                  <span className={`badge ${STATUS_BADGE[t.status] ?? 'badge-neutral'}`}>{(t.status || '').toUpperCase()}</span>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{leadCount} leads</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', fontSize: '11px', color: 'var(--text-secondary)' }}>
                    {t.createdAt && <span>Created: {formatDate(t.createdAt)}</span>}
                    {t.distributedAt && <span>Distributed: {formatDate(t.distributedAt)}</span>}
                    {t.publishedAt && <span>Published: {formatDate(t.publishedAt)}</span>}
                  </div>
                  <div style={{ display: 'grid', gap: '4px', fontSize: '12px', overflowWrap: 'anywhere' }}>
                    <strong>Assigned employees</strong>
                    {assignmentsLoading ? <span role="status">Loading assignments...</span>
                      : assignmentsError ? <span role="alert" style={{ color: 'var(--danger)' }}>{assignmentsError}</span>
                      : currentAssignments.length ? currentAssignments.map(assignment => (
                        <span key={assignment.id}>{workerLabel(assignment.userId, assignment)} <span style={{ color: 'var(--text-secondary)' }}>({assignment.status === 'out_of_tat_processing' ? 'Expiry cleanup' : assignment.status === 'in_progress' ? 'In progress' : 'Assigned'} · {formatDate(assignment.assignedAt)} · Deadline: {formatDate(assignment.tatDeadline)})</span></span>
                      )) : <span style={{ color: 'var(--text-secondary)' }}>No current assignee</span>}
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>

        {revocableHolders.length > 0 && (
          <div style={{ marginBottom: '24px' }}>
            <h3 style={{ marginBottom: '12px', fontSize: '15px' }}>Assigned Employees ({revocableHolders.length})</h3>
            {revokeMsg.text && (
              <div style={{ marginBottom: '10px', fontSize: '13px', color: revokeMsg.type === 'error' ? 'var(--danger)' : 'var(--success)' }}>{revokeMsg.text}</div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {revocableHolders.map(h => (
                <div key={h.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '10px 14px', borderRadius: '8px', background: 'var(--fill-subtle)', border: '1px solid var(--border-color)', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '13px', color: 'var(--text-primary)', fontWeight: 600 }}>{workerLabel(h.uid)}</span>
                    <span style={{ fontFamily: 'monospace', fontSize: '12px', color: 'var(--accent-primary)' }}>{taskCodeById[h.taskId] || h.taskId}</span>
                    <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{h.held} unfinished</span>
                  </div>
                  <button
                    className="btn btn-secondary"
                    onClick={() => handleRevoke(h)}
                    disabled={revoking === h.key}
                    style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: 'var(--danger)', borderColor: 'rgba(239,68,68,0.4)' }}
                  >
                    {revoking === h.key ? <Loader size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <UserMinus size={14} />}
                    {revoking === h.key ? 'Revoking…' : 'Revoke'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', gap: '12px', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '15px' }}>Uploaded Leads Details ({leads.length})</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              {syncMsg && (
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{syncMsg}</span>
              )}
              <button className="btn btn-secondary" onClick={handleResync} disabled={syncing}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', whiteSpace: 'nowrap' }}>
                {syncing
                  ? <Loader size={14} style={{ animation: 'spin 1s linear infinite' }} />
                  : <Zap size={14} />}
                {syncing ? 'Syncing…' : 'Re-sync pending lead count'}
              </button>
            </div>
          </div>
          
          {loading ? (
             <div style={{ padding: '40px', textAlign: 'center' }}>
               <div style={{ animation: 'spin 1s linear infinite', display: 'inline-block' }}>
                 <Loader size={24} color="var(--accent-primary)" />
               </div>
             </div>
          ) : leads.length === 0 ? (
             <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-secondary)', background: 'var(--fill-subtle)', borderRadius: '8px', border: '1px dashed var(--border-primary)' }}>
                No leads uploaded for this campaign yet.
             </div>
          ) : (
             <div role="region" aria-label="Uploaded leads" tabIndex={0} style={{
               borderRadius: '8px', border: '1px solid var(--border-color)',
               maxHeight: '440px', overflow: 'auto'
              }}>
               <table style={{ width: '100%', minWidth: '1100px', borderCollapse: 'collapse' }}>
                  <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--fill-subtle)' }}>
                    <tr>
                      <th style={{ padding: '10px 14px', textAlign: 'left', fontSize: '11px', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Name</th>
                      <th style={{ padding: '10px 14px', textAlign: 'left', fontSize: '11px', color: 'var(--text-secondary)', textTransform: 'uppercase', minWidth: '220px' }}>State / Retry Schedule</th>
                      <th style={{ padding: '10px 14px', textAlign: 'left', fontSize: '11px', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Phone</th>
                      <th style={{ padding: '10px 14px', textAlign: 'left', fontSize: '11px', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Email</th>
                      <th style={{ padding: '10px 14px', textAlign: 'left', fontSize: '11px', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Notes</th>
                      <th style={{ padding: '10px 14px', textAlign: 'left', fontSize: '11px', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Task ID</th>
                      <th style={{ padding: '10px 14px', textAlign: 'left', fontSize: '11px', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Employee / Location</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leads.map(lead => {
                      const st = leadStateInfo(lead, taskById[lead.taskId], campaign.status);
                      const schedule = requeueScheduleInfo(lead, now);
                      return (
                      <tr key={lead.id} style={{ borderBottom: '1px solid var(--border-color)', verticalAlign: 'top' }}>
                        <td style={{ padding: '12px 14px', fontSize: '13px', color: 'var(--text-primary)', minWidth: '130px', maxWidth: '180px', overflowWrap: 'anywhere' }}>{lead.name || '—'}</td>
                        <td style={{ padding: '12px 14px', fontSize: '12px' }}>
                          <span className={`badge ${st.badge}`} style={{ whiteSpace: 'nowrap' }}>{st.label}</span>
                          {st.importedDate && (
                            <div style={{ marginTop: '6px', fontSize: '11px', color: 'var(--text-secondary)' }}>
                              Imported: {st.importedDate}
                            </div>
                          )}
                          {st.resultDate && (
                            <div style={{ marginTop: '4px', fontSize: '11px', color: 'var(--text-secondary)' }}>
                              {st.resultDate.label}: {st.resultDate.date}
                            </div>
                          )}
                          {schedule && (
                            <div style={{ marginTop: '8px', display: 'grid', gap: '4px', lineHeight: 1.5 }}>
                              <strong style={{ color: 'var(--text-primary)' }}>{schedule.reason}</strong>
                              <span style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{schedule.time}</span>
                              <span style={{ color: 'var(--warning)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{schedule.countdown}</span>
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '8px 14px', fontSize: '13px', color: 'var(--accent-primary)', fontFamily: 'monospace' }}>{lead.phone}</td>
                        <td style={{ padding: '8px 14px', fontSize: '12px', color: 'var(--text-secondary)' }}>{lead.email || '—'}</td>
                        <td style={{ padding: '8px 14px', fontSize: '12px', color: 'var(--text-tertiary)', maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={lead.notes}>{lead.notes || '—'}</td>
                        <td style={{ padding: '8px 14px', fontSize: '11px', fontFamily: 'monospace', color: 'var(--accent-primary)', fontWeight: 600 }}>{taskCodeById[lead.taskId] || '—'}</td>
                        <td style={{ padding: '8px 14px', fontSize: '11px', fontFamily: 'monospace' }} title={st.holder}>
                           {st.holder
                             ? <span style={{ color: st.held ? 'var(--accent-primary)' : 'var(--text-secondary)' }}>{st.held ? '🔒 ' : ''}{workerLabel(st.holder)}</span>
                             : <span style={{ opacity: 0.5 }}>{st.location || 'Not assigned'}</span>}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
             </div>
          )}
        </div>
      </div>
    </div>,
    portalTarget
  );
};

// ─── Create Subtasks Modal ───────────────────────────────────────────────────
const CreateSubtasksModal = ({ campaign, onClose, teamLeader = false, portalTarget = document.body }) => {
  const currentUser = auth.currentUser;
  const createAttempt = useRef(null);
  const [step, setStep] = useState('config'); // config | working | done
  const [unassignedCount, setUnassignedCount] = useState(null);
  const [loadingCount, setLoadingCount] = useState(true);
  const [subtasksCount, setSubtasksCount] = useState(1);
  const [tatValue, setTatValue] = useState(24);
  const [tatUnit, setTatUnit] = useState('hours'); // hours | days
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [createdCount, setCreatedCount] = useState(0);

  // Fetch leads eligible for a new task on mount
  useEffect(() => {
    getDocs(
      query(
        collection(db, 'campaign_leads'),
        where('campaignId', '==', campaign.id),
        where('status', '==', 'pending')
      )
    )
      .then(snap => {
        const total = snap.docs.filter(d => !d.data().taskId).length;
        setUnassignedCount(total);
        setSubtasksCount(Math.max(1, Math.ceil(total / 20)));
      })
      .catch(() => setUnassignedCount(0))
      .finally(() => setLoadingCount(false));
  }, [campaign.id]);

  const leadsPerTask = unassignedCount > 0
    ? Math.ceil(unassignedCount / subtasksCount)
    : 0;

  const handleCreate = async () => {
    if (!unassignedCount || unassignedCount === 0) return;
    setStep('working');
    setError('');

    // TAT is stored in hours on each subtask. The worker app converts this to a
    // concrete tatDeadline when the task is accepted.
    const tatHours = tatUnit === 'days' ? tatValue * 24 : tatValue;

    try {
      if (teamLeader) {
        const fingerprint = JSON.stringify([campaign.id, subtasksCount, tatHours]);
        if (createAttempt.current && createAttempt.current.fingerprint !== fingerprint) {
          throw new Error('Retry with the same subtask settings, or reopen this dialog to start a new request.');
        }
        if (!createAttempt.current) createAttempt.current = { fingerprint, id: crypto.randomUUID() };
        setProgress('Creating subtasks...');
        const result = await manageTeamCampaignFn({
          action: 'createSubtasks', campaignId: campaign.id,
          subtasksCount, tatHours, requestId: createAttempt.current.id,
        });
        setCreatedCount(result.data.created);
        setProgress('');
        setStep('done');
        return;
      }
      // Step 1: Fetch all unassigned pending leads
      setProgress('Fetching unassigned leads…');
      const leadsSnap = await getDocs(
        query(
          collection(db, 'campaign_leads'),
          where('campaignId', '==', campaign.id),
          where('status', '==', 'pending')
        )
      );

      const allLeads = leadsSnap.docs.filter(d => !d.data().taskId);

      if (allLeads.length === 0) {
        setError('No unassigned leads found. All leads may already have a task assigned.');
        setStep('config');
        return;
      }

      // Step 2: Split leads into N chunks (round-robin distribution)
      const chunks = Array.from({ length: subtasksCount }, () => []);
      for (let i = 0; i < allLeads.length; i++) {
        chunks[i % subtasksCount].push(allLeads[i]);
      }
      // Filter out any empty chunks just in case subtasksCount > allLeads.length
      const validChunks = chunks.filter(c => c.length > 0);


      let tasksCreated = 0;

      // Step 3: For each chunk — create task doc, then batch-update lead taskIds
      for (let i = 0; i < validChunks.length; i++) {
        const chunk = validChunks[i];
        setProgress(`Creating subtask ${i + 1} of ${validChunks.length} (${chunk.length} leads)…`);

        const safeClientName = (campaign.clientName || 'CLIENT').replace(/[^a-zA-Z0-9]/g, '').substring(0, 4).toUpperCase();
        const safeCampaignName = (campaign.name || campaign.title || 'CAMP').replace(/[^a-zA-Z0-9]/g, '').substring(0, 4).toUpperCase();
        const randomNum = Math.floor(1000 + Math.random() * 9000);
        const newTaskId = `${safeClientName}-${safeCampaignName}-${randomNum}`;
        const taskRef = doc(db, 'tasks', newTaskId);
        const taskCode = await generateUniqueTaskCode();

        // Create task document
        await setDoc(taskRef, {
          title: campaign.name || campaign.title || 'Untitled Task',
          clientName: campaign.clientName || 'Sherize Direct',
          campaignId: campaign.id,
          taskCode,
          description: campaign.description || '',
          payout: Number(campaign.payout || 0),
          totalLeads: chunk.length,
          totalSlots: 1,
          remainingSlots: 1,
          priority: 'medium',
          status: 'pending_team_leader',
          requiresAdminApproval: true,
          tatHours,
          createdBy: currentUser?.uid || '',
          createdAt: serverTimestamp(),
        });

        // Batch-update leads with this taskId (max 500 per batch)
        const BATCH_SIZE = 400;
        for (let j = 0; j < chunk.length; j += BATCH_SIZE) {
          const batchSlice = chunk.slice(j, j + BATCH_SIZE);
          const batch = writeBatch(db);
          batchSlice.forEach(leadDoc => {
            batch.update(leadDoc.ref, { taskId: newTaskId });
          });
          await batch.commit();
        }

        tasksCreated++;
        setCreatedCount(tasksCreated);
      }

      setProgress('');
      setStep('done');
    } catch (err) {
      console.error('CreateSubtasks error:', err);
      setError(`Failed: ${err.message}`);
      setStep('config');
    }
  };

  return createPortal(
    <div
      onClick={(e) => { if (e.target === e.currentTarget && step !== 'working') onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(10,15,30,0.9)', backdropFilter: 'blur(8px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div className="glass-panel" style={{ width: '100%', maxWidth: '520px', padding: '36px' }}>

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
              <Zap size={22} color="var(--accent-primary)" />
              <h2 style={{ margin: 0 }}>Create Subtasks</h2>
            </div>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
              Campaign: <strong style={{ color: 'var(--text-primary)' }}>{campaign.name || campaign.title}</strong>
            </p>
          </div>
          {step !== 'working' && (
            <button className="btn-icon" onClick={onClose}><X size={20} /></button>
          )}
        </div>

        {/* ── Config step ── */}
        {step === 'config' && (
          <div>
            {/* Unassigned lead count summary */}
            <div style={{
              padding: '16px', borderRadius: '10px', marginBottom: '24px',
              background: 'var(--accent-soft)', border: '1px solid rgba(242,106,33,0.22)'
            }}>
              {loadingCount ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-secondary)', fontSize: '14px' }}>
                  <Loader size={16} style={{ animation: 'spin 1s linear infinite' }} /> Loading lead count…
                </div>
              ) : (
                <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '28px', fontWeight: 700, color: 'var(--accent-primary)' }}>
                      {unassignedCount?.toLocaleString() ?? 0}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>Unassigned leads</div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '28px', fontWeight: 700, color: 'var(--success)' }}>
                      {subtasksCount}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>Subtasks to create</div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '28px', fontWeight: 700, color: 'var(--text-primary)' }}>
                      ~{leadsPerTask}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>Leads per subtask</div>
                  </div>
                </div>
              )}
            </div>

            {/* Subtask count input */}
            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '8px', color: 'var(--text-primary)' }}>
                Number of Subtasks
              </label>
              <p style={{ margin: '0 0 12px 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
                Default is auto-calculated at ~20 leads per task. Adjust as needed.
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <input
                  type="number" min="1"
                  max={unassignedCount || 1}
                  className="input-field"
                  style={{ width: '120px', margin: 0 }}
                  value={subtasksCount}
                  onChange={e => setSubtasksCount(Math.max(1, parseInt(e.target.value) || 1))}
                />
                <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  ≈ {leadsPerTask} leads × {subtasksCount} tasks
                </span>
              </div>
            </div>

            {/* TAT (Turn Around Time) input */}
            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '8px', color: 'var(--text-primary)' }}>
                Turn Around Time (TAT)
              </label>
              <p style={{ margin: '0 0 12px 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
                Deadline applied to each subtask. Set to 0 for no deadline.
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <input
                  type="number" min="0"
                  className="input-field"
                  style={{ width: '120px', margin: 0 }}
                  value={tatValue}
                  onChange={e => setTatValue(Math.max(0, parseInt(e.target.value) || 0))}
                />
                <select
                  className="input-field"
                  style={{ width: '120px', margin: 0 }}
                  value={tatUnit}
                  onChange={e => setTatUnit(e.target.value)}
                >
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                </select>
                <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  {tatValue > 0
                    ? `Due ${tatValue} ${tatUnit} after creation`
                    : 'No deadline'}
                </span>
              </div>
            </div>

            {error && (
              <div style={{
                marginBottom: '16px', padding: '12px 16px', borderRadius: '8px',
                background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)',
                color: '#EF4444', fontSize: '13px', display: 'flex', gap: '8px'
              }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            {unassignedCount === 0 && !loadingCount && (
              <div style={{
                marginBottom: '16px', padding: '12px 16px', borderRadius: '8px',
                background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.2)',
                color: 'var(--warning)', fontSize: '13px'
              }}>
                ⚠ All leads in this campaign are already assigned to subtasks.
              </div>
            )}

            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
              <button
                className="btn btn-primary"
                onClick={handleCreate}
                disabled={loadingCount || !unassignedCount}
                style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <Zap size={15} />
                Create {subtasksCount} Subtask{subtasksCount !== 1 ? 's' : ''}
              </button>
            </div>
          </div>
        )}

        {/* ── Working step ── */}
        {step === 'working' && (
          <div style={{ textAlign: 'center', padding: '16px 0' }}>
            <div style={{
              width: '64px', height: '64px', borderRadius: '50%',
              background: 'var(--accent-soft)', display: 'flex',
              alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px'
            }}>
              <Loader size={28} color="var(--accent-primary)" style={{ animation: 'spin 1s linear infinite' }} />
            </div>
            <h3 style={{ marginBottom: '8px' }}>Creating subtasks…</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '14px' }}>{progress}</p>
            <p style={{ color: 'var(--text-tertiary)', fontSize: '12px', marginTop: '8px' }}>Do not close this window</p>
          </div>
        )}

        {/* ── Done step ── */}
        {step === 'done' && (
          <div style={{ textAlign: 'center', padding: '16px 0' }}>
            <div style={{
              width: '64px', height: '64px', borderRadius: '50%',
              background: 'rgba(16,185,129,0.1)', display: 'flex',
              alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px'
            }}>
              <CheckCircle size={32} color="var(--success)" />
            </div>
            <h3 style={{ marginBottom: '8px', color: 'var(--success)' }}>Done!</h3>
            <p style={{ marginBottom: '4px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>{createdCount} subtask{createdCount !== 1 ? 's' : ''}</strong> created
              from <strong style={{ color: 'var(--text-primary)' }}>{unassignedCount} leads</strong>.
            </p>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '28px' }}>
              A team leader must route each task to everyone in the marketplace or to selected employees.
            </p>
            <div style={{
              padding: '14px 16px', borderRadius: '10px', marginBottom: '24px', textAlign: 'left',
              background: 'rgba(16,185,129,0.05)', border: '1px solid rgba(16,185,129,0.15)',
              fontSize: '13px', color: 'var(--text-secondary)'
            }}>
              <div style={{ fontWeight: 600, color: 'var(--success)', marginBottom: '6px' }}>✓ What happened</div>
              <div>• Each lead now has a <code style={{ color: 'var(--accent-primary)' }}>taskId</code> assigned</div>
              <div style={{ marginTop: '4px' }}>• Employees will only see leads belonging to their accepted task</div>
              <div style={{ marginTop: '4px' }}>• Lead isolation is fully enforced — no cross-task sharing</div>
            </div>
            <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }} onClick={onClose}>
              Close
            </button>
          </div>
        )}
      </div>
    </div>,
    portalTarget
  );
};

// ─── Main TaskManagement Component ───────────────────────────────────────────
const TaskManagement = ({ teamLeader = false, employees, portalTarget = document.body }) => {
  const currentUser = auth.currentUser;
  const [campaigns, setCampaigns] = useState([]);
  const [liveCounts, setLiveCounts] = useState({}); // campaignId -> real lead count
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [leadUploadTarget, setLeadUploadTarget] = useState(null); // campaign for lead upload
  const [detailsTarget, setDetailsTarget] = useState(null); // campaign for details view
  const [subtasksTarget, setSubtasksTarget] = useState(null); // campaign for subtask creation
  const [deleteTarget, setDeleteTarget] = useState(null); // campaign pending delete confirmation
  const [deleting, setDeleting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [paymentsVisible, setPaymentsVisible] = useState(null);
  const [formData, setFormData] = useState({
    name: '', clientName: '', description: '', payout: '', status: 'active',
    startDate: '', endDate: '',
  });

  useEffect(() => onSnapshot(doc(db, 'platform_settings', 'main'),
    snapshot => setPaymentsVisible(!snapshot.exists() || snapshot.data().clientPaymentsVisible !== false),
    () => setPaymentsVisible(true)
  ), []);

  // ── Fetch campaigns ──
  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'campaigns')),
      async (snapshot) => {
        const items = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        items.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setCampaigns(items);
        setLoading(false);
        setLoadError('');

        // Fetch live lead counts for all campaigns in parallel
        const countResults = await Promise.allSettled(
          items.map(camp =>
            getCountFromServer(
              query(collection(db, 'campaign_leads'), where('campaignId', '==', camp.id))
            ).then(snap => ({ id: camp.id, count: snap.data().count }))
          )
        );
        const countsMap = {};
        countResults.forEach(r => {
          if (r.status === 'fulfilled') countsMap[r.value.id] = r.value.count;
        });
        setLiveCounts(countsMap);
      },
      (err) => {
        console.error('Campaigns error:', err);
        setLoadError(`Failed to load campaigns: ${err.message}`);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  // Helper: get true lead count (live > cached fallback)
  const getLeadCount = (item) => {
    if (liveCounts[item.id] !== undefined) return liveCounts[item.id];
    return item.leadCount || item.totalLeads || 0;
  };

  const toggleStatus = async (campaignId, currentStatus) => {
    const newStatus = currentStatus === 'active' ? 'paused' : 'active';
    try {
      if (teamLeader) {
        await manageTeamCampaignFn({ action: 'setStatus', campaignId, status: newStatus });
        return;
      }
      await updateDoc(doc(db, 'campaigns', campaignId), { status: newStatus });
      const tasksQuery = query(collection(db, 'tasks'), where('campaignId', '==', campaignId));
      const tasksSnap = await getDocs(tasksQuery);
      if (!tasksSnap.empty) {
        const batch = writeBatch(db);
        tasksSnap.forEach(taskDoc => {
          if (taskDoc.data().status !== 'pending_team_leader') {
            batch.update(taskDoc.ref, { status: newStatus });
          }
        });
        await batch.commit();
      }
    } catch (err) {
      alert(`Error: ${err.message}`);
    }
  };

  // ── Delete campaign ──
  // Deleting the campaign doc fires the onCampaignDeleted trigger (Admin SDK),
  // which cascades tasks, leads and assignments and releases reserved budget.
  // A client-side cascade is intentionally avoided: Firestore rules forbid
  // deleting leads once they are allocated to a task.
  const handleDeleteCampaign = async (campaign) => {
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'campaigns', campaign.id));
      setDeleteTarget(null);
    } catch (err) {
      alert(`Failed to delete campaign: ${err.message}`);
    } finally {
      setDeleting(false);
    }
  };

  // ── Create campaign ──
  const handleCreate = async (e) => {
    e.preventDefault();
    setFormError('');
    if (paymentsVisible === null) return;
    if (!formData.name.trim()) { setFormError('Campaign name is required.'); return; }
    if (paymentsVisible && (!formData.payout || Number(formData.payout) <= 0)) {
      setFormError('Enter a valid payout amount.');
      return;
    }
    if (formData.startDate && formData.endDate && formData.endDate < formData.startDate) {
      setFormError('End date cannot be before start date.');
      return;
    }
    setSubmitting(true);
    try {
      if (teamLeader) {
        await manageTeamCampaignFn({ action: 'createCampaign', campaign: {
          title: formData.name.trim(), clientName: formData.clientName.trim() || 'Sherize Direct',
          description: formData.description.trim(), ...(paymentsVisible ? { payout: Number(formData.payout) } : {}),
          status: formData.status, startDate: formData.startDate, endDate: formData.endDate,
        } });
      } else await addDoc(collection(db, 'campaigns'), {
        name: formData.name.trim(),
        title: formData.name.trim(),
        clientName: formData.clientName.trim() || 'Sherize Direct',
        description: formData.description.trim(),
        payout: paymentsVisible ? Number(formData.payout) : 0,
        unpriced: !paymentsVisible,
        campaignCode: await generateUniqueCampaignCode(),
        status: formData.status,
        startDate: formData.startDate,
        endDate: formData.endDate,
        leadCount: 0,
        createdBy: currentUser?.uid || 'super_admin',
        createdAt: serverTimestamp(),
      });
      setShowCreateModal(false);
      setFormData({ name: '', clientName: '', description: '', payout: '', status: 'active', startDate: '', endDate: '' });
    } catch (err) {
      if (err.code === 'permission-denied' || err.message?.includes('permissions')) {
        setFormError('Permission denied. Check Firestore security rules for the campaigns collection.');
      } else {
        setFormError(err.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const openCreateModal = () => {
    setFormError('');
    setFormData({ name: '', clientName: '', description: '', payout: '', status: 'active', startDate: '', endDate: '' });
    setShowCreateModal(true);
  };

  const filteredCampaigns = campaigns.filter(c =>
    (c.name || c.title || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (c.clientName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (c.campaignCode || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="mb-2">Tasks &amp; Campaigns</h1>
          <p>Create campaigns and upload lead sheets for employees to call.</p>
        </div>
        <button className="btn btn-primary" onClick={openCreateModal}>
          <Plus size={18} />
          Create New Campaign
        </button>
      </div>

      {/* Search */}
      <div className="glass-panel mb-6" style={{ padding: '14px 16px' }}>
        <div style={{ position: 'relative' }}>
          <div style={{
            position: 'absolute', top: '50%', transform: 'translateY(-50%)',
            left: '14px', color: 'var(--text-tertiary)', pointerEvents: 'none'
          }}>
            <Search size={16} />
          </div>
          <input
            type="text" className="input-field"
            placeholder="Search campaigns by name or client…"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ width: '100%', paddingLeft: '40px', margin: 0, padding: '10px 16px 10px 40px' }}
          />
        </div>
      </div>

      {/* Table */}
      <div className="glass-panel">
        {loading ? (
          <div className="flex justify-center p-8">
            <div className="spinner-large loading-spinner" />
          </div>
        ) : loadError ? (
          <div style={{
            padding: '24px', display: 'flex', alignItems: 'flex-start', gap: '12px',
            color: 'var(--danger)', fontSize: '14px'
          }}>
            <AlertCircle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Error loading campaigns</strong>
              <div style={{ marginTop: '4px', fontSize: '13px', opacity: 0.8 }}>{loadError}</div>
            </div>
          </div>
        ) : (
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Campaign Name</th>
                  <th>Client</th>
                  <th>Payout / Lead</th>
                  <th>Leads Uploaded</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredCampaigns.length === 0 ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '40px 24px', color: 'var(--text-secondary)' }}>
                      {searchTerm
                        ? `No campaigns match "${searchTerm}".`
                        : 'No campaigns yet. Click "Create New Campaign" to get started.'}
                    </td>
                  </tr>
                ) : (
                  filteredCampaigns.map(item => (
                    <tr key={item.id}>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                          {item.name || item.title}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
                          {item.campaignCode && (
                            <span style={{ fontFamily: 'monospace', color: 'var(--accent-primary)', marginRight: '6px' }}>{item.campaignCode}</span>
                          )}
                          {item.description ? item.description.substring(0, 60) + (item.description.length > 60 ? '…' : '') : 'No description'}
                        </div>
                      </td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>
                        {item.clientName || 'Sherize Direct'}
                      </td>
                      <td>
                        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>₹{item.payout ?? 0}</span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Users size={14} color={getLeadCount(item) > 0 ? 'var(--success)' : 'var(--text-tertiary)'} />
                          <span style={{
                            fontWeight: 600,
                            color: getLeadCount(item) > 0 ? 'var(--text-primary)' : 'var(--text-tertiary)'
                          }}>
                            {getLeadCount(item).toLocaleString()}
                          </span>
                          {getLeadCount(item) === 0 && (
                            <span style={{ fontSize: '11px', color: 'var(--warning)' }}>No leads yet</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${STATUS_BADGE[item.status] ?? 'badge-neutral'}`}>
                          {(item.status || 'DRAFT').toUpperCase()}
                        </span>
                      </td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: '12px', whiteSpace: 'nowrap' }}>
                        {formatDate(item.createdAt)}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {/* More Details button */}
                          <button
                            onClick={() => setDetailsTarget(item)}
                            className="btn btn-secondary"
                            style={{ fontSize: '12px', padding: '6px 12px', gap: '5px' }}
                            title="More Details"
                          >
                            <Eye size={13} />
                            Details
                          </button>
                          {/* Upload Leads button — primary action */}
                          <button
                            onClick={() => setLeadUploadTarget(item)}
                            className="btn btn-secondary"
                            style={{ fontSize: '12px', padding: '6px 12px', gap: '5px' }}
                            title="Upload lead sheet CSV"
                          >
                            <Upload size={13} />
                            Upload Leads
                          </button>
                          {/* Create Subtasks — only show when leads exist */}
                          {getLeadCount(item) > 0 && (
                            <button
                              onClick={() => setSubtasksTarget(item)}
                              className="btn btn-secondary"
                              style={{ fontSize: '12px', padding: '6px 12px', gap: '5px', color: 'var(--accent-primary)', borderColor: 'rgba(242,106,33,0.4)' }}
                              title="Convert existing leads into subtasks"
                            >
                              <Zap size={13} />
                              Create Subtasks
                            </button>
                          )}
                          {/* Pause / Resume */}
                          <button
                            onClick={() => toggleStatus(item.id, item.status)}
                            className="btn-icon"
                            title={item.status === 'active' ? 'Pause campaign' : 'Activate campaign'}
                          >
                            {item.status === 'active'
                              ? <PauseCircle size={17} color="var(--warning)" />
                              : <PlayCircle size={17} color="var(--success)" />}
                          </button>
                          {/* Delete */}
                          {!teamLeader && <button
                            onClick={() => setDeleteTarget(item)}
                            className="btn-icon"
                            title="Delete campaign"
                          >
                            <Trash2 size={17} color="var(--danger, #ef4444)" />
                          </button>}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Lead Upload Modal ── */}
      {leadUploadTarget && (
        <LeadUploadModal
          campaign={leadUploadTarget}
          teamLeader={teamLeader}
          portalTarget={portalTarget}
          onClose={() => setLeadUploadTarget(null)}
        />
      )}

      {/* ── Campaign Details Modal ── */}
      {detailsTarget && (
        <CampaignDetailsModal
          campaign={detailsTarget}
          teamLeader={teamLeader}
          employees={employees}
          portalTarget={portalTarget}
          onClose={() => setDetailsTarget(null)}
        />
      )}

      {/* ── Create Subtasks Modal ── */}
      {subtasksTarget && (
        <CreateSubtasksModal
          campaign={subtasksTarget}
          teamLeader={teamLeader}
          portalTarget={portalTarget}
          onClose={() => setSubtasksTarget(null)}
        />
      )}

      {/* ── Delete Confirmation Modal ── */}
      {deleteTarget && createPortal(
        <div
          onClick={e => { if (e.target === e.currentTarget && !deleting) setDeleteTarget(null); }}
          style={{
            position: 'fixed', inset: 0, zIndex: 10001,
            background: 'rgba(10,15,30,0.88)', backdropFilter: 'blur(6px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
          }}
        >
          <div className="glass-panel" style={{ width: '100%', maxWidth: '440px', padding: '36px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Trash2 size={20} color="#ef4444" />
                <h2 style={{ margin: 0, fontSize: '20px' }}>Delete Campaign</h2>
              </div>
              <button onClick={() => setDeleteTarget(null)} className="btn-icon" disabled={deleting}><X size={18} /></button>
            </div>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '8px', fontSize: '14px' }}>
              Are you sure you want to permanently delete <strong style={{ color: 'var(--text-primary)' }}>{deleteTarget.name || deleteTarget.title}</strong>?
            </p>
            <div style={{
              marginBottom: '22px', padding: '12px 16px', borderRadius: '8px',
              background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)',
              color: '#EF4444', fontSize: '13px'
            }}>
              <strong>⚠ This will also delete:</strong>
              <ul style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.7 }}>
                <li>All uploaded leads for this campaign</li>
                <li>All subtasks created from this campaign</li>
                <li>All task assignments linked to this campaign</li>
              </ul>
            </div>
            <div style={{ display: 'flex', gap: '12px' }}>
              <button onClick={() => setDeleteTarget(null)} className="btn btn-secondary" disabled={deleting} style={{ flex: 1, justifyContent: 'center' }}>
                Cancel
              </button>
              <button
                onClick={() => handleDeleteCampaign(deleteTarget)}
                disabled={deleting}
                style={{
                  flex: 1, padding: '10px', borderRadius: '10px', border: 'none',
                  background: '#ef4444', color: '#fff', fontWeight: '600',
                  cursor: deleting ? 'wait' : 'pointer', display: 'flex',
                  alignItems: 'center', justifyContent: 'center', gap: '8px',
                  opacity: deleting ? 0.7 : 1
                }}
              >
                {deleting ? <><Loader size={15} style={{ animation: 'spin 1s linear infinite' }} />Deleting…</> : 'Delete Campaign'}
              </button>
            </div>
          </div>
        </div>,
        portalTarget
      )}

      {/* ── Create Campaign Modal ── */}
      {showCreateModal && createPortal(
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setShowCreateModal(false); }}
          style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            background: 'rgba(10,15,30,0.88)', backdropFilter: 'blur(6px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
          }}
        >
          <div className="glass-panel" style={{
            width: '100%', maxWidth: '540px', padding: '40px',
            maxHeight: 'calc(100vh - 48px)', overflowY: 'auto'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <h2>Create New Campaign</h2>
              <button className="btn-icon" onClick={() => setShowCreateModal(false)}><X size={20} /></button>
            </div>
            <p style={{ marginBottom: '28px' }}>
              Define the campaign. You can upload the lead sheet (CSV) after creating it.
            </p>

            {formError && (
              <div style={{
                marginBottom: '16px', padding: '12px 16px', borderRadius: '8px',
                background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
                color: '#EF4444', fontSize: '13px', display: 'flex', gap: '8px'
              }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleCreate}>
              <div className="input-group">
                <label className="input-label">Campaign Name *</label>
                <input type="text" required className="input-field"
                  placeholder="e.g. Cold Call – Real Estate Q2"
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })} />
              </div>
              <div className="input-group">
                <label className="input-label">Client Name</label>
                <input type="text" className="input-field"
                  placeholder="Leave blank for Sherize Direct"
                  value={formData.clientName}
                  onChange={e => setFormData({ ...formData, clientName: e.target.value })} />
              </div>
              <div className="input-group">
                <label className="input-label">Description / Instructions for Employees</label>
                <textarea className="input-field" rows="3"
                  placeholder="What should employees say or do on each call?"
                  value={formData.description}
                  onChange={e => setFormData({ ...formData, description: e.target.value })} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: paymentsVisible ? '1fr 1fr' : '1fr', gap: '16px' }}>
                {paymentsVisible && <div className="input-group">
                  <label className="input-label">Payout per Lead (₹) *</label>
                  <input type="number" required className="input-field" min="1"
                    placeholder="e.g. 50"
                    value={formData.payout}
                    onChange={e => setFormData({ ...formData, payout: e.target.value })} />
                  </div>}
                <div className="input-group">
                  <label className="input-label">Initial Status</label>
                  <select className="input-field" value={formData.status}
                    onChange={e => setFormData({ ...formData, status: e.target.value })}
                    style={{ cursor: 'pointer' }}>
                    <option value="active">Active</option>
                    <option value="draft">Draft</option>
                    <option value="paused">Paused</option>
                  </select>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: '16px' }}>
                <div className="input-group" style={{ minWidth: 0 }}>
                  <label className="input-label" htmlFor="campaign-start-date">Start Date</label>
                  <input id="campaign-start-date" type="date" className="input-field"
                    max={formData.endDate || '9999-12-31'} value={formData.startDate}
                    onChange={e => setFormData({ ...formData, startDate: e.target.value })} />
                </div>
                <div className="input-group" style={{ minWidth: 0 }}>
                  <label className="input-label" htmlFor="campaign-end-date">End Date</label>
                  <input id="campaign-end-date" type="date" className="input-field"
                    min={formData.startDate || undefined} max="9999-12-31" value={formData.endDate}
                    onChange={e => setFormData({ ...formData, endDate: e.target.value })} />
                </div>
              </div>
              <div className="flex gap-4" style={{ justifyContent: 'flex-end', marginTop: '8px' }}>
                <button type="button" onClick={() => setShowCreateModal(false)}
                  className="btn btn-secondary" disabled={submitting}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={submitting || paymentsVisible === null}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {submitting
                    ? <><Loader size={16} style={{ animation: 'spin 1s linear infinite' }} /> Creating…</>
                    : 'Create Campaign'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        portalTarget
      )}
    </div>
  );
};

export default TaskManagement;
