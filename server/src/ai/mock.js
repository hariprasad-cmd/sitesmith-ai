// Mock AI: lets you run and demo the whole app without an OpenRouter key.
// It "plans" a small multi-file React site and "writes" each file with a short
// delay, so the progress dashboard behaves like the real thing.
import { config } from '../config.js';
import { jsString, nameFromPrompt } from '../lib/text.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const COLORS = {
  red: '#dc2626', orange: '#ea580c', amber: '#d97706', green: '#16a34a', emerald: '#059669', teal: '#0d9488',
  sky: '#0284c7', blue: '#2563eb', indigo: '#4f46e5', violet: '#7c3aed', purple: '#9333ea', pink: '#db2777', rose: '#e11d48',
};

async function stream(text, onChunk) {
  for (let i = 0; i < text.length; i += 60) {
    onChunk?.({ type: 'content', text: text.slice(i, i + 60) });
    if (config.mockDelayMs) await sleep(config.mockDelayMs);
  }
  return text;
}

export async function planProject(prompt) {
  if (config.mockDelayMs) await sleep(config.mockDelayMs * 30);
  const C = (name, description) => ({ path: `/components/${name}.js`, description, exports: `default ${name}`, imports: [] });
  return {
    projectName: nameFromPrompt(prompt),
    projectDescription: `${prompt} (mock AI: add OPENROUTER_API_KEY to server/.env for real output)`,
    files: [
      {
        path: '/App.js',
        description: 'Renders every section in order',
        exports: 'default App',
        imports: ['./styles.css', './components/Header.js', './components/Hero.js', './components/Features.js', './components/Contact.js', './components/Footer.js'],
      },
      { path: '/styles.css', description: 'Font, accent colour variable and animations', exports: 'none', imports: [] },
      C('Header', 'Sticky navbar with a mobile menu'),
      C('Hero', 'Big headline, subheading and call-to-action buttons'),
      C('Features', 'Three feature cards with icons'),
      C('Contact', 'Contact form with a success message'),
      C('Footer', 'Dark footer with links and copyright'),
    ],
  };
}

export function mockFiles(prompt) {
  const NAME = jsString(nameFromPrompt(prompt));
  const IDEA = jsString(prompt);
  return {
    '/App.js': `import React from 'react';
import './styles.css';
import Header from './components/Header';
import Hero from './components/Hero';
import Features from './components/Features';
import Contact from './components/Contact';
import Footer from './components/Footer';

export default function App() {
  return (
    <div className='min-h-screen bg-white text-zinc-900'>
      <Header />
      <main>
        <Hero />
        <Features />
        <Contact />
      </main>
      <Footer />
    </div>
  );
}
`,
    '/styles.css': `@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800&display=swap');

:root {
  --accent: #4f46e5;
}

body {
  font-family: 'Inter', sans-serif;
  margin: 0;
}

html {
  scroll-behavior: smooth;
}

@keyframes fadeInUp {
  from { opacity: 0; transform: translateY(24px); }
  to { opacity: 1; transform: translateY(0); }
}

.animate-fade-up {
  animation: fadeInUp 0.7s ease-out both;
}
`,
    '/components/Header.js': `import React, { useState } from 'react';

const links = ['features', 'contact'];

export default function Header() {
  const [open, setOpen] = useState(false);
  return (
    <header className='sticky top-0 z-50 border-b border-zinc-100 bg-white/80 backdrop-blur-md'>
      <nav className='mx-auto flex max-w-6xl items-center justify-between px-6 py-4'>
        <a href='#top' className='text-xl font-extrabold text-[var(--accent)]'>{${NAME}}</a>
        <button className='md:hidden' aria-label='Toggle menu' onClick={() => setOpen(!open)}>
          <i className='fa-solid fa-bars text-xl'></i>
        </button>
        <ul className={(open ? 'flex' : 'hidden') + ' absolute left-0 right-0 top-full flex-col gap-4 bg-white p-6 capitalize md:static md:flex md:flex-row md:p-0'}>
          {links.map((l) => (
            <li key={l}><a href={'#' + l} onClick={() => setOpen(false)} className='hover:text-zinc-950'>{l}</a></li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
`,
    '/components/Hero.js': `import React from 'react';

export default function Hero() {
  return (
    <section id='top' className='mx-auto grid max-w-6xl items-center gap-12 px-6 py-24 md:grid-cols-2'>
      <div className='animate-fade-up'>
        <span className='rounded-full bg-zinc-100 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-[var(--accent)]'>Welcome</span>
        <h1 className='mt-6 text-5xl font-black tracking-tighter text-zinc-950 md:text-6xl'>Built around what you need.</h1>
        <p className='mt-6 text-lg leading-relaxed text-zinc-600'>{${IDEA}}</p>
        <div className='mt-8 flex gap-4'>
          <a href='#contact' className='rounded-xl bg-[var(--accent)] px-6 py-3 font-semibold text-white transition hover:scale-[1.03]'>Get started</a>
          <a href='#features' className='rounded-xl border border-zinc-200 px-6 py-3 font-semibold transition hover:bg-zinc-50'>Learn more</a>
        </div>
      </div>
      <img src='https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=800&q=80' alt='Office building' className='w-full rounded-2xl shadow-xl' />
    </section>
  );
}
`,
    '/components/Features.js': `import React from 'react';

const items = [
  { icon: 'fa-bolt', title: 'Fast setup', text: 'Get going in minutes with a simple, guided start.' },
  { icon: 'fa-wand-magic-sparkles', title: 'Made for you', text: 'Every detail is shaped around your goals.' },
  { icon: 'fa-headset', title: 'Always supported', text: 'Real people ready to help whenever you need it.' },
];

export default function Features() {
  return (
    <section id='features' className='bg-zinc-50 py-24'>
      <div className='mx-auto max-w-6xl px-6'>
        <p className='text-center text-xs font-semibold uppercase tracking-widest text-zinc-400'>What we offer</p>
        <h2 className='mt-2 text-center text-4xl font-bold tracking-tight'>Why choose us</h2>
        <div className='mt-12 grid gap-6 md:grid-cols-3'>
          {items.map((f) => (
            <div key={f.title} className='rounded-2xl border border-zinc-100 bg-white p-8 shadow-sm transition hover:-translate-y-1 hover:shadow-lg'>
              <i className={'fa-solid ' + f.icon + ' text-2xl text-[var(--accent)]'}></i>
              <h3 className='mt-4 text-xl font-semibold'>{f.title}</h3>
              <p className='mt-2 text-zinc-600'>{f.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
`,
    '/components/Contact.js': `import React, { useState } from 'react';

export default function Contact() {
  const [sent, setSent] = useState(false);
  return (
    <section id='contact' className='mx-auto max-w-xl px-6 py-24'>
      <h2 className='text-center text-4xl font-bold tracking-tight'>Get in touch</h2>
      {sent ? (
        <p className='mt-8 text-center font-semibold text-green-600'>Thanks! We will reply within one day.</p>
      ) : (
        <form className='mt-8 space-y-4' onSubmit={(e) => { e.preventDefault(); setSent(true); }}>
          <input required placeholder='Your name' className='w-full rounded-xl border border-zinc-200 px-4 py-3' />
          <input required type='email' placeholder='Your email' className='w-full rounded-xl border border-zinc-200 px-4 py-3' />
          <button className='w-full rounded-xl bg-[var(--accent)] py-3 font-semibold text-white'>Send message</button>
        </form>
      )}
    </section>
  );
}
`,
    '/components/Footer.js': `import React from 'react';

export default function Footer() {
  return (
    <footer className='bg-zinc-950 py-10 text-center text-sm text-zinc-400'>
      <div className='mb-4 flex justify-center gap-5 text-lg'>
        <i className='fa-brands fa-github'></i>
        <i className='fa-brands fa-x-twitter'></i>
        <i className='fa-brands fa-linkedin'></i>
      </div>
      © {new Date().getFullYear()} {${NAME}}. All rights reserved.
    </footer>
  );
}
`,
  };
}

export async function writeFile({ prompt, file }, onChunk) {
  const code = mockFiles(prompt)[file.path] ?? `import React from 'react';\n\nexport default function Placeholder() {\n  return <div />;\n}\n`;
  return stream('```jsx\n' + code + '```', onChunk).then(() => code);
}

/** Mock edit: change the accent colour if one is named, and add an announcement banner. */
export async function reviseProject({ files, request }, onChunk) {
  const ops = [];
  const color = Object.keys(COLORS).find((c) => new RegExp(`\\b${c}\\b`, 'i').test(request));
  if (color && /--accent: #[0-9a-f]{6};/i.test(files['/styles.css'] || '')) {
    const current = files['/styles.css'].match(/--accent: #[0-9a-f]{6};/i)[0];
    ops.push({ op: 'update', path: '/styles.css', search: current, replace: `--accent: ${COLORS[color]};` });
  }
  if (files['/App.js']?.includes('<Hero />') && !files['/components/Announcement.js']) {
    ops.push({
      op: 'write',
      path: '/components/Announcement.js',
      content: `import React from 'react';\n\nexport default function Announcement() {\n  return (\n    <div className='bg-[var(--accent)] px-6 py-3 text-center text-sm font-medium text-white'>\n      {${jsString(request)}}\n    </div>\n  );\n}\n`,
    });
    ops.push({ op: 'update', path: '/App.js', search: "import Hero from './components/Hero';", replace: "import Hero from './components/Hero';\nimport Announcement from './components/Announcement';" });
    ops.push({ op: 'update', path: '/App.js', search: '<Hero />', replace: '<Announcement />\n        <Hero />' });
  }
  const summary = ops.length
    ? `Mock edit: ${color ? `switched the accent colour to ${color} and ` : ''}${ops.some((o) => o.path === '/components/Announcement.js') ? 'added an announcement banner with your request.' : 'updated the styles.'}`
    : 'Mock AI mode can only make simple demo edits, so nothing changed. Add an OpenRouter key for real edits.';
  await stream(`<summary>${summary}</summary>`, onChunk);
  return { summary, ops };
}
