import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from '../components/Sidebar/Sidebar';
import Topbar from '../components/Topbar/Topbar';
import FloatingAIAssistant from '../components/AIAssistant/FloatingAIAssistant';
import { useAuthStore } from '../store/authStore';
import { getMe } from '../services/authApi';

export default function DashboardLayout() {
  const token = useAuthStore((s) => s.token);
  const login = useAuthStore((s) => s.login);
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (token) {
      getMe()
        .then((freshUser) => {
          if (freshUser && freshUser.id) {
            login(freshUser, token);
          }
        })
        .catch(() => {});
    }
  }, [token]);

  return (
    <div
      className="vhr-app-shell"
      style={{ display: 'flex', minHeight: '100vh', background: 'linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%)' }}
    >
      {mobileMenuOpen && (
        <div
          className="vhr-sidebar-backdrop"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}
      <Sidebar mobileOpen={mobileMenuOpen} onCloseMobile={() => setMobileMenuOpen(false)} />
      <div className="vhr-app-body" style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Topbar onToggleMenu={() => setMobileMenuOpen((v) => !v)} />
        <main className="vhr-main-content" style={{ padding: '24px 32px 104px 32px', flex: 1, overflowY: 'auto' }}>
          <Outlet />
        </main>
      </div>
      <FloatingAIAssistant />
    </div>
  );
}
