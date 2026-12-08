import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { streamThreadReply } from './server/chatService.ts';
import {
  addMemory,
  addQaKnowledge,
  clearMemories,
  createThread,
  deleteMemory,
  deleteQaKnowledge,
  deleteThread,
  deleteTrainingIntent,
  getThread,
  listMemories,
  listMessages,
  listQaKnowledge,
  listThreads,
  listTrainingIntents,
  loadNeuralModel,
  type MemoryCategory,
  searchMemories,
  updateThread,
  upsertTrainingIntent,
} from './server/database.ts';
import { ensureSeededAndTrained, trainAtlasNetwork } from './server/neuralBrain.ts';

const PORT = Number(process.env.PORT || 3000);

function getModelStats() {
  const model = loadNeuralModel();
  if (!model) {
    return {
      vocabSize: 0,
      hiddenSize: 36,
      tagCount: 0,
      epochs: 0,
      accuracy: 0,
      loss: 0,
      exampleCount: 0,
      trainedAt: null,
      tags: [] as string[],
    };
  }
  return {
    vocabSize: model.vocab.length,
    hiddenSize: model.hiddenSize,
    tagCount: model.tags.length,
    epochs: model.epochs,
    accuracy: model.accuracy,
    loss: model.loss,
    exampleCount: model.exampleCount,
    trainedAt: model.trainedAt,
    tags: model.tags,
  };
}

async function startServer() {
  // Seed base knowledge & train Atlas MLP neural network on startup (zero external APIs)
  ensureSeededAndTrained();

  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: 'local-neural-zero-api',
      threadCount: listThreads().length,
      memoryCount: listMemories(200).length,
      neuralModel: getModelStats(),
    });
  });

  // Threads
  app.get('/api/threads', (_req, res) => {
    let threads = listThreads();
    if (threads.length === 0) {
      threads = [createThread()];
    }
    res.json({ threads });
  });

  app.post('/api/threads', (req, res) => {
    const { title, systemPrompt } = req.body ?? {};
    const thread = createThread({ title, systemPrompt });
    res.status(201).json({ thread });
  });

  app.patch('/api/threads/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const updated = updateThread(id, req.body ?? {});
    if (!updated) {
      res.status(404).json({ error: 'Conversación no encontrada.' });
      return;
    }
    res.json({ thread: updated });
  });

  app.delete('/api/threads/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const ok = deleteThread(id);
    if (!ok) {
      res.status(404).json({ error: 'Conversación no encontrada.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/threads/:id/messages', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const thread = getThread(id);
    if (!thread) {
      res.status(404).json({ error: 'Conversación no encontrada.' });
      return;
    }
    res.json({ thread, messages: listMessages(id) });
  });

  // SSE Streaming Chat Endpoint (100% Local Atlas Brain)
  app.post('/api/chat/stream', async (req, res) => {
    const { threadId, message, imageDataUrl, clientTimezone } = req.body ?? {};
    const id = Number(threadId);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'threadId inválido.' });
      return;
    }
    if (typeof message !== 'string' || !message.trim()) {
      res.status(400).json({ error: 'El mensaje no puede estar vacío.' });
      return;
    }

    const thread = getThread(id);
    if (!thread) {
      res.status(404).json({ error: 'Conversación no encontrada.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await streamThreadReply(
        thread,
        message,
        typeof imageDataUrl === 'string' && imageDataUrl.startsWith('data:image/') ? imageDataUrl : null,
        typeof clientTimezone === 'string' ? clientTimezone : undefined,
        {
          onMeta: (meta) => sendEvent('meta', meta),
          onTool: (tool) => sendEvent('tool', tool),
          onChunk: (text) => sendEvent('chunk', { text }),
          onDone: (payload) => {
            sendEvent('done', payload);
            res.end();
          },
          onError: (err) => {
            sendEvent('error', { error: err instanceof Error ? err.message : 'Error interno de Atlas.' });
            res.end();
          },
        }
      );
    } catch (err) {
      sendEvent('error', { error: err instanceof Error ? err.message : 'Error interno de Atlas.' });
      res.end();
    }
  });

  // Persistent Long-Term Memory
  app.get('/api/memories', (_req, res) => {
    res.json({ memories: listMemories(150) });
  });

  app.post('/api/memories', (req, res) => {
    try {
      const { content, category } = req.body ?? {};
      if (typeof content !== 'string' || !content.trim()) {
        res.status(400).json({ error: 'El contenido del recuerdo es obligatorio.' });
        return;
      }
      const validCats: MemoryCategory[] = ['preferencia', 'hecho', 'instruccion', 'contexto'];
      const cat = validCats.includes(category) ? category : 'hecho';
      const memory = addMemory(content.trim(), cat);
      res.status(201).json({ memory });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error guardando recuerdo.' });
    }
  });

  app.post('/api/memories/search', (req, res) => {
    try {
      const { query } = req.body ?? {};
      if (typeof query !== 'string' || !query.trim()) {
        res.json({ memories: listMemories(100) });
        return;
      }
      const memories = searchMemories(query.trim(), 12);
      res.json({ memories });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error buscando recuerdos.' });
    }
  });

  app.delete('/api/memories/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const ok = deleteMemory(id);
    if (!ok) {
      res.status(404).json({ error: 'Recuerdo no encontrado.' });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/memories', (_req, res) => {
    clearMemories();
    res.json({ ok: true });
  });

  // Neural Training & Knowledge Base Endpoints
  app.get('/api/training', (_req, res) => {
    ensureSeededAndTrained();
    res.json({
      intents: listTrainingIntents(),
      qaKnowledge: listQaKnowledge(),
      modelStats: getModelStats(),
    });
  });

  app.post('/api/training/intent', (req, res) => {
    try {
      const { tag, description, utterances, responses } = req.body ?? {};
      if (typeof tag !== 'string' || !tag.trim()) {
        res.status(400).json({ error: 'La etiqueta (tag) es obligatoria.' });
        return;
      }
      const uttList = Array.isArray(utterances)
        ? utterances.map((u) => String(u).trim()).filter(Boolean)
        : typeof utterances === 'string'
        ? utterances
            .split('\n')
            .map((u) => u.trim())
            .filter(Boolean)
        : [];
      const respList = Array.isArray(responses)
        ? responses.map((r) => String(r).trim()).filter(Boolean)
        : typeof responses === 'string'
        ? [responses.trim()].filter(Boolean)
        : [];

      if (uttList.length === 0 || respList.length === 0) {
        res.status(400).json({ error: 'Debes indicar al menos una frase de ejemplo y una respuesta.' });
        return;
      }

      const intent = upsertTrainingIntent({
        tag: tag.trim(),
        description: typeof description === 'string' ? description.trim() : undefined,
        utterances: uttList,
        responses: respList,
        source: 'user',
      });
      trainAtlasNetwork(140, 0.14);

      res.status(201).json({ intent, modelStats: getModelStats() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error entrenando intención.' });
    }
  });

  app.delete('/api/training/intent/:tag', (req, res) => {
    const tag = String(req.params.tag || '').trim();
    if (!tag) {
      res.status(400).json({ error: 'Tag inválido.' });
      return;
    }
    const ok = deleteTrainingIntent(tag);
    if (!ok) {
      res.status(404).json({ error: 'Intención no encontrada.' });
      return;
    }
    if (listTrainingIntents().length > 0) {
      trainAtlasNetwork(140, 0.14);
    }
    res.json({ ok: true, modelStats: getModelStats() });
  });

  app.post('/api/training/qa', (req, res) => {
    try {
      const { question, answer, topic } = req.body ?? {};
      if (typeof question !== 'string' || !question.trim() || typeof answer !== 'string' || !answer.trim()) {
        res.status(400).json({ error: 'La pregunta y la respuesta son obligatorias.' });
        return;
      }

      const cleanTopic = typeof topic === 'string' && topic.trim() ? topic.trim() : 'entrenado';
      const qa = addQaKnowledge(question.trim(), answer.trim(), cleanTopic);

      // Also reinforce the MLP neural network with this new utterance
      const slug = question
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32);
      upsertTrainingIntent({
        tag: `qa_${slug || Date.now()}`,
        description: `Conocimiento: ${question.trim().slice(0, 48)}`,
        utterances: [question.trim()],
        responses: [answer.trim()],
        source: 'user',
      });
      trainAtlasNetwork(140, 0.14);

      res.status(201).json({ qa, modelStats: getModelStats() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error guardando conocimiento.' });
    }
  });

  app.delete('/api/training/qa/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const ok = deleteQaKnowledge(id);
    if (!ok) {
      res.status(404).json({ error: 'Conocimiento no encontrado.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/training/retrain', (req, res) => {
    try {
      const epochsRaw = Number(req.body?.epochs);
      const lrRaw = Number(req.body?.learningRate);
      const epochs = Number.isFinite(epochsRaw) ? Math.min(Math.max(Math.round(epochsRaw), 20), 600) : 160;
      const lr = Number.isFinite(lrRaw) ? Math.min(Math.max(lrRaw, 0.01), 0.5) : 0.14;
      trainAtlasNetwork(epochs, lr);
      res.json({ ok: true, modelStats: getModelStats() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error reentrenando la red.' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist'));
  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Atlas] Cerebro local y red neuronal listos en http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Atlas] Error fatal al iniciar:', err);
  process.exit(1);
});
