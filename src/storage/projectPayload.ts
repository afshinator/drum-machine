import { type DocumentParseResult, type MusicalDocument, parseDocument } from '../music/document';

export function serializeDocument(document: MusicalDocument): string {
  return JSON.stringify({
    version: document.version,
    revision: document.revision,
    tempo: document.tempo,
    meter: document.meter,
    lengthBeats: document.lengthBeats,
    hits: document.hits,
  });
}

export function parseSerializedDocument(raw: string): DocumentParseResult {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    return {
      ok: false,
      errors: [
        {
          path: 'document',
          message: `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  }
  return parseDocument(value);
}
