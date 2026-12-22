import type { AISettings } from './types';

export interface AITriageRequest {
  raw_id: string;
  text: string;
  modality: string;
  attachments?: Array<{
    blob_id: string;
    mime_type: string;
    filename?: string;
    data_url?: string;
  }>;
  settings: AISettings;
}

export interface AITriageItem {
  spec_urn: string;
  tags: string[];
  payload: Record<string, unknown>;
  confidence_note?: string;
}

export interface AITriageResponse {
  provider: string;
  model_name: string;
  prompt_version: string;
  items: AITriageItem[];
}

export function buildIdempotencyKey(
  rawId: string,
  promptVersion: string,
  targetSpec: string,
  modelTag: string
): string {
  return `${rawId}::${promptVersion}::${targetSpec}::${modelTag}`;
}
