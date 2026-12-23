import { EtymologyTree } from "../types";

export const fetchEtymology = async (word: string): Promise<EtymologyTree | null> => {
  const response = await fetch('/api/etymology', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ word }),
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

  if (!data.children || data.children.length === 0) {
    console.warn("Etymology result depth check failed for:", word);
  }

  return data;
};
