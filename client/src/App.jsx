import { lazy, Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { useAuth } from './context/AuthContext.jsx';
import Navbar from './components/Navbar.jsx';
import { FullPageSpinner } from './components/ui.jsx';
import Home from './pages/Home.jsx';
import { Login, Register } from './pages/Auth.jsx';
import Community from './pages/Community.jsx';
import NotFound from './pages/NotFound.jsx';

// The builder and preview pull in Sandpack (large), so load them only when opened.
const Builder = lazy(() => import('./pages/Builder.jsx'));
const Preview = lazy(() => import('./pages/Preview.jsx'));

// Pages with the normal top navbar.
function MainLayout() {
  return (
    <div className="flex min-h-full flex-col">
      <Navbar />
      <main className="flex-1">
        <Outlet />
      </main>
    </div>
  );
}

// Redirects to /login (remembering where you were going) if not logged in.
function ProtectedRoute() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageSpinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <Outlet />
    </Suspense>
  );
}

// Login/register pages bounce logged-in users back home.
function GuestRoute() {
  const { user, loading } = useAuth();
  if (loading) return <FullPageSpinner />;
  return user ? <Navigate to="/" replace /> : <Outlet />;
}

export default function App() {
  return (
    <Routes>
      {/* Home has its own nav over the full-page background */}
      <Route path="/" element={<Home />} />

      <Route element={<MainLayout />}>
        <Route path="/community" element={<Community />} />
        <Route path="*" element={<NotFound />} />
      </Route>

      {/* Split-screen auth pages (no navbar) */}
      <Route element={<GuestRoute />}>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
      </Route>

      {/* Full-screen pages with their own toolbars */}
      <Route element={<ProtectedRoute />}>
        <Route path="/projects/:id" element={<Builder />} />
        <Route path="/preview/:id" element={<Preview />} />
      </Route>
    </Routes>
  );
}
