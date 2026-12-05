import React, { useEffect, useRef, useState } from 'react';
import {
  MessageCircle,
  X,
  Send,
  RotateCcw,
  ShieldAlert,
  Loader2,
  AlertCircle,
  PawPrint,
} from 'lucide-react';
import { API } from '../context/AuthContext';
import { useRescue } from '../context/RescueContext';

const STARTER_PROMPTS = [
  'How do I report an injured animal?',
  'Upcoming AWC events & drives',
  'Campus feeding spots & timings',
  'First aid while waiting for rescue',
];

function renderFormattedLine(line, lineIdx) {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return (
    <React.Fragment key={lineIdx}>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <strong key={i} className="font-semibold text-[#1e3a2a]">
              {part.slice(2, -2)}
            </strong>
          );
        }
        return <React.Fragment key={i}>{part}</React.Fragment>;
      })}
    </React.Fragment>
  );
}

function FormattedMessage({ text }) {
  const lines = String(text || '').split('\n');
  return (
    <div className="space-y-1.5 text-[13.5px] leading-relaxed break-words">
      {lines.map((rawLine, idx) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-[#e89670] font-bold mt-0.5 shrink-0">•</span>
              <span className="flex-1">{renderFormattedLine(bulletMatch[1], idx)}</span>
            </div>
          );
        }
        return <p key={idx}>{renderFormattedLine(trimmed, idx)}</p>;
      })}
    </div>
  );
}

const AwcChatbot = () => {
  const { openRescueModal, isRescueModalOpen } = useRescue();

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'model',
      text: 'Vanakkam! I am the AWC Assistant for PSG Tech. Ask me about campus rescue steps, first aid, feeding routes, upcoming events, or volunteering.',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const abortControllerRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, sending]);

  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  if (isRescueModalOpen) return null;

  const sendMessage = async (overrideText) => {
    const trimmed = (typeof overrideText === 'string' ? overrideText : input).trim();
    if (!trimmed || sending) return;

    setErrorMsg('');
    if (typeof overrideText !== 'string') {
      setInput('');
    }

    const userMsg = { id: `u-${Date.now()}`, role: 'user', text: trimmed };
    const assistantId = `m-${Date.now() + 1}`;
    const historySnapshot = messages
      .filter((m) => m.id !== 'welcome' && m.text.trim())
      .slice(-14)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'model', text: '' },
    ]);
    setSending(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch(`${API}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: historySnapshot,
        }),
        signal: controller.signal,
      });

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok) {
        let errDetail = 'Unable to reach AI assistant right now.';
        try {
          const errJson = await res.json();
          if (errJson?.detail) errDetail = errJson.detail;
        } catch {
          // Ignore parse error
        }
        throw new Error(errDetail);
      }

      if (contentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split(/\r?\n\r?\n/);
          buffer = events.pop() || '';

          for (const rawEvent of events) {
            const line = rawEvent
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!line) continue;

            let payload;
            try {
              payload = JSON.parse(line.slice(6));
            } catch {
              continue;
            }

            if (payload.error) {
              throw new Error(payload.error);
            }
            if (payload.text) {
              accumulated += payload.text;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, text: accumulated } : m
                )
              );
            }
          }
        }

        if (!accumulated.trim()) {
          throw new Error('No response received. Please try again.');
        }
      } else {
        const data = await res.json();
        const replyText = data?.text || data?.reply || '';
        if (!replyText) throw new Error('No response received.');
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, text: replyText } : m
          )
        );
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      const msg = err?.message || 'Something went wrong. Please try again.';
      setErrorMsg(msg);
      setMessages((prev) => prev.filter((m) => m.id !== assistantId || m.text.trim()));
    } finally {
      setSending(false);
      abortControllerRef.current = null;
    }
  };

  const handleReset = () => {
    abortControllerRef.current?.abort();
    setSending(false);
    setErrorMsg('');
    setMessages([
      {
        id: 'welcome',
        role: 'model',
        text: 'Vanakkam! I am the AWC Assistant for PSG Tech. Ask me about campus rescue steps, first aid, feeding routes, upcoming events, or volunteering.',
      },
    ]);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <>
      {/* Floating Chat Trigger */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open AWC AI Help Chat"
          className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40 inline-flex items-center gap-2.5 h-12 px-4 sm:px-5 rounded-full bg-[#1e3a2a] hover:bg-[#284d3a] text-[#efe6cf] border border-[#efe6cf]/20 shadow-xl transition-transform hover:scale-105 active:scale-95 cursor-pointer"
        >
          <MessageCircle size={19} className="text-[#e89670] shrink-0" />
          <span className="text-xs sm:text-[13px] font-semibold whitespace-nowrap">
            AWC Help Chat
          </span>
        </button>
      )}

      {/* Chat Drawer / Card */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="AWC Assistant"
          className="fixed inset-x-3 bottom-3 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[390px] z-40 flex flex-col bg-[#efe6cf] text-[#1e3a2a] rounded-2xl border border-[#1e3a2a]/20 shadow-2xl overflow-hidden max-h-[80dvh] sm:h-[540px]"
        >
          {/* Header */}
          <div className="px-4 py-3 bg-[#1e3a2a] text-[#efe6cf] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#e89670] text-[#1e3a2a] flex items-center justify-center shrink-0">
                <PawPrint size={16} />
              </div>
              <div className="min-w-0">
                <h2 className="font-serif-display text-base leading-tight truncate">
                  AWC Assistant
                </h2>
                <p className="text-[11px] text-[#efe6cf]/75 truncate">
                  Rescue, events &amp; campus care
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  openRescueModal();
                }}
                title="Report an animal rescue"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#e89670] hover:bg-[#d8825c] text-[#1e3a2a] text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer"
              >
                <ShieldAlert size={12} /> Rescue
              </button>
              <button
                type="button"
                onClick={handleReset}
                title="Reset conversation"
                aria-label="Reset conversation"
                className="w-9 h-9 rounded-full hover:bg-white/10 text-[#efe6cf]/85 flex items-center justify-center transition-colors cursor-pointer"
              >
                <RotateCcw size={15} />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Close chat"
                aria-label="Close chat"
                className="w-9 h-9 rounded-full hover:bg-white/10 text-[#efe6cf] flex items-center justify-center transition-colors cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-3 bg-[#f6efe0]">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 ${
                      isUser
                        ? 'bg-[#1e3a2a] text-[#efe6cf] rounded-br-sm text-[13.5px] leading-relaxed'
                        : 'bg-white text-[#1e3a2a] border border-[#1e3a2a]/12 rounded-bl-sm shadow-xs'
                    }`}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    ) : msg.text ? (
                      <FormattedMessage text={msg.text} />
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-[#1e3a2a]/65">
                        <Loader2 size={13} className="animate-spin" /> Replying...
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Starter Prompts shown until user sends first query */}
            {messages.length === 1 && !sending && (
              <div className="pt-1 space-y-1.5">
                <div className="text-[11px] font-medium text-[#1e3a2a]/60 px-1">
                  Quick questions
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => sendMessage(prompt)}
                      className="text-left text-xs px-3 py-1.5 rounded-xl bg-white hover:bg-[#e8dfc4] text-[#1e3a2a] border border-[#1e3a2a]/15 transition-colors cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs flex items-start gap-2">
                <AlertCircle size={14} className="shrink-0 text-red-600 mt-0.5" />
                <span className="flex-1">{errorMsg}</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="p-2.5 bg-white border-t border-[#1e3a2a]/15 flex items-end gap-2 shrink-0"
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type a message..."
              className="flex-1 resize-none max-h-24 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#f6efe0] border border-[#1e3a2a]/15 text-[15px] sm:text-[13.5px] text-[#1e3a2a] placeholder-[#1e3a2a]/45 focus:outline-none focus:ring-2 focus:ring-[#1e3a2a]/30"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              aria-label="Send message"
              className="w-11 h-11 rounded-xl bg-[#1e3a2a] hover:bg-[#284d3a] disabled:opacity-45 text-[#efe6cf] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              {sending ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
            </button>
          </form>
        </div>
      )}
    </>
  );
};

export default AwcChatbot;
