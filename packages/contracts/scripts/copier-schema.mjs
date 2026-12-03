import { copyFileSync } from 'node:fs';

// tsc ne copie pas les .d.ts écrits à la main ou générés : dist/index.d.ts les référence.
copyFileSync(new URL('../src/schema.d.ts', import.meta.url), new URL('../dist/schema.d.ts', import.meta.url));
