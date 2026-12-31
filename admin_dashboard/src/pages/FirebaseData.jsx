import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { Database, RefreshCw, Search, X } from 'lucide-react';
import { db } from '../services/firebase';
import './FirebaseData.css';

const COLLECTIONS = [
    { id: 'users', label: 'Users' },
    { id: 'campaigns', label: 'Campaigns' },
];

function displayValue(value) {
    if (value == null || value === '') return '—';
    if (typeof value === 'object' && typeof value.toDate === 'function') {
        return value.toDate().toLocaleString();
    }
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
}

function normalizeForJson(value) {
    if (value == null || typeof value !== 'object') return value;
    if (typeof value.toDate === 'function') return value.toDate().toISOString();
    if (Array.isArray(value)) return value.map(normalizeForJson);
    return Object.fromEntries(
        Object.entries(value).map(([key, child]) => [key, normalizeForJson(child)])
    );
}

function primaryLabel(record) {
    return record.name || record.fullName || record.displayName || record.title ||
        record.campaignName || record.workerId || record.email || record.id;
}

function dateLabel(value) {
    if (value == null) return '—';
    const date = typeof value.toDate === 'function' ? value.toDate() : new Date(value);
    return Number.isNaN(date.getTime())
        ? displayValue(value)
        : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

const FirebaseData = () => {
    const [activeCollection, setActiveCollection] = useState('users');
    const [records, setRecords] = useState({ users: [], campaigns: [] });
    const [loadingCollections, setLoadingCollections] = useState({ users: true, campaigns: true });
    const [errors, setErrors] = useState({});
    const [search, setSearch] = useState('');
    const [selectedRecord, setSelectedRecord] = useState(null);
    const [refreshVersion, setRefreshVersion] = useState(0);

    useEffect(() => {
        const unsubscribers = COLLECTIONS.map(({ id }) =>
            onSnapshot(
                collection(db, id),
                (snapshot) => {
                    setRecords((current) => ({
                        ...current,
                        [id]: snapshot.docs.map((document) => ({
                            ...document.data(),
                            id: document.id,
                        })),
                    }));
                    setErrors((current) => ({ ...current, [id]: '' }));
                    setLoadingCollections((current) => ({ ...current, [id]: false }));
                },
                (error) => {
                    console.error(`Unable to load Firestore collection "${id}":`, error);
                    setErrors((current) => ({ ...current, [id]: error.message }));
                    setLoadingCollections((current) => ({ ...current, [id]: false }));
                }
            )
        );

        return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
    }, [refreshVersion]);

    const currentRecords = records[activeCollection];
    const visibleRecords = useMemo(() => {
        const term = search.trim().toLowerCase();
        if (!term) return currentRecords;
        return currentRecords.filter((record) =>
            JSON.stringify(normalizeForJson(record)).toLowerCase().includes(term)
        );
    }, [currentRecords, search]);

    const loading = loadingCollections[activeCollection];
    const refreshing = Object.values(loadingCollections).some(Boolean);
    const currentError = errors[activeCollection];

    return (
        <section className="firebase-data-page">
            <header className="firebase-data-header">
                <div>
                    <div className="firebase-data-eyebrow"><Database size={15} /> LIVE FIRESTORE VIEW</div>
                    <h1>Firebase Data</h1>
                    <p>Browse user profiles and campaigns. Updates appear automatically while this page is open.</p>
                </div>
                <button
                    className="firebase-data-refresh"
                    type="button"
                    onClick={() => {
                        setLoadingCollections({ users: true, campaigns: true });
                        setErrors({});
                        setRefreshVersion((version) => version + 1);
                    }}
                    disabled={refreshing}
                >
                    <RefreshCw size={16} className={loading ? 'is-spinning' : ''} />
                    Refresh
                </button>
            </header>

            <div className="firebase-data-toolbar">
                <div className="firebase-data-tabs" role="tablist" aria-label="Firestore collection">
                    {COLLECTIONS.map(({ id, label }) => (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={activeCollection === id}
                            className={activeCollection === id ? 'selected' : ''}
                            onClick={() => setActiveCollection(id)}
                        >
                            {label}
                            <span>{records[id].length}</span>
                        </button>
                    ))}
                </div>
                <label className="firebase-data-search">
                    <Search size={17} />
                    <input
                        type="search"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder={`Search ${activeCollection}...`}
                    />
                </label>
            </div>

            {currentError ? (
                <div className="firebase-data-message error" role="alert">
                    <strong>Could not read the {activeCollection} collection.</strong>
                    <span>{currentError}</span>
                    <span>Check your admin sign-in and Firestore access rules, then select Refresh.</span>
                </div>
            ) : loading ? (
                <div className="firebase-data-message">Loading {activeCollection} from Firebase…</div>
            ) : (
                <div className="firebase-data-table-wrap">
                    <div className="firebase-data-result-count">
                        Showing {visibleRecords.length} of {currentRecords.length} {activeCollection}
                    </div>
                    {visibleRecords.length === 0 ? (
                        <div className="firebase-data-message">
                            {currentRecords.length ? 'No records match your search.' : `No ${activeCollection} records found.`}
                        </div>
                    ) : (
                        <div className="firebase-data-scroll">
                            <table className="firebase-data-table">
                                <thead>
                                    <tr>
                                        <th>RECORD</th>
                                        <th>{activeCollection === 'users' ? 'EMAIL / PHONE' : 'CLIENT'}</th>
                                        <th>{activeCollection === 'users' ? 'ROLE' : 'STATUS'}</th>
                                        <th>CREATED</th>
                                        <th><span className="visually-hidden">Actions</span></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {visibleRecords.map((record) => (
                                        <tr key={record.id}>
                                            <td>
                                                <strong>{displayValue(primaryLabel(record))}</strong>
                                                <small>{record.id}</small>
                                            </td>
                                            <td>{displayValue(activeCollection === 'users'
                                                ? record.email || record.phoneNumber
                                                : record.clientName || record.clientId)}</td>
                                            <td>{displayValue(activeCollection === 'users'
                                                ? record.role || record.kycStatus
                                                : record.status || record.campaignCode)}</td>
                                            <td>{dateLabel(record.createdAt)}</td>
                                            <td>
                                                <button
                                                    type="button"
                                                    className="firebase-data-view"
                                                    onClick={() => setSelectedRecord({ collection: activeCollection, record })}
                                                >
                                                    View record
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {selectedRecord && (
                <div className="firebase-data-overlay" onMouseDown={(event) => {
                    if (event.target === event.currentTarget) setSelectedRecord(null);
                }}>
                    <section
                        className="firebase-data-dialog"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="firebase-data-dialog-title"
                    >
                        <header>
                            <div>
                                <span>{selectedRecord.collection} record</span>
                                <h2 id="firebase-data-dialog-title">{displayValue(primaryLabel(selectedRecord.record))}</h2>
                            </div>
                            <button type="button" aria-label="Close record details" onClick={() => setSelectedRecord(null)}>
                                <X size={20} />
                            </button>
                        </header>
                        <pre>{JSON.stringify(normalizeForJson(selectedRecord.record), null, 2)}</pre>
                    </section>
                </div>
            )}
        </section>
    );
};

export default FirebaseData;
