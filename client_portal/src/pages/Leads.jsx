import React, { useState, useEffect, useCallback, useRef } from 'react';
import Papa from 'papaparse';
import readXlsxFile from 'read-excel-file/browser';
import { db, auth, functions } from '../services/firebase';

import { 
  collection, 
  query, 
  where, 
  getDocs, 
  getCountFromServer,
  doc, 
  orderBy,
  limit,
  writeBatch,
  updateDoc,
  increment
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { 
  Upload, 
  FileText, 
  CheckCircle2, 
  AlertCircle, 
  X, 
  Search, 
  Database,
  Loader2,
  Megaphone,
  FileSpreadsheet,
  BarChart3,
  Users,
  AlertTriangle,
  Copy,
  Clock,
  Eye,
  XCircle
} from 'lucide-react';

const excelRowsToObjects = ([headers = [], ...dataRows]) => dataRows
  .filter(values => values.some(value => value !== null && value !== ''))
  .map(values => Object.fromEntries(
    headers.map((header, index) => [String(header ?? '').trim(), values[index] ?? ''])
  ));

// ─── Generate unique upload ID ───────────────────────────────────
function generateUploadId() {
  return 'ul_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 8);
}

// ─── Phone validation (client-side preview) ──────────────────────
function validatePhone(raw) {
  if (!raw) return { valid: false, reason: 'Missing' };
  let phone = String(raw).replace(/[\s-.()]/g, '');
  if (phone.startsWith('+')) phone = phone.substring(1);
  if (phone.startsWith('91') && phone.length === 12) phone = phone.substring(2);
  if (phone.startsWith('0') && phone.length === 11) phone = phone.substring(1);
  if (!/^\d{10}$/.test(phone)) return { valid: false, reason: 'Not 10 digits' };
  if (!/^[6-9]/.test(phone)) return { valid: false, reason: 'Invalid prefix' };
  return { valid: true, normalized: phone };
}

const Leads = () => {
  const [campaigns, setCampaigns] = useState([]);
  const [selectedCampaign, setSelectedCampaign] = useState('');
  const [file, setFile] = useState(null);

  // Upload & processing state
  const [uploadPhase, setUploadPhase] = useState('idle'); // idle, uploading, processing, completed, failed
  const [uploadProgress, setUploadProgress] = useState(0);
  const [processingStatus, setProcessingStatus] = useState(null);
  const [message, setMessage] = useState(null);

  // Preview state
  const [previewData, setPreviewData] = useState(null);
  const [previewStats, setPreviewStats] = useState(null);
  const [showPreview, setShowPreview] = useState(false);

  // Leads list state
  const [leadsList, setLeadsList] = useState([]);
  const [loadingLeads, setLoadingLeads] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Upload history
  const [uploadHistory, setUploadHistory] = useState([]);

  // Drag state
  const [isDragging, setIsDragging] = useState(false);

  // Refs
  const fileInputRef = useRef(null);

  useEffect(() => {
    fetchCampaigns();
  }, []);

  useEffect(() => {
    if (selectedCampaign) {
      fetchLeads();
      fetchUploadHistory();
    }
  }, [selectedCampaign]);

  // ─── Campaigns ─────────────────────────────────────────────────
  const fetchCampaigns = async () => {
    try {
      const q = query(
        collection(db, 'campaigns'),
        where('clientId', '==', auth.currentUser?.uid || '')
      );
      const snap = await getDocs(q);
      setCampaigns(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      console.error('Error fetching campaigns:', err);
    }
  };

  // ─── Leads ─────────────────────────────────────────────────────
  const fetchLeads = async () => {
    setLoadingLeads(true);
    try {
      const q = query(
        collection(db, 'campaign_leads'),
        where('campaignId', '==', selectedCampaign),
        orderBy('createdAt', 'desc'),
        limit(100)
      );
      const snap = await getDocs(q);
      setLeadsList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      console.error('Error fetching leads:', err);
      if (err.code === 'failed-precondition' || err.message?.includes('index')) {
        setMessage({ type: 'error', text: 'Firestore index is still building. Please wait a moment and refresh.' });
      } else {
        setMessage({ type: 'error', text: 'Failed to load leads: ' + (err.message || 'Unknown error') });
      }
    } finally {
      setLoadingLeads(false);
    }
  };

  // ─── Upload History ────────────────────────────────────────────
  const fetchUploadHistory = async () => {
    try {
      const q = query(
        collection(db, 'lead_uploads'),
        where('campaignId', '==', selectedCampaign),
        orderBy('startedAt', 'desc'),
        limit(10)
      );
      const snap = await getDocs(q);
      setUploadHistory(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      console.error('Error fetching upload history:', err);
      if (err.code === 'failed-precondition' || err.message?.includes('index')) {
        console.warn('Upload history index not ready yet.');
      }
    }
  };

  // ─── File Handling ─────────────────────────────────────────────
  const handleFileSelect = useCallback((selectedFile) => {
    if (!selectedFile) return;
    
    console.log("File selected:", selectedFile.name);

    const ext = selectedFile.name.split('.').pop().toLowerCase();
    if (!['csv', 'xlsx'].includes(ext)) {
      setMessage({ type: 'error', text: 'Unsupported format. Use CSV or XLSX files.' });
      return;
    }

    if (selectedFile.size > 50 * 1024 * 1024) {
      setMessage({ type: 'error', text: 'File too large. Maximum size is 50MB.' });
      return;
    }

    setFile(selectedFile);
    setMessage(null);
    setUploadPhase('idle');
    setProcessingStatus(null);
    generatePreview(selectedFile);
  }, []);

  const handleFileChange = (e) => {
    handleFileSelect(e.target.files[0]);
  };

  // ─── Drag & Drop ──────────────────────────────────────────────
  const handleDragOver = (e) => { e.preventDefault(); setIsDragging(true); };
  const handleDragLeave = (e) => { e.preventDefault(); setIsDragging(false); };
  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const droppedFile = e.dataTransfer.files[0];
    handleFileSelect(droppedFile);
  };

  // ─── Preview Generation (client-side, first 100 rows) ─────────
  const generatePreview = async (file) => {
    try {
      const ext = file.name.split('.').pop().toLowerCase();
      let rows;

      if (ext === 'csv') {
        rows = await new Promise((resolve, reject) => {
          Papa.parse(file, {
            header: true,
            skipEmptyLines: true,
            preview: 100,
            complete: (r) => resolve(r.data),
            error: reject
          });
        });
      } else {
        const allRows = excelRowsToObjects(await readXlsxFile(file));
        rows = allRows.slice(0, 100);
      }

      // Validate preview rows
      let valid = 0, invalid = 0, dupes = 0;
      const seenPhones = new Set();
      const processed = rows.map((row, idx) => {
        const nameKey = Object.keys(row).find(k => 
          ['name', 'full name', 'fullname', 'customer name', 'lead name'].includes(k.toLowerCase().trim())
        );
        const phoneKey = Object.keys(row).find(k =>
          ['phone', 'phone number', 'mobile', 'mobile number', 'contact', 'cell'].includes(k.toLowerCase().trim())
        );
        const emailKey = Object.keys(row).find(k =>
          ['email', 'email address'].includes(k.toLowerCase().trim())
        );
        const cityKey = Object.keys(row).find(k =>
          ['city', 'location', 'area'].includes(k.toLowerCase().trim())
        );

        const name = nameKey ? String(row[nameKey]).trim() : '';
        const phoneRaw = phoneKey ? String(row[phoneKey]).trim() : '';
        const email = emailKey ? String(row[emailKey]).trim() : '';
        const city = cityKey ? String(row[cityKey]).trim() : '';

        const phoneResult = validatePhone(phoneRaw);
        let status = 'valid';
        let issue = '';

        if (!name) {
          status = 'error';
          issue = 'Missing name';
          invalid++;
        } else if (!phoneResult.valid) {
          status = 'error';
          issue = `Phone: ${phoneResult.reason}`;
          invalid++;
        } else if (seenPhones.has(phoneResult.normalized)) {
          status = 'duplicate';
          issue = 'Duplicate phone';
          dupes++;
        } else {
          seenPhones.add(phoneResult.normalized);
          valid++;
        }

        return { idx: idx + 1, name, phone: phoneRaw, email, city, status, issue };
      });

      setPreviewData(processed);
      setPreviewStats({ total: rows.length, valid, invalid, dupes, isPreview: rows.length < 100 ? false : true });
      setShowPreview(true);
    } catch (err) {
      console.error('Preview generation failed:', err);
      setMessage({ type: 'error', text: 'Could not preview file. The file may be corrupted.' });
    }
  };

  // ─── Local Processing Fallback (optimized) ────────────────────
  const processLocally = async (fileToProcess, campaignId, uploadId) => {
    console.log('[BPO] Parsing started:', fileToProcess.name);
    setProcessingStatus({ progress: 5, progressLabel: 'Parsing file...' });

    try {
      const ext = fileToProcess.name.split('.').pop().toLowerCase();
      let rows;

      // ── 1. Parse once ───────────────────────────────────────────
      if (ext === 'csv') {
        rows = await new Promise((resolve, reject) => {
          Papa.parse(fileToProcess, {
            header: true,
            skipEmptyLines: true,
            complete: (r) => resolve(r.data),
            error: reject
          });
        });
      } else {
        rows = excelRowsToObjects(await readXlsxFile(fileToProcess));
      }

      console.log('[BPO] Rows parsed:', rows.length);
      setProcessingStatus({ progress: 20, progressLabel: `Parsed ${rows.length} rows. Validating...` });
      await new Promise(r => setTimeout(r, 0)); // yield to UI

      // ── 2. Detect column headers ONCE before the loop ──────────
      let nameKey, phoneKey, emailKey, cityKey;
      if (rows.length > 0) {
        const keys = Object.keys(rows[0]);
        nameKey  = keys.find(k => ['name','full name','fullname','customer name','lead name'].includes(k.toLowerCase().trim()));
        phoneKey = keys.find(k => ['phone','phone number','mobile','mobile number','contact','cell'].includes(k.toLowerCase().trim()));
        emailKey = keys.find(k => ['email','email address'].includes(k.toLowerCase().trim()));
        cityKey  = keys.find(k => ['city','location','area'].includes(k.toLowerCase().trim()));
      }

      // ── 3. Validate & deduplicate ───────────────────────────────
      const validLeads = [];
      const seenPhones = new Set();
      let errorsSkipped = 0;
      let duplicatesSkipped = 0;

      for (const row of rows) {
        const name     = nameKey  ? String(row[nameKey]).trim()  : '';
        const phoneRaw = phoneKey ? String(row[phoneKey]).trim() : '';
        const email    = emailKey ? String(row[emailKey]).trim() : '';
        const city     = cityKey  ? String(row[cityKey]).trim()  : '';

        const phoneResult = validatePhone(phoneRaw);

        if (!name || !phoneResult.valid) { errorsSkipped++;     continue; }
        if (seenPhones.has(phoneResult.normalized)) { duplicatesSkipped++; continue; }

        seenPhones.add(phoneResult.normalized);
        validLeads.push({
          name,
          phone: phoneResult.normalized,
          email,
          city,
          campaignId,
          clientId: auth.currentUser?.uid || null,
          taskId: null,
          status: 'pending',
          uploadId,
          createdAt: new Date()
        });
      }

      console.log(`[BPO] Validation done: ${validLeads.length} valid, ${errorsSkipped} errors, ${duplicatesSkipped} dupes`);

      // ── 3.5 Budget capacity guard ───────────────────────────────
      // The reserved budget can only pay for a finite number of leads. Block
      // uploads that would exceed it so clients don't over-provision leads that
      // can never be settled (each approved lead is charged the client price
      // incl. commission). Capacity = floor(budget / clientPricePerLead).
      const camp = campaigns.find(c => c.id === campaignId);
      if (camp && validLeads.length > 0) {
        const budget = Number(camp.budget || 0);
        const pricePerLead = Number(camp.clientPricePerLead) > 0
          ? Number(camp.clientPricePerLead)
          : Number(camp.payout || 0);
        if (budget > 0 && pricePerLead > 0) {
          const capacity = Math.floor(budget / pricePerLead);
          let existing = Number(camp.leadCount || 0);
          try {
            const cnt = await getCountFromServer(
              query(collection(db, 'campaign_leads'), where('campaignId', '==', campaignId))
            );
            existing = cnt.data().count;
          } catch (e) {
            console.warn('[BPO] Lead count query failed; using campaign.leadCount:', e.message);
          }
          const remaining = Math.max(0, capacity - existing);
          if (validLeads.length > remaining) {
            const priceLabel = `₹${pricePerLead}`;
            const text = existing > 0
              ? `Budget ₹${budget} covers max ${capacity} lead(s) at ${priceLabel}/lead. ${existing} already uploaded, so only ${remaining} more can be added — but this file has ${validLeads.length} valid lead(s). Increase the budget or upload fewer leads.`
              : `Budget ₹${budget} covers max ${capacity} lead(s) at ${priceLabel}/lead, but this file has ${validLeads.length} valid lead(s). Increase the budget or upload fewer leads.`;
            setProcessingStatus(null);
            setUploadPhase('failed');
            setMessage({ type: 'error', text });
            return;
          }
        }
      }

      setProcessingStatus({ progress: 40, progressLabel: `${validLeads.length} valid leads — writing to DB...` });
      await new Promise(r => setTimeout(r, 0));

      // ── 4. Batch write 100 at a time, yielding between each ─────
      const BATCH_SIZE = 100;
      let totalStored = 0;

      for (let i = 0; i < validLeads.length; i += BATCH_SIZE) {
        const chunk = validLeads.slice(i, i + BATCH_SIZE);
        const batch = writeBatch(db);

        for (const lead of chunk) {
          batch.set(doc(collection(db, 'campaign_leads')), lead);
        }

        await batch.commit();
        totalStored += chunk.length;
        console.log(`[BPO] Batch inserted: ${totalStored} / ${validLeads.length}`);

        const progress = 40 + Math.round((totalStored / Math.max(validLeads.length, 1)) * 55);
        setProcessingStatus({ progress, progressLabel: `Saved ${totalStored} / ${validLeads.length} leads...` });

        await new Promise(r => setTimeout(r, 0)); // yield between batches
      }

      console.log('[BPO] Leads saved to DB. Total:', totalStored);

      // ── 5. Update campaign leadCount ────────────────────────────
      try {
        await updateDoc(doc(db, 'campaigns', campaignId), {
          leadCount: increment(totalStored),
          lastUploadedAt: new Date(),
        });
        console.log('[BPO] Campaign leadCount updated by', totalStored);
      } catch (e) {
        console.warn('[BPO] Could not update campaign leadCount (non-critical):', e.message);
      }

      // ── 6. Sync task totalLeads (server recomputes real count) ──
      // Keeps the worker marketplace "per worker" quota accurate now that
      // leads were written directly (bypassing the sheet-ingest function).
      try {
        await httpsCallable(functions, 'syncCampaignLeadCounts')({ campaignId });
        console.log('[BPO] Campaign lead counts synced to task.');
      } catch (e) {
        console.warn('[BPO] Could not sync task lead counts (non-critical):', e.message);
      }

      setUploadPhase('completed');
      setMessage({
        type: 'success',
        text: `${validLeads.length} leads stored! (${duplicatesSkipped} duplicates, ${errorsSkipped} errors skipped)`
      });
      setFile(null);
      setPreviewData(null);
      setShowPreview(false);
      fetchLeads();
      fetchUploadHistory();

    } catch (err) {
      console.error('[BPO] Local processing failed:', err);
      setUploadPhase('failed');
      setMessage({ type: 'error', text: 'Processing failed: ' + err.message });
    }
  };


  // ─── Upload & Process Pipeline ─────────────────────────────────
  // Processes leads locally (client-side) — no Cloud Function required.
  const handleUpload = async () => {
    if (!file || !selectedCampaign) {
      setMessage({ type: 'error', text: 'Please select a campaign and a file.' });
      return;
    }

    const uploadId = generateUploadId();
    console.log('[BPO] Processing started locally.');
    setMessage(null);
    setProcessingStatus(null);

    // Go straight to local processing — no Storage upload / Cloud Function needed.
    setUploadPhase('processing');
    setUploadProgress(100);
    await processLocally(file, selectedCampaign, uploadId);
  };

  const resetUpload = () => {
    setFile(null);
    setUploadPhase('idle');
    setUploadProgress(0);
    setProcessingStatus(null);
    setMessage(null);
    setPreviewData(null);
    setShowPreview(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // ─── Filtered leads for search ─────────────────────────────────
  const filteredLeads = leadsList.filter(lead => {
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    return (
      (lead.name || '').toLowerCase().includes(term) ||
      (lead.phone || '').includes(term) ||
      (lead.city || '').toLowerCase().includes(term)
    );
  });

  // ─── Phase indicator ──────────────────────────────────────────
  const PhaseIndicator = () => {
    const phases = [
      { key: 'process', label: 'Processing', icon: Database },
      { key: 'complete', label: 'Complete', icon: CheckCircle2 }
    ];

    const activeIdx = uploadPhase === 'processing' ? 0 : uploadPhase === 'completed' ? 1 : -1;

    if (activeIdx === -1) return null;

    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '20px 0' }}>
        {phases.map((phase, idx) => {
          const Icon = phase.icon;
          const isActive = idx === activeIdx;
          const isDone = idx < activeIdx;
          const color = isDone ? 'var(--color-success)' : isActive ? 'var(--color-secondary)' : 'var(--slate-300)';
          
          return (
            <React.Fragment key={phase.key}>
              {idx > 0 && (
                <div style={{ flex: 1, height: '2px', background: isDone ? 'var(--color-success)' : 'var(--slate-200)', borderRadius: '1px', transition: 'background 0.3s' }} />
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Icon size={18} style={{ color, transition: 'color 0.3s' }} />
                <span style={{ fontSize: '12px', fontWeight: isActive ? '700' : '500', color, transition: 'all 0.3s' }}>
                  {phase.label}
                </span>
              </div>
            </React.Fragment>
          );
        })}
      </div>
    );
  };

  return (
    <div>
      <div className="mb-8">
        <h1 style={{ fontSize: '30px', fontWeight: '700' }}>Leads Management</h1>
        <p className="text-muted">Production-grade lead ingestion pipeline for your campaigns.</p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(380px, 1fr) 2fr', gap: '32px' }}>
        {/* ═══ LEFT COLUMN: Upload Controls ═══ */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          
          {/* Campaign Selector */}
          <div className="card">
            <h3 className="mb-6" style={{ fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Megaphone size={18} style={{ color: 'var(--color-secondary)' }} />
              Select Campaign
            </h3>
            <div className="input-group" style={{ marginBottom: 0 }}>
              <label className="input-label">Target Campaign</label>
              <select 
                className="input-field" 
                value={selectedCampaign}
                onChange={(e) => { setSelectedCampaign(e.target.value); resetUpload(); }}
                style={{ cursor: 'pointer' }}
              >
                <option value="">Select a campaign...</option>
                {campaigns.map(c => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Upload Zone */}
          <div className="card">
            <h3 className="mb-6" style={{ fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FileSpreadsheet size={18} style={{ color: 'var(--color-secondary)' }} />
              Upload Lead Sheet
            </h3>
            <p className="text-sm text-muted mb-6">
              Supports <b>CSV</b> and <b>XLSX</b> files up to 50MB. Required columns: <b>Name</b>, <b>Phone</b>.
            </p>
            
            <div 
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              style={{
                border: `2px dashed ${isDragging ? 'var(--color-secondary)' : file ? 'var(--color-success)' : 'var(--color-border)'}`,
                borderRadius: '12px',
                padding: '32px 20px',
                textAlign: 'center',
                cursor: uploadPhase !== 'idle' && uploadPhase !== 'completed' && uploadPhase !== 'failed' ? 'default' : 'pointer',
                background: isDragging ? 'rgba(37,99,235,0.04)' : file ? 'rgba(16,185,129,0.03)' : 'transparent',
                transition: 'all 0.2s',
                position: 'relative'
              }}
            >
              <input 
                ref={fileInputRef}
                type="file" 
                accept=".csv,.xlsx" 
                onChange={handleFileChange} 
                id="lead-upload"
                style={{ display: 'none' }}
                disabled={uploadPhase === 'uploading' || uploadPhase === 'processing'}
              />
              <label htmlFor="lead-upload" style={{ cursor: uploadPhase === 'uploading' || uploadPhase === 'processing' ? 'default' : 'pointer' }}>
                <div style={{ 
                  width: '48px', height: '48px', 
                  background: file ? 'rgba(16,185,129,0.1)' : 'var(--slate-100)', 
                  borderRadius: '12px', display: 'flex', alignItems: 'center', 
                  justifyContent: 'center', margin: '0 auto 12px',
                  color: file ? 'var(--color-success)' : 'var(--slate-400)'
                }}>
                  {file ? <CheckCircle2 size={24} /> : <Upload size={24} />}
                </div>
                {file ? (
                  <div>
                    <p style={{ fontWeight: '600', fontSize: '14px' }}>{file.name}</p>
                    <p className="text-sm text-muted">{(file.size / 1024).toFixed(1)} KB · Ready to process</p>
                  </div>
                ) : (
                  <div>
                    <p style={{ fontWeight: '600', fontSize: '14px' }}>Drop CSV or Excel here</p>
                    <p className="text-sm text-muted">or click to browse · Max 50MB</p>
                  </div>
                )}
              </label>

              {file && uploadPhase === 'idle' && (
                <button 
                  onClick={(e) => { e.preventDefault(); resetUpload(); }}
                  style={{
                    position: 'absolute', top: '8px', right: '8px',
                    background: 'var(--slate-100)', border: 'none', borderRadius: '6px',
                    padding: '4px', cursor: 'pointer', color: 'var(--slate-400)'
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Preview Stats Banner */}
            {previewStats && uploadPhase === 'idle' && (
              <div style={{
                display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px',
                marginTop: '16px'
              }}>
                {[
                  { label: 'Total', value: previewStats.total, color: 'var(--slate-600)', suffix: previewStats.isPreview ? '+' : '' },
                  { label: 'Valid', value: previewStats.valid, color: 'var(--color-success)' },
                  { label: 'Invalid', value: previewStats.invalid, color: 'var(--color-error)' },
                  { label: 'Dupes', value: previewStats.dupes, color: 'var(--color-warning)' },
                ].map(s => (
                  <div key={s.label} style={{
                    padding: '10px 8px', borderRadius: '8px', background: 'var(--slate-50)',
                    textAlign: 'center', border: '1px solid var(--color-border)'
                  }}>
                    <p style={{ fontSize: '18px', fontWeight: '700', color: s.color }}>{s.value}{s.suffix}</p>
                    <p style={{ fontSize: '10px', color: 'var(--slate-400)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.5px' }}>{s.label}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Phase Indicator */}
            <PhaseIndicator />



            {/* Processing Progress */}
            {uploadPhase === 'processing' && processingStatus && (
              <div style={{ marginTop: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ fontSize: '12px', fontWeight: '600', color: 'var(--color-secondary)' }}>
                    {processingStatus.progressLabel || 'Processing...'}
                  </span>
                  <span style={{ fontSize: '12px', fontWeight: '700', color: 'var(--color-secondary)' }}>
                    {processingStatus.progress || 0}%
                  </span>
                </div>
                <div style={{ height: '6px', borderRadius: '3px', background: 'var(--slate-100)', overflow: 'hidden' }}>
                  <div style={{
                    height: '100%', borderRadius: '3px',
                    background: 'linear-gradient(90deg, #8b5cf6, #6d28d9)',
                    width: `${processingStatus.progress || 0}%`,
                    transition: 'width 0.5s ease'
                  }} />
                </div>
                {processingStatus.totalRows > 0 && (
                  <div style={{ display: 'flex', gap: '12px', marginTop: '8px', fontSize: '11px', color: 'var(--slate-500)' }}>
                    <span>Rows: {processingStatus.totalRows}</span>
                    {processingStatus.validLeads > 0 && <span>Valid: {processingStatus.validLeads}</span>}
                    {processingStatus.duplicatesSkipped > 0 && <span>Dupes: {processingStatus.duplicatesSkipped}</span>}
                  </div>
                )}
              </div>
            )}

            {/* Status Message */}
            {message && (
              <div style={{ 
                marginTop: '16px', padding: '12px 16px', borderRadius: '10px', 
                background: message.type === 'success' ? '#dcfce7' : '#fee2e2',
                color: message.type === 'success' ? '#166534' : '#dc2626',
                display: 'flex', alignItems: 'flex-start', gap: '10px', fontSize: '13px',
                lineHeight: '1.5'
              }}>
                {message.type === 'success' ? <CheckCircle2 size={16} style={{ marginTop: '2px', flexShrink: 0 }} /> : <AlertCircle size={16} style={{ marginTop: '2px', flexShrink: 0 }} />}
                <span>{message.text}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
              {file && previewData && uploadPhase === 'idle' && (
                <button 
                  className="btn btn-outline"
                  style={{ flex: 1, height: '44px' }}
                  onClick={() => setShowPreview(!showPreview)}
                >
                  <Eye size={16} />
                  {showPreview ? 'Hide Preview' : 'Preview'}
                </button>
              )}
              <button 
                className="btn btn-primary" 
                style={{ flex: file && previewData && uploadPhase === 'idle' ? 2 : 1, height: '44px', width: '100%' }}
                disabled={!file || !selectedCampaign || (uploadPhase !== 'idle' && uploadPhase !== 'completed' && uploadPhase !== 'failed')}
                onClick={uploadPhase === 'completed' || uploadPhase === 'failed' ? resetUpload : handleUpload}
              >
                {uploadPhase === 'processing' ? (
                  <><Loader2 size={16} className="animate-spin" /> Processing...</>
                ) : uploadPhase === 'completed' || uploadPhase === 'failed' ? (
                  <><Upload size={16} /> Upload Another</>
                ) : (
                  <><Database size={16} /> Process Lead Sheet</>
                )}
              </button>
            </div>
          </div>

          {/* Upload History */}
          {uploadHistory.length > 0 && (
            <div className="card" style={{ padding: 0 }}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--color-border)' }}>
                <h3 style={{ fontSize: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Clock size={16} style={{ color: 'var(--slate-400)' }} />
                  Recent Uploads
                </h3>
              </div>
              <div style={{ maxHeight: '240px', overflowY: 'auto' }}>
                {uploadHistory.map(upload => (
                  <div key={upload.id} style={{
                    padding: '12px 20px', borderBottom: '1px solid var(--color-border)',
                    display: 'flex', alignItems: 'center', gap: '12px'
                  }}>
                    <div style={{
                      width: '8px', height: '8px', borderRadius: '50%', flexShrink: 0,
                      background: upload.status === 'completed' ? 'var(--color-success)' : 
                                  upload.status === 'failed' ? 'var(--color-error)' : 'var(--color-warning)'
                    }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ fontSize: '13px', fontWeight: '500', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {upload.fileName}
                      </p>
                      <p style={{ fontSize: '11px', color: 'var(--slate-400)' }}>
                        {upload.validLeads || 0} leads · {upload.duplicatesSkipped || 0} dupes · {upload.errorsSkipped || 0} errors
                      </p>
                    </div>
                    {upload.status === 'completed' ? (
                      <CheckCircle2 size={14} style={{ color: 'var(--color-success)', flexShrink: 0 }} />
                    ) : upload.status === 'failed' ? (
                      <XCircle size={14} style={{ color: 'var(--color-error)', flexShrink: 0 }} />
                    ) : (
                      <Loader2 size={14} className="animate-spin" style={{ color: 'var(--color-warning)', flexShrink: 0 }} />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ═══ RIGHT COLUMN: Data View ═══ */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          
          {/* Stats Bar */}
          {selectedCampaign && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
              {[
                { label: 'Total Leads', value: leadsList.length, icon: Users, color: '#3b82f6', bg: '#eff6ff' },
                { label: 'Uploads', value: uploadHistory.length, icon: Upload, color: '#8b5cf6', bg: '#f5f3ff' },
                { label: 'Pending', value: leadsList.filter(l => l.status === 'pending').length, icon: Clock, color: '#f59e0b', bg: '#fffbeb' },
              ].map(stat => (
                <div key={stat.label} className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '20px' }}>
                  <div style={{ 
                    width: '44px', height: '44px', borderRadius: '12px', 
                    background: stat.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' 
                  }}>
                    <stat.icon size={20} style={{ color: stat.color }} />
                  </div>
                  <div>
                    <p style={{ fontSize: '22px', fontWeight: '700' }}>{stat.value}</p>
                    <p style={{ fontSize: '11px', color: 'var(--slate-400)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.5px' }}>{stat.label}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Preview Table (shows when file is selected) */}
          {showPreview && previewData && (
            <div className="card" style={{ padding: 0, border: '1px solid var(--color-secondary)', borderColor: 'rgba(37,99,235,0.3)' }}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--color-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(37,99,235,0.03)' }}>
                <h3 style={{ fontSize: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Eye size={16} style={{ color: 'var(--color-secondary)' }} />
                  File Preview
                  <span style={{ fontSize: '11px', color: 'var(--slate-400)', fontWeight: '400' }}>
                    (first {previewData.length} rows)
                  </span>
                </h3>
                <button 
                  onClick={() => setShowPreview(false)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-400)', padding: '4px' }}
                >
                  <X size={16} />
                </button>
              </div>
              <div style={{ overflowX: 'auto', maxHeight: '340px', overflowY: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ background: 'var(--slate-50)', position: 'sticky', top: 0, zIndex: 1 }}>
                      {['#', 'Status', 'Name', 'Phone', 'Email', 'City', 'Issue'].map(h => (
                        <th key={h} style={{ padding: '10px 14px', textAlign: 'left', fontWeight: '600', fontSize: '11px', color: 'var(--slate-500)', textTransform: 'uppercase', letterSpacing: '0.5px', borderBottom: '1px solid var(--color-border)' }}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewData.map(row => (
                      <tr key={row.idx} style={{ borderBottom: '1px solid var(--color-border)' }}>
                        <td style={{ padding: '8px 14px', color: 'var(--slate-400)', fontSize: '12px' }}>{row.idx}</td>
                        <td style={{ padding: '8px 14px' }}>
                          {row.status === 'valid' ? (
                            <CheckCircle2 size={14} style={{ color: 'var(--color-success)' }} />
                          ) : row.status === 'duplicate' ? (
                            <Copy size={14} style={{ color: 'var(--color-warning)' }} />
                          ) : (
                            <AlertTriangle size={14} style={{ color: 'var(--color-error)' }} />
                          )}
                        </td>
                        <td style={{ padding: '8px 14px', fontWeight: '500' }}>{row.name || '—'}</td>
                        <td style={{ padding: '8px 14px', fontFamily: 'monospace', fontSize: '12px' }}>{row.phone || '—'}</td>
                        <td style={{ padding: '8px 14px', color: 'var(--slate-500)' }}>{row.email || '—'}</td>
                        <td style={{ padding: '8px 14px', color: 'var(--slate-500)' }}>{row.city || '—'}</td>
                        <td style={{ padding: '8px 14px', fontSize: '11px', color: row.status === 'error' ? 'var(--color-error)' : 'var(--color-warning)' }}>
                          {row.issue || ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Campaign Leads Table */}
          <div className="card" style={{ padding: 0, display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--color-border)' }} className="flex justify-between items-center">
              <h3 style={{ fontSize: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <BarChart3 size={16} style={{ color: 'var(--slate-400)' }} />
                Campaign Leads
                {leadsList.length > 0 && (
                  <span style={{ fontSize: '12px', color: 'var(--slate-400)', fontWeight: '400' }}>
                    ({filteredLeads.length}{searchTerm ? ` of ${leadsList.length}` : ''})
                  </span>
                )}
              </h3>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }} />
                <input 
                  className="input-field" 
                  placeholder="Search leads..." 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  style={{ height: '34px', fontSize: '12px', paddingLeft: '32px', width: '220px' }}
                />
              </div>
            </div>
            
            <div style={{ flex: 1, overflowY: 'auto', maxHeight: '520px' }}>
              {loadingLeads ? (
                <div style={{ padding: '60px', textAlign: 'center' }}>
                  <Loader2 size={28} className="animate-spin" style={{ margin: '0 auto', color: 'var(--slate-200)' }} />
                </div>
              ) : !selectedCampaign ? (
                <div style={{ padding: '80px 40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                  <Megaphone size={40} style={{ opacity: 0.1, margin: '0 auto 16px' }} />
                  <p>Select a campaign to view uploaded leads.</p>
                </div>
              ) : filteredLeads.length === 0 ? (
                <div style={{ padding: '80px 40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                  <FileText size={40} style={{ opacity: 0.1, margin: '0 auto 16px' }} />
                  <p>{searchTerm ? 'No leads match your search.' : 'No leads found. Upload a lead sheet to get started.'}</p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {filteredLeads.map((lead, idx) => (
                    <div key={lead.id} style={{ 
                      padding: '14px 24px', 
                      borderBottom: '1px solid var(--color-border)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '14px',
                      transition: 'background 0.15s'
                    }} className="lead-row">
                      <div style={{ 
                        width: '32px', height: '32px', background: 'var(--slate-100)', 
                        borderRadius: '8px', display: 'flex', alignItems: 'center', 
                        justifyContent: 'center', fontWeight: 'bold', color: 'var(--slate-400)', fontSize: '11px',
                        flexShrink: 0
                      }}>
                        {idx + 1}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ fontWeight: '600', fontSize: '14px' }}>{lead.name}</p>
                        <p style={{ fontSize: '12px', color: 'var(--slate-400)' }}>
                          {lead.phone} {lead.city ? `· ${lead.city}` : ''} {lead.email ? `· ${lead.email}` : ''}
                        </p>
                      </div>
                      <span style={{ 
                        fontSize: '10px', fontWeight: '700', padding: '3px 10px', borderRadius: '6px',
                        textTransform: 'uppercase', letterSpacing: '0.5px', flexShrink: 0,
                        background: lead.status === 'pending' ? '#fef3c7' : lead.status === 'called' ? '#d1fae5' : '#f1f5f9',
                        color: lead.status === 'pending' ? '#92400e' : lead.status === 'called' ? '#065f46' : '#64748b'
                      }}>
                        {lead.status}
                      </span>
                    </div>
                  ))}
                  <div style={{ padding: '16px', textAlign: 'center', borderTop: '1px solid var(--color-border)' }}>
                    <p className="text-sm text-muted">Showing {filteredLeads.length} leads</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <style>{`
        .animate-spin {
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .lead-row:hover {
          background: var(--slate-50);
        }
        .mb-6 { margin-bottom: 16px; }
        .mb-8 { margin-bottom: 32px; }
      `}</style>
    </div>
  );
};

export default Leads;
