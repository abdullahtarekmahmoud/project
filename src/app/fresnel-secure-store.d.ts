export {};

declare global {
  interface Window {
    fresnelSecureStore?: {
      getGeminiKey(): Promise<string>;
      setGeminiKey(key: string): Promise<{ ok: boolean }>;
      deleteGeminiKey(): Promise<{ ok: boolean }>;
      getProviderKey(provider: string): Promise<string>;
      setProviderKey(provider: string, key: string): Promise<{ ok: boolean }>;
      deleteProviderKey(provider: string): Promise<{ ok: boolean }>;
    };
  }
}
