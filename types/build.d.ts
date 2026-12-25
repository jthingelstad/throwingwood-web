// What the build gives the code and TypeScript cannot see for itself.

// esbuild's `define` (tools/build.mjs, tools/api-bundle.mjs)
declare const KUBB_DRAFTS: boolean;
declare const __API_COMMIT__: string;

// a game mode's stylesheet (its text) and pictures (their addresses): ASSET_LOADERS in
// tools/jsx.mjs
declare module "*.css" {
  const text: string;
  export default text;
}
declare module "*.svg" {
  const address: string;
  export default address;
}
declare module "*.png" {
  const address: string;
  export default address;
}
declare module "*.webp" {
  const address: string;
  export default address;
}

// each language's words, one file a language (tools/words.mjs)
declare module "words:loaders" {
  export const loaders: Record<string, () => Promise<{ default: any }>>;
}
