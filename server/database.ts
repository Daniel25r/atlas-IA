import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { computeLocalEmbedding, contentWordOverlap, cosineSimilarity } from './localVector.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'ai_prototype.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS threads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    system_prompt TEXT NOT NULL DEFAULT '',
    thinking_level TEXT NOT NULL DEFAULT 'MEDIUM',
    use_search INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    image_data_url TEXT,
    grounding_json TEXT,
    memories_used_json TEXT,
    tools_used_json TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (thread_id) REFERENCES threads(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'hecho',
    embedding_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS training_intents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tag TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    responses_json TEXT NOT NULL DEFAULT '[]',
    source TEXT NOT NULL DEFAULT 'base',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS training_examples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    intent_tag TEXT NOT NULL,
    utterance TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS qa_knowledge (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    topic TEXT NOT NULL DEFAULT 'general',
    embedding_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS neural_models (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    vocab_json TEXT NOT NULL,
    tags_json TEXT NOT NULL,
    hidden_size INTEGER NOT NULL,
    w1_json TEXT NOT NULL,
    b1_json TEXT NOT NULL,
    w2_json TEXT NOT NULL,
    b2_json TEXT NOT NULL,
    epochs INTEGER NOT NULL,
    accuracy REAL NOT NULL,
    loss REAL NOT NULL,
    example_count INTEGER NOT NULL,
    trained_at TEXT NOT NULL
  );
`);

try {
  db.exec('ALTER TABLE messages ADD COLUMN tools_used_json TEXT');
} catch {
  // Column already exists
}

export type ThinkingMode = 'LOW' | 'MEDIUM' | 'HIGH';
export type MemoryCategory = 'preferencia' | 'hecho' | 'instruccion' | 'contexto';

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ThreadRecord {
  id: number;
  title: string;
  systemPrompt: string;
  thinkingLevel: ThinkingMode;
  useSearch: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MessageRecord {
  id: number;
  threadId: number;
  role: 'user' | 'assistant';
  content: string;
  imageDataUrl: string | null;
  groundingSources: GroundingSource[];
  memoriesUsed: string[];
  toolsUsed: string[];
  createdAt: string;
}

export interface MemoryItem {
  id: number;
  content: string;
  category: MemoryCategory;
  similarity?: number;
  createdAt: string;
}

export interface TrainingIntentRecord {
  id: number;
  tag: string;
  description: string;
  responses: string[];
  examples: Array<{ id: number; utterance: string }>;
  source: 'base' | 'user';
  createdAt: string;
}

export interface QaKnowledgeRecord {
  id: number;
  question: string;
  answer: string;
  topic: string;
  similarity?: number;
  createdAt: string;
}

export interface NeuralModelSnapshot {
  vocab: string[];
  tags: string[];
  hiddenSize: number;
  w1: number[][];
  b1: number[];
  w2: number[][];
  b2: number[];
  epochs: number;
  accuracy: number;
  loss: number;
  exampleCount: number;
  trainedAt: string;
}

const nowIso = () => new Date().toISOString();

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const DEFAULT_SYSTEM_PROMPT = `Atlas — Inteligencia artificial local construida desde cero con red neuronal propia, motor matemático determinista, reloj en tiempo real y memoria persistente en SQLite.`;

// --- Threads ---

interface RawThread {
  id: number;
  title: string;
  system_prompt: string;
  thinking_level: string;
  use_search: number;
  created_at: string;
  updated_at: string;
}

function mapThread(r: RawThread): ThreadRecord {
  const level: ThinkingMode =
    r.thinking_level === 'LOW' || r.thinking_level === 'HIGH' ? r.thinking_level : 'MEDIUM';
  return {
    id: r.id,
    title: r.title,
    systemPrompt: r.system_prompt,
    thinkingLevel: level,
    useSearch: r.use_search === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function listThreads(): ThreadRecord[] {
  const rows = db.prepare('SELECT * FROM threads ORDER BY updated_at DESC LIMIT 100').all() as RawThread[];
  return rows.map(mapThread);
}

export function getThread(id: number): ThreadRecord | null {
  const row = db.prepare('SELECT * FROM threads WHERE id = ?').get(id) as RawThread | undefined;
  return row ? mapThread(row) : null;
}

export function createThread(input?: {
  title?: string;
  systemPrompt?: string;
  thinkingLevel?: ThinkingMode;
  useSearch?: boolean;
}): ThreadRecord {
  const ts = nowIso();
  const title = input?.title?.trim() || 'Nueva conversación';
  const systemPrompt = input?.systemPrompt?.trim() || DEFAULT_SYSTEM_PROMPT;
  const thinkingLevel: ThinkingMode =
    input?.thinkingLevel === 'LOW' || input?.thinkingLevel === 'HIGH' ? input.thinkingLevel : 'MEDIUM';
  const useSearch = input?.useSearch ? 1 : 0;

  const info = db
    .prepare(
      `INSERT INTO threads (title, system_prompt, thinking_level, use_search, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(title.slice(0, 120), systemPrompt, thinkingLevel, useSearch, ts, ts);

  return getThread(Number(info.lastInsertRowid))!;
}

export function updateThread(
  id: number,
  patch: { title?: string; systemPrompt?: string; thinkingLevel?: ThinkingMode; useSearch?: boolean }
): ThreadRecord | null {
  const existing = getThread(id);
  if (!existing) return null;

  const title = patch.title !== undefined ? patch.title.trim().slice(0, 120) || existing.title : existing.title;
  const systemPrompt = patch.systemPrompt !== undefined ? patch.systemPrompt : existing.systemPrompt;
  const thinkingLevel: ThinkingMode =
    patch.thinkingLevel === 'LOW' || patch.thinkingLevel === 'MEDIUM' || patch.thinkingLevel === 'HIGH'
      ? patch.thinkingLevel
      : existing.thinkingLevel;
  const useSearch = patch.useSearch !== undefined ? (patch.useSearch ? 1 : 0) : existing.useSearch ? 1 : 0;

  db.prepare(
    `UPDATE threads
     SET title = ?, system_prompt = ?, thinking_level = ?, use_search = ?, updated_at = ?
     WHERE id = ?`
  ).run(title, systemPrompt, thinkingLevel, useSearch, nowIso(), id);

  return getThread(id);
}

export function deleteThread(id: number): boolean {
  const res = db.prepare('DELETE FROM threads WHERE id = ?').run(id);
  return res.changes > 0;
}

// --- Messages ---

interface RawMessage {
  id: number;
  thread_id: number;
  role: 'user' | 'assistant';
  content: string;
  image_data_url: string | null;
  grounding_json: string | null;
  memories_used_json: string | null;
  tools_used_json: string | null;
  created_at: string;
}

function mapMessage(r: RawMessage): MessageRecord {
  return {
    id: r.id,
    threadId: r.thread_id,
    role: r.role,
    content: r.content,
    imageDataUrl: r.image_data_url,
    groundingSources: safeJson<GroundingSource[]>(r.grounding_json, []),
    memoriesUsed: safeJson<string[]>(r.memories_used_json, []),
    toolsUsed: safeJson<string[]>(r.tools_used_json, []),
    createdAt: r.created_at,
  };
}

export function listMessages(threadId: number, limit = 100): MessageRecord[] {
  const rows = db
    .prepare('SELECT * FROM messages WHERE thread_id = ? ORDER BY id ASC LIMIT ?')
    .all(threadId, limit) as RawMessage[];
  return rows.map(mapMessage);
}

export function addMessage(input: {
  threadId: number;
  role: 'user' | 'assistant';
  content: string;
  imageDataUrl?: string | null;
  groundingSources?: GroundingSource[];
  memoriesUsed?: string[];
  toolsUsed?: string[];
}): MessageRecord {
  const ts = nowIso();
  const info = db
    .prepare(
      `INSERT INTO messages (thread_id, role, content, image_data_url, grounding_json, memories_used_json, tools_used_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.threadId,
      input.role,
      input.content,
      input.imageDataUrl || null,
      JSON.stringify(input.groundingSources || []),
      JSON.stringify(input.memoriesUsed || []),
      JSON.stringify(input.toolsUsed || []),
      ts
    );

  db.prepare('UPDATE threads SET updated_at = ? WHERE id = ?').run(ts, input.threadId);

  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(info.lastInsertRowid) as RawMessage;
  return mapMessage(row);
}

// --- Memories (100% Local Semantic Search) ---

interface RawMemory {
  id: number;
  content: string;
  category: MemoryCategory;
  embedding_json: string | null;
  created_at: string;
}

export function listMemories(limit = 150): MemoryItem[] {
  const rows = db.prepare('SELECT * FROM memories ORDER BY id DESC LIMIT ?').all(limit) as RawMemory[];
  return rows.map((r) => ({
    id: r.id,
    content: r.content,
    category: r.category,
    createdAt: r.created_at,
  }));
}

export function addMemory(content: string, category: MemoryCategory = 'hecho'): MemoryItem {
  const clean = content.trim().slice(0, 1000);
  const existing = db
    .prepare('SELECT * FROM memories WHERE LOWER(content) = LOWER(?) LIMIT 1')
    .get(clean) as RawMemory | undefined;
  if (existing) {
    return {
      id: existing.id,
      content: existing.content,
      category: existing.category,
      createdAt: existing.created_at,
    };
  }

  const embedding = computeLocalEmbedding(clean);
  const ts = nowIso();
  const info = db
    .prepare('INSERT INTO memories (content, category, embedding_json, created_at) VALUES (?, ?, ?, ?)')
    .run(clean, category, JSON.stringify(embedding), ts);

  const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(info.lastInsertRowid) as RawMemory;
  return {
    id: row.id,
    content: row.content,
    category: row.category,
    createdAt: row.created_at,
  };
}

export function deleteMemory(id: number): boolean {
  const res = db.prepare('DELETE FROM memories WHERE id = ?').run(id);
  return res.changes > 0;
}

export function clearMemories(): void {
  db.prepare('DELETE FROM memories').run();
}

export function searchMemories(query: string, topK = 5): MemoryItem[] {
  const rows = db.prepare('SELECT * FROM memories ORDER BY id DESC LIMIT 300').all() as RawMemory[];
  if (rows.length === 0) return [];

  const qEmb = computeLocalEmbedding(query);
  const scored = rows.map((row) => {
    const emb = row.embedding_json ? safeJson<number[]>(row.embedding_json, []) : computeLocalEmbedding(row.content);
    const sim = cosineSimilarity(qEmb, emb);
    return { row, score: sim };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored
    .filter((s) => s.score >= 0.28)
    .slice(0, topK)
    .map((s) => ({
      id: s.row.id,
      content: s.row.content,
      category: s.row.category,
      similarity: Number(s.score.toFixed(3)),
      createdAt: s.row.created_at,
    }));
}

// --- Neural Training Intents, Examples & QA Knowledge ---

export function listTrainingIntents(): TrainingIntentRecord[] {
  const intents = db.prepare('SELECT * FROM training_intents ORDER BY source DESC, id ASC').all() as Array<{
    id: number;
    tag: string;
    description: string;
    responses_json: string;
    source: 'base' | 'user';
    created_at: string;
  }>;
  const examples = db.prepare('SELECT id, intent_tag, utterance FROM training_examples ORDER BY id ASC').all() as Array<{
    id: number;
    intent_tag: string;
    utterance: string;
  }>;

  const byTag = new Map<string, Array<{ id: number; utterance: string }>>();
  for (const ex of examples) {
    const arr = byTag.get(ex.intent_tag) || [];
    arr.push({ id: ex.id, utterance: ex.utterance });
    byTag.set(ex.intent_tag, arr);
  }

  return intents.map((i) => ({
    id: i.id,
    tag: i.tag,
    description: i.description,
    responses: safeJson<string[]>(i.responses_json, []),
    examples: byTag.get(i.tag) || [],
    source: i.source,
    createdAt: i.created_at,
  }));
}

export function getAllTrainingExamples(): Array<{ tag: string; utterance: string }> {
  return db
    .prepare('SELECT intent_tag as tag, utterance FROM training_examples ORDER BY id ASC')
    .all() as Array<{ tag: string; utterance: string }>;
}

export function upsertTrainingIntent(input: {
  tag: string;
  description?: string;
  utterances: string[];
  responses: string[];
  source?: 'base' | 'user';
}): TrainingIntentRecord {
  const cleanTag = input.tag
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_áéíóúñ]/g, '_')
    .slice(0, 60);
  const ts = nowIso();

  const existing = db.prepare('SELECT * FROM training_intents WHERE tag = ?').get(cleanTag) as
    | { id: number; responses_json: string; description: string; source: 'base' | 'user' }
    | undefined;

  if (existing) {
    const prevResponses = safeJson<string[]>(existing.responses_json, []);
    const cleanNew = input.responses.map((r) => r.trim()).filter(Boolean);
    const mergedResponses =
      input.source === 'base' && existing.source === 'base'
        ? cleanNew
        : Array.from(new Set([...prevResponses, ...cleanNew]));
    db.prepare('UPDATE training_intents SET responses_json = ?, description = COALESCE(?, description) WHERE tag = ?').run(
      JSON.stringify(mergedResponses),
      input.description?.trim() || null,
      cleanTag
    );
  } else {
    db.prepare(
      'INSERT INTO training_intents (tag, description, responses_json, source, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(
      cleanTag,
      input.description?.trim() || cleanTag,
      JSON.stringify(input.responses.map((r) => r.trim()).filter(Boolean)),
      input.source || 'user',
      ts
    );
  }

  const insertEx = db.prepare('INSERT INTO training_examples (intent_tag, utterance, created_at) VALUES (?, ?, ?)');
  const checkEx = db.prepare('SELECT id FROM training_examples WHERE intent_tag = ? AND LOWER(utterance) = LOWER(?)');
  for (const u of input.utterances) {
    const cleanU = u.trim();
    if (!cleanU) continue;
    if (!checkEx.get(cleanTag, cleanU)) {
      insertEx.run(cleanTag, cleanU, ts);
    }
  }

  return listTrainingIntents().find((i) => i.tag === cleanTag)!;
}

export function deleteTrainingIntent(tag: string): boolean {
  db.prepare('DELETE FROM training_examples WHERE intent_tag = ?').run(tag);
  const res = db.prepare('DELETE FROM training_intents WHERE tag = ?').run(tag);
  return res.changes > 0;
}

// --- QA Knowledge Base ---

export function listQaKnowledge(): QaKnowledgeRecord[] {
  const rows = db.prepare('SELECT * FROM qa_knowledge ORDER BY id DESC LIMIT 200').all() as Array<{
    id: number;
    question: string;
    answer: string;
    topic: string;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    question: r.question,
    answer: r.answer,
    topic: r.topic,
    createdAt: r.created_at,
  }));
}

export function addQaKnowledge(question: string, answer: string, topic = 'general'): QaKnowledgeRecord {
  const cleanQ = question.trim().slice(0, 500);
  const cleanA = answer.trim().slice(0, 2000);
  const emb = computeLocalEmbedding(cleanQ);
  const ts = nowIso();

  const existing = db
    .prepare('SELECT id FROM qa_knowledge WHERE LOWER(question) = LOWER(?) LIMIT 1')
    .get(cleanQ) as { id: number } | undefined;

  if (existing) {
    db.prepare('UPDATE qa_knowledge SET answer = ?, topic = ?, embedding_json = ? WHERE id = ?').run(
      cleanA,
      topic,
      JSON.stringify(emb),
      existing.id
    );
    return listQaKnowledge().find((q) => q.id === existing.id)!;
  }

  const info = db
    .prepare('INSERT INTO qa_knowledge (question, answer, topic, embedding_json, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(cleanQ, cleanA, topic.trim() || 'general', JSON.stringify(emb), ts);

  return listQaKnowledge().find((q) => q.id === Number(info.lastInsertRowid))!;
}

export function deleteQaKnowledge(id: number): boolean {
  const res = db.prepare('DELETE FROM qa_knowledge WHERE id = ?').run(id);
  return res.changes > 0;
}

export function searchQaKnowledge(query: string, topK = 3): QaKnowledgeRecord[] {
  const rows = db.prepare('SELECT * FROM qa_knowledge ORDER BY id DESC LIMIT 300').all() as Array<{
    id: number;
    question: string;
    answer: string;
    topic: string;
    embedding_json: string | null;
    created_at: string;
  }>;
  if (rows.length === 0) return [];

  const qEmb = computeLocalEmbedding(query);
  const scored = rows.map((r) => {
    const emb = computeLocalEmbedding(r.question);
    const cos = cosineSimilarity(qEmb, emb);
    const overlap = contentWordOverlap(query, r.question);
    const sim = 0.55 * cos + 0.45 * overlap;
    return { r, sim };
  });

  scored.sort((a, b) => b.sim - a.sim);
  return scored
    .filter((s) => s.sim >= 0.48)
    .slice(0, topK)
    .map((s) => ({
      id: s.r.id,
      question: s.r.question,
      answer: s.r.answer,
      topic: s.r.topic,
      similarity: Number(s.sim.toFixed(3)),
      createdAt: s.r.created_at,
    }));
}

// --- Neural Network Weights Persistence ---

export function loadNeuralModel(): NeuralModelSnapshot | null {
  const row = db.prepare('SELECT * FROM neural_models WHERE id = 1').get() as
    | {
        vocab_json: string;
        tags_json: string;
        hidden_size: number;
        w1_json: string;
        b1_json: string;
        w2_json: string;
        b2_json: string;
        epochs: number;
        accuracy: number;
        loss: number;
        example_count: number;
        trained_at: string;
      }
    | undefined;
  if (!row) return null;

  return {
    vocab: safeJson<string[]>(row.vocab_json, []),
    tags: safeJson<string[]>(row.tags_json, []),
    hiddenSize: row.hidden_size,
    w1: safeJson<number[][]>(row.w1_json, []),
    b1: safeJson<number[]>(row.b1_json, []),
    w2: safeJson<number[][]>(row.w2_json, []),
    b2: safeJson<number[]>(row.b2_json, []),
    epochs: row.epochs,
    accuracy: row.accuracy,
    loss: row.loss,
    exampleCount: row.example_count,
    trainedAt: row.trained_at,
  };
}

export function saveNeuralModel(model: NeuralModelSnapshot): void {
  db.prepare(
    `INSERT OR REPLACE INTO neural_models (
      id, vocab_json, tags_json, hidden_size, w1_json, b1_json, w2_json, b2_json,
      epochs, accuracy, loss, example_count, trained_at
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    JSON.stringify(model.vocab),
    JSON.stringify(model.tags),
    model.hiddenSize,
    JSON.stringify(model.w1),
    JSON.stringify(model.b1),
    JSON.stringify(model.w2),
    JSON.stringify(model.b2),
    model.epochs,
    model.accuracy,
    model.loss,
    model.exampleCount,
    model.trainedAt
  );
}
