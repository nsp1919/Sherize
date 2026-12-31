import { useDeferredValue, useEffect, useRef, useState } from 'react'
import {
  BadgeCheck,
  CalendarDays,
  Check,
  ChevronRight,
  ClipboardList,
  Copy,
  KeyRound,
  LoaderCircle,
  LogOut,
  Megaphone,
  MoreVertical,
  RotateCcw,
  Search,
  ShieldCheck,
  Target,
  UserPlus,
  Users,
  X,
  Eye,
  EyeOff,
} from 'lucide-react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import { collection, doc, getDoc, onSnapshot, query, where } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { auth, db, functions } from './firebase'
import TeamCampaigns from './TeamCampaigns'
import EmployeeIdCard from './components/EmployeeIdCard'
import './App.css'

const ALLOWED_ROLES = ['team_leader', 'admin', 'super_admin']
const EMPTY_EMPLOYEE = { fullName: '', contactEmail: '', phone: '', password: '' }

const createEmployeeAccount = httpsCallable(functions, 'createEmployeeAccount')
const assignEmployeeTask = httpsCallable(functions, 'assignEmployeeTask')
const getTaskAssignmentEmployees = httpsCallable(functions, 'getTaskAssignmentEmployees')
const getTeamLeaderEmployees = httpsCallable(functions, 'getTeamLeaderEmployees')
const revokeTaskAssignment = httpsCallable(functions, 'revokeTaskAssignment')
const resetUserPassword = httpsCallable(functions, 'resetUserPassword')
const updateTaskDistribution = httpsCallable(functions, 'updateTaskDistribution')

function rolesOf(user) {
  return [...new Set([user?.role, ...(Array.isArray(user?.roles) ? user.roles : [])].filter(Boolean))]
}

function isEligibleWorker(worker) {
  const kycStatus = String(worker?.kycStatus || worker?.kyc_status || '').toLowerCase()
  return worker?.isActive !== false && ['approved', 'verified'].includes(kycStatus)
}

function generatePassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(9))
  return `${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('')}7!`
}

function friendlyError(error) {
  return String(error?.message || 'Something went wrong.')
    .replace(/^Firebase:\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .replace(/\(functions\/[\w-]+\)\.?/i, '')
    .trim()
}

function formatTime(value) {
  if (!value) return 'Not recorded'
  const date = typeof value.toDate === 'function' ? value.toDate()
    : typeof value.seconds === 'number' ? new Date(value.seconds * 1000) : new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not recorded'
  return date.toLocaleString('en-IN', {
    year: 'numeric',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  })
}

function assignmentTimeline(assignment) {
  const rows = [['Assigned', assignment.assignedAt], ['Accepted', assignment.acceptedAt]]
  if (assignment.startedAt) rows.push(['Started', assignment.startedAt])
  rows.push([assignment.status === 'out_of_tat' ? 'Expired' : 'Deadline', assignment.tatDeadline])
  if (assignment.status === 'completed') rows.push(['Completed', assignment.completedAt])
  if (assignment.status === 'revoked') rows.push(['Revoked', assignment.revokedAt])
  rows.push(['Last updated', assignment.updatedAt])
  return rows
}

function historyDateKey(assignment) {
  const value = assignment.updatedAt || assignment.assignedAt || assignment.acceptedAt
  if (!value) return ''
  const date = value.toDate ? value.toDate() : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function Login({ onError }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [show, setShow] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setSubmitting(true)
    onError('')
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password)
    } catch (error) {
      onError(friendlyError(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="login-shell">
      <section className="login-panel">
        <div className="brand-mark" aria-hidden="true">S</div>
        <p className="eyebrow">Sherize operations</p>
        <h1>Team leader desk</h1>

        <form onSubmit={submit} className="login-form">
          <label>
            Work email
            <input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </label>
          <label style={{ position: 'relative' }}>
            Password
            <input type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required style={{ paddingRight: '40px' }} />
            <button type="button" onClick={() => setShow((value) => !value)} aria-label={show ? 'Hide password' : 'Show password'} style={{ position: 'absolute', right: '8px', bottom: 0, height: '44px', display: 'flex', alignItems: 'center', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--ink-soft)' }}>
              {show ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </label>
          <button className="primary-button login-button" disabled={submitting}>
            {submitting ? <LoaderCircle className="spin" size={18} /> : <ShieldCheck size={18} />}
            {submitting ? 'Signing in' : 'Sign in'}
          </button>
        </form>
      </section>
    </main>
  )
}

function EmployeeModal({ issued, form, setForm, saving, onClose, onSubmit, onCopy, copied }) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="employee-modal-title">
        <header className="modal-header">
          <div>
            <p className="eyebrow">Roster entry</p>
            <h2 id="employee-modal-title">{issued ? 'Credentials issued' : 'Add employee'}</h2>
          </div>
          <button className="icon-button" onClick={onClose} title="Close"><X size={18} /></button>
        </header>

        {issued ? (
          <div className="credential-sheet">
            <BadgeCheck size={28} />
            <p>Account created · KYC approval required before task assignment</p>
            <dl>
              <div><dt>Employee ID</dt><dd>{issued.employeeId}</dd></div>
              <div><dt>Password</dt><dd>{issued.password}</dd></div>
            </dl>
            <button className="primary-button" onClick={onCopy}>
              {copied ? <Check size={17} /> : <Copy size={17} />}
              {copied ? 'Copied' : 'Copy credentials'}
            </button>
          </div>
        ) : (
          <form className="employee-form" onSubmit={onSubmit}>
            <label className="field-wide">
              Full name
              <input value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} required autoFocus />
            </label>
            <label>
              Contact email
              <input type="email" value={form.contactEmail} onChange={(event) => setForm({ ...form, contactEmail: event.target.value })} />
            </label>
            <label>
              Phone
              <input type="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
            </label>
            <label className="field-wide">
              Temporary password
              <span className="password-field">
                <input value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} minLength={6} required />
                <button type="button" onClick={() => setForm({ ...form, password: generatePassword() })}>Generate</button>
              </span>
            </label>
            <footer className="modal-actions field-wide">
              <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
              <button className="primary-button" disabled={saving}>
                {saving ? <LoaderCircle className="spin" size={17} /> : <UserPlus size={17} />}
                {saving ? 'Creating' : 'Create employee'}
              </button>
            </footer>
          </form>
        )}
      </section>
    </div>
  )
}

function ResetModal({ employee, password, setPassword, saving, saved, onClose, onSubmit }) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="modal modal-small" role="dialog" aria-modal="true" aria-labelledby="reset-modal-title">
        <header className="modal-header">
          <div>
            <p className="eyebrow">{employee.employeeId || employee.workerId}</p>
            <h2 id="reset-modal-title">{saved ? 'Password updated' : 'Reset password'}</h2>
          </div>
          <button className="icon-button" onClick={onClose} disabled={saving} title="Close"><X size={18} /></button>
        </header>
        <form className="employee-form" onSubmit={onSubmit}>
          <label className="field-wide">
            {saved ? 'Saved password' : 'New password'}
            <span className="password-field">
              <input value={password} onChange={(event) => setPassword(event.target.value)} readOnly={saving || saved} autoComplete="new-password" minLength={6} required autoFocus />
              {!saved && <button type="button" disabled={saving} onClick={() => setPassword(generatePassword())}>Generate</button>}
            </span>
          </label>
          <footer className="modal-actions field-wide">
            <button type="button" className="secondary-button" disabled={saving} onClick={onClose}>{saved ? 'Done' : 'Cancel'}</button>
            {!saved && <button className="primary-button" disabled={saving}>
              {saving ? <LoaderCircle className="spin" size={17} /> : <KeyRound size={17} />}
              {saving ? 'Resetting' : 'Reset password'}
            </button>}
          </footer>
        </form>
      </section>
    </div>
  )
}

function Dashboard({ profile, onError }) {
  const [workers, setWorkers] = useState([])
  const [rosterLoading, setRosterLoading] = useState(true)
  const [rosterError, setRosterError] = useState('')
  const [rosterRevision, setRosterRevision] = useState(0)
  const [detailEmployee, setDetailEmployee] = useState(null)
  const detailDialog = useRef(null)
  const [tasks, setTasks] = useState([])
  const [assignments, setAssignments] = useState([])
  const [assignmentHistory, setAssignmentHistory] = useState([])
  const [assignmentEmployees, setAssignmentEmployees] = useState({})
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [selectedWorkerIds, setSelectedWorkerIds] = useState([])
  const [selectedTaskId, setSelectedTaskId] = useState('')
  const [showEmployeeModal, setShowEmployeeModal] = useState(false)
  const [employeeForm, setEmployeeForm] = useState(EMPTY_EMPLOYEE)
  const [issued, setIssued] = useState(null)
  const [copied, setCopied] = useState(false)
  const [resetEmployee, setResetEmployee] = useState(null)
  const [resetPassword, setResetPassword] = useState('')
  const [resetSaved, setResetSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [assigning, setAssigning] = useState(false)
  const [revoking, setRevoking] = useState('')
  const [distributing, setDistributing] = useState('')
  const [notice, setNotice] = useState('')
  const [deskView, setDeskView] = useState('employees')
  const [showHistory, setShowHistory] = useState(false)
  const [historyMonth, setHistoryMonth] = useState(() => historyDateKey({ updatedAt: new Date() }).slice(0, 7))
  const [historyDay, setHistoryDay] = useState('')
  const [assignmentSearch, setAssignmentSearch] = useState('')
  const [assignmentFilter, setAssignmentFilter] = useState('all')

  useEffect(() => {
    let cancelled = false
    let loading = false
    const loadRoster = async () => {
      if (loading) return
      loading = true
      try {
        const result = await getTeamLeaderEmployees()
        if (cancelled) return
        setWorkers(result.data.employees.sort((first, second) => (first.name || first.fullName || '').localeCompare(second.name || second.fullName || '')))
        setRosterError('')
      } catch (error) {
        if (!cancelled) {
          setWorkers([])
          setRosterError(friendlyError(error))
        }
      } finally {
        loading = false
        if (!cancelled) setRosterLoading(false)
      }
    }
    loadRoster()
    const refresh = window.setInterval(loadRoster, 60000)
    window.addEventListener('focus', loadRoster)
    return () => {
      cancelled = true
      window.clearInterval(refresh)
      window.removeEventListener('focus', loadRoster)
    }
  }, [profile.uid, rosterRevision])

  useEffect(() => {
    if (detailEmployee) detailDialog.current?.showModal()
  }, [detailEmployee])

  useEffect(() => {
    const unsubTasks = onSnapshot(query(collection(db, 'tasks'), where('status', '==', 'pending_team_leader')), (snapshot) => {
      const rows = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
      rows.sort((a, b) => (a.title || '').localeCompare(b.title || ''))
      setTasks(rows)
    }, (error) => onError(friendlyError(error)))

    const unsubAssignments = onSnapshot(query(collection(db, 'task_assignments'), where('status', 'in', ['active', 'in_progress', 'out_of_tat_processing'])), (snapshot) => {
      setAssignments(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })))
    }, (error) => {
      setAssignments([])
      onError(friendlyError(error))
    })

    const unsubHistory = onSnapshot(query(collection(db, 'task_assignments'), where('status', 'in', ['completed', 'revoked', 'cancelled', 'rejected', 'out_of_tat'])), (snapshot) => {
      setAssignmentHistory(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
        .filter((assignment) => !['active', 'in_progress', 'out_of_tat_processing'].includes(assignment.status))
        .sort((first, second) => (second.updatedAt?.toMillis?.() || 0) - (first.updatedAt?.toMillis?.() || 0)))
    }, (error) => onError(friendlyError(error)))

    return () => {
      unsubTasks()
      unsubAssignments()
      unsubHistory()
    }
  }, [profile, onError])

  const employeeLookupIds = JSON.stringify([...new Set([...assignments, ...assignmentHistory]
    .map((assignment) => assignment.id))].sort())

  useEffect(() => {
    const assignmentIds = JSON.parse(employeeLookupIds)
    if (!assignmentIds.length) return
    let cancelled = false
    const loadEmployees = async () => {
      try {
        const employees = []
        for (let offset = 0; offset < assignmentIds.length; offset += 50) {
          const result = await getTaskAssignmentEmployees({ assignmentIds: assignmentIds.slice(offset, offset + 50) })
          if (cancelled) return
          employees.push(...result.data.employees)
        }
        setAssignmentEmployees(Object.fromEntries(employees.map((employee) => [employee.assignmentId, employee])))
      } catch {
        if (!cancelled) {
          setAssignmentEmployees({})
          onError('Employee names and IDs could not be loaded. Refresh to retry.')
        }
      }
    }
    loadEmployees()
    return () => { cancelled = true }
  }, [employeeLookupIds, onError])

  const queryText = deferredSearch.trim().toLowerCase()
  const filteredWorkers = workers.filter((worker) => [worker.name, worker.fullName, worker.employeeId, worker.workerId, worker.phone]
    .some((value) => String(value || '').toLowerCase().includes(queryText)))
  const pendingTasks = tasks.filter((task) => task.status === 'pending_team_leader')
  const openTasks = pendingTasks
  const openAssignments = assignments.filter((assignment) => ['active', 'in_progress', 'out_of_tat_processing'].includes(assignment.status))
    .sort((first, second) => {
      const firstTime = first.assignedAt || first.acceptedAt
      const secondTime = second.assignedAt || second.acceptedAt
      return (secondTime?.toMillis?.() || Number(secondTime) || 0) - (firstTime?.toMillis?.() || Number(firstTime) || 0)
    })
  const selectedWorkers = workers.filter((worker) => selectedWorkerIds.includes(worker.id))
  const historyDates = assignmentHistory.map(historyDateKey)
  const [calendarYear, calendarMonth] = historyMonth.split('-').map(Number)
  const calendarDays = new Date(calendarYear, calendarMonth, 0).getDate()
  const calendarOffset = new Date(calendarYear, calendarMonth - 1, 1).getDay()
  const visibleAssignments = showHistory ? assignmentHistory.filter(assignment => {
    const date = historyDateKey(assignment)
    return historyDay === 'undated' ? !date : historyDay ? date === historyDay : date.startsWith(historyMonth)
  }) : openAssignments
  const selectedTask = openTasks.find((task) => task.id === selectedTaskId) || openTasks[0]
  const eligibleVisibleWorkers = filteredWorkers.filter(isEligibleWorker)
  const allEligibleVisibleSelected = eligibleVisibleWorkers.length > 0
    && eligibleVisibleWorkers.every((worker) => selectedWorkerIds.includes(worker.id))

  const showNotice = (message) => {
    setNotice(message)
    window.setTimeout(() => setNotice(''), 3200)
  }

  const openEmployee = () => {
    setEmployeeForm({ ...EMPTY_EMPLOYEE, password: generatePassword() })
    setIssued(null)
    setCopied(false)
    setShowEmployeeModal(true)
  }

  const submitEmployee = async (event) => {
    event.preventDefault()
    setSaving(true)
    onError('')
    try {
      const result = await createEmployeeAccount(employeeForm)
      setIssued({ employeeId: result.data.employeeId, password: employeeForm.password })
      setRosterRevision((revision) => revision + 1)
      showNotice(`${employeeForm.fullName} added to the roster`)
    } catch (error) {
      onError(friendlyError(error))
    } finally {
      setSaving(false)
    }
  }

  const copyCredentials = async () => {
    await navigator.clipboard.writeText(`Employee ID: ${issued.employeeId}\nPassword: ${issued.password}`)
    setCopied(true)
  }

  const submitAssignment = async () => {
    if (!selectedWorkers.length || !selectedTask) return
    setAssigning(true)
    onError('')
    try {
      await assignEmployeeTask({ employeeUids: selectedWorkers.map((worker) => worker.id), taskId: selectedTask.id })
      showNotice(`${selectedTask.title} assigned to ${selectedWorkers.length} employee${selectedWorkers.length === 1 ? '' : 's'}`)
      setSelectedWorkerIds([])
      setAssignmentSearch('')
      setAssignmentFilter('all')
      setShowHistory(false)
      setDeskView('assignments')
    } catch (error) {
      onError(friendlyError(error))
    } finally {
      setAssigning(false)
    }
  }

  const publishToMarketplace = async () => {
    if (!selectedTask) return
    setDistributing(selectedTask.id)
    onError('')
    try {
      await updateTaskDistribution({ taskId: selectedTask.id, action: 'publish' })
      showNotice(`${selectedTask.taskCode || 'Task'} is now visible to everyone in the marketplace`)
    } catch (error) {
      onError(friendlyError(error))
    } finally {
      setDistributing('')
    }
  }

  const revokeAssignment = async (assignment) => {
    if (revoking || !window.confirm(`Revoke ${assignment.title || assignment.taskId}? Completed work stays saved. Only unfinished leads return for assignment; unpaid completed work goes to Super Admin after QA approval.`)) return
    setRevoking(assignment.id)
    onError('')
    try {
      await revokeTaskAssignment({ taskId: assignment.taskId, employeeUid: assignment.userId, assignmentId: assignment.id })
      showNotice('Assignment revoked. Completed work preserved.')
    } catch (error) {
      onError(friendlyError(error))
    } finally {
      setRevoking('')
    }
  }

  const toggleWorker = (workerId) => {
    setSelectedWorkerIds((current) => current.includes(workerId)
      ? current.filter((id) => id !== workerId)
      : [...current, workerId])
  }

  const toggleAllVisibleWorkers = () => {
    const visibleIds = eligibleVisibleWorkers.map((worker) => worker.id)
    setSelectedWorkerIds((current) => allEligibleVisibleSelected
      ? current.filter((id) => !visibleIds.includes(id))
      : [...new Set([...current, ...visibleIds])])
  }

  const submitReset = async (event) => {
    event.preventDefault()
    if (saving || resetSaved) return
    setSaving(true)
    onError('')
    try {
      await resetUserPassword({ uid: resetEmployee.id, newPassword: resetPassword })
      setResetSaved(true)
      showNotice(`Password reset for ${resetEmployee.name || resetEmployee.fullName}`)
    } catch (error) {
      onError(friendlyError(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="app-shell">
      <header className="command-bar">
        <div className="brand-lockup">
          <div className="brand-mark">S</div>
          <div><strong>Sherize</strong><span>Team desk</span></div>
        </div>
        <div className="leader-profile">
          <span className="live-dot" />
          <div><strong>{profile.fullName || profile.name || 'Team leader'}</strong><span>{profile.adminId || profile.role.replaceAll('_', ' ')}</span></div>
          <button className="icon-button" onClick={() => signOut(auth)} title="Sign out"><LogOut size={18} /></button>
        </div>
      </header>

      <main className="workspace">
        <section className="page-heading">
          <div>
            <p className="eyebrow">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'short' })}</p>
            <h1>Dispatch board</h1>
          </div>
          <button className="primary-button" onClick={openEmployee} aria-label="Add employee" title="Add employee"><UserPlus size={18} />Add employee</button>
        </section>

        <section className="summary-strip" aria-label="Shift summary">
          <div><Users size={18} /><span>Employees</span><strong>{rosterLoading ? '...' : workers.length}</strong></div>
          <div><ClipboardList size={18} /><span>Live assignments</span><strong>{openAssignments.length}</strong></div>
          <div><BadgeCheck size={18} /><span>Open tasks</span><strong>{openTasks.length}</strong></div>
          <div className="shift-status"><span className="live-dot" /><span>Desk status</span><strong>Live</strong></div>
        </section>

        <nav className="desk-tabs" aria-label="Team desk views">
          <button aria-label="Employees & Dispatch" aria-pressed={deskView === 'employees'} onClick={() => setDeskView('employees')}><Users size={18} />Employees & Dispatch<span>{workers.length}</span></button>
          <button aria-label="Assignments" aria-pressed={deskView === 'assignments'} onClick={() => { setDeskView('assignments'); setShowHistory(false); setAssignmentFilter('all') }}><ClipboardList size={18} />Assignments<span>{openAssignments.length}</span></button>
          <button aria-label="Campaigns" aria-pressed={deskView === 'campaigns'} onClick={() => setDeskView('campaigns')}><Target size={18} />Campaigns</button>
        </nav>

        <div hidden={deskView !== 'campaigns'}>
          <TeamCampaigns workers={workers} assignments={[...assignments, ...assignmentHistory]} assignmentEmployees={assignmentEmployees} onError={onError} onNotice={showNotice} />
        </div>

        <section className="recent-assignments" hidden={deskView !== 'assignments'} aria-labelledby="task-assignments-title">
          <header className="assignment-toolbar">
            <h2 id="task-assignments-title">{showHistory ? 'Assignment history' : 'Current assignments'}</h2>
            <label className="search-field"><Search size={17} /><input aria-label="Search assignments" placeholder="Task, employee or leader" value={assignmentSearch} onChange={event => setAssignmentSearch(event.target.value)} /></label>
            <select aria-label="Assignment status" value={assignmentFilter} onChange={event => setAssignmentFilter(event.target.value)}>
              <option value="all">All statuses</option>
              {showHistory ? <><option value="completed">Completed</option><option value="revoked">Revoked</option><option value="out_of_tat">Expired</option><option value="cancelled">Cancelled</option><option value="rejected">Rejected</option></> : <><option value="active">Assigned</option><option value="in_progress">In progress</option><option value="out_of_tat_processing">Expiry cleanup</option></>}
            </select>
            <button className="secondary-button" aria-pressed={showHistory} onClick={() => { setShowHistory(!showHistory); setAssignmentFilter('all'); setAssignmentSearch(''); setHistoryDay('') }}><CalendarDays size={16} />{showHistory ? 'Current assignments' : 'History'}</button>
            <button className="secondary-button" onClick={() => setDeskView('employees')}><ClipboardList size={16} />Assign task</button>
          </header>
          {showHistory && <section className="history-calendar" aria-label="Assignment history calendar">
            <header>
              <label>History month<input type="month" aria-label="History month" value={historyMonth} onChange={event => { if (/^\d{4}-\d{2}$/.test(event.target.value)) { setHistoryMonth(event.target.value); setHistoryDay('') } }} /></label>
              <button className="secondary-button" aria-pressed={historyDay === ''} onClick={() => setHistoryDay('')}>Whole month</button>
              <button className="secondary-button" aria-pressed={historyDay === 'undated'} onClick={() => setHistoryDay('undated')}>Undated ({historyDates.filter(date => !date).length})</button>
            </header>
            <div className="calendar-grid">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => <span key={day}>{day}</span>)}
              {Array.from({ length: calendarOffset }, (_, index) => <span key={`blank-${index}`} />)}
              {Array.from({ length: calendarDays }, (_, index) => {
                const day = index + 1
                const date = `${historyMonth}-${String(day).padStart(2, '0')}`
                const count = historyDates.filter(value => value === date).length
                return <button key={date} aria-label={`${date}, ${count} assignments`} aria-pressed={historyDay === date} onClick={() => setHistoryDay(date)}><span>{day}</span><small>{count || ''}</small></button>
              })}
            </div>
          </section>}
          <header className="assignment-columns" aria-hidden="true"><span>Task / Employee</span><span>Assigned by</span><span>Progress</span><span>Status</span><span /></header>
          {visibleAssignments.map((assignment) => {
            const worker = workers.find((item) => item.id === assignment.userId)
            const employee = assignmentEmployees[assignment.id]
            const employeeName = [worker?.name, worker?.fullName, employee?.employeeName, assignment.employeeName]
              .find((value) => typeof value === 'string' && value.trim() && value.trim() !== assignment.userId)?.trim()
            const employeeId = [worker?.employeeId, worker?.workerId, employee?.employeeId, assignment.employeeId]
              .find((value) => typeof value === 'string' && value.trim() && value.trim() !== assignment.userId)?.trim()
            const workerLabel = employeeName && employeeId ? `${employeeName} (${employeeId})`
              : employeeId || employeeName || 'Employee details unavailable'
            const label = `Revoke ${assignment.title || assignment.taskId} for ${workerLabel}`
            const statusLabel = { active: 'Assigned', in_progress: 'In progress', out_of_tat_processing: 'Expiry cleanup', completed: 'Completed', revoked: 'Revoked', cancelled: 'Cancelled', rejected: 'Rejected', out_of_tat: 'Expired' }[assignment.status] || 'Unknown'
            const assignedByLabel = assignment.assignedBy ? [assignment.assignedByName || employee?.assignedByName, assignment.assignedByAdminId || employee?.assignedByAdminId].filter(Boolean).join(' · ') || 'Details unavailable' : 'Marketplace (self-selected)'
            if (assignmentFilter !== 'all' && assignment.status !== assignmentFilter) return null
            if (![assignment.title, workerLabel, assignedByLabel].join(' ').toLowerCase().includes(assignmentSearch.trim().toLowerCase())) return null
            return <div key={assignment.id} className="assignment-row">
              <span className="assignment-person">
                <strong>{assignment.title || assignment.taskId}</strong>
                <small>{workerLabel}</small>
              </span>
              <span className="assignment-leader"><small>Assigned by: {assignedByLabel}</small></span>
              <span className="assignment-progress">
                <small>{Number.isInteger(assignment.leadsProcessed) ? `${assignment.leadsProcessed}/${assignment.totalLeads ?? 0} completed` : 'Progress unavailable'}</small>
                {assignment.totalLeads > 0 && <progress aria-label={`Progress for ${assignment.title || 'task'} - ${workerLabel}`} value={assignment.leadsProcessed || 0} max={assignment.totalLeads} />}
              </span>
              <div className="assignment-state">
                <span data-status={assignment.status} className={`status-pill ${['out_of_tat_processing', 'revoked', 'cancelled', 'rejected', 'out_of_tat'].includes(assignment.status) ? 'warning' : ''}`}>{statusLabel}</span>
                <button type="button" className="icon-button table-action" title="Assignment dates" aria-label={`Assignment dates for ${assignment.title || assignment.taskId} - ${workerLabel}`} popoverTarget={`assignment-dates-${assignment.id}`}><MoreVertical size={17} /></button>
                <div popover="auto" id={`assignment-dates-${assignment.id}`} className="assignment-timeline" role="region" aria-label="Assignment dates" onToggle={(event) => {
                  if (event.newState !== 'open') return
                  const menu = event.currentTarget
                  const bounds = menu.previousElementSibling.getBoundingClientRect()
                  menu.style.left = `${Math.max(8, Math.min(bounds.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8))}px`
                  menu.style.top = `${Math.max(8, Math.min(bounds.bottom + 4, window.innerHeight - menu.offsetHeight - 8))}px`
                }}>
                  <strong>Assignment dates</strong>
                  {assignmentTimeline(assignment).map(([timelineLabel, timelineValue]) => (
                    <small key={timelineLabel}>{timelineLabel}: {formatTime(timelineValue)}</small>
                  ))}
                </div>
              </div>
              {openAssignments.includes(assignment) && <button className="revoke-assignment" aria-label={label} title={label} disabled={Boolean(revoking) || assignment.status === 'out_of_tat_processing'} onClick={() => revokeAssignment(assignment)}>
                {revoking === assignment.id ? <LoaderCircle className="spin" size={16} /> : <RotateCcw size={16} />}
              </button>}
            </div>
          })}
          <p className="assignment-empty">{assignments.length || assignmentHistory.length ? 'No matching assignments' : 'No assignments yet'}</p>
        </section>

        <div className="board-grid" hidden={deskView !== 'employees'}>
          <section className="roster-panel">
            <header className="section-header">
              <div><h2>Employees</h2><p className="selection-count">{selectedWorkers.length} selected</p></div>
              <button className="icon-button" title="Refresh employees" aria-label="Refresh employees" onClick={() => { setRosterLoading(true); setRosterRevision((revision) => revision + 1) }}><RotateCcw size={17} /></button>
              <label className="search-field"><Search size={17} /><input aria-label="Search employees" placeholder="Search name or ID" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            </header>

            <div className="roster-table" role="table" aria-label="Employees">
              <div className="roster-row roster-head" role="row">
                <span className="employee-head"><input type="checkbox" aria-label="Select all ready employees" checked={allEligibleVisibleSelected} onChange={toggleAllVisibleWorkers} />Employee</span><span>ID</span><span>Load</span><span>Status</span><span />
              </div>
              {filteredWorkers.length === 0 ? (
                <div className="empty-state" role="status"><Users size={28} /><strong>{rosterLoading ? 'Loading employees' : rosterError ? 'Employees unavailable' : 'No employees found'}</strong><span>{rosterError || (queryText ? 'No matching employees.' : '')}</span></div>
              ) : filteredWorkers.map((worker) => {
                const workerAssignments = openAssignments.filter((assignment) => assignment.userId === worker.id).length
                const eligible = isEligibleWorker(worker)
                const workerStatus = worker.isActive === false ? 'Paused' : eligible ? 'Ready' : 'KYC pending'
                return (
                  <div
                    className={`roster-row ${selectedWorkerIds.includes(worker.id) ? 'selected' : ''} ${eligible ? '' : 'disabled-row'}`}
                    role="row"
                    tabIndex="0"
                    key={worker.id}
                    onClick={() => eligible && toggleWorker(worker.id)}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        if (eligible) toggleWorker(worker.id)
                      }
                    }}
                  >
                    <span className="employee-cell"><input type="checkbox" aria-label={`Select ${worker.name || worker.fullName || 'employee'}`} checked={selectedWorkerIds.includes(worker.id)} disabled={!eligible} onClick={(event) => event.stopPropagation()} onChange={() => toggleWorker(worker.id)} /><i>{(worker.name || worker.fullName || 'E')[0]}</i><b>{worker.name || worker.fullName || 'Unnamed'}<small>{worker.phone || worker.contactEmail || 'No contact'}</small></b></span>
                    <span className="mono">{worker.employeeId || worker.workerId || 'Pending'}</span>
                    <span>{workerAssignments} task{workerAssignments === 1 ? '' : 's'}</span>
                    <span className={`status-pill ${eligible ? '' : 'warning'}`}><i />{workerStatus}</span>
                    <div className="row-actions" onClick={(event) => event.stopPropagation()}>
                      <button type="button" className="icon-button table-action" title="Employee actions" aria-label={`Actions for ${worker.name || worker.fullName || 'employee'}`} popoverTarget={`employee-actions-${worker.id}`} onClick={(event) => {
                        const bounds = event.currentTarget.getBoundingClientRect()
                        const menu = document.getElementById(`employee-actions-${worker.id}`)
                        menu.style.left = `${Math.max(8, Math.min(bounds.right - 180, window.innerWidth - 188))}px`
                        menu.style.top = `${Math.max(8, Math.min(bounds.bottom + 4, window.innerHeight - 112))}px`
                      }}><MoreVertical size={17} /></button>
                      <div popover="auto" id={`employee-actions-${worker.id}`} className="employee-menu">
                        <button onClick={(event) => { event.currentTarget.parentElement.hidePopover(); setDetailEmployee(worker) }}><Eye size={16} />View details</button>
                        <button title="Reset password" onClick={(event) => {
                          event.currentTarget.parentElement.hidePopover()
                          setResetEmployee(worker)
                          setResetPassword('')
                          setResetSaved(false)
                        }}><KeyRound size={16} />Reset password</button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          <aside className="assignment-panel">
            <header><h2>Assign task</h2></header>
            <div className="rail-person">
              <span>01</span>
              <div className="rail-line" />
              <div><small>Selected employees</small><strong>{selectedWorkers.length ? `${selectedWorkers.length} employee${selectedWorkers.length === 1 ? '' : 's'}` : 'None selected'}</strong><em>{selectedWorkers.map((worker) => worker.name || worker.fullName).join(', ')}</em></div>
            </div>

            <label className="select-label">
              <span>02</span>
              <div>
                Available task
                <select value={selectedTask?.id || ''} onChange={(event) => setSelectedTaskId(event.target.value)} disabled={!openTasks.length}>
                  {!openTasks.length && <option value="">No open tasks</option>}
                  {openTasks.map((task) => <option key={task.id} value={task.id}>{task.taskCode || 'Task'} · {task.title}</option>)}
                </select>
              </div>
            </label>

            <div className="task-ticket">
              <div><span>{selectedTask?.taskCode || 'TASK'}</span><span>{selectedTask ? 'Awaiting route' : 'No task'}</span></div>
              <strong>{selectedTask?.title || 'No active task selected'}</strong>
              <p>{selectedTask?.clientName || 'Waiting for available work'}</p>
              <dl>
                <div><dt>Payout</dt><dd>₹{selectedTask?.payout || 0}</dd></div>
                <div><dt>TAT</dt><dd>{selectedTask?.tatHours || 3}h</dd></div>
                <div><dt>Leads</dt><dd>{selectedTask?.totalLeads || 0}</dd></div>
                {selectedTask?.createdAt && <div><dt>Created</dt><dd>{formatTime(selectedTask.createdAt)}</dd></div>}
                {selectedTask?.distributedAt && <div><dt>Distributed</dt><dd>{formatTime(selectedTask.distributedAt)}</dd></div>}
                {selectedTask?.publishedAt && <div><dt>Published</dt><dd>{formatTime(selectedTask.publishedAt)}</dd></div>}
              </dl>
            </div>

            <div className="dispatch-actions">
              <button className="marketplace-button" disabled={!selectedTask || assigning || distributing === selectedTask?.id} onClick={publishToMarketplace}>
                {distributing === selectedTask?.id ? <LoaderCircle className="spin" size={18} /> : <Megaphone size={18} />}
                {distributing === selectedTask?.id ? 'Publishing' : 'Everyone · Marketplace'}
              </button>
              <button className="assign-button" disabled={!selectedWorkers.length || !selectedTask || assigning || Boolean(distributing)} onClick={submitAssignment}>
                {assigning ? <LoaderCircle className="spin" size={18} /> : <ClipboardList size={18} />}
                {assigning ? 'Assigning' : `Assign to ${selectedWorkers.length || 0} employee${selectedWorkers.length === 1 ? '' : 's'}`}
                {!assigning && <ChevronRight size={18} />}
              </button>
            </div>

          </aside>
        </div>
      </main>

      {notice && <div className="toast"><Check size={17} />{notice}</div>}
      {detailEmployee && <dialog ref={detailDialog} className="employee-id-dialog" aria-labelledby="employee-details-title" onClose={() => setDetailEmployee(null)}>
        <EmployeeIdCard employee={detailEmployee} onClose={() => detailDialog.current.close()} />
      </dialog>}
      {showEmployeeModal && <EmployeeModal issued={issued} form={employeeForm} setForm={setEmployeeForm} saving={saving} onClose={() => setShowEmployeeModal(false)} onSubmit={submitEmployee} onCopy={copyCredentials} copied={copied} />}
      {resetEmployee && <ResetModal employee={resetEmployee} password={resetPassword} setPassword={setResetPassword} saving={saving} saved={resetSaved} onClose={() => {
        if (saving) return
        setResetEmployee(null)
        setResetPassword('')
        setResetSaved(false)
      }} onSubmit={submitReset} />}
    </div>
  )
}

function App() {
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => onAuthStateChanged(auth, async (user) => {
    if (!user) {
      setProfile(null)
      setLoading(false)
      return
    }
    try {
      const snapshot = await getDoc(doc(db, 'users', user.uid))
      const data = snapshot.data()
      if (!snapshot.exists() || data.isActive === false || !rolesOf(data).some((role) => ALLOWED_ROLES.includes(role))) {
        await signOut(auth)
        setError('This account does not have team leader access.')
        return
      }
      setProfile({ uid: user.uid, email: user.email, ...data })
    } catch (authError) {
      setError(friendlyError(authError))
      await signOut(auth)
    } finally {
      setLoading(false)
    }
  }), [])

  if (loading) return <div className="loading-screen"><div className="brand-mark">S</div><LoaderCircle className="spin" size={22} /></div>

  return (
    <>
      {error && <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => setError('')} title="Dismiss"><X size={16} /></button></div>}
      {profile ? <Dashboard profile={profile} onError={setError} /> : <Login onError={setError} />}
    </>
  )
}

export default App