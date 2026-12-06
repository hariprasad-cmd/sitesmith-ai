import { NavLink, useNavigate } from 'react-router';
import { LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { Logo } from './ui.jsx';
import { cn } from '../lib/utils.js';

const linkClass = ({ isActive }) =>
  cn('rounded-md px-3 py-1.5 text-sm font-medium transition', isActive ? 'text-white' : 'text-zinc-400 hover:text-white');

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur">
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Logo />
        <div className="flex items-center gap-1 sm:gap-2">
          <NavLink to="/" end className={linkClass}>
            Home
          </NavLink>
          <NavLink to="/community" className={linkClass}>
            Community
          </NavLink>
          {user ? (
            <>
              <span className="hidden text-sm text-zinc-500 sm:inline">Hi, {user.name.split(' ')[0]}</span>
              <button
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
                className="ml-1 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <LogOut className="size-4" /> <span className="hidden sm:inline">Log out</span>
              </button>
            </>
          ) : (
            <>
              <NavLink to="/login" className={linkClass}>
                Log in
              </NavLink>
              <NavLink
                to="/register"
                className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-500"
              >
                Sign up
              </NavLink>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
