import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Keycloak (grants directs) accepte mal plusieurs demandes de jeton simultanées.
    fileParallelism: false,
  },
});
