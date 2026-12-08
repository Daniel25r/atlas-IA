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
  toolsUsed?: string[];
  createdAt: string;
}

export interface MemoryItem {
  id: number;
  content: string;
  category: MemoryCategory;
  similarity?: number;
  createdAt: string;
}

export interface NeuralModelStats {
  vocabSize: number;
  hiddenSize: number;
  tagCount: number;
  epochs: number;
  accuracy: number;
  loss: number;
  exampleCount: number;
  trainedAt: string | null;
  tags: string[];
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
  createdAt: string;
}
