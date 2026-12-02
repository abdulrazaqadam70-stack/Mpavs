import { MotionConfig } from 'motion/react';
import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, usePermissions } from './auth/AuthProvider';
import { RequireAdmin } from './admin/AdminLayout';
import { LoginPage, MfaPage } from './admin/AuthPages';
import { Spinner, ToastProvider } from './components/ui';
import { LandingPage } from './public/LandingPage';

const DashboardPage = lazy(() => import('./admin/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const PersonnelPage = lazy(() => import('./admin/pages/PersonnelPage').then((m) => ({ default: m.PersonnelPage })));
const BulkUploadPage = lazy(() => import('./admin/pages/BulkUploadPage').then((m) => ({ default: m.BulkUploadPage })));
const VerificationsPage = lazy(() => import('./admin/pages/ActivityPages').then((m) => ({ default: m.VerificationsPage })));
const CouponsPage = lazy(() => import('./admin/pages/ActivityPages').then((m) => ({ default: m.CouponsPage })));
const AuditPage = lazy(() => import('./admin/pages/ActivityPages').then((m) => ({ default: m.AuditPage })));
const ReportsPage = lazy(() => import('./admin/pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const UsersPage = lazy(() => import('./admin/pages/AdminPages').then((m) => ({ default: m.UsersPage })));
const SettingsPage = lazy(() => import('./admin/pages/AdminPages').then((m) => ({ default: m.SettingsPage })));

/** Hide pages a role cannot use. The database refuses the data regardless. */
function Only({ when, children }: { when: keyof ReturnType<typeof usePermissions>; children: ReactNode }) {
  const perm = usePermissions();
  return perm[when] ? <>{children}</> : <Navigate to="/admin" replace />;
}

const Loading = () => <div className="grid place-items-center py-24"><Spinner /></div>;

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <AuthProvider>
          <ToastProvider>
            <Suspense fallback={<Loading />}>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/admin/login" element={<LoginPage />} />
                <Route path="/admin/mfa" element={<MfaPage />} />
                <Route path="/admin" element={<RequireAdmin />}>
                  <Route index element={<DashboardPage />} />
                  <Route path="personnel" element={<PersonnelPage />} />
                  <Route path="personnel/upload" element={<Only when="canManagePersonnel"><BulkUploadPage /></Only>} />
                  <Route path="verifications" element={<VerificationsPage />} />
                  <Route path="coupons" element={<CouponsPage />} />
                  <Route path="reports" element={<ReportsPage />} />
                  <Route path="audit" element={<Only when="canViewAudit"><AuditPage /></Only>} />
                  <Route path="users" element={<Only when="canManageUsers"><UsersPage /></Only>} />
                  <Route path="settings" element={<Only when="canManageSettings"><SettingsPage /></Only>} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </ToastProvider>
        </AuthProvider>
      </BrowserRouter>
    </MotionConfig>
  );
}
