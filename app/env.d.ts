/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/vue" />

interface ImportMetaEnv {
  /** From the flavour file (vite.config.ts). */
  readonly VITE_APP_NAME: string
  readonly VITE_APP_DESCRIPTION: string
}
