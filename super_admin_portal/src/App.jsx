import React, { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import AuthGuard from './services/authGuard';

import Sidebar from './components/Sidebar';
import Header from './components/Header';
import Login from './pages/Login';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Analytics = lazy(() => import('./pages/Analytics'));
const AdminManagement = lazy(() => import('./pages/AdminManagement'));
const TaskManagement = lazy(() => import('./pages/TaskManagement'));
const WorkerManagement = lazy(() => import('./pages/WorkerManagement'));
const ClientManagement = lazy(() => import('./pages/ClientManagement'));
const JobsHiring = lazy(() => import('./pages/JobsHiring'));
const PlatformSettings = lazy(() => import('./pages/PlatformSettings'));

const PageLoader = () => (
  <div className="flex items-center justify-center" style={{ height: '60vh' }}>
    <div className="spinner-large loading-spinner"></div>
  </div>
);

const MainLayout = () => {
  return (
    <div className="app-container">
      <Sidebar />
      <div className="main-wrapper">
        <Header />
        <main className="content-area">
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
};

function App() {
  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route path="/login" element={<Login />} />
          
          <Route path="/" element={<AuthGuard><MainLayout /></AuthGuard>}>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="admins" element={<AdminManagement />} />
            <Route path="tasks/*" element={<TaskManagement />} />
            <Route path="workers" element={<WorkerManagement />} />
            <Route path="clients" element={<ClientManagement />} />
            <Route path="jobs" element={<JobsHiring />} />
            <Route path="settings" element={<PlatformSettings />} />
            <Route path="analytics" element={<Analytics />} />
          </Route>
        </Routes>
      </Router>
    </AuthProvider>
  );
}

export default App;
