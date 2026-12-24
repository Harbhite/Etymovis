import { EtymologyTree } from '../types';

const clientCache = new Map<string, EtymologyTree>();
const inFlight = new Map<string, Promise<EtymologyTree | null>>();

export const fetchEtymology = async (word: string, signal?: AbortSignal): Promise<EtymologyTree | null> => {
  const key = word.trim().toLowerCase();
  if (!key) return null;

  const cached = clientCache.get(key);
  if (cached) return cached;

  const existing = inFlight.get(key);
  if (existing && !signal) return existing;

  const request = (async () => {
    const response = await fetch('/api/etymology', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ word: word.trim() }),
      signal,
    });

    if (!response.ok) {
      let errorMessage = `Request failed with status ${response.status}`;
      try {
        const errorData = await response.json();
        if (errorData?.error) {
          errorMessage = errorData.error;
        }
      } catch {
        // Ignore JSON parse error and use default message
      }
      throw new Error(errorMessage);
    }

    const data = (await response.json()) as EtymologyTree;
    if (data && typeof data.word === 'string' && typeof data.language === 'string') {
      clientCache.set(key, data);
    }
    return data;
  })();

  if (!signal) {
    inFlight.set(key, request);
    request.finally(() => inFlight.delete(key));
  }

  return request;
};
