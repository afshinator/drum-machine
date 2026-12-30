import type { MusicalDocument } from '../music/document';
import { parseSerializedDocument, serializeDocument } from './projectPayload';
import type { ProjectStoragePort } from './projectStoragePort';

export type SaveResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export type LoadResult =
  | { readonly ok: true; readonly document: MusicalDocument | null }
  | { readonly ok: false; readonly error: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function saveProject(
  storage: ProjectStoragePort,
  document: MusicalDocument,
): Promise<SaveResult> {
  try {
    await storage.saveProject(serializeDocument(document));
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

export async function loadProject(storage: ProjectStoragePort): Promise<LoadResult> {
  try {
    const raw = await storage.loadProject();
    if (raw === null) return { ok: true, document: null };
    const parsed = parseSerializedDocument(raw);
    if (!parsed.ok) {
      return {
        ok: false,
        error: parsed.errors.map((error) => `${error.path}: ${error.message}`).join('; '),
      };
    }
    return { ok: true, document: parsed.document };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}
