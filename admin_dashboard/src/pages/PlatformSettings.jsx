import React, { useState, useEffect } from 'react';
import { Settings, AlertCircle, Save, Loader2 } from 'lucide-react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../services/firebase';
import './PlatformSettings.css';

const PlatformSettings = () => {
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    
    // Default form values
    const [formData, setFormData] = useState({
        minWithdrawalAmount: 50,
        platformCommission: 10,
        maxTaskPayout: 500,
        maintenanceMode: false,
        announcement: ''
    });

    useEffect(() => {
        fetchSettings();
    }, []);

    const fetchSettings = async () => {
        try {
            setLoading(true);
            const docRef = doc(db, 'platform_settings', 'main');
            const docSnap = await getDoc(docRef);
            
            if (docSnap.exists()) {
                const data = docSnap.data();
                setFormData({
                    minWithdrawalAmount: data.minWithdrawalAmount ?? 50,
                    platformCommission: data.platformCommission ?? 10,
                    maxTaskPayout: data.maxTaskPayout ?? 500,
                    maintenanceMode: data.maintenanceMode ?? false,
                    announcement: data.announcement ?? ''
                });
            }
        } catch (error) {
            console.error('Error fetching settings:', error);
            // Fallback to defaults or maybe show a toast
        } finally {
            setLoading(false);
        }
    };

    const handleInputChange = (e) => {
        const { name, value, type, checked } = e.target;
        setFormData(prev => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value
        }));
    };

    const handleSave = async () => {
        try {
            setSaving(true);
            const docRef = doc(db, 'platform_settings', 'main');
            
            // Format numbers appropriately before saving
            const dataToSave = {
                ...formData,
                minWithdrawalAmount: Number(formData.minWithdrawalAmount),
                platformCommission: Number(formData.platformCommission),
                maxTaskPayout: Number(formData.maxTaskPayout)
            };
            
            await setDoc(docRef, dataToSave, { merge: true });
            
            // Optional: You can integrate with your SnackBar/Toast utility here
            alert('Settings saved successfully!');
        } catch (error) {
            console.error('Error saving settings:', error);
            alert('Failed to save settings');
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="settings-container" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '50vh' }}>
                <Loader2 className="loading-spinner" size={40} color="#3b82f6" />
            </div>
        );
    }

    return (
        <div className="settings-container">
            <div className="settings-header">
                <h1>Overview</h1>
                <p>Manage global configuration, payouts, and system states.</p>
            </div>

            <div className="settings-card">
                <div className="settings-section">
                    <h2 className="section-title">
                        <Settings className="section-icon" size={20} />
                        Financial Configuration
                    </h2>
                    <div className="settings-grid">
                        <div className="form-group">
                            <label>Minimum Withdrawal Amount (₹)</label>
                            <input 
                                type="number" 
                                name="minWithdrawalAmount"
                                value={formData.minWithdrawalAmount}
                                onChange={handleInputChange}
                                min="0"
                            />
                        </div>
                        <div className="form-group">
                            <label>Platform Commission (%)</label>
                            <input 
                                type="number" 
                                name="platformCommission"
                                value={formData.platformCommission}
                                onChange={handleInputChange}
                                min="0"
                                max="100"
                            />
                        </div>
                        <div className="form-group">
                            <label>Maximum Task Payout (₹)</label>
                            <input 
                                type="number" 
                                name="maxTaskPayout"
                                value={formData.maxTaskPayout}
                                onChange={handleInputChange}
                                min="0"
                            />
                        </div>
                    </div>
                </div>

                <div className="settings-section">
                    <h2 className="section-title">
                        <AlertCircle className="section-icon warning" size={20} />
                        System Status
                    </h2>
                    
                    <div className="toggle-group">
                        <div className="toggle-info">
                            <h4>Maintenance Mode</h4>
                            <p>Suspend all employee activities across the app. Employees will see a maintenance message.</p>
                        </div>
                        <label className="switch">
                            <input 
                                type="checkbox" 
                                name="maintenanceMode"
                                checked={formData.maintenanceMode}
                                onChange={handleInputChange}
                            />
                            <span className="slider round"></span>
                        </label>
                    </div>

                    <div className="form-group">
                        <label>Global Dashboard Announcement</label>
                        <textarea 
                            name="announcement"
                            value={formData.announcement}
                            onChange={handleInputChange}
                            placeholder="Enter announcement text here..."
                        ></textarea>
                        <span className="form-hint">Leave blank to hide the announcement banner.</span>
                    </div>
                </div>

                <div className="settings-footer">
                    <button 
                        className="save-btn" 
                        onClick={handleSave}
                        disabled={saving}
                    >
                        {saving ? (
                            <>
                                <Loader2 size={18} className="loading-spinner" />
                                Saving...
                            </>
                        ) : (
                            <>
                                <Save size={18} />
                                Save Configuration
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default PlatformSettings;
