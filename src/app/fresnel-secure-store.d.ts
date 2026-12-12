export {};

declare global {
  interface Window {
    fresnelSecureStore?: {
      getGeminiKey(): Promise<string>;
      setGeminiKey(key: string): Promise<{ ok: boolean }>;
      deleteGeminiKey(): Promise<{ ok: boolean }>;
    };
  }
}
