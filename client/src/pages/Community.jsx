// Gallery of websites people have published.
import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { api } from '../api/client.js';
import { Spinner } from '../components/ui.jsx';
import { timeAgo } from '../lib/utils.js';

export default function Community() {
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api('/community')
      .then((d) => setProjects(d.projects))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight">Community</h1>
      <p className="mt-2 text-zinc-400">Websites built and published with SiteSmith AI.</p>

      {error ? (
        <p className="mt-10 text-red-400">{error}</p>
      ) : !projects ? (
        <Spinner className="mx-auto mt-16 size-6 text-zinc-500" />
      ) : projects.length === 0 ? (
        <p className="mt-10 rounded-2xl border border-dashed border-zinc-800 py-12 text-center text-zinc-500">
          Nothing published yet. Build a site and hit Publish to be the first!
        </p>
      ) : (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <li key={p._id}>
              <a
                href={`/site/${p._id}`}
                target="_blank"
                rel="noreferrer"
                className="group flex h-full flex-col rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 transition hover:border-red-500/50"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold group-hover:text-red-300">{p.name}</h2>
                  <ExternalLink className="size-4 shrink-0 text-zinc-500 group-hover:text-red-300" />
                </div>
                <p className="mt-2 line-clamp-3 flex-1 text-sm text-zinc-400">{p.prompt}</p>
                <p className="mt-4 text-xs text-zinc-500">
                  by {p.author} · {timeAgo(p.publishedAt)}
                </p>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
