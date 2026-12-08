import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Brain,
  Cpu,
  GraduationCap,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  MemoryCategory,
  MemoryItem,
  NeuralModelStats,
  QaKnowledgeRecord,
  ThreadRecord,
  TrainingIntentRecord,
} from '../types/ai';

export type SettingsTab = 'training' | 'memory' | 'thread';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  thread: ThreadRecord | null;
  memoryRefreshKey: number;
  trainingRefreshKey: number;
  onClose: () => void;
  onSaveThread: (patch: { title: string; systemPrompt: string }) => Promise<void>;
  onMemoryChanged: () => void;
  onTrained: (stats: NeuralModelStats) => void;
}

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  hecho: 'Hecho',
  preferencia: 'Preferencia',
  instruccion: 'Instrucción',
  contexto: 'Contexto',
};

async function parseJsonSafely<T>(res: Response): Promise<T | null> {
  const text = await res.text();
  if (!text) return null;
  const trimmed = text.trimStart();
  if (trimmed.startsWith('<')) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'training',
  thread,
  memoryRefreshKey,
  trainingRefreshKey,
  onClose,
  onSaveThread,
  onMemoryChanged,
  onTrained,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  // Training state
  const [subTab, setSubTab] = useState<'qa' | 'intents'>('qa');
  const [stats, setStats] = useState<NeuralModelStats | null>(null);
  const [intents, setIntents] = useState<TrainingIntentRecord[]>([]);
  const [qaList, setQaList] = useState<QaKnowledgeRecord[]>([]);
  const [retraining, setRetraining] = useState(false);
  const [qaQuestion, setQaQuestion] = useState('');
  const [qaAnswer, setQaAnswer] = useState('');
  const [qaTopic, setQaTopic] = useState('general');
  const [savingQa, setSavingQa] = useState(false);
  const [intentTag, setIntentTag] = useState('');
  const [intentUtterances, setIntentUtterances] = useState('');
  const [intentResponse, setIntentResponse] = useState('');
  const [savingIntent, setSavingIntent] = useState(false);
  const [trainNotice, setTrainNotice] = useState<string | null>(null);

  // Memory state
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memQuery, setMemQuery] = useState('');
  const [newMemContent, setNewMemContent] = useState('');
  const [newMemCategory, setNewMemCategory] = useState<MemoryCategory>('hecho');
  const [savingMem, setSavingMem] = useState(false);
  const [confirmClearMem, setConfirmClearMem] = useState(false);

  // Thread state
  const [threadTitle, setThreadTitle] = useState('');
  const [threadPrompt, setThreadPrompt] = useState('');
  const [savingThread, setSavingThread] = useState(false);
  const [threadSavedMsg, setThreadSavedMsg] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setTrainNotice(null);
      setThreadSavedMsg(false);
      if (thread) {
        setThreadTitle(thread.title);
        setThreadPrompt(thread.systemPrompt);
      }
    }
  }, [open, initialTab, thread]);

  const loadTraining = useCallback(async () => {
    try {
      const res = await fetch('/api/training');
      const data = await parseJsonSafely<{
        intents?: TrainingIntentRecord[];
        qaKnowledge?: QaKnowledgeRecord[];
        modelStats?: NeuralModelStats;
      }>(res);
      if (res.ok && data) {
        setIntents(data.intents || []);
        setQaList(data.qaKnowledge || []);
        if (data.modelStats) setStats(data.modelStats);
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  const loadMemories = useCallback(async () => {
    try {
      const res = await fetch('/api/memories');
      const data = await parseJsonSafely<{ memories?: MemoryItem[] }>(res);
      if (res.ok && data) setMemories(data.memories || []);
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadTraining();
      void loadMemories();
    }
  }, [open, trainingRefreshKey, memoryRefreshKey, loadTraining, loadMemories]);

  if (!open) return null;

  const handleRetrain = async () => {
    setRetraining(true);
    setTrainNotice(null);
    try {
      const res = await fetch('/api/training/retrain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epochs: 180, learningRate: 0.14 }),
      });
      const data = await parseJsonSafely<{ modelStats?: NeuralModelStats }>(res);
      if (res.ok && data?.modelStats) {
        setStats(data.modelStats);
        onTrained(data.modelStats);
        setTrainNotice(
          `Red reentrenada: ${(data.modelStats.accuracy * 100).toFixed(1)}% precisión (${data.modelStats.exampleCount} ejemplos)`
        );
      }
    } finally {
      setRetraining(false);
    }
  };

  const handleAddQa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qaQuestion.trim() || !qaAnswer.trim() || savingQa) return;
    setSavingQa(true);
    setTrainNotice(null);
    try {
      const res = await fetch('/api/training/qa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: qaQuestion.trim(),
          answer: qaAnswer.trim(),
          topic: qaTopic.trim() || 'general',
        }),
      });
      const data = await parseJsonSafely<{ modelStats?: NeuralModelStats }>(res);
      if (res.ok) {
        setQaQuestion('');
        setQaAnswer('');
        if (data?.modelStats) {
          setStats(data.modelStats);
          onTrained(data.modelStats);
        }
        await loadTraining();
        setTrainNotice('Respuesta guardada y red neuronal actualizada.');
      }
    } finally {
      setSavingQa(false);
    }
  };

  const handleDeleteQa = async (id: number) => {
    const res = await fetch(`/api/training/qa/${id}`, { method: 'DELETE' });
    if (res.ok) await loadTraining();
  };

  const handleAddIntent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!intentTag.trim() || !intentUtterances.trim() || !intentResponse.trim() || savingIntent) return;
    setSavingIntent(true);
    setTrainNotice(null);
    try {
      const res = await fetch('/api/training/intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tag: intentTag.trim(),
          utterances: intentUtterances
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          responses: [intentResponse.trim()],
        }),
      });
      const data = await parseJsonSafely<{ modelStats?: NeuralModelStats }>(res);
      if (res.ok) {
        setIntentTag('');
        setIntentUtterances('');
        setIntentResponse('');
        if (data?.modelStats) {
          setStats(data.modelStats);
          onTrained(data.modelStats);
        }
        await loadTraining();
        setTrainNotice('Nueva intención aprendida.');
      }
    } finally {
      setSavingIntent(false);
    }
  };

  const handleDeleteIntent = async (tag: string) => {
    const res = await fetch(`/api/training/intent/${encodeURIComponent(tag)}`, { method: 'DELETE' });
    const data = await parseJsonSafely<{ modelStats?: NeuralModelStats }>(res);
    if (res.ok) {
      if (data?.modelStats) {
        setStats(data.modelStats);
        onTrained(data.modelStats);
      }
      await loadTraining();
    }
  };

  const handleSearchMem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memQuery.trim()) {
      void loadMemories();
      return;
    }
    const res = await fetch('/api/memories/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: memQuery.trim() }),
    });
    const data = await parseJsonSafely<{ memories?: MemoryItem[] }>(res);
    if (res.ok && data) setMemories(data.memories || []);
  };

  const handleAddMem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemContent.trim() || savingMem) return;
    setSavingMem(true);
    try {
      const res = await fetch('/api/memories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: newMemContent.trim(), category: newMemCategory }),
      });
      if (res.ok) {
        setNewMemContent('');
        await loadMemories();
        onMemoryChanged();
      }
    } finally {
      setSavingMem(false);
    }
  };

  const handleDeleteMem = async (id: number) => {
    const res = await fetch(`/api/memories/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await loadMemories();
      onMemoryChanged();
    }
  };

  const handleClearMem = async () => {
    const res = await fetch('/api/memories', { method: 'DELETE' });
    if (res.ok) {
      setConfirmClearMem(false);
      await loadMemories();
      onMemoryChanged();
    }
  };

  const handleSaveThread = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingThread(true);
    setThreadSavedMsg(false);
    try {
      await onSaveThread({ title: threadTitle, systemPrompt: threadPrompt });
      setThreadSavedMsg(true);
    } finally {
      setSavingThread(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[86vh] bg-[#1F1F1F] border border-white/10 rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        {/* Top Bar */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-neutral-100">Ajustes de Atlas</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-100 hover:bg-white/5 cursor-pointer"
            aria-label="Cerrar ajustes"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-2.5 border-b border-white/10 flex items-center gap-5 text-xs">
          <button
            type="button"
            onClick={() => setTab('training')}
            className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 font-medium cursor-pointer ${
              tab === 'training'
                ? 'border-[#D97757] text-neutral-100'
                : 'border-transparent text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5" />
            Entrenamiento
          </button>
          <button
            type="button"
            onClick={() => setTab('memory')}
            className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 font-medium cursor-pointer ${
              tab === 'memory'
                ? 'border-[#D97757] text-neutral-100'
                : 'border-transparent text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <Brain className="w-3.5 h-3.5" />
            Memoria ({memories.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('thread')}
            className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 font-medium cursor-pointer ${
              tab === 'thread'
                ? 'border-[#D97757] text-neutral-100'
                : 'border-transparent text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Conversación
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === 'training' && (
            <>
              <div className="bg-[#171717] border border-white/10 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-neutral-300 space-y-0.5">
                  <div className="font-medium text-neutral-100">
                    Red neuronal local (MLP)
                  </div>
                  <div className="text-neutral-400 font-mono text-[11px]">
                    {stats
                      ? `${stats.exampleCount} ejemplos · ${stats.tagCount} intenciones · ${(stats.accuracy * 100).toFixed(0)}% precisión`
                      : 'Cargando modelo...'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRetrain()}
                  disabled={retraining}
                  className="px-3 py-1.5 rounded-lg bg-[#D97757] text-neutral-950 font-semibold text-xs hover:bg-[#e38667] disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${retraining ? 'animate-spin' : ''}`} />
                  {retraining ? 'Entrenando...' : 'Reentrenar'}
                </button>
              </div>

              {trainNotice && (
                <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">
                  {trainNotice}
                </div>
              )}

              <div className="flex gap-3 text-xs border-b border-white/10 pb-2">
                <button
                  type="button"
                  onClick={() => setSubTab('qa')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md cursor-pointer ${
                    subTab === 'qa' ? 'bg-white/10 text-neutral-100' : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Conocimiento Q&A ({qaList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('intents')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md cursor-pointer ${
                    subTab === 'intents' ? 'bg-white/10 text-neutral-100' : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <Cpu className="w-3.5 h-3.5" />
                  Intenciones ({intents.length})
                </button>
              </div>

              {subTab === 'qa' ? (
                <div className="space-y-4">
                  <form onSubmit={handleAddQa} className="space-y-2.5 bg-[#171717] border border-white/10 rounded-xl p-3.5">
                    <input
                      type="text"
                      value={qaQuestion}
                      onChange={(e) => setQaQuestion(e.target.value)}
                      placeholder="Cuando pregunte... (ej: ¿Cuál es mi juego favorito?)"
                      className="w-full bg-[#242424] border border-white/10 rounded-lg px-3 py-2 text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#D97757]"
                    />
                    <textarea
                      rows={2}
                      value={qaAnswer}
                      onChange={(e) => setQaAnswer(e.target.value)}
                      placeholder="Atlas responderá..."
                      className="w-full bg-[#242424] border border-white/10 rounded-lg px-3 py-2 text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#D97757] resize-none"
                    />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={qaTopic}
                        onChange={(e) => setQaTopic(e.target.value)}
                        placeholder="Tema"
                        className="w-32 bg-[#242424] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-neutral-200 focus:outline-none focus:border-[#D97757]"
                      />
                      <button
                        type="submit"
                        disabled={savingQa || !qaQuestion.trim() || !qaAnswer.trim()}
                        className="flex-1 py-1.5 rounded-lg bg-neutral-100 text-neutral-950 font-semibold text-xs hover:bg-white disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {savingQa ? 'Entrenando...' : 'Enseñar y entrenar'}
                      </button>
                    </div>
                  </form>

                  <div className="divide-y divide-white/10">
                    {qaList.map((q) => (
                      <div key={q.id} className="py-2.5 flex items-start justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-xs font-medium text-neutral-200">{q.question}</div>
                          <div className="text-xs text-neutral-400">{q.answer}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteQa(q.id)}
                          className="p-1.5 rounded text-neutral-500 hover:text-rose-400 shrink-0 cursor-pointer"
                          title="Eliminar"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <form onSubmit={handleAddIntent} className="space-y-2.5 bg-[#171717] border border-white/10 rounded-xl p-3.5">
                    <input
                      type="text"
                      value={intentTag}
                      onChange={(e) => setIntentTag(e.target.value)}
                      placeholder="Etiqueta de intención (ej: deportes, musica)"
                      className="w-full bg-[#242424] border border-white/10 rounded-lg px-3 py-2 text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#D97757]"
                    />
                    <textarea
                      rows={2}
                      value={intentUtterances}
                      onChange={(e) => setIntentUtterances(e.target.value)}
                      placeholder="Frases de ejemplo (una por línea)"
                      className="w-full bg-[#242424] border border-white/10 rounded-lg px-3 py-2 text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#D97757]"
                    />
                    <textarea
                      rows={2}
                      value={intentResponse}
                      onChange={(e) => setIntentResponse(e.target.value)}
                      placeholder="Respuesta de Atlas..."
                      className="w-full bg-[#242424] border border-white/10 rounded-lg px-3 py-2 text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#D97757] resize-none"
                    />
                    <button
                      type="submit"
                      disabled={savingIntent || !intentTag.trim() || !intentUtterances.trim() || !intentResponse.trim()}
                      className="w-full py-2 rounded-lg bg-neutral-100 text-neutral-950 font-semibold text-xs hover:bg-white disabled:opacity-40 cursor-pointer"
                    >
                      {savingIntent ? 'Entrenando...' : 'Agregar intención'}
                    </button>
                  </form>

                  <div className="divide-y divide-white/10">
                    {intents.map((intent) => (
                      <div key={intent.tag} className="py-2.5 flex items-start justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-xs font-medium text-neutral-200">
                            {intent.tag}{' '}
                            <span className="text-neutral-500 font-normal">
                              ({intent.examples.length} ejemplos)
                            </span>
                          </div>
                          <div className="text-[11px] text-neutral-400 truncate">
                            {intent.examples.map((e) => e.utterance).join(' · ')}
                          </div>
                        </div>
                        {intent.source === 'user' && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteIntent(intent.tag)}
                            className="p-1.5 rounded text-neutral-500 hover:text-rose-400 shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'memory' && (
            <div className="space-y-4">
              <form onSubmit={handleAddMem} className="space-y-2.5 bg-[#171717] border border-white/10 rounded-xl p-3.5">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newMemContent}
                    onChange={(e) => setNewMemContent(e.target.value)}
                    placeholder="Añadir recuerdo o preferencia..."
                    className="flex-1 bg-[#242424] border border-white/10 rounded-lg px-3 py-2 text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#D97757]"
                  />
                  <select
                    value={newMemCategory}
                    onChange={(e) => setNewMemCategory(e.target.value as MemoryCategory)}
                    className="bg-[#242424] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-neutral-200 focus:outline-none"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={savingMem || !newMemContent.trim()}
                  className="w-full py-2 rounded-lg bg-neutral-100 text-neutral-950 font-semibold text-xs hover:bg-white disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {savingMem ? 'Guardando...' : 'Guardar recuerdo'}
                </button>
              </form>

              <form onSubmit={handleSearchMem} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={memQuery}
                    onChange={(e) => {
                      setMemQuery(e.target.value);
                      if (!e.target.value.trim()) void loadMemories();
                    }}
                    placeholder="Buscar recuerdos..."
                    className="w-full bg-[#171717] border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-neutral-100 focus:outline-none focus:border-[#D97757]"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-white/10 text-xs text-neutral-200 hover:bg-white/15 cursor-pointer"
                >
                  Buscar
                </button>
              </form>

              <div className="divide-y divide-white/10">
                {memories.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-6 text-center">
                    No hay recuerdos guardados todavía.
                  </p>
                ) : (
                  memories.map((m) => (
                    <div key={m.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-[11px] text-[#D97757]">
                          {CATEGORY_LABELS[m.category] || m.category}
                        </div>
                        <p className="text-xs text-neutral-200">{m.content}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMem(m.id)}
                        className="p-1.5 rounded text-neutral-500 hover:text-rose-400 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {memories.length > 0 && (
                <div className="pt-2 flex justify-end text-xs">
                  {!confirmClearMem ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClearMem(true)}
                      className="text-neutral-400 hover:text-rose-300 cursor-pointer"
                    >
                      Vaciar memoria
                    </button>
                  ) : (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void handleClearMem()}
                        className="text-rose-400 font-medium cursor-pointer"
                      >
                        Confirmar borrado
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearMem(false)}
                        className="text-neutral-400 cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'thread' && thread && (
            <form onSubmit={handleSaveThread} className="space-y-4 text-xs">
              <label className="block text-neutral-300">
                Título de la conversación
                <input
                  type="text"
                  value={threadTitle}
                  onChange={(e) => setThreadTitle(e.target.value)}
                  className="mt-1.5 w-full bg-[#171717] border border-white/10 rounded-lg px-3 py-2 text-xs text-neutral-100 focus:outline-none focus:border-[#D97757]"
                />
              </label>

              <label className="block text-neutral-300">
                Notas del hilo
                <textarea
                  rows={4}
                  value={threadPrompt}
                  onChange={(e) => setThreadPrompt(e.target.value)}
                  className="mt-1.5 w-full bg-[#171717] border border-white/10 rounded-lg px-3 py-2 text-xs text-neutral-100 focus:outline-none focus:border-[#D97757]"
                />
              </label>

              {threadSavedMsg && (
                <div className="text-xs text-emerald-300">Cambios guardados.</div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingThread}
                  className="px-4 py-2 rounded-lg bg-neutral-100 text-neutral-950 font-semibold text-xs hover:bg-white disabled:opacity-50 cursor-pointer"
                >
                  {savingThread ? 'Guardando...' : 'Guardar'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
