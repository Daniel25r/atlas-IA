const STOP_WORDS = new Set([
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'de',
  'del',
  'al',
  'a',
  'en',
  'y',
  'o',
  'que',
  'cual',
  'cuales',
  'quien',
  'como',
  'es',
  'son',
  'esta',
  'estan',
  'se',
  'por',
  'para',
  'con',
  'sin',
  'sobre',
  'entre',
  'me',
  'te',
  'tu',
  'mi',
  'su',
  'hay',
]);

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s+\-*/^%().,?!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeWords(text: string): string[] {
  const clean = normalizeText(text).replace(/[?!.,]/g, ' ');
  return clean.split(/\s+/).filter((w) => w.length > 0);
}

export function extractContentWords(text: string): string[] {
  return tokenizeWords(text).filter((w) => !STOP_WORDS.has(w) && w.length > 1);
}

export function extractFeatures(text: string): string[] {
  const words = tokenizeWords(text);
  const features: string[] = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!STOP_WORDS.has(w)) {
      features.push(`w:${w}`);
    } else {
      features.push(`sw:${w}`);
    }
    if (i + 1 < words.length) {
      features.push(`b:${w}_${words[i + 1]}`);
    }
    if (w.length >= 3 && !STOP_WORDS.has(w)) {
      const padded = `_${w}_`;
      for (let j = 0; j <= padded.length - 3; j++) {
        features.push(`c:${padded.slice(j, j + 3)}`);
      }
    }
  }

  return features;
}

function fnv1aHash(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function computeLocalEmbedding(text: string, dims = 256): number[] {
  const vec = new Array<number>(dims).fill(0);
  const features = extractFeatures(text);
  if (features.length === 0) return vec;

  for (const feat of features) {
    const h = fnv1aHash(feat);
    const idx = h % dims;
    const sign = (h & 1) === 0 ? 1 : -1;
    const weight = feat.startsWith('w:')
      ? 2.8
      : feat.startsWith('b:')
      ? 1.4
      : feat.startsWith('sw:')
      ? 0.2
      : 0.7;
    vec[idx] += sign * weight;
  }

  let norm = 0;
  for (let i = 0; i < dims; i++) {
    norm += vec[i] * vec[i];
  }
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < dims; i++) {
      vec[i] = Number((vec[i] / norm).toFixed(6));
    }
  }
  return vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function contentWordOverlap(a: string, b: string): number {
  const wordsA = new Set(extractContentWords(a));
  const wordsB = new Set(extractContentWords(b));
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  let shared = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) shared++;
  }
  return shared / Math.min(wordsA.size, wordsB.size);
}
