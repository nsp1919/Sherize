import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import UserManagement from './pages/UserManagement';
import TaskManagement from './pages/TaskManagement';
import PaymentReports from './pages/PaymentReports';
import Analytics from './pages/Analytics';
import FirebaseData from './pages/FirebaseData';
import PlatformSettings from './pages/PlatformSettings';
import Login from './pages/Login';
import { AuthProvider } from './contexts/AuthContext';
import AuthGuard from './services/authGuard';

function AdminShell() {
  return (
    <div className="app-container">
      <Sidebar />
      <main className="main-content">
        <Routes>
          <Route path="/" element={<UserManagement />} />
          <Route path="/tasks" element={<TaskManagement />} />
          <Route path="/payments" element={<PaymentReports />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/data" element={<FirebaseData />} />
          <Route path="/settings" element={<PlatformSettings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/*"
            element={
              <AuthGuard>
                <AdminShell />
              </AuthGuard>
            }
          />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
