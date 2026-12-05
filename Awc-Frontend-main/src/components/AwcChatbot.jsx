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
  Mic,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { API } from '../context/AuthContext';
import { useRescue } from '../context/RescueContext';

const STARTER_PROMPTS = [
  'How do I report an injured animal?',
  'Show me Awareness videos & guides',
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

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio recording.'));
    reader.readAsDataURL(blob);
  });
}

function pickSupportedAudioMime() {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}

const AwcChatbot = () => {
  const { openRescueModal, isRescueModalOpen } = useRescue();

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'model',
      text: 'Vanakkam! I am the AWC Assistant for PSG Tech. Type or tap the mic to ask about campus rescue steps, first aid, Awareness videos, feeding routes, or volunteering.',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [voiceState, setVoiceState] = useState('idle'); // 'idle' | 'listening' | 'transcribing'
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(false);

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const abortControllerRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordTimerRef = useRef(null);
  const cancelVoiceRef = useRef(false);
  const speechRecRef = useRef(null);
  const liveTranscriptRef = useRef('');
  const preferServerVoiceRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, sending, voiceState]);

  useEffect(() => {
    if (isOpen && voiceState === 'idle') {
      const timer = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(timer);
    }
  }, [isOpen, voiceState]);

  const cleanupVoiceResources = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // Ignore
      }
      speechRecRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
  };

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      cleanupVoiceResources();
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  if (isRescueModalOpen) return null;

  const speakReplyText = (rawText) => {
    if (
      !voiceReplyEnabled ||
      typeof window === 'undefined' ||
      !window.speechSynthesis ||
      !rawText
    ) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const plain = String(rawText).replace(/\*\*/g, '').replace(/[•*]/g, '');
      const utterance = new SpeechSynthesisUtterance(plain);
      utterance.lang = 'en-IN';
      utterance.rate = 1.02;
      window.speechSynthesis.speak(utterance);
    } catch {
      // SpeechSynthesis unsupported
    }
  };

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

    let finalReplyText = '';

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
              finalReplyText = accumulated;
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
        finalReplyText = replyText;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, text: replyText } : m
          )
        );
      }

      if (finalReplyText) {
        speakReplyText(finalReplyText);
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

  const startMediaRecorderVoice = async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceState('idle');
      setErrorMsg('Voice recording is not supported in this browser. Please type your message.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mimeType = pickSupportedAudioMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      setRecordingSeconds(0);
      setLiveTranscript('');
      liveTranscriptRef.current = '';
      setVoiceState('listening');

      recordTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((sec) => {
          if (sec + 1 >= 25) {
            stopVoiceInput();
            return 25;
          }
          return sec + 1;
        });
      }, 1000);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const wasCancelled = cancelVoiceRef.current;
        const chunks = audioChunksRef.current;
        const rawMime = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
        const recMime =
          rawMime === 'video/webm' || rawMime === 'audio/x-webm' || !rawMime
            ? 'audio/webm'
            : rawMime;
        cleanupVoiceResources();

        if (wasCancelled || chunks.length === 0) {
          setVoiceState('idle');
          return;
        }

        const audioBlob = new Blob(chunks, { type: recMime });
        if (audioBlob.size < 400) {
          setVoiceState('idle');
          setErrorMsg('Recording was too short. Tap the mic, speak your question, then tap Done.');
          return;
        }

        setVoiceState('transcribing');
        try {
          const audioBase64 = await blobToBase64(audioBlob);
          const res = await fetch(`${API}/chat/transcribe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64,
              mimeType: recMime,
            }),
          });

          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data?.detail || 'Could not recognize speech.');
          }

          const transcript = String(data?.text || '').trim();
          setVoiceState('idle');
          if (!transcript) {
            setErrorMsg('No clear speech detected. Please speak closer to your mic.');
            return;
          }
          sendMessage(transcript);
        } catch (err) {
          setVoiceState('idle');
          setErrorMsg(err?.message || 'Voice recognition failed. Please try again.');
        }
      };

      recorder.start(250);
    } catch (err) {
      cleanupVoiceResources();
      setVoiceState('idle');
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setErrorMsg('Microphone permission was denied. Please allow mic access in your browser.');
        return;
      }
      setErrorMsg('Could not access microphone. Please check browser mic permissions.');
    }
  };

  const startVoiceInput = async () => {
    if (sending || voiceState !== 'idle') return;
    setErrorMsg('');
    cancelVoiceRef.current = false;
    setLiveTranscript('');
    liveTranscriptRef.current = '';

    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }

    const SpeechRec =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (SpeechRec && !preferServerVoiceRef.current) {
      try {
        const rec = new SpeechRec();
        rec.lang = 'en-IN';
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        speechRecRef.current = rec;
        setVoiceState('listening');
        setRecordingSeconds(0);

        recordTimerRef.current = window.setInterval(() => {
          setRecordingSeconds((sec) => {
            if (sec + 1 >= 25) {
              stopVoiceInput();
              return 25;
            }
            return sec + 1;
          });
        }, 1000);

        let fallbackStarted = false;

        rec.onresult = (event) => {
          let fullText = '';
          for (let i = 0; i < event.results.length; i++) {
            fullText += event.results[i][0]?.transcript || '';
          }
          const clean = fullText.trim();
          liveTranscriptRef.current = clean;
          setLiveTranscript(clean);
        };

        rec.onerror = (ev) => {
          const code = ev?.error || '';
          if (
            code === 'network' ||
            code === 'service-not-allowed' ||
            code === 'language-not-supported'
          ) {
            fallbackStarted = true;
            preferServerVoiceRef.current = true;
            cleanupVoiceResources();
            startMediaRecorderVoice();
            return;
          }
          cleanupVoiceResources();
          setVoiceState('idle');
          if (code === 'not-allowed') {
            setErrorMsg('Microphone permission was denied. Please allow mic access in your browser.');
          } else if (code === 'no-speech') {
            setErrorMsg('No speech detected. Tap the mic and speak clearly.');
          } else {
            setErrorMsg('Voice recognition stopped. Please try again or type your message.');
          }
        };

        rec.onend = () => {
          if (fallbackStarted) return;
          const captured = liveTranscriptRef.current.trim();
          const wasCancelled = cancelVoiceRef.current;
          cleanupVoiceResources();
          setVoiceState('idle');
          setLiveTranscript('');
          liveTranscriptRef.current = '';
          if (!wasCancelled && captured) {
            sendMessage(captured);
          }
        };

        rec.start();
        return;
      } catch {
        cleanupVoiceResources();
      }
    }

    await startMediaRecorderVoice();
  };

  const stopVoiceInput = () => {
    cancelVoiceRef.current = false;
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        cleanupVoiceResources();
        setVoiceState('idle');
      }
      return;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const cancelVoiceInput = () => {
    cancelVoiceRef.current = true;
    setLiveTranscript('');
    liveTranscriptRef.current = '';
    if (speechRecRef.current) {
      cleanupVoiceResources();
      setVoiceState('idle');
      return;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupVoiceResources();
      setVoiceState('idle');
    }
  };

  const handleReset = () => {
    abortControllerRef.current?.abort();
    cancelVoiceInput();
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setSending(false);
    setErrorMsg('');
    setMessages([
      {
        id: 'welcome',
        role: 'model',
        text: 'Vanakkam! I am the AWC Assistant for PSG Tech. Type or tap the mic to ask about campus rescue steps, first aid, Awareness videos, feeding routes, or volunteering.',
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
          className="fixed inset-x-3 bottom-3 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[395px] z-40 flex flex-col bg-[#efe6cf] text-[#1e3a2a] rounded-2xl border border-[#1e3a2a]/20 shadow-2xl overflow-hidden max-h-[80dvh] sm:h-[550px]"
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
                  Voice &amp; text help · Rescue &amp; care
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
                onClick={() => {
                  const next = !voiceReplyEnabled;
                  setVoiceReplyEnabled(next);
                  if (!next && typeof window !== 'undefined' && window.speechSynthesis) {
                    window.speechSynthesis.cancel();
                  }
                }}
                title={voiceReplyEnabled ? 'Mute voice replies' : 'Read AI replies aloud'}
                aria-label={voiceReplyEnabled ? 'Mute voice replies' : 'Read AI replies aloud'}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  voiceReplyEnabled
                    ? 'bg-[#e89670]/25 text-[#e89670]'
                    : 'hover:bg-white/10 text-[#efe6cf]/80'
                }`}
              >
                {voiceReplyEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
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
            {messages.length === 1 && !sending && voiceState === 'idle' && (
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

          {/* Composer / Voice Recorder */}
          {voiceState === 'listening' ? (
            <div className="p-2.5 bg-white border-t border-[#1e3a2a]/15 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0 px-2 flex-1">
                <span className="relative flex h-3 w-3 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-red-600"></span>
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[#1e3a2a] truncate">
                    {liveTranscript || 'Listening… Speak now'}
                  </div>
                  <div className="text-[11px] text-[#1e3a2a]/60 font-mono">
                    0:{String(recordingSeconds).padStart(2, '0')} / 0:25
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={cancelVoiceInput}
                  className="px-3 h-10 rounded-xl border border-[#1e3a2a]/20 text-[#1e3a2a] text-xs font-medium hover:bg-[#f6efe0] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={stopVoiceInput}
                  className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#1e3a2a] hover:bg-[#284d3a] text-[#efe6cf] text-xs font-semibold cursor-pointer"
                >
                  <Square size={12} className="fill-current text-[#e89670]" /> Done
                </button>
              </div>
            </div>
          ) : voiceState === 'transcribing' ? (
            <div className="p-3 bg-white border-t border-[#1e3a2a]/15 flex items-center justify-center gap-2 text-xs font-medium text-[#1e3a2a] shrink-0">
              <Loader2 size={15} className="animate-spin text-[#e89670]" />
              <span>Recognizing your voice…</span>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="p-2.5 bg-white border-t border-[#1e3a2a]/15 flex items-end gap-1.5 shrink-0"
            >
              <button
                type="button"
                onClick={startVoiceInput}
                disabled={sending}
                title="Speak using AI Voice Recognition"
                aria-label="Speak using AI Voice Recognition"
                className="w-11 h-11 rounded-xl bg-[#f6efe0] hover:bg-[#e8dfc4] disabled:opacity-45 text-[#1e3a2a] border border-[#1e3a2a]/15 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                <Mic size={17} className="text-[#1e3a2a]" />
              </button>
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Type or tap mic to speak..."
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
          )}
        </div>
      )}
    </>
  );
};

export default AwcChatbot;
