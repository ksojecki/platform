import { z } from 'zod';

// The production CSP forbids 'unsafe-eval'; Zod's JIT probe (`new Function`) would only log a violation.
// Exported from the package index first, so it runs before any schema is created.
export const zodConfig = z.config({ jitless: true });
