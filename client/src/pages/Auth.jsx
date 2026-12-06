// Login and Register share one split-screen layout:
// a gradient brand panel on the left, a clean white form on the right.
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { LogoMark } from '../components/ui.jsx';

function BrandPanel() {
  return (
    <aside
      className="bg-brand relative hidden flex-col justify-between overflow-hidden p-12 text-white lg:flex"
      
    >
      <Link to="/" className="flex items-center gap-3">
        <LogoMark className="size-11" />
        <span className="text-4xl font-medium tracking-tight">SiteSmith AI</span>
      </Link>
      <div>
        <h2 className="text-4xl font-medium tracking-tight">Your website, one prompt away</h2>
        <p className="mt-6 max-w-lg text-lg leading-relaxed text-white/85">
          Describe it, watch it get built, and keep shaping it: real React code, a live preview, security
          checks, version history and one-click publishing.
        </p>
        <p className="mt-16 text-sm text-white/70">© {new Date().getFullYear()} SiteSmith AI</p>
      </div>
    </aside>
  );
}

function Field({ label, error, type = 'text', ...props }) {
  const [show, setShow] = useState(false);
  const isPassword = type === 'password';
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase tracking-[0.12em] text-zinc-500">{label}</span>
      <span className="relative mt-3 block">
        <input
          type={isPassword && show ? 'text' : type}
          className="w-full border-b border-zinc-200 bg-transparent px-2.5 pb-3 text-base text-zinc-900 outline-none transition placeholder:text-zinc-300 focus:border-zinc-900 aria-[invalid=true]:border-red-400"
          aria-invalid={Boolean(error)}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute top-0 right-1 p-1 text-zinc-300 hover:text-zinc-600"
            aria-label={show ? 'Hide password' : 'Show password'}
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        )}
      </span>
      {error && <span className="mt-1.5 block text-xs text-red-500">{error}</span>}
    </label>
  );
}

function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[2fr_3fr]">
      <BrandPanel />
      <main className="flex flex-col items-center justify-center px-6 py-12">
        {/* On small screens the brand panel is hidden, so show the logo here */}
        <Link to="/" className="mb-12 flex items-center gap-2 text-zinc-900 lg:hidden">
          <LogoMark className="size-8" />
          <span className="text-2xl font-medium">SiteSmith AI</span>
        </Link>
        <div className="w-full max-w-md">
          <h1 className="text-4xl font-medium tracking-tight text-zinc-900">{title}</h1>
          <p className="mt-3 text-zinc-400">{subtitle}</p>
          <div className="mt-12">{children}</div>
          <p className="mt-6 text-zinc-800">{footer}</p>
        </div>
      </main>
    </div>
  );
}

function SubmitButton({ loading, children }) {
  return (
    <button
      type="submit"
      disabled={loading}
      className="flex w-full items-center justify-center gap-2 rounded-full bg-zinc-900 py-3.5 font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

/** Turn the server's [{ field, message }] list into { field: message }. */
function fieldErrors(err) {
  return Object.fromEntries((err.details || []).map((d) => [d.field, d.message]));
}

function useAfterAuth() {
  const navigate = useNavigate();
  const location = useLocation();
  return () => navigate(location.state?.from || '/', { replace: true });
}

export function Login() {
  const { login } = useAuth();
  const location = useLocation();
  const done = useAfterAuth();
  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setErrors({});
    try {
      const user = await login(form.email, form.password);
      toast.success(`Welcome back, ${user.name.split(' ')[0]}!`);
      done();
    } catch (err) {
      setErrors(fieldErrors(err));
      if (!err.details) toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to continue building your websites."
      footer={
        <>
          Don&apos;t have an account?{' '}
          <Link to="/register" state={location.state} className="font-medium underline-offset-4 hover:underline">
            Create one here
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-9" noValidate>
        <Field
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={form.email}
          error={errors.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="Your password"
          value={form.password}
          error={errors.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
        />
        <SubmitButton loading={loading}>Sign in</SubmitButton>
      </form>
    </AuthLayout>
  );
}

export function Register() {
  const { register } = useAuth();
  const location = useLocation();
  const done = useAfterAuth();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setErrors({});
    try {
      await register(form.name, form.email, form.password);
      toast.success('Account created!');
      done();
    } catch (err) {
      setErrors(fieldErrors(err));
      if (!err.details) toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Free, and it takes under a minute."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" state={location.state} className="font-medium underline-offset-4 hover:underline">
            Sign in here
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-9" noValidate>
        <Field
          label="Full name"
          autoComplete="name"
          placeholder="John Doe"
          value={form.name}
          error={errors.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <Field
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={form.email}
          error={errors.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          value={form.password}
          error={errors.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
        />
        <SubmitButton loading={loading}>Create account</SubmitButton>
      </form>
    </AuthLayout>
  );
}
