import { useState } from 'react';
import { BadgeCheck, ChevronDown, Mail, Phone, UserRound, X } from 'lucide-react';
import sherizeLogo from '../../public/logo-transparent.png';
import './EmployeeIdCard.css';

export default function EmployeeIdCard({ employee, onClose, administrative = false }) {
  const [failedPhoto, setFailedPhoto] = useState(null);
  const name = employee.name || employee.fullName || 'Unnamed employee';
  const employeeId = employee.employeeId || employee.workerId || 'Not issued';
  const photo = employee.photoURL || employee.profileImageUrl;
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const kyc = String(employee.kycStatus || employee.kyc_status || 'pending').toLowerCase();
  const verified = ['approved', 'verified'].includes(kyc);
  const joined = employee.createdAt?.toDate ? employee.createdAt.toDate()
    : employee.createdAt?.seconds != null ? new Date(employee.createdAt.seconds * 1000)
      : employee.createdAt ? new Date(employee.createdAt) : null;
  const joinedLabel = joined && !Number.isNaN(joined.getTime())
    ? joined.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not recorded';
  const email = employee.contactEmail || (administrative ? employee.email : '') || 'Not recorded';

  return <article className="employee-id-card" aria-label="Employee ID card">
    <header className="employee-id-card__header">
      <div className="employee-id-card__brand"><img src={sherizeLogo} alt="" /><span>Sherize<small>Employee identity</small></span></div>
      <button type="button" className="employee-id-card__close" title="Close details" aria-label="Close employee details" onClick={onClose} autoFocus><X size={18} /></button>
    </header>
    <div className="employee-id-card__identity">
      <div className="employee-id-card__portrait">
        {photo && failedPhoto !== photo
          ? <img src={photo} alt={`${name}'s portrait`} referrerPolicy="no-referrer" onError={() => setFailedPhoto(photo)} />
          : <><UserRound size={36} aria-hidden="true" /><span>{initials}</span></>}
      </div>
      <div className="employee-id-card__name">
        <span className="employee-id-card__eyebrow">Employee</span>
        <h2 id="employee-details-title">{name}</h2>
        <span className={`employee-id-card__status${employee.isActive === false ? ' employee-id-card__status--paused' : ''}`}><i />{employee.isActive === false ? 'Paused' : 'Active'}</span>
      </div>
    </div>
    <div className="employee-id-card__number"><span>Employee ID</span><strong>{employeeId}</strong></div>
    <dl className="employee-id-card__contacts">
      <div><dt><Phone size={14} />Phone</dt><dd>{employee.phone || 'Not recorded'}</dd></div>
      <div><dt><Mail size={14} />Email</dt><dd>{email}</dd></div>
    </dl>
    <dl className="employee-id-card__metadata">
      <div><dt>Joined</dt><dd>{joinedLabel}</dd></div>
      <div><dt>KYC status</dt><dd className={verified ? 'employee-id-card__verified' : ''}>{verified && <BadgeCheck size={15} />}{verified ? 'Verified' : kyc === 'rejected' ? 'Rejected' : 'Pending'}</dd></div>
      <div><dt>Created by</dt><dd>{employee.creatorName || 'Not recorded'}</dd></div>
      <div><dt>Creator ADM ID</dt><dd>{employee.creatorAdminId || 'Not recorded'}</dd></div>
    </dl>
    {administrative && <details className="employee-id-card__admin">
      <summary>Account details<ChevronDown size={16} /></summary>
      <dl className="employee-id-card__metadata">
        <div><dt>Wallet balance</dt><dd>INR {employee.walletBalance ?? 0}</dd></div>
        <div><dt>Total earned</dt><dd>INR {employee.totalEarnings ?? 0}</dd></div>
        <div><dt>Tasks done</dt><dd>{employee.completedTasks ?? 0}</dd></div>
        {employee.bankAccount && <div><dt>Bank account</dt><dd>{employee.bankAccount}</dd></div>}
        {employee.ifscCode && <div><dt>IFSC</dt><dd>{employee.ifscCode}</dd></div>}
        {employee.panNumber && <div><dt>PAN</dt><dd>{employee.panNumber}</dd></div>}
      </dl>
    </details>}
    <footer className="employee-id-card__footer"><span>SHERIZE</span><span>Employee record</span></footer>
  </article>;
}