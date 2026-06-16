/**
 * App.jsx
 * -------
 * Root component. Sets up React Router with the sidebar layout
 * and mounts ToastProvider so any child can call useToast().
 */

import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Sidebar } from './components/shared';
import { ToastProvider } from './hooks/useToast';
import DashboardPage from './pages/DashboardPage';
import AgentsPage from './pages/AgentsPage';

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <div className="layout">
          <Sidebar />
          <main className="main">
            <Routes>
              <Route path="/"       element={<DashboardPage />} />
              <Route path="/agents" element={<AgentsPage />}    />
            </Routes>
          </main>
        </div>
      </ToastProvider>
    </BrowserRouter>
  );
}
