import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const MAX_TREE_DEPTH = 14;
const MAX_TREE_NODES = 100;
const CACHE_MAX_ENTRIES = 200;
const CACHE_TTL_MS = 1000 * 60 * 60; // 1 hour
const GEMINI_TIMEOUT_MS = 60000;

interface EtymologyNode {
  word: string;
  language: string;
  meaning?: string;
  era?: string;
  context?: string;
  children?: EtymologyNode[];
}

interface CacheEntry {
  data: EtymologyNode;
  expiresAt: number;
}

const etymologyCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<EtymologyNode | null>>();

const getCachedEtymology = (key: string): EtymologyNode | null => {
  const entry = etymologyCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    etymologyCache.delete(key);
    return null;
  }
  // Refresh insertion order for LRU behavior
  etymologyCache.delete(key);
  etymologyCache.set(key, entry);
  return entry.data;
};

const setCachedEtymology = (key: string, data: EtymologyNode): void => {
  if (etymologyCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = etymologyCache.keys().next().value;
    if (oldestKey) etymologyCache.delete(oldestKey);
  }
  etymologyCache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
};

const SYSTEM_INSTRUCTION = `You are a world-class historical linguist and etymologist.
Your task is to provide an EXHAUSTIVE, scholarly, multi-generational etymological lineage as JSON only.
1. Trace all the way back to the earliest attested or reconstructed ancestor (e.g., Proto-Indo-European, Proto-Semitic, Pre-Greek, Proto-Austronesian, Old Turkic, etc.).
2. Detail EVERY significant historical linguistic stage without skipping intermediate forms (e.g., Proto-Indo-European -> Proto-Germanic -> West Germanic -> Old English -> Middle English -> Early Modern English -> Modern English).
3. Whenever a word is a compound, blend, or has multiple contributing roots, borrowings, or notable parallel ancestral branches, represent them as sibling nodes in "children".
4. For every node include:
   - word: The authentic written or reconstructed form (using * for reconstructed proto-forms, proper diacritics, and transliteration when non-Latin).
   - language: The exact historical language, dialect, or proto-language stage.
   - meaning: The precise historical definition and semantic nuance during that era.
   - era: The approximate century, millennium, or date range.
   - context: A rich 1-2 sentence note explaining the phonetic shift (sound laws, vowel shifts, syncope, assimilation), morphological derivation, semantic evolution, or cultural borrowing route.
   - children: Array of ancestral or contributing stage nodes.
5. Structure: Root is the MODERN word; "children" are its ancestral stages.`;

const delay = (ms: number) => new Promise((res) => setTimeout(res, ms));

const cleanString = (value: unknown, maxLen: number): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
};

const extractJsonObject = (rawText: string): string => {
  const trimmed = rawText.trim().replace(/^```(?:json)?\s*\n?|\n?```$/g, '').trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) return trimmed;
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
};

/** Validates and normalizes the model JSON output into a safe, well-formed EtymologyTree. */
function normalizeEtymologyTree(raw: unknown): EtymologyNode | null {
  let nodeCount = 0;

  const visit = (node: unknown, depth: number): EtymologyNode | null => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return null;
    if (depth > MAX_TREE_DEPTH || nodeCount >= MAX_TREE_NODES) return null;

    const rec = node as Record<string, unknown>;
    const word = cleanString(rec.word, 140);
    const language = cleanString(rec.language, 140);
    if (!word || !language) return null;

    nodeCount++;

    const normalized: EtymologyNode = { word, language };
    const meaning = cleanString(rec.meaning, 400);
    const era = cleanString(rec.era, 100);
    const context = cleanString(rec.context, 650);
    if (meaning) normalized.meaning = meaning;
    if (era) normalized.era = era;
    if (context) normalized.context = context;

    if (Array.isArray(rec.children) && depth < MAX_TREE_DEPTH) {
      const children: EtymologyNode[] = [];
      for (const child of rec.children) {
        if (nodeCount >= MAX_TREE_NODES) break;
        const parsed = visit(child, depth + 1);
        if (parsed) children.push(parsed);
      }
      if (children.length > 0) {
        normalized.children = children;
      }
    }

    return normalized;
  };

  return visit(raw, 0);
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please check Settings > Secrets.');
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Etymology lookup timed out. Please try again.')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchEtymologyFromGemini(word: string, retries = 2): Promise<EtymologyNode | null> {
  const ai = getAiClient();
  const prompt = `Perform an exhaustive, comprehensive etymological analysis for the word: "${word}". Include every significant historical stage, parallel or compound roots if present, accurate eras, definitions, and rich linguistic context for every ancestor node. Return JSON only.`;

  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: GEMINI_MODEL,
        input: prompt,
        system_instruction: SYSTEM_INSTRUCTION,
        generation_config: {
          thinking_level: 'medium',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
        },
        store: false,
      }),
      GEMINI_TIMEOUT_MS
    );

    const text = interaction.output_text?.trim();
    if (!text) return null;

    const cleanJson = extractJsonObject(text);
    const parsed = JSON.parse(cleanJson) as unknown;
    return normalizeEtymologyTree(parsed);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    const isTransient = message.includes('429') || message.includes('503') || message.includes('UNAVAILABLE');
    if (isTransient && retries > 0) {
      console.warn(`Transient error hit. Retrying in ${3 - retries}s... (${retries} retries left)`);
      await delay(1000 * (3 - retries));
      return fetchEtymologyFromGemini(word, retries - 1);
    }
    throw error;
  }
}

async function getOrFetchEtymology(word: string): Promise<EtymologyNode | null> {
  const cacheKey = word.toLowerCase();
  const cached = getCachedEtymology(cacheKey);
  if (cached) return cached;

  const pending = inFlightRequests.get(cacheKey);
  if (pending) return pending;

  const promise = fetchEtymologyFromGemini(word)
    .then((result) => {
      if (result) setCachedEtymology(cacheKey, result);
      return result;
    })
    .finally(() => {
      inFlightRequests.delete(cacheKey);
    });

  inFlightRequests.set(cacheKey, promise);
  return promise;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Gracefully reject malformed JSON bodies with 400
  app.use((err: Error, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    next(err);
  });

  app.post('/api/etymology', async (req: Request, res: Response) => {
    const rawWord =
      typeof req.body?.word === 'string'
        ? req.body.word.replace(/[\u0000-\u001F\u007F]/g, '').trim()
        : '';
    if (!rawWord) {
      res.status(400).json({ error: 'Please provide a valid word.' });
      return;
    }
    if (rawWord.length > 100) {
      res.status(400).json({ error: 'Word is too long (maximum 100 characters).' });
      return;
    }

    try {
      const data = await getOrFetchEtymology(rawWord);
      if (!data) {
        res.status(404).json({ error: 'Could not find a valid etymological lineage for that word.' });
        return;
      }
      res.json(data);
    } catch (error: unknown) {
      console.error('Etymology Service Error:', error);
      const message = error instanceof Error ? error.message : 'Failed to fetch etymology.';
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath, { maxAge: '1d' }));
    app.use((req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
