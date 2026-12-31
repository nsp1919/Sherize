import React, { useState, useEffect } from 'react';
import { db, auth, functions } from '../services/firebase';
import { doc, getDoc, collection, query, where, orderBy, getDocs, limit, startAfter } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { CreditCard, Wallet, ArrowUpRight, ArrowDownLeft, History, ShieldCheck, Zap, Filter, TrendingUp, TrendingDown, RefreshCw, ChevronDown, Clock, CheckCircle, XCircle, IndianRupee } from 'lucide-react';

const PAGE_SIZE = 20;

const Payments = () => {
  const [balance, setBalance] = useState(0);
  const [reserved, setReserved] = useState(0);
  const [totalDeposited, setTotalDeposited] = useState(0);
  const [totalSpent, setTotalSpent] = useState(0);
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [transactions, setTransactions] = useState([]);
  const [lastDoc, setLastDoc] = useState(null);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filter, setFilter] = useState('all'); // 'all' | 'credit' | 'debit'

  useEffect(() => {
    fetchWallet();
    fetchTransactions(true);
    
    // Load Razorpay script
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    document.body.appendChild(script);
  }, []);

  // Re-fetch when filter changes
  useEffect(() => {
    fetchTransactions(true);
  }, [filter]);

  const fetchWallet = async () => {
    if (!auth.currentUser) return;
    const walletRef = doc(db, 'client_wallets', auth.currentUser.uid);
    const walletSnap = await getDoc(walletRef);
    if (walletSnap.exists()) {
      const data = walletSnap.data();
      setBalance(data.balance || 0);
      setReserved(data.reservedBalance || 0);
      setTotalDeposited(data.totalDeposited || 0);
      setTotalSpent(data.totalSpent || 0);
    }
  };

  const fetchTransactions = async (reset = false) => {
    if (!auth.currentUser) return;
    if (!reset && loadingMore) return;

    reset ? setLoading(true) : setLoadingMore(true);

    try {
      const constraints = [
        where('userId', '==', auth.currentUser.uid),
        orderBy('createdAt', 'desc'),
        limit(PAGE_SIZE),
      ];

      if (filter !== 'all') {
        constraints.splice(1, 0, where('type', '==', filter));
      }

      if (!reset && lastDoc) {
        constraints.push(startAfter(lastDoc));
      }

      const q = query(collection(db, 'transactions'), ...constraints);
      const snap = await getDocs(q);
      const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));

      if (reset) {
        setTransactions(docs);
      } else {
        setTransactions(prev => [...prev, ...docs]);
      }

      setLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
      setHasMore(snap.docs.length === PAGE_SIZE);
    } catch (err) {
      console.error("Failed to fetch transactions", err);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  const handleAddFunds = async () => {
    if (!amount || isNaN(amount) || Number(amount) <= 0) return;
    setLoading(true);

    try {
      const createOrder = httpsCallable(functions, 'createRazorpayOrder');
      const orderResult = await createOrder({ amount: Number(amount) });
      const orderData = orderResult.data;

      const options = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency,
        name: "Human Cold BPO",
        description: "Wallet Top-up",
        order_id: orderData.id,
        config: {
          display: {
            blocks: {
              upiCollect: {
                name: "Pay via UPI ID",
                instruments: [
                  { method: "upi", flows: ["collect"] }
                ]
              }
            },
            sequence: ["block.upiCollect"],
            preferences: {
              show_default_blocks: true
            }
          }
        },
        handler: async function (response) {

          try {
            const verify = httpsCallable(functions, 'verifyPayment');
            await verify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              amount: Number(amount)
            });
            alert(`Successfully added ₹${amount} to your wallet!`);
            setAmount('');
            fetchWallet();
            fetchTransactions(true);
          } catch (err) {
            console.error(err);
            alert("Payment verification failed. If amount was deducted, please contact support.");
          }
        },
        theme: {
          color: "#0066FF"
        }
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', function (response){
        console.error(response.error);
        alert("Payment failed: " + response.error.description);
      });
      rzp.open();
    } catch (err) {
      console.error(err);
      alert("Failed to initiate checkout. Please try again later.");
    } finally {
      setLoading(false);
    }
  };

  const getSourceLabel = (source) => {
    switch (source) {
      case 'wallet_topup': return 'Wallet Top-up';
      case 'task': return 'Campaign Task';
      case 'task_deduction': return 'Campaign Task';
      case 'payout': return 'Payout';
      default: return source || 'Transaction';
    }
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case 'success': return <CheckCircle size={14} style={{ color: 'var(--color-success, #22c55e)' }} />;
      case 'pending': return <Clock size={14} style={{ color: '#f59e0b' }} />;
      case 'failed': return <XCircle size={14} style={{ color: 'var(--color-danger, #ef4444)' }} />;
      default: return <CheckCircle size={14} style={{ color: 'var(--color-success, #22c55e)' }} />;
    }
  };

  return (
    <div>
      <div className="mb-8">
        <h1 style={{ fontSize: '30px', fontWeight: '700' }}>Payments & Wallet</h1>
        <p className="text-muted">Manage your funds and view transaction history.</p>
      </div>

      {/* ─── Summary Header ─────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px', marginBottom: '32px' }}>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: 'rgba(34, 197, 94, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <TrendingUp size={22} style={{ color: '#22c55e' }} />
          </div>
          <div>
            <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', marginBottom: '2px' }}>Total Deposited</p>
            <p style={{ fontSize: '24px', fontWeight: '700', color: '#22c55e' }}>₹{totalDeposited.toLocaleString()}</p>
          </div>
        </div>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: 'rgba(239, 68, 68, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <TrendingDown size={22} style={{ color: '#ef4444' }} />
          </div>
          <div>
            <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', marginBottom: '2px' }}>Total Spent</p>
            <p style={{ fontSize: '24px', fontWeight: '700', color: '#ef4444' }}>₹{totalSpent.toLocaleString()}</p>
          </div>
        </div>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: 'rgba(59, 130, 246, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Wallet size={22} style={{ color: '#3b82f6' }} />
          </div>
          <div>
            <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', marginBottom: '2px' }}>Wallet Balance</p>
            <p style={{ fontSize: '24px', fontWeight: '700', color: '#3b82f6' }}>₹{balance.toLocaleString()}</p>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '32px' }}>
        {/* ─── Wallet & Add Funds ────────────────────────── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <div className="card" style={{ background: 'var(--color-primary)', color: 'white', border: 'none' }}>
            <div className="flex justify-between items-start mb-8">
              <div style={{ width: '40px', height: '40px', background: 'rgba(255,255,255,0.1)', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Wallet size={20} />
              </div>
              <ShieldCheck size={20} style={{ opacity: 0.5 }} />
            </div>
            <p style={{ opacity: 0.7, fontSize: '14px' }}>Available Balance</p>
            <h2 style={{ fontSize: '36px', fontWeight: '700', marginTop: '4px' }}>₹{Math.max(0, balance - reserved).toLocaleString()}</h2>
            {reserved > 0 && (
              <p style={{ opacity: 0.7, fontSize: '12px', marginTop: '4px' }}>
                ₹{reserved.toLocaleString()} reserved for active campaigns
              </p>
            )}
            <div style={{ marginTop: '24px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', background: 'rgba(255,255,255,0.1)', padding: '8px 12px', borderRadius: '8px' }}>
              <Zap size={14} />
              Instant payout enabled
            </div>
          </div>

          <div className="card">
            <h3 className="mb-8" style={{ fontSize: '18px' }}>Add Funds</h3>
            <div className="input-group">
              <label className="input-label">Amount (₹)</label>
              <input 
                className="input-field" 
                placeholder="Enter amount" 
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginBottom: '20px' }}>
              {[1000, 5000, 10000].map(val => (
                <button 
                  key={val} 
                  className="btn btn-outline" 
                  style={{ fontSize: '12px' }}
                  onClick={() => setAmount(val.toString())}
                >
                  +₹{val}
                </button>
              ))}
            </div>
            <button 
              className="btn btn-primary" 
              style={{ width: '100%' }}
              onClick={handleAddFunds}
              disabled={loading}
            >
              <CreditCard size={18} />
              {loading ? 'Processing...' : 'Secure Checkout'}
            </button>
            <p style={{ textAlign: 'center', fontSize: '11px', marginTop: '12px' }} className="text-muted">
              Powered by Razorpay. Secured with 256-bit encryption.
            </p>
          </div>
        </div>

        {/* ─── Transaction History ───────────────────────── */}
        <div className="card" style={{ padding: 0 }}>
          <div style={{ padding: '24px', borderBottom: '1px solid var(--color-border)' }}>
            <div className="flex justify-between items-center" style={{ marginBottom: '16px' }}>
              <h3 style={{ fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <History size={20} />
                Transaction History
              </h3>
              <button 
                className="btn btn-outline" 
                style={{ padding: '6px 12px', fontSize: '12px' }}
                onClick={() => { fetchWallet(); fetchTransactions(true); }}
              >
                <RefreshCw size={14} />
                Refresh
              </button>
            </div>
            {/* Filters */}
            <div style={{ display: 'flex', gap: '8px' }}>
              {[
                { key: 'all', label: 'All' },
                { key: 'credit', label: 'Credits' },
                { key: 'debit', label: 'Debits' },
              ].map(f => (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  style={{
                    padding: '6px 16px',
                    fontSize: '13px',
                    fontWeight: '500',
                    borderRadius: '20px',
                    border: filter === f.key ? 'none' : '1px solid var(--color-border)',
                    background: filter === f.key ? 'var(--color-primary)' : 'transparent',
                    color: filter === f.key ? 'white' : 'var(--color-text-muted)',
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div style={{ padding: '60px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
              <RefreshCw size={24} style={{ animation: 'spin 1s linear infinite' }} />
              <p style={{ marginTop: '12px' }}>Loading transactions...</p>
            </div>
          ) : transactions.length > 0 ? (
            <div>
              <div style={{ padding: '8px 20px' }}>
                {transactions.map((tx, idx) => (
                  <div key={tx.id || idx} style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '16px 0',
                    borderBottom: idx < transactions.length - 1 ? '1px solid var(--color-border)' : 'none',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                      <div style={{
                        width: '42px',
                        height: '42px',
                        borderRadius: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: tx.type === 'credit' ? 'rgba(34, 197, 94, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                      }}>
                        {tx.type === 'credit' 
                          ? <ArrowDownLeft size={20} style={{ color: '#22c55e' }} />
                          : <ArrowUpRight size={20} style={{ color: '#ef4444' }} />
                        }
                      </div>
                      <div>
                        <p style={{ fontWeight: '600', fontSize: '14px', marginBottom: '3px' }}>
                          {getSourceLabel(tx.source)}
                        </p>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--color-text-muted)' }}>
                          {getStatusIcon(tx.status)}
                          <span style={{ textTransform: 'capitalize' }}>{tx.status || 'success'}</span>
                          <span>•</span>
                          <span>{tx.createdAt?.toDate ? tx.createdAt.toDate().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Recent'}</span>
                        </div>
                        {tx.paymentCode && (
                          <p style={{ fontSize: '11px', color: 'var(--color-primary, #0066FF)', fontFamily: 'monospace', marginTop: '2px' }}>{tx.paymentCode}</p>
                        )}
                        {tx.description && (
                          <p style={{ fontSize: '11px', color: 'var(--color-text-muted)', marginTop: '2px' }}>{tx.description}</p>
                        )}
                      </div>
                    </div>
                    <div style={{
                      fontWeight: '700',
                      fontSize: '16px',
                      color: tx.type === 'credit' ? '#22c55e' : '#ef4444',
                    }}>
                      {tx.type === 'credit' ? '+' : '-'}₹{(tx.amount || 0).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>

              {/* Load More */}
              {hasMore && (
                <div style={{ padding: '16px 20px', borderTop: '1px solid var(--color-border)', textAlign: 'center' }}>
                  <button
                    className="btn btn-outline"
                    style={{ fontSize: '13px' }}
                    onClick={() => fetchTransactions(false)}
                    disabled={loadingMore}
                  >
                    {loadingMore ? (
                      <><RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} /> Loading...</>
                    ) : (
                      <><ChevronDown size={14} /> Load More</>
                    )}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div style={{ padding: '60px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
              <IndianRupee size={32} style={{ opacity: 0.3, marginBottom: '12px' }} />
              <p>No transactions found.</p>
              <p style={{ fontSize: '12px', marginTop: '4px' }}>
                {filter !== 'all' ? 'Try changing the filter.' : 'Transactions will appear here after you add funds or run campaigns.'}
              </p>
            </div>
          )}
        </div>
      </div>

      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
};

export default Payments;
