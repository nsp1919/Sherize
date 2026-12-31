import React, { useState, useEffect, useRef } from 'react';
import { Headset, MessageSquare, BookOpen, Clock, X, Search, CheckCircle, AlertCircle, Phone, Mail, MapPin } from 'lucide-react';
import {
  collection, addDoc, query, where, onSnapshot, orderBy,
  serverTimestamp, doc, setDoc,
} from 'firebase/firestore';
import { db } from '../services/firebase';
import { useAuth } from '../context/AuthContext';

const KB_ARTICLES = [
  { id: 'kb1', category: 'Campaigns', title: 'How do I create a campaign?', body: 'Go to Campaigns → New Campaign, set your budget and payout per lead, then upload your lead sheet. The campaign activates automatically once the budget is reserved from your wallet.' },
  { id: 'kb2', category: 'Leads', title: 'Why is my lead sheet failing to parse?', body: 'Ensure your CSV has a header row with a phone-number column. Remove empty rows and non-numeric characters. Files must be UTF-8 encoded and under 5 MB.' },
  { id: 'kb3', category: 'Payments', title: 'How does wallet billing work?', body: 'Funds are reserved from your wallet when a campaign starts. You are only charged for approved, completed leads. Unused reserved budget is released back when a campaign ends.' },
  { id: 'kb4', category: 'Payments', title: 'How do I add funds to my wallet?', body: 'Open Payments → Add Funds and pay securely via Razorpay. Funds appear in your Available balance immediately after a successful payment.' },
  { id: 'kb5', category: 'Campaigns', title: 'Can I pause a running campaign?', body: 'Yes. Open the campaign and choose Pause. Employees cannot submit new work while paused, and no further budget is spent until you resume.' },
  { id: 'kb6', category: 'Analytics', title: 'Where can I see campaign performance?', body: 'The Analytics page shows calls made, leads converted, spend and conversion rates per campaign in real time.' },
];

const Support = () => {
  const { user, clientData } = useAuth();

  const [tickets, setTickets] = useState([]);
  const [ticketsLoading, setTicketsLoading] = useState(true);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newTicket, setNewTicket] = useState({ subject: '', description: '', priority: 'Normal' });
  const [submitting, setSubmitting] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [toastMsg, setToastMsg] = useState('Ticket created successfully');

  const [searchQuery, setSearchQuery] = useState('');
  const [isKbOpen, setIsKbOpen] = useState(false);

  // Live Chat State
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState([]);
  const [sendingChat, setSendingChat] = useState(false);
  const chatEndRef = useRef(null);

  const clientName =
    clientData?.companyName || clientData?.name || clientData?.fullName || 'Client';

  const toast = (msg) => {
    setToastMsg(msg);
    setShowToast(true);
    setTimeout(() => setShowToast(false), 3000);
  };

  // ── Load this client's tickets in real time ──
  useEffect(() => {
    if (!user) return undefined;
    const qy = query(collection(db, 'support_requests'), where('userId', '==', user.uid));
    const unsub = onSnapshot(
      qy,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((t) => t.source === 'client_portal')
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setTickets(rows);
        setTicketsLoading(false);
      },
      () => setTicketsLoading(false),
    );
    return unsub;
  }, [user]);

  // ── Live chat thread (real-time) ──
  useEffect(() => {
    if (!user || !isChatOpen) return undefined;
    const msgsRef = collection(db, 'support_chats', user.uid, 'messages');
    const qy = query(msgsRef, orderBy('createdAt', 'asc'));
    const unsub = onSnapshot(qy, (snap) => {
      setChatMessages(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return unsub;
  }, [user, isChatOpen]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const openChat = async () => {
    setIsChatOpen(true);
    if (!user) return;
    try {
      await setDoc(
        doc(db, 'support_chats', user.uid),
        { clientId: user.uid, clientName, status: 'open', updatedAt: serverTimestamp() },
        { merge: true },
      );
    } catch {
      /* thread is created on first message too */
    }
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || !user || sendingChat) return;
    setSendingChat(true);
    setChatInput('');
    try {
      await addDoc(collection(db, 'support_chats', user.uid, 'messages'), {
        sender: 'client',
        text,
        createdAt: serverTimestamp(),
      });
      await setDoc(
        doc(db, 'support_chats', user.uid),
        { clientId: user.uid, clientName, status: 'open', lastMessage: text, updatedAt: serverTimestamp() },
        { merge: true },
      );
    } catch (err) {
      setChatInput(text);
      toast('Could not send message');
    } finally {
      setSendingChat(false);
    }
  };

  const handleCreateTicket = async (e) => {
    e.preventDefault();
    if (!newTicket.subject.trim() || !user || submitting) return;
    setSubmitting(true);
    try {
      await addDoc(collection(db, 'support_requests'), {
        userId: user.uid,
        name: clientName,
        email: user.email || clientData?.email || '',
        subject: newTicket.subject.trim(),
        message: newTicket.description.trim(),
        priority: newTicket.priority,
        issueType: 'Client Ticket',
        status: 'open',
        source: 'client_portal',
        createdAt: serverTimestamp(),
      });
      setIsModalOpen(false);
      setNewTicket({ subject: '', description: '', priority: 'Normal' });
      toast('Ticket created successfully');
    } catch (err) {
      toast('Failed to create ticket. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusColor = (status) => {
    switch ((status || '').toLowerCase()) {
      case 'open': return 'var(--blue-600)';
      case 'in_progress':
      case 'in progress': return 'var(--color-warning)';
      case 'resolved':
      case 'closed': return 'var(--color-success)';
      default: return 'var(--slate-500)';
    }
  };

  const formatStatus = (s) => (s || 'open').toUpperCase().replace(/_/g, ' ');

  const formatWhen = (ts) => {
    const d = ts?.toDate?.();
    if (!d) return 'Just now';
    const mins = Math.floor((Date.now() - d.getTime()) / 60000);
    if (mins < 1) return 'Opened just now';
    if (mins < 60) return `Opened ${mins} min ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `Opened ${hrs} hr ago`;
    const days = Math.floor(hrs / 24);
    return `Opened ${days} day${days > 1 ? 's' : ''} ago`;
  };

  const shortId = (id) => `TCK-${String(id).slice(-5).toUpperCase()}`;

  const kbQuery = searchQuery.trim().toLowerCase();
  const filteredKb = kbQuery
    ? KB_ARTICLES.filter(
        (a) =>
          a.title.toLowerCase().includes(kbQuery) ||
          a.body.toLowerCase().includes(kbQuery) ||
          a.category.toLowerCase().includes(kbQuery),
      )
    : KB_ARTICLES;


  return (
    <div style={{ position: 'relative' }}>
      
      {/* Toast Notification */}
      {showToast && (
        <div style={{
          position: 'fixed', top: '24px', right: '24px', zIndex: 1000,
          background: 'var(--color-success)', color: 'white', padding: '16px 24px',
          borderRadius: 'var(--radius-md)', display: 'flex', alignItems: 'center', gap: '8px',
          boxShadow: 'var(--shadow-lg)'
        }}>
          <CheckCircle size={20} />
          <span style={{ fontWeight: '500' }}>{toastMsg}</span>
        </div>
      )}

      <div className="mb-8" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1 style={{ fontSize: '30px', fontWeight: '700', marginBottom: '8px' }}>Help & Support</h1>
          <p className="text-muted">Get assistance with your campaigns and billing.</p>
        </div>
        
        {/* Knowledge Base Search */}
        <div style={{ position: 'relative', width: '300px' }}>
          <Search size={18} style={{ position: 'absolute', left: '12px', top: '12px', color: 'var(--slate-400)' }} />
          <input 
            type="text" 
            placeholder="Search knowledge base..." 
            className="input-field"
            style={{ paddingLeft: '40px' }}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') setIsKbOpen(true); }}
            onFocus={() => { if (searchQuery.trim()) setIsKbOpen(true); }}
          />
        </div>
      </div>

      {/* Support Options */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '24px', marginBottom: '40px' }}>
        <div className="card" style={{ textAlign: 'center', cursor: 'pointer' }} onClick={openChat}>
          <div style={{ width: '48px', height: '48px', background: 'var(--slate-100)', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', color: 'var(--color-secondary)' }}>
            <MessageSquare size={24} />
          </div>
          <h3 style={{ fontSize: '16px', marginBottom: '8px' }}>Live Chat</h3>
          <p className="text-sm text-muted mb-4">Chat with our support team in real-time.</p>
          <button className="btn btn-outline" style={{ width: '100%' }}>Start Chat</button>
        </div>

        <div className="card" style={{ textAlign: 'center', cursor: 'pointer' }} onClick={() => setIsKbOpen(true)}>
          <div style={{ width: '48px', height: '48px', background: 'var(--slate-100)', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', color: 'var(--color-secondary)' }}>
            <BookOpen size={24} />
          </div>
          <h3 style={{ fontSize: '16px', marginBottom: '8px' }}>Knowledge Base</h3>
          <p className="text-sm text-muted mb-4">Read articles on how to optimize campaigns.</p>
          <button className="btn btn-outline" style={{ width: '100%' }}>Browse Docs</button>
        </div>

        <div className="card" style={{ textAlign: 'center', cursor: 'pointer' }} onClick={() => setIsModalOpen(true)}>
          <div style={{ width: '48px', height: '48px', background: 'var(--slate-100)', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', color: 'var(--color-secondary)' }}>
            <Headset size={24} />
          </div>
          <h3 style={{ fontSize: '16px', marginBottom: '8px' }}>Direct Support</h3>
          <p className="text-sm text-muted mb-4">Open a high-priority support ticket.</p>
          <button className="btn btn-primary" style={{ width: '100%' }}>Create Ticket</button>
        </div>
      </div>

      {/* Admin Support — direct contact details */}
      <div className="card" style={{ marginBottom: '40px' }}>
        <h3 style={{ fontSize: '18px', marginBottom: '6px' }}>Admin Support</h3>
        <p className="text-sm text-muted" style={{ marginBottom: '20px' }}>
          Reach the Sherize team directly during working hours.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
          <a
            href="tel:+917672073746"
            style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '16px', border: '1px solid var(--color-border)', borderRadius: '12px', textDecoration: 'none', color: 'inherit' }}
          >
            <div style={{ width: '42px', height: '42px', flexShrink: 0, background: 'var(--slate-100)', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-primary)' }}>
              <Phone size={20} />
            </div>
            <div>
              <div style={{ fontSize: '12px', color: 'var(--slate-400)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.4px' }}>Technical Support</div>
              <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--slate-700)' }}>+91 76720 73746</div>
            </div>
          </a>

          <a
            href="mailto:info@sherize.in"
            style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '16px', border: '1px solid var(--color-border)', borderRadius: '12px', textDecoration: 'none', color: 'inherit' }}
          >
            <div style={{ width: '42px', height: '42px', flexShrink: 0, background: 'var(--slate-100)', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-primary)' }}>
              <Mail size={20} />
            </div>
            <div>
              <div style={{ fontSize: '12px', color: 'var(--slate-400)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.4px' }}>Email Us</div>
              <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--slate-700)' }}>info@sherize.in</div>
            </div>
          </a>

          <div
            style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '16px', border: '1px solid var(--color-border)', borderRadius: '12px' }}
          >
            <div style={{ width: '42px', height: '42px', flexShrink: 0, background: 'var(--slate-100)', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-primary)' }}>
              <MapPin size={20} />
            </div>
            <div>
              <div style={{ fontSize: '12px', color: 'var(--slate-400)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.4px' }}>Office / Admin</div>
              <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--slate-700)' }}>Sherize Admin Desk</div>
              <div style={{ fontSize: '12px', color: 'var(--slate-400)' }}>Client support · Mon–Sat, 10am–7pm</div>
            </div>
          </div>
        </div>
      </div>

      {/* Recent Tickets List */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
          <h3 style={{ fontSize: '18px' }}>Recent Tickets</h3>
          <button className="btn btn-outline" style={{ padding: '6px 12px', fontSize: '13px' }} onClick={() => setIsModalOpen(true)}>New Ticket</button>
        </div>
        
        {ticketsLoading ? (
          <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--slate-500)' }}>
            <p>Loading your tickets…</p>
          </div>
        ) : tickets.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--slate-500)' }}>
            <AlertCircle size={48} style={{ margin: '0 auto 16px', opacity: 0.5 }} />
            <p>No support tickets yet.</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {tickets.map((ticket) => (
              <div key={ticket.id} className="flex items-center justify-between" style={{ padding: '20px', background: 'var(--slate-50)', borderRadius: '12px', border: '1px solid var(--slate-100)', transition: 'all 0.2s', cursor: 'pointer' }} onMouseEnter={(e) => e.currentTarget.style.borderColor = 'var(--slate-300)'} onMouseLeave={(e) => e.currentTarget.style.borderColor = 'var(--slate-100)'}>
                <div className="flex items-center gap-4">
                  <div style={{ background: 'var(--white)', padding: '10px', borderRadius: '8px', border: '1px solid var(--slate-200)' }}>
                    <Clock size={20} style={{ color: 'var(--slate-500)' }} />
                  </div>
                  <div>
                    <p style={{ fontWeight: '600', fontSize: '15px', color: 'var(--slate-800)', marginBottom: '4px' }}>
                      {ticket.subject} <span style={{ color: 'var(--slate-400)', fontSize: '13px', fontWeight: 'normal', marginLeft: '8px' }}>#{shortId(ticket.id)}</span>
                    </p>
                    <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                      <p className="text-sm text-muted">{formatWhen(ticket.createdAt)}</p>
                      <span style={{ fontSize: '12px', color: 'var(--slate-400)' }}>•</span>
                      <p className="text-sm text-muted">Priority: <strong>{ticket.priority || 'Normal'}</strong></p>
                    </div>
                  </div>
                </div>
                <div style={{ 
                  fontSize: '12px', 
                  fontWeight: '700', 
                  color: getStatusColor(ticket.status),
                  background: `${getStatusColor(ticket.status)}15`,
                  padding: '6px 12px',
                  borderRadius: '100px',
                  letterSpacing: '0.5px'
                }}>
                  {formatStatus(ticket.status)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create Ticket Modal */}
      {isModalOpen && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0, 0, 0, 0.4)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999
        }}>
          <div style={{
            background: 'var(--color-white)', borderRadius: 'var(--radius-xl)', padding: '32px',
            width: '100%', maxWidth: '500px', boxShadow: 'var(--shadow-lg)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
              <h2 style={{ fontSize: '24px', fontWeight: '700' }}>Submit Request</h2>
              <button 
                onClick={() => setIsModalOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-500)' }}
              >
                <X size={24} />
              </button>
            </div>

            <form onSubmit={handleCreateTicket}>
              <div className="input-group">
                <label className="input-label">Subject</label>
                <input 
                  type="text" 
                  className="input-field" 
                  placeholder="E.g., Cannot export lead data"
                  value={newTicket.subject}
                  onChange={(e) => setNewTicket({...newTicket, subject: e.target.value})}
                  required
                />
              </div>

              <div className="input-group">
                <label className="input-label">Priority Level</label>
                <select 
                  className="input-field"
                  value={newTicket.priority}
                  onChange={(e) => setNewTicket({...newTicket, priority: e.target.value})}
                >
                  <option value="Low">Low - General query</option>
                  <option value="Normal">Normal - Non-critical issue</option>
                  <option value="High">High - Impeding work</option>
                  <option value="Urgent">Urgent - System down</option>
                </select>
              </div>

              <div className="input-group">
                <label className="input-label">Description</label>
                <textarea 
                  className="input-field" 
                  placeholder="Please describe your issue in detail..."
                  rows="4"
                  style={{ resize: 'vertical' }}
                  value={newTicket.description}
                  onChange={(e) => setNewTicket({...newTicket, description: e.target.value})}
                  required
                ></textarea>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '32px' }}>
                <button type="button" className="btn btn-outline" onClick={() => setIsModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Submit Ticket</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Knowledge Base Modal */}
      {isKbOpen && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0, 0, 0, 0.4)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999
        }} onClick={() => setIsKbOpen(false)}>
          <div style={{
            background: 'var(--color-white)', borderRadius: 'var(--radius-xl)', padding: '32px',
            width: '100%', maxWidth: '640px', maxHeight: '80vh', overflowY: 'auto', boxShadow: 'var(--shadow-lg)'
          }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ fontSize: '24px', fontWeight: '700' }}>Knowledge Base</h2>
              <button onClick={() => setIsKbOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-500)' }}>
                <X size={24} />
              </button>
            </div>

            <div style={{ position: 'relative', marginBottom: '24px' }}>
              <Search size={18} style={{ position: 'absolute', left: '12px', top: '12px', color: 'var(--slate-400)' }} />
              <input
                type="text"
                placeholder="Search articles..."
                className="input-field"
                style={{ paddingLeft: '40px' }}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                autoFocus
              />
            </div>

            {filteredKb.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--slate-500)' }}>
                <AlertCircle size={40} style={{ margin: '0 auto 12px', opacity: 0.5 }} />
                <p>No articles match “{searchQuery}”.</p>
                <button className="btn btn-outline" style={{ marginTop: '16px' }} onClick={() => { setIsKbOpen(false); setIsModalOpen(true); }}>Contact support instead</button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {filteredKb.map((a) => (
                  <details key={a.id} style={{ background: 'var(--slate-50)', borderRadius: '12px', border: '1px solid var(--slate-100)', padding: '16px 18px' }}>
                    <summary style={{ cursor: 'pointer', fontWeight: '600', color: 'var(--slate-800)', listStyle: 'none', display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                      <span>{a.title}</span>
                      <span style={{ fontSize: '11px', fontWeight: '700', color: 'var(--color-secondary)', background: 'var(--slate-100)', padding: '2px 8px', borderRadius: '100px', whiteSpace: 'nowrap' }}>{a.category}</span>
                    </summary>
                    <p className="text-sm text-muted" style={{ marginTop: '10px', lineHeight: '1.6' }}>{a.body}</p>
                  </details>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Live Chat Floating Widget */}
      {isChatOpen && (
        <div style={{
          position: 'fixed', bottom: '32px', right: '32px', width: '360px', height: '520px',
          background: 'var(--color-white)', borderRadius: 'var(--radius-lg)', boxShadow: 'var(--shadow-lg)',
          display: 'flex', flexDirection: 'column', zIndex: 1000, border: '1px solid var(--slate-200)',
          overflow: 'hidden'
        }}>
          {/* Chat Header */}
          <div style={{ background: 'var(--color-secondary)', color: 'white', padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ background: 'white', padding: '6px', borderRadius: '50%', color: 'var(--color-secondary)', display: 'flex' }}>
                <Headset size={20} />
              </div>
              <div>
                <h3 style={{ fontSize: '15px', fontWeight: '600', margin: 0 }}>Human BPO Support</h3>
                <p style={{ fontSize: '12px', opacity: 0.9, margin: 0 }}>Typically replies in under 5 mins</p>
              </div>
            </div>
            <button onClick={() => setIsChatOpen(false)} style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer', opacity: 0.8 }} onMouseEnter={(e)=>e.currentTarget.style.opacity=1} onMouseLeave={(e)=>e.currentTarget.style.opacity=0.8}>
              <X size={20} />
            </button>
          </div>

          {/* Chat Messages */}
          <div style={{ flex: 1, padding: '16px', overflowY: 'auto', background: 'var(--slate-50)', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Greeting (not persisted) */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
              <div style={{
                maxWidth: '85%', padding: '10px 14px',
                background: 'var(--color-white)', color: 'var(--slate-800)',
                borderRadius: '12px 12px 12px 0',
                boxShadow: 'var(--shadow-sm)', border: '1px solid var(--slate-200)',
                fontSize: '14px', lineHeight: '1.4'
              }}>
                Hi there! Send us a message and our support team will reply right here.
              </div>
            </div>

            {chatMessages.map((msg) => {
              const mine = msg.sender === 'client';
              return (
                <div key={msg.id} style={{ display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start' }}>
                  <div style={{
                    maxWidth: '85%', padding: '10px 14px',
                    background: mine ? 'var(--color-secondary)' : 'var(--color-white)',
                    color: mine ? 'white' : 'var(--slate-800)',
                    borderRadius: mine ? '12px 12px 0 12px' : '12px 12px 12px 0',
                    boxShadow: 'var(--shadow-sm)', border: mine ? 'none' : '1px solid var(--slate-200)',
                    fontSize: '14px', lineHeight: '1.4'
                  }}>
                    {msg.text}
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--slate-400)', marginTop: '4px' }}>
                    {msg.createdAt?.toDate ? msg.createdAt.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                  </span>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          {/* Chat Input */}
          <form onSubmit={handleSendMessage} style={{ padding: '12px 16px', background: 'white', borderTop: '1px solid var(--slate-200)', display: 'flex', gap: '8px', alignItems: 'center' }}>
            <input 
              type="text" 
              placeholder="Write a message..." 
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              style={{ flex: 1, border: 'none', outline: 'none', fontSize: '14px', padding: '8px 0' }}
            />
            <button type="submit" disabled={!chatInput.trim() || sendingChat} style={{ 
              background: (chatInput.trim() && !sendingChat) ? 'var(--color-secondary)' : 'var(--slate-100)', 
              color: (chatInput.trim() && !sendingChat) ? 'white' : 'var(--slate-400)',
              border: 'none', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: (chatInput.trim() && !sendingChat) ? 'pointer' : 'default',
              transition: 'background 0.2s'
            }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default Support;
