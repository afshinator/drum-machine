export type ProjectStoragePort = {
  saveProject(serialized: string): Promise<void>;
  loadProject(): Promise<string | null>;
};
