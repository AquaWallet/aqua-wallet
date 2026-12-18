// Minimal ambient declaration for process.env, used by babel-plugin-inline-dotenv
// (see babel.config.js). We don't add "node" to tsconfig's `types` — @types/node's
// `dom` lib reference collides with React Native's own global redeclarations.
declare namespace NodeJS {
  interface ProcessEnv {
    /** Local Ankara / ngrok tunnel URL (Experimental Features → Local). */
    AQUA_ANKARA_LOCAL_API_URL?: string;
  }
}

declare const process: { env: NodeJS.ProcessEnv };
