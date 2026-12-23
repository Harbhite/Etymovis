import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GEMINI_MODEL = 'gemini-helium';
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const MAX_TREE_DEPTH = 12;
const MAX_TREE_NODES = 80;

interface EtymologyNode {
  word: string;
  language: string;
  meaning?: string;
  era?: string;
  context?: string;
  children?: EtymologyNode[];
}

const SYSTEM_INSTRUCTION = `You are a world-class historical linguist and etymologist.
Your task is to provide an EXHAUSTIVE, multi-generational lineage for a given word.
1. Trace back to the earliest known ancestor (e.g., Proto-Indo-European, Proto-Semitic).
2. Detail EVERY significant linguistic stage (e.g., Proto-Germanic -> Old English -> Middle English).
3. For each stage, include:
   - word: The phonetic/written form.
   - language: The specific historical dialect or language name.
   - meaning: The definition or nuance during that era.
   - era: The approximate century or period.
   - context: A 1-2 sentence note on the phonetic or semantic shift that occurred.
4. Data Structure: Return a hierarchical JSON object where the root is the MODERN word, and 'children' are the ancestral stages.
Example: { "word": "...", "language": "...", "meaning": "...", "era": "...", "context": "...", "children": [ { "word": "ancestor", "language": "...", "meaning": "...", "era": "...", "context": "...", "children": [] } ] }`;

const delay = (ms: number) => new Promise((res) => setTimeout(res, ms));

const cleanString = (value: unknown, maxLen: number): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
};

/** Validates and normalizes the model JSON output into a safe, well-formed EtymologyTree. */
function normalizeEtymologyTree(raw: unknown): EtymologyNode | null {
  let nodeCount = 0;

  const visit = (node: unknown, depth: number): EtymologyNode | null => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return null;
    if (depth > MAX_TREE_DEPTH || nodeCount >= MAX_TREE_NODES) return null;

    const rec = node as Record<string, unknown>;
    const word = cleanString(rec.word, 120);
    const language = cleanString(rec.language, 120);
    if (!word || !language) return null;

    nodeCount++;

    const normalized: EtymologyNode = { word, language };
    const meaning = cleanString(rec.meaning, 280);
    const era = cleanString(rec.era, 80);
    const context = cleanString(rec.context, 420);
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

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please check Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function fetchEtymologyFromGemini(word: string, retries = 3): Promise<EtymologyNode | null> {
  const ai = getAiClient();
  const prompt = `Perform a deep etymological analysis for the word: "${word}". Ensure you include era and historical context for every ancestor node.`;

  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: prompt,
      system_instruction: SYSTEM_INSTRUCTION,
      generation_config: {
        thinking_level: 'minimal',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
      },
      store: false,
    });

    const text = interaction.output_text?.trim();
    if (!text) return null;

    const cleanJson = text.replace(/^```(?:json)?\s*\n?|\n?```$/g, '');
    const parsed = JSON.parse(cleanJson) as unknown;
    return normalizeEtymologyTree(parsed);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('429') && retries > 0) {
      console.warn(`Rate limit hit. Retrying in ${4 - retries}s... (${retries} retries left)`);
      await delay(1000 * (4 - retries));
      return fetchEtymologyFromGemini(word, retries - 1);
    }
    throw error;
  }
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
      const data = await fetchEtymologyFromGemini(rawWord);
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
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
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
