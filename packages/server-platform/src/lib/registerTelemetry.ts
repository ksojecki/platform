import { isMainThread } from 'node:worker_threads';
import { initializeServerTelemetry } from './telemetry';

// Loaded with `node --import` so OpenTelemetry starts before the app imports `http`; the HTTP
// instrumentation only patches modules that load after it. Workers (pino transport) inherit
// execArgv and must not start a second SDK.
const projectId = process.env.APP_PROJECT;
if (isMainThread && projectId) {
  initializeServerTelemetry(projectId);
}
