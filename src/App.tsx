import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Brain,
  Camera,
  Check,
  Copy,
  GraduationCap,
  Image as ImageIcon,
  Mic,
  MicOff,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { CameraCaptureModal } from './components/CameraCaptureModal';
import { MarkdownText } from './components/MarkdownText';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import type { MessageRecord, ThreadRecord } from './types/ai';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const AtlasSpark: React.FC<{ className?: string }> = ({ className = 'w-7 h-7' }) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <path
      d="M16 2L17.9 11.4L24.9 4.9L19.9 13.1L29.6 12.1L20.5 16L29.6 19.9L19.9 18.9L24.9 27.1L17.9 20.6L16 30L14.1 20.6L7.1 27.1L12.1 18.9L2.4 19.9L11.5 16L2.4 12.1L12.1 13.1L7.1 4.9L14.1 11.4L16 2Z"
      fill="#D97757"
    />
  </svg>
);

export default function App() {
  const [threads, setThreads] = useState<ThreadRecord[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);

  // Composer state
  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [streamingReply, setStreamingReply] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Inline Training Editor (under any Atlas reply)
  const [trainingMsgId, setTrainingMsgId] = useState<number | null>(null);
  const [inlineQuestion, setInlineQuestion] = useState('');
  const [inlineAnswer, setInlineAnswer] = useState('');
  const [savingInlineTrain, setSavingInlineTrain] = useState(false);
  const [inlineTrainedMsg, setInlineTrainedMsg] = useState<string | null>(null);

  // Voice dictation & TTS state (100% local browser APIs)
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<number | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<number | null>(null);

  // Unified Settings Modal & Camera
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('training');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [memoryRefreshKey, setMemoryRefreshKey] = useState(0);
  const [trainingRefreshKey, setTrainingRefreshKey] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const plusMenuRef = useRef<HTMLDivElement | null>(null);

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const isEmptyState = messages.length === 0 && !streaming;

  // Close composer "+" popover when clicking outside
  useEffect(() => {
    if (!plusMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (plusMenuRef.current && !plusMenuRef.current.contains(e.target as Node)) {
        setPlusMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [plusMenuOpen]);

  const parseJsonSafely = async <T,>(res: Response): Promise<T | null> => {
    const raw = await res.text();
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  };

  const loadThreads = useCallback(async (selectId?: number) => {
    try {
      const res = await fetch('/api/threads');
      const data = await parseJsonSafely<{ threads?: ThreadRecord[] }>(res);
      if (res.ok && data && Array.isArray(data.threads)) {
        setThreads(data.threads);
        if (selectId) {
          setActiveThreadId(selectId);
        } else if (data.threads.length > 0) {
          setActiveThreadId((prev) =>
            prev && data.threads!.some((t: ThreadRecord) => t.id === prev) ? prev : data.threads![0].id
          );
        }
      }
    } catch {
      // Ignore transient load error
    }
  }, []);

  const loadMessages = useCallback(async (threadId: number) => {
    try {
      const res = await fetch(`/api/threads/${threadId}/messages`);
      const data = await parseJsonSafely<{ messages?: MessageRecord[] }>(res);
      if (res.ok && data) {
        setMessages(data.messages || []);
      }
    } catch {
      // Ignore transient load error
    }
  }, []);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    if (activeThreadId) {
      void loadMessages(activeThreadId);
    }
  }, [activeThreadId, loadMessages]);

  useEffect(() => {
    if (!isEmptyState) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, streamingReply, isEmptyState]);

  const openSettings = (tab: SettingsTab = 'training') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const handleNewThread = async () => {
    const res = await fetch('/api/threads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await parseJsonSafely<{ thread?: ThreadRecord }>(res);
    if (res.ok && data?.thread) {
      setThreads((prev) => [data.thread!, ...prev]);
      setActiveThreadId(data.thread.id);
      setMessages([]);
      setErrorMsg(null);
      setInlineTrainedMsg(null);
      setTrainingMsgId(null);
    }
  };

  const handleDeleteThread = async (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const res = await fetch(`/api/threads/${id}`, { method: 'DELETE' });
    if (res.ok) {
      const remaining = threads.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        await handleNewThread();
      } else {
        setThreads(remaining);
        if (activeThreadId === id) {
          setActiveThreadId(remaining[0].id);
        }
      }
    }
  };

  const handlePatchThread = async (patch: { title?: string; systemPrompt?: string }) => {
    if (!activeThreadId) return;
    const res = await fetch(`/api/threads/${activeThreadId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await parseJsonSafely<{ thread?: ThreadRecord }>(res);
    if (res.ok && data?.thread) {
      setThreads((prev) => prev.map((t) => (t.id === data.thread!.id ? data.thread! : t)));
    }
  };

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || !activeThreadId || streaming) return;

    setErrorMsg(null);
    setInlineTrainedMsg(null);
    setPlusMenuOpen(false);
    setTrainingMsgId(null);
    const imageToSend = attachedImage;
    setInput('');
    setAttachedImage(null);

    const tempUserMsg: MessageRecord = {
      id: Date.now(),
      threadId: activeThreadId,
      role: 'user',
      content: text,
      imageDataUrl: imageToSend,
      groundingSources: [],
      memoriesUsed: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);
    setStreaming(true);
    setStreamingReply('');

    const clientTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    try {
      const response = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: activeThreadId,
          message: text,
          imageDataUrl: imageToSend,
          clientTimezone,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || !response.body || !contentType.includes('text/event-stream')) {
        const errData = await parseJsonSafely<{ error?: string }>(response).catch(() => null);
        throw new Error(
          errData?.error || 'El servidor se estaba reiniciando. Intenta enviar tu mensaje de nuevo.'
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';
      let currentEvent = 'message';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trimEnd();
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;
            let payload: Record<string, unknown>;
            try {
              payload = JSON.parse(jsonStr) as Record<string, unknown>;
            } catch {
              continue;
            }

            if (currentEvent === 'chunk') {
              accumulated += String(payload.text || '');
              setStreamingReply(accumulated);
            } else if (currentEvent === 'done') {
              const learned = Array.isArray(payload.memoriesLearned) ? payload.memoriesLearned : [];
              const forgotten = typeof payload.memoriesForgotten === 'number' ? payload.memoriesForgotten : 0;
              if (learned.length > 0 || forgotten > 0) {
                setMemoryRefreshKey((k) => k + 1);
              }
              if (payload.retrained) {
                setTrainingRefreshKey((k) => k + 1);
              }
              if (typeof payload.updatedTitle === 'string' && payload.updatedTitle) {
                const newTitle = payload.updatedTitle;
                setThreads((prev) =>
                  prev.map((t) =>
                    t.id === activeThreadId ? { ...t, title: newTitle } : t
                  )
                );
              }
            } else if (currentEvent === 'error') {
              throw new Error(String(payload.error || 'Error al responder.'));
            }
          }
        }
      }

      await loadMessages(activeThreadId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error generando respuesta.');
    } finally {
      setStreaming(false);
      setStreamingReply('');
    }
  };

  const openInlineTrain = (msgIndex: number, msg: MessageRecord) => {
    if (trainingMsgId === msg.id) {
      setTrainingMsgId(null);
      return;
    }
    let prevUserText = '';
    for (let i = msgIndex - 1; i >= 0; i--) {
      if (messages[i]?.role === 'user') {
        prevUserText = messages[i].content;
        break;
      }
    }
    setInlineQuestion(prevUserText);
    setInlineAnswer('');
    setTrainingMsgId(msg.id);
  };

  const submitInlineTrain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineQuestion.trim() || !inlineAnswer.trim() || savingInlineTrain) return;
    setSavingInlineTrain(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/training/qa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: inlineQuestion.trim(),
          answer: inlineAnswer.trim(),
          topic: 'correccion',
        }),
      });
      const data = await parseJsonSafely<{ error?: string }>(res);
      if (!res.ok) throw new Error(data?.error || 'Error al guardar.');
      setTrainingRefreshKey((k) => k + 1);
      setTrainingMsgId(null);
      setInlineTrainedMsg(`Aprendido: "${inlineQuestion.trim()}"`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error guardando entrenamiento.');
    } finally {
      setSavingInlineTrain(false);
    }
  };

  const handleImageFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setAttachedImage(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const toggleVoiceDictation = () => {
    if (recordingVoice) {
      recognitionRef.current?.stop();
      setRecordingVoice(false);
      return;
    }

    setErrorMsg(null);
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setErrorMsg('Tu navegador no admite dictado por voz. Escribe tu mensaje.');
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = 'es-ES';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      recognition.onerror = () => setRecordingVoice(false);
      recognition.onend = () => setRecordingVoice(false);

      recognitionRef.current = recognition;
      recognition.start();
      setRecordingVoice(true);
    } catch {
      setRecordingVoice(false);
    }
  };

  const stopSpeech = () => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
  };

  const speakMessage = (msg: MessageRecord) => {
    if (speakingMsgId === msg.id) {
      stopSpeech();
      return;
    }
    stopSpeech();
    if (!('speechSynthesis' in window)) return;
    setSpeakingMsgId(msg.id);
    const cleanText = msg.content.replace(/[*`#>~]/g, '');
    const u = new SpeechSynthesisUtterance(cleanText);
    u.lang = 'es-ES';
    u.onend = () => setSpeakingMsgId(null);
    u.onerror = () => setSpeakingMsgId(null);
    window.speechSynthesis.speak(u);
  };

  const copyMessage = async (msg: MessageRecord) => {
    await navigator.clipboard.writeText(msg.content);
    setCopiedMsgId(msg.id);
    window.setTimeout(() => setCopiedMsgId(null), 1500);
  };

  const renderComposer = () => (
    <div className="w-full max-w-2xl mx-auto">
      {attachedImage && (
        <div className="mb-2 inline-flex items-start gap-2 bg-[#242424] border border-white/10 rounded-xl p-2">
          <img
            src={attachedImage}
            alt="Vista previa adjunta"
            referrerPolicy="no-referrer"
            className="h-14 rounded-lg object-contain"
          />
          <button
            type="button"
            onClick={() => setAttachedImage(null)}
            className="p-1 text-neutral-400 hover:text-neutral-100 cursor-pointer"
            aria-label="Quitar imagen"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="bg-[#262626] border border-white/10 rounded-2xl px-4 pt-3.5 pb-2.5 shadow-lg focus-within:border-white/20 transition-colors">
        <textarea
          rows={isEmptyState ? 2 : 1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          placeholder="¿En qué puedo ayudarte hoy?"
          className="w-full bg-transparent text-[15px] text-neutral-100 placeholder:text-neutral-400 resize-none focus:outline-none leading-relaxed max-h-40"
        />

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleImageFile}
          className="hidden"
        />

        <div className="mt-2 flex items-center justify-between">
          {/* Bottom-left "+" button */}
          <div className="relative" ref={plusMenuRef}>
            <button
              type="button"
              onClick={() => setPlusMenuOpen((v) => !v)}
              className="w-8 h-8 rounded-lg text-neutral-400 hover:text-neutral-100 hover:bg-white/5 flex items-center justify-center transition-colors cursor-pointer"
              title="Más acciones"
              aria-label="Abrir acciones"
            >
              <Plus className="w-4 h-4" />
            </button>

            {plusMenuOpen && (
              <div className="absolute bottom-10 left-0 z-30 w-52 bg-[#222222] border border-white/10 rounded-xl py-1.5 shadow-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-neutral-200 hover:bg-white/5 flex items-center gap-2.5 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-neutral-400" />
                  Adjuntar imagen
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    setCameraOpen(true);
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-neutral-200 hover:bg-white/5 flex items-center gap-2.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-neutral-400" />
                  Usar cámara
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    openSettings('training');
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-neutral-200 hover:bg-white/5 flex items-center gap-2.5 cursor-pointer"
                >
                  <GraduationCap className="w-3.5 h-3.5 text-[#D97757]" />
                  Entrenar a Atlas
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    openSettings('memory');
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-neutral-200 hover:bg-white/5 flex items-center gap-2.5 cursor-pointer"
                >
                  <Brain className="w-3.5 h-3.5 text-neutral-400" />
                  Memoria
                </button>
                <div className="my-1 border-t border-white/10" />
                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    void handleNewThread();
                  }}
                  className="w-full px-3 py-2 text-left text-xs text-neutral-200 hover:bg-white/5 flex items-center gap-2.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-neutral-400" />
                  Nueva conversación
                </button>
              </div>
            )}
          </div>

          {/* Bottom-right Mic & Send */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleVoiceDictation}
              className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                recordingVoice
                  ? 'bg-rose-500/20 text-rose-300'
                  : 'text-neutral-400 hover:text-neutral-100 hover:bg-white/5'
              }`}
              title={recordingVoice ? 'Detener dictado' : 'Dictar por voz'}
              aria-label="Dictar por voz"
            >
              {recordingVoice ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <button
              type="button"
              disabled={streaming || !input.trim()}
              onClick={() => void sendMessage()}
              className="w-8 h-8 rounded-lg bg-[#D97757] text-neutral-950 hover:bg-[#e38667] disabled:bg-white/10 disabled:text-neutral-500 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
              title="Enviar"
              aria-label="Enviar mensaje"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-screen bg-[#1A1A1A] text-neutral-100 flex overflow-hidden">
      {/* Collapsible History Sidebar */}
      {historyOpen && (
        <aside
          aria-label="Panel del historial de conversaciones"
          className="fixed inset-y-0 left-0 z-40 w-64 bg-[#141414] border-r border-white/10 flex flex-col md:static"
        >
          <div className="h-12 px-3.5 flex items-center justify-between">
            <span className="text-sm font-semibold text-neutral-100 tracking-tight">
              Atlas
            </span>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-100 hover:bg-white/5 cursor-pointer"
              title="Cerrar panel del historial"
              aria-label="Cerrar panel del historial"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>

          <div className="px-3 pb-2">
            <button
              type="button"
              onClick={() => void handleNewThread()}
              className="w-full py-2 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-neutral-200 text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nueva conversación
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5">
            {threads.map((t) => {
              const active = t.id === activeThreadId;
              return (
                <div
                  key={t.id}
                  onClick={() => setActiveThreadId(t.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') setActiveThreadId(t.id);
                  }}
                  className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs cursor-pointer transition-colors ${
                    active
                      ? 'bg-white/10 text-neutral-100 font-medium'
                      : 'text-neutral-400 hover:bg-white/5 hover:text-neutral-200'
                  }`}
                >
                  <span className="truncate">{t.title}</span>
                  <button
                    type="button"
                    onClick={(e) => void handleDeleteThread(t.id, e)}
                    className="opacity-0 group-hover:opacity-100 p-1 text-neutral-500 hover:text-rose-400 cursor-pointer"
                    title="Eliminar conversación"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Ultra-minimal Top Bar */}
        <header className="h-12 px-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5">
            {!historyOpen && (
              <>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="p-2 rounded-lg text-neutral-400 hover:text-neutral-100 hover:bg-white/5 cursor-pointer"
                  title="Abrir historial"
                  aria-label="Abrir historial"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleNewThread()}
                  className="p-2 rounded-lg text-neutral-400 hover:text-neutral-100 hover:bg-white/5 cursor-pointer"
                  title="Nueva conversación"
                  aria-label="Nueva conversación"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => openSettings('training')}
            className="px-2.5 py-1.5 rounded-lg text-xs text-neutral-400 hover:text-neutral-100 hover:bg-white/5 inline-flex items-center gap-1.5 cursor-pointer"
            title="Ajustes, entrenamiento y memoria"
            aria-label="Ajustes"
          >
            <Settings className="w-4 h-4" />
            <span>Ajustes</span>
          </button>
        </header>

        {/* Empty State (Centered like reference) vs Active Chat */}
        {isEmptyState ? (
          <main className="flex-1 flex flex-col items-center justify-center px-4 pb-16">
            <div className="w-full max-w-2xl flex flex-col items-center space-y-6">
              <div className="flex items-center gap-3">
                <AtlasSpark className="w-8 h-8" />
                <h1 className="text-2xl sm:text-3xl font-normal tracking-tight text-neutral-100">
                  Hola, soy Atlas
                </h1>
              </div>

              {renderComposer()}

              {errorMsg && (
                <div className="text-xs text-rose-300">{errorMsg}</div>
              )}
            </div>
          </main>
        ) : (
          <>
            <main className="flex-1 overflow-y-auto px-4 py-6">
              <div className="max-w-2xl mx-auto space-y-6">
                {messages.map((msg, msgIndex) => {
                  const isUser = msg.role === 'user';
                  const isEditingTrain = trainingMsgId === msg.id;
                  return (
                    <div key={msg.id} className={isUser ? 'flex justify-end' : 'space-y-2'}>
                      {isUser ? (
                        <div className="max-w-[82%] bg-[#2B2B2B] rounded-2xl px-4 py-2.5 space-y-2">
                          {msg.imageDataUrl && (
                            <img
                              src={msg.imageDataUrl}
                              alt="Imagen adjunta"
                              referrerPolicy="no-referrer"
                              className="max-h-56 rounded-lg object-contain"
                            />
                          )}
                          <p className="text-[15px] text-neutral-100 whitespace-pre-wrap leading-relaxed">
                            {msg.content}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-2 group">
                          <div className="flex items-start gap-3">
                            <AtlasSpark className="w-5 h-5 mt-1 shrink-0" />
                            <div className="flex-1 min-w-0 space-y-2">
                              <MarkdownText content={msg.content} />

                              <div className="flex items-center gap-2 pt-0.5 text-neutral-500">
                                <button
                                  type="button"
                                  onClick={() => speakMessage(msg)}
                                  className="p-1 rounded hover:text-neutral-200 cursor-pointer"
                                  title={speakingMsgId === msg.id ? 'Detener voz' : 'Escuchar'}
                                  aria-label="Escuchar"
                                >
                                  {speakingMsgId === msg.id ? (
                                    <Square className="w-3.5 h-3.5 fill-current text-[#D97757]" />
                                  ) : (
                                    <Volume2 className="w-3.5 h-3.5" />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => void copyMessage(msg)}
                                  className="p-1 rounded hover:text-neutral-200 cursor-pointer"
                                  title="Copiar"
                                  aria-label="Copiar"
                                >
                                  {copiedMsgId === msg.id ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => openInlineTrain(msgIndex, msg)}
                                  className={`p-1 rounded cursor-pointer ${
                                    isEditingTrain ? 'text-[#D97757]' : 'hover:text-neutral-200'
                                  }`}
                                  title="Entrenar respuesta"
                                  aria-label="Entrenar respuesta"
                                >
                                  <GraduationCap className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              {isEditingTrain && (
                                <form
                                  onSubmit={submitInlineTrain}
                                  className="mt-2 bg-[#222222] border border-white/10 rounded-xl p-3 space-y-2 text-xs"
                                >
                                  <input
                                    type="text"
                                    value={inlineQuestion}
                                    onChange={(e) => setInlineQuestion(e.target.value)}
                                    placeholder="Cuando diga..."
                                    className="w-full bg-[#171717] border border-white/10 rounded-lg px-2.5 py-1.5 text-neutral-100 focus:outline-none focus:border-[#D97757]"
                                  />
                                  <textarea
                                    rows={2}
                                    value={inlineAnswer}
                                    onChange={(e) => setInlineAnswer(e.target.value)}
                                    placeholder="Atlas responderá..."
                                    className="w-full bg-[#171717] border border-white/10 rounded-lg px-2.5 py-1.5 text-neutral-100 focus:outline-none focus:border-[#D97757] resize-none"
                                  />
                                  <div className="flex justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setTrainingMsgId(null)}
                                      className="px-3 py-1 rounded-lg text-neutral-400 hover:text-neutral-200 cursor-pointer"
                                    >
                                      Cancelar
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={savingInlineTrain || !inlineQuestion.trim() || !inlineAnswer.trim()}
                                      className="px-3 py-1 rounded-lg bg-[#D97757] text-neutral-950 font-semibold hover:bg-[#e38667] disabled:opacity-40 cursor-pointer"
                                    >
                                      {savingInlineTrain ? 'Guardando...' : 'Entrenar'}
                                    </button>
                                  </div>
                                </form>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {streaming && (
                  <div className="flex items-start gap-3">
                    <AtlasSpark className="w-5 h-5 mt-1 shrink-0" />
                    <div className="flex-1 min-w-0">
                      {streamingReply ? (
                        <MarkdownText content={streamingReply} />
                      ) : (
                        <span className="text-sm text-neutral-400">Pensando...</span>
                      )}
                    </div>
                  </div>
                )}

                {inlineTrainedMsg && (
                  <div className="text-xs text-emerald-300 text-center">{inlineTrainedMsg}</div>
                )}

                {errorMsg && (
                  <div className="text-xs text-rose-300 text-center">{errorMsg}</div>
                )}

                <div ref={messagesEndRef} />
              </div>
            </main>

            <footer className="px-4 pb-5 pt-2 shrink-0">
              {renderComposer()}
            </footer>
          </>
        )}
      </div>

      {/* Unified Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        thread={activeThread}
        memoryRefreshKey={memoryRefreshKey}
        trainingRefreshKey={trainingRefreshKey}
        onClose={() => setSettingsOpen(false)}
        onSaveThread={handlePatchThread}
        onMemoryChanged={() => setMemoryRefreshKey((k) => k + 1)}
        onTrained={() => setTrainingRefreshKey((k) => k + 1)}
      />

      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(dataUrl) => setAttachedImage(dataUrl)}
      />
    </div>
  );
}
