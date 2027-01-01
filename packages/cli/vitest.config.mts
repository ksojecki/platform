import { defineConfig } from 'vitest/config';
import { vitestNodeConfig } from './src/vite.ts';

export default defineConfig(vitestNodeConfig(import.meta.url));
