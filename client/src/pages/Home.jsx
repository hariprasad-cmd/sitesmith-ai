// Home page: full-page background,
// simple nav, promo badge, headline, glass prompt box, scrolling tags, and
// the user's projects as glass rows.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ArrowRight, Clock, Loader2, Mic, MicOff, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api/client.js';
import { LogoMark } from '../components/ui.jsx';
import { cn, timeAgo } from '../lib/utils.js';

// Website types shown as quick-start chips.
const HOME_TAGS = [
  'Restaurant Website',
  'Developer Portfolio',
  'SaaS Landing Page',
  'Online Store',
  'Photography Portfolio',
  'Event Page',
  'Clinic Website',
  'Startup Pitch Page',
  'Personal Blog',
];

const PENDING_PROMPT_KEY = 'pendingPrompt';

/** Browser speech-to-text (Chrome/Edge/Safari). Returns null where unsupported. */
function useSpeechToText(onText) {
  const [listening, setListening] = useState(false);
  const recRef = useRef(null);
  const Recognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

  const toggle = useCallback(() => {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new Recognition();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = false;
    rec.onresult = (e) => onText(Array.from(e.results).map((r) => r[0].transcript).join(' '));
    rec.onerror = (e) => {
      if (e.error !== 'aborted' && e.error !== 'no-speech') toast.error(`Voice input failed: ${e.error}`);
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    rec.start();
    setListening(true);
  }, [Recognition, listening, onText]);

  useEffect(() => () => recRef.current?.abort(), []);
  return Recognition ? { listening, toggle } : null;
}

/** The frosted-glass prompt box. */
function PromptInput({ onSubmit, loading, initialValue = '' }) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef(null);
  const speech = useSpeechToText((text) => setValue((v) => (v ? `${v} ${text}` : text)));

  useEffect(() => inputRef.current?.focus(), []);

  function submit(e) {
    e?.preventDefault();
    const text = value.trim();
    if (!text || loading) return;
    onSubmit(text);
  }

  return (
    <form onSubmit={submit} className="w-full overflow-hidden rounded-xl bg-white/10 ring-1 ring-white/25 backdrop-blur-xl transition focus-within:ring-2 focus-within:ring-white/30">
      <label htmlFor="prompt" className="sr-only">
        Describe your website
      </label>
      <textarea
        id="prompt"
        ref={inputRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        disabled={loading}
        rows={3}
        maxLength={2000}
        placeholder="A portfolio for a wedding photographer in Jaipur…"
        className="w-full resize-none bg-transparent p-4 pb-2 text-base text-white outline-none placeholder:text-white/60"
      />
      <div className="flex items-center justify-between gap-2 px-3 pb-3">
        <span className="text-[11px] text-white/45">Enter to build · Shift+Enter for a new line</span>
        <div className="flex items-center gap-2">
          {speech && (
            <button
              type="button"
              onClick={speech.toggle}
              title={speech.listening ? 'Stop listening' : 'Speak your idea'}
              aria-label={speech.listening ? 'Stop voice input' : 'Start voice input'}
              className={cn('flex items-center justify-center rounded-full p-1 transition', speech.listening ? 'animate-pulse text-red-300' : 'text-white/70 hover:text-white')}
            >
              {speech.listening ? <MicOff className="size-[18px]" /> : <Mic className="size-[18px]" />}
            </button>
          )}
          <button
            type="submit"
            disabled={!value.trim() || loading}
            aria-label="Build website"
            className="flex items-center justify-center rounded-full bg-red-600 p-1.5 text-white hover:bg-red-700 disabled:opacity-40"
          >
            {loading ? <Loader2 className="size-[18px] animate-spin" /> : <ArrowRight className="size-[18px]" />}
          </button>
        </div>
      </div>
    </form>
  );
}

export default function Home() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState(null);
  const [aiMode, setAiMode] = useState(null);
  const [creating, setCreating] = useState(false);
  const [pendingPrompt] = useState(() => sessionStorage.getItem(PENDING_PROMPT_KEY) || '');

  useEffect(() => {
    if (!user) return setProjects(null);
    sessionStorage.removeItem(PENDING_PROMPT_KEY); // a prompt typed before login is restored once
    api('/projects')
      .then((d) => {
        setProjects(d.projects);
        setAiMode(d.aiMode);
      })
      .catch((err) => {
        toast.error(err.message);
        setProjects([]);
      });
  }, [user]);

  async function generate(text) {
    // Short tags like "Blog" become a full sentence (the API needs 10+ characters).
    const prompt = text.length < 25 && HOME_TAGS.includes(text) ? `Build a modern ${text.toLowerCase()}` : text;
    if (prompt.length < 10) return toast.error('Describe your website in a bit more detail (10+ characters).');
    if (!user) {
      sessionStorage.setItem(PENDING_PROMPT_KEY, prompt);
      toast('Create a free account to start building.');
      return navigate('/register', { state: { from: '/' } });
    }
    setCreating(true);
    try {
      const { project } = await api('/projects', { method: 'POST', body: { prompt } });
      navigate(`/projects/${project._id}`); // the builder starts generation automatically
    } catch (err) {
      toast.error(err.message);
      setCreating(false);
    }
  }

  async function remove(project) {
    if (!confirm(`Delete "${project.name}"? This also deletes all its versions.`)) return;
    try {
      await api(`/projects/${project._id}`, { method: 'DELETE' });
      setProjects((list) => list.filter((p) => p._id !== project._id));
      toast.success('Project deleted');
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="h-screen overflow-y-scroll bg-brand text-white">
      {/* Nav */}
      <nav className="sticky top-0 z-10 flex items-center justify-between px-6 py-4">
        <Link to="/" className="flex items-center gap-2">
          <LogoMark className="size-6 text-white" />
          <span className="text-xl font-semibold tracking-tight">SiteSmith AI</span>
        </Link>
        <div className="flex items-center gap-4 text-sm font-medium text-zinc-300">
          <Link to="/community" className="hidden hover:text-white sm:inline">
            Community
          </Link>
          {user ? (
            <>
              <span className="hidden sm:inline">{user.name}</span>
              <button
                onClick={logout}
                className="rounded-md border border-white/20 bg-transparent px-3 py-1.5 text-xs text-white hover:bg-white/10"
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="hover:text-white">
                Log in
              </Link>
              <Link to="/register" className="rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 hover:bg-zinc-200">
                Sign up
              </Link>
            </>
          )}
        </div>
      </nav>

      {/* Hero */}
      <main className="flex flex-col items-center px-6 pb-20 pt-8 xl:pt-28">
        <div className="flex w-full max-w-2xl flex-col items-center">
          <div className="flex items-center gap-2 rounded-full border border-white/20 bg-white/10 p-1.5 pr-3 text-[13px] text-white/90 backdrop-blur-md">
            <span className="rounded-full bg-red-700 px-3 py-1 text-[11px] font-medium tracking-wider">FREE</span>
            <span>Runs on open AI models. No credit card.</span>
          </div>

          <h1 className="mt-4 max-w-2xl text-center text-4xl font-medium text-white md:text-6xl">Turn an idea into a live website</h1>
          <p className="mt-4 max-w-xl text-center text-sm leading-relaxed text-white/65 md:text-base">
            Describe it in a sentence. Watch AI plan the pages, write the React code and get it ready to publish, then refine it by chatting.
          </p>

          <div className="mt-6 w-full">
            <PromptInput onSubmit={generate} loading={creating} initialValue={pendingPrompt} />
          </div>

          {/* Scrolling tags: clicking one starts building straight away */}
          <div className="masked-marquee mt-4 w-full max-w-2xl overflow-hidden py-1">
            <div className="animate-marquee gap-3">
              {[...HOME_TAGS, ...HOME_TAGS].map((tag, i) => (
                <button
                  key={i}
                  onClick={() => generate(tag)}
                  disabled={creating}
                  tabIndex={i < HOME_TAGS.length ? 0 : -1}
                  aria-hidden={i >= HOME_TAGS.length}
                  className="shrink-0 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-sm font-medium text-white transition hover:bg-white/20 disabled:opacity-50"
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          {/* All projects */}
          {projects && projects.length > 0 && (
            <section className="mt-12 w-full">
              <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-3">
                <p className="text-xs font-medium uppercase tracking-widest text-zinc-100">All Projects</p>
                <span className="text-xs text-zinc-100">
                  {projects.length} {projects.length === 1 ? 'project' : 'projects'}
                </span>
              </div>
              <ul className="max-h-[80vh] space-y-2 overflow-y-auto pr-1">
                {projects.map((p) => (
                  <li key={p._id}>
                    <div
                      role="link"
                      tabIndex={0}
                      onClick={() => navigate(`/projects/${p._id}`)}
                      onKeyDown={(e) => e.key === 'Enter' && navigate(`/projects/${p._id}`)}
                      className="group flex cursor-pointer items-center justify-between rounded-lg border border-white/10 bg-white/5 px-4 py-3 backdrop-blur-md transition-all hover:border-white/20 hover:bg-white/10"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-white">{p.name}</p>
                        <div className="mt-0.5 flex items-center gap-3">
                          <span className="flex items-center gap-1 text-xs text-zinc-300">
                            <Clock className="size-2.5" />
                            {timeAgo(p.updatedAt || p.createdAt)}
                          </span>
                          {p.version > 0 && <span className="text-xs font-medium text-white/60">v{p.version}</span>}
                          {p.status === 'generating' && <span className="text-xs text-amber-200">Building…</span>}
                          {p.status === 'error' && <span className="text-xs text-red-200">Failed</span>}
                          {p.isPublished && <span className="text-xs text-emerald-200">Live</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            remove(p);
                          }}
                          aria-label={`Delete ${p.name}`}
                          className="rounded-md p-1.5 text-zinc-200 opacity-0 transition-opacity hover:bg-white/10 hover:text-red-400 focus:opacity-100 group-hover:opacity-100"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                        <ArrowRight className="size-3.5 text-zinc-200 group-hover:text-white" />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {projects && aiMode === 'mock' && (
            <p className="mt-6 text-center text-xs text-white/50">
              Mock AI mode: add OPENROUTER_API_KEY to server/.env for real AI output.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
