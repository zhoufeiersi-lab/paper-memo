import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'paper-memo-sync',
    entrypoint,
    compatibilityDate: '2026-12-30',
    compatibilityFlags: ['nodejs_compat'],
    domains: ['memo-api.zhoufeiersi.uk'],
    observability: {
      enabled: true,
      logs: { enabled: true },
      traces: { enabled: true, headSamplingRate: 0.05 },
      issues: { enabled: true },
    },
    env: {
      DB: bindings.d1({
        id: '2c1fcb31-06ae-42bb-99cf-de0837f7943d',
        name: 'paper-memo-sync-db',
      }),
    },
  },
});
