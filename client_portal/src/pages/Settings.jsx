import React, { useState, useEffect, useRef } from 'react';
import { User, Pencil, Camera, Check, Mail, Building, ShieldCheck, ArrowRight } from 'lucide-react';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '../services/firebase';
import { useAuth } from '../context/AuthContext';
import NovantixCredit from '../components/NovantixCredit';

const Settings = () => {
  const { user, clientData } = useAuth();
  const fileInputRef = useRef(null);

  const [activeTab, setActiveTab] = useState('profile');
  const [isSaving, setIsSaving] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [error, setError] = useState('');

  // Form states — populated from the client's Firestore profile
  const [profileData, setProfileData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    company: ''
  });

  const [photoURL, setPhotoURL] = useState('');
  const [avatarUploading, setAvatarUploading] = useState(false);

  // Load real profile whenever the client doc resolves
  useEffect(() => {
    setProfileData({
      firstName: clientData?.firstName || '',
      lastName: clientData?.lastName || '',
      email: user?.email || clientData?.email || '',
      company: clientData?.companyName || ''
    });
    setPhotoURL(clientData?.photoURL || '');
  }, [clientData, user]);

  const initials = (
    `${profileData.firstName?.[0] || ''}${profileData.lastName?.[0] || ''}`.trim() ||
    profileData.company?.[0] ||
    profileData.email?.[0] ||
    'C'
  ).toUpperCase();

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    if (!user) return;
    setError('');
    setIsSaving(true);
    try {
      await setDoc(
        doc(db, 'clients', user.uid),
        {
          firstName: profileData.firstName.trim(),
          lastName: profileData.lastName.trim(),
          companyName: profileData.company.trim(),
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 3000);
    } catch (err) {
      setError(err.message || 'Failed to save changes.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAvatarSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    if (file.size > 2 * 1024 * 1024) {
      setError('Image must be smaller than 2MB.');
      return;
    }
    setError('');
    setAvatarUploading(true);
    try {
      const avatarRef = storageRef(storage, `profile/${user.uid}/profile.jpg`);
      await uploadBytes(avatarRef, file);
      const url = await getDownloadURL(avatarRef);
      await setDoc(doc(db, 'clients', user.uid), { photoURL: url }, { merge: true });
      setPhotoURL(url);
    } catch (err) {
      setError(err.message || 'Failed to upload image.');
    } finally {
      setAvatarUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAvatarRemove = async () => {
    if (!user) return;
    setError('');
    try {
      await setDoc(doc(db, 'clients', user.uid), { photoURL: '' }, { merge: true });
      setPhotoURL('');
    } catch (err) {
      setError(err.message || 'Failed to remove image.');
    }
  };

  const tabs = [
    { id: 'profile', label: 'My Profile', icon: User, desc: 'View profile information' },
    { id: 'edit-profile', label: 'Edit Profile', icon: Pencil, desc: 'Update profile details' }
  ];

  const fullName = `${profileData.firstName} ${profileData.lastName}`.trim() || 'Client User';

  return (
    <div style={{ maxWidth: '1000px', margin: '0 auto', paddingBottom: '40px' }}>
      
      {/* Header */}
      <div className="mb-8" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ fontSize: '32px', fontWeight: '700', letterSpacing: '-0.5px', marginBottom: '8px' }}>
            {activeTab === 'profile' ? 'My Profile' : 'Edit Profile'}
          </h1>
          <p className="text-muted" style={{ fontSize: '15px' }}>
            {activeTab === 'profile' ? 'View your account and personal details.' : 'Update your account settings and preferences.'}
          </p>
        </div>
        
        {/* Action Button Area */}
        <div style={{ position: 'relative' }}>
          {showSuccess && (
            <div style={{ 
              position: 'absolute', right: '110%', top: '50%', transform: 'translateY(-50%)',
              color: 'var(--color-success)', display: 'flex', alignItems: 'center', gap: '6px',
              fontWeight: 500, whiteSpace: 'nowrap', animation: 'fadeIn 0.3s'
            }}>
              <Check size={18} /> Saved successfully
            </div>
          )}
          {error && (
            <div style={{ 
              position: 'absolute', right: '110%', top: '50%', transform: 'translateY(-50%)',
              color: 'var(--color-error)', fontWeight: 500, whiteSpace: 'nowrap', fontSize: '13px'
            }}>
              {error}
            </div>
          )}
          
          {activeTab === 'edit-profile' ? (
            <button 
              onClick={handleSave} 
              className="btn btn-primary" 
              style={{ minWidth: '130px', transition: 'all 0.3s' }}
              disabled={isSaving}
            >
              {isSaving ? (
                <div style={{ width: '16px', height: '16px', border: '2px solid rgba(255,255,255,0.3)', borderRadius: '50%', borderTopColor: 'white', animation: 'spin 1s linear infinite' }} />
              ) : 'Save Changes'}
            </button>
          ) : (
            <button 
              onClick={() => setActiveTab('edit-profile')} 
              className="btn btn-outline" 
              style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 20px', borderRadius: '10px' }}
            >
              <Pencil size={16} /> Edit Profile
            </button>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', gap: '40px', alignItems: 'flex-start' }}>
        
        {/* Sidebar Nav */}
        <div style={{ width: '260px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {tabs.map(tab => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  display: 'flex', alignItems: 'center', gap: '14px',
                  padding: '14px 16px', borderRadius: '12px',
                  border: 'none', background: isActive ? 'var(--blue-50)' : 'transparent',
                  color: isActive ? 'var(--blue-700)' : 'var(--slate-600)',
                  cursor: 'pointer', textAlign: 'left',
                  transition: 'all 0.2s',
                  position: 'relative'
                }}
                onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = 'var(--slate-50)'; }}
                onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = 'transparent'; }}
              >
                {isActive && (
                  <div style={{ position: 'absolute', left: 0, top: '10%', height: '80%', width: '3px', background: 'var(--blue-600)', borderRadius: '0 4px 4px 0' }} />
                )}
                <div style={{ 
                  background: isActive ? 'white' : 'var(--slate-100)', 
                  padding: '8px', borderRadius: '8px', 
                  color: isActive ? 'var(--blue-600)' : 'var(--slate-500)',
                  boxShadow: isActive ? 'var(--shadow-sm)' : 'none'
                }}>
                  <tab.icon size={20} />
                </div>
                <div>
                  <div style={{ fontWeight: '600', fontSize: '14px', marginBottom: '2px' }}>{tab.label}</div>
                  <div style={{ fontSize: '12px', color: isActive ? 'var(--blue-500)' : 'var(--slate-400)' }}>{tab.desc}</div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Content Area */}
        <div style={{ flex: 1 }}>
          <div className="card" style={{ padding: '32px', boxShadow: 'var(--shadow-sm)', border: '1px solid var(--slate-200)', borderRadius: '16px' }}>
            
            {/* Tab 1: My Profile (View Mode) */}
            {activeTab === 'profile' && (
              <div style={{ animation: 'fadeIn 0.3s' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '24px', marginBottom: '32px', paddingBottom: '32px', borderBottom: '1px solid var(--slate-100)' }}>
                  <div style={{ 
                    width: '84px', height: '84px', borderRadius: '50%', 
                    background: 'var(--blue-100)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: 'var(--blue-600)', fontSize: '30px', fontWeight: '700',
                    overflow: 'hidden', flexShrink: 0, border: '3px solid white', boxShadow: 'var(--shadow-sm)'
                  }}>
                    {photoURL ? (
                      <img src={photoURL} alt="Avatar" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : initials}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '4px' }}>
                      <h2 style={{ fontSize: '22px', fontWeight: '700', color: 'var(--slate-900)' }}>{fullName}</h2>
                      <span style={{ 
                        background: 'var(--blue-50)', color: 'var(--blue-700)', 
                        padding: '4px 10px', borderRadius: '20px', fontSize: '12px', fontWeight: '600',
                        display: 'inline-flex', alignItems: 'center', gap: '4px'
                      }}>
                        <ShieldCheck size={14} /> Client
                      </span>
                    </div>
                    <p style={{ fontSize: '14px', color: 'var(--slate-500)', marginBottom: '8px' }}>{profileData.email}</p>
                    {profileData.company && (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', color: 'var(--slate-600)', background: 'var(--slate-100)', padding: '4px 10px', borderRadius: '6px' }}>
                        <Building size={14} /> {profileData.company}
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginBottom: '32px' }}>
                  <div style={{ background: 'var(--slate-50)', padding: '20px', borderRadius: '12px', border: '1px solid var(--slate-200)' }}>
                    <div style={{ fontSize: '12px', fontWeight: '600', textTransform: 'uppercase', color: 'var(--slate-400)', letterSpacing: '0.5px', marginBottom: '16px' }}>
                      Personal Information
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <div>
                        <div style={{ fontSize: '12px', color: 'var(--slate-500)' }}>First Name</div>
                        <div style={{ fontSize: '15px', fontWeight: '600', color: 'var(--slate-800)' }}>{profileData.firstName || '—'}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '12px', color: 'var(--slate-500)' }}>Last Name</div>
                        <div style={{ fontSize: '15px', fontWeight: '600', color: 'var(--slate-800)' }}>{profileData.lastName || '—'}</div>
                      </div>
                    </div>
                  </div>

                  <div style={{ background: 'var(--slate-50)', padding: '20px', borderRadius: '12px', border: '1px solid var(--slate-200)' }}>
                    <div style={{ fontSize: '12px', fontWeight: '600', textTransform: 'uppercase', color: 'var(--slate-400)', letterSpacing: '0.5px', marginBottom: '16px' }}>
                      Company & Account Details
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <div>
                        <div style={{ fontSize: '12px', color: 'var(--slate-500)' }}>Email Address</div>
                        <div style={{ fontSize: '15px', fontWeight: '600', color: 'var(--slate-800)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Mail size={14} color="var(--slate-400)" /> {profileData.email}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '12px', color: 'var(--slate-500)' }}>Company Name</div>
                        <div style={{ fontSize: '15px', fontWeight: '600', color: 'var(--slate-800)' }}>{profileData.company || '—'}</div>
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button 
                    onClick={() => setActiveTab('edit-profile')} 
                    className="btn btn-primary" 
                    style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 24px', borderRadius: '10px' }}
                  >
                    Edit Profile <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            )}

            {/* Tab 2: Edit Profile (Edit Mode) */}
            {activeTab === 'edit-profile' && (
              <div style={{ animation: 'fadeIn 0.3s' }}>
                <h2 style={{ fontSize: '20px', fontWeight: '600', marginBottom: '24px' }}>Public Profile</h2>
                
                <div style={{ display: 'flex', alignItems: 'center', gap: '24px', marginBottom: '32px', paddingBottom: '32px', borderBottom: '1px solid var(--slate-100)' }}>
                  <div style={{ 
                    width: '80px', height: '80px', borderRadius: '50%', 
                    background: 'var(--blue-100)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: 'var(--blue-600)', fontSize: '28px', fontWeight: '600', position: 'relative',
                    overflow: 'hidden', flexShrink: 0
                  }}>
                    {photoURL ? (
                      <img src={photoURL} alt="Avatar" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : initials}
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      style={{
                        position: 'absolute', bottom: '-4px', right: '-4px', 
                        background: 'white', border: '1px solid var(--slate-200)',
                        borderRadius: '50%', padding: '6px', cursor: 'pointer',
                        boxShadow: 'var(--shadow-sm)'
                      }}>
                      <Camera size={14} color="var(--slate-600)" />
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png, image/jpeg"
                      style={{ display: 'none' }}
                      onChange={handleAvatarSelect}
                    />
                  </div>
                  <div>
                    <h3 style={{ fontSize: '16px', fontWeight: '600', marginBottom: '4px' }}>Your Avatar</h3>
                    <p style={{ fontSize: '13px', color: 'var(--slate-500)', marginBottom: '12px' }}>PNG or JPG no larger than 2MB.</p>
                    <div style={{ display: 'flex', gap: '12px' }}>
                      <button className="btn btn-outline" style={{ padding: '6px 16px', fontSize: '13px' }} onClick={() => fileInputRef.current?.click()} disabled={avatarUploading}>
                        {avatarUploading ? 'Uploading…' : 'Upload new image'}
                      </button>
                      <button className="btn btn-outline" style={{ padding: '6px 16px', fontSize: '13px', color: 'var(--color-error)', borderColor: 'var(--red-100)' }} onClick={handleAvatarRemove} disabled={avatarUploading || !photoURL}>Remove</button>
                    </div>
                  </div>
                </div>

                <form onSubmit={handleSave}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginBottom: '24px' }}>
                    <div className="input-group" style={{ margin: 0 }}>
                      <label className="input-label">First Name</label>
                      <input type="text" className="input-field" value={profileData.firstName} onChange={(e) => setProfileData({...profileData, firstName: e.target.value})} placeholder="Enter first name" />
                    </div>
                    <div className="input-group" style={{ margin: 0 }}>
                      <label className="input-label">Last Name</label>
                      <input type="text" className="input-field" value={profileData.lastName} onChange={(e) => setProfileData({...profileData, lastName: e.target.value})} placeholder="Enter last name" />
                    </div>
                  </div>

                  <div className="input-group">
                    <label className="input-label">Email Address</label>
                    <input type="email" className="input-field" value={profileData.email} readOnly disabled style={{ background: 'var(--slate-50)', cursor: 'not-allowed' }} />
                    <p style={{ fontSize: '12px', color: 'var(--slate-400)', marginTop: '8px' }}>This is your sign-in email and cannot be changed here.</p>
                  </div>
                  
                  <div className="input-group">
                    <label className="input-label">Company Name</label>
                    <input type="text" className="input-field" value={profileData.company} onChange={(e) => setProfileData({...profileData, company: e.target.value})} placeholder="Enter company name" />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '32px', paddingTop: '20px', borderTop: '1px solid var(--slate-100)' }}>
                    <button 
                      type="submit"
                      className="btn btn-primary" 
                      style={{ minWidth: '140px', padding: '12px 24px', borderRadius: '10px' }}
                      disabled={isSaving}
                    >
                      {isSaving ? 'Saving…' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
      
      <style>{`
        @keyframes fadeIn { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes spin { 100% { transform: rotate(360deg); } }
      `}</style>

      <NovantixCredit style={{ marginTop: '40px' }} />
    </div>
  );
};

export default Settings;
