// The "Chat" tab: conversation with the AI agent.
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, BotMessageSquare, ClipboardList, Loader2, RotateCcw, TriangleAlert, User } from 'lucide-react';
import StepTracker from './StepTracker.jsx';
import { cn } from '../../lib/utils.js';
import { hasFiles } from '../../lib/project.js';

const SUGGESTIONS = ['Make the hero more eye-catching', 'Add a testimonials section', 'Switch to a dark theme', 'Add a FAQ accordion'];

function Message({ message }) {
  const isUser = message.role === 'user';
  const isError = message.kind === 'error';
  return (
    <div className="flex items-start gap-2.5">
      <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-zinc-50">
        {isUser ? <User className="size-3.5 text-zinc-500" /> : <BotMessageSquare className="size-3.5 text-zinc-700" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="mb-1 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-zinc-500">
          {isUser ? 'You' : 'AI'}
          {message.kind === 'plan' && (
            <span className="inline-flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] normal-case tracking-normal text-zinc-500">
              <ClipboardList className="size-3" /> Build plan
            </span>
          )}
        </p>
        <p
          className={cn(
            'whitespace-pre-wrap break-words text-[13px] leading-relaxed',
            isError ? 'rounded-lg border border-red-100 bg-red-50 p-2.5 text-red-700' : 'text-zinc-700',
          )}
        >
          {isError && <TriangleAlert className="mr-1 inline size-3.5 align-[-2px]" />}
          {message.content}
        </p>
      </div>
    </div>
  );
}

export default function ChatPanel({ project, busy, steps, stepDetail, thinking, onSend, onRetry }) {
  const [input, setInput] = useState('');
  const endRef = useRef(null);
  const built = hasFiles(project);
  const canChat = built && !busy;
  const needsRetry = !built && project.status === 'error' && !busy;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [project.messages.length, steps, busy]);

  function send(text) {
    const value = (text ?? input).trim();
    if (value.length < 2 || !canChat) return;
    onSend(value);
    setInput('');
  }

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="hide-scrollbar flex-1 space-y-4 overflow-y-auto p-3">
        {project.messages.map((m) => (
          <Message key={m._id} message={m} />
        ))}

        {busy && (
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-zinc-900/5">
              <BotMessageSquare className="size-3.5 text-zinc-900" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-zinc-400">AI</p>
              {steps.length ? (
                <StepTracker steps={steps} detail={stepDetail} thinking={thinking} />
              ) : (
                <div className="dot-loader">
                  <span />
                  <span />
                  <span />
                </div>
              )}
            </div>
          </div>
        )}

        {needsRetry && (
          <button
            onClick={onRetry}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-200 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            <RotateCcw className="size-3.5" /> Try generating again
          </button>
        )}

        {canChat && project.messages.length <= 4 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => send(s)}
                className="rounded-full border border-zinc-200 px-2.5 py-1 text-[11px] text-zinc-500 hover:border-zinc-300 hover:text-zinc-900"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Message input */}
      <form
        className="border-t border-zinc-200 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <div className="flex items-end gap-2 rounded-xl border border-zinc-200 bg-white p-3 transition focus-within:ring-1 focus-within:ring-zinc-300">
          <label htmlFor="chat-input" className="sr-only">
            Ask the AI to change your website
          </label>
          <textarea
            id="chat-input"
            rows={1}
            value={input}
            disabled={!canChat}
            maxLength={2000}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder={busy ? 'AI is working…' : canChat ? 'Describe a change…' : 'Waiting for the first version…'}
            className="max-h-32 flex-1 resize-none bg-transparent text-sm text-zinc-900 outline-none placeholder:text-zinc-400 disabled:cursor-not-allowed"
          />
          <button
            type="submit"
            disabled={!canChat || input.trim().length < 2}
            aria-label="Send"
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-zinc-950 text-white hover:bg-zinc-800 disabled:opacity-40"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />}
          </button>
        </div>
      </form>
    </div>
  );
}
