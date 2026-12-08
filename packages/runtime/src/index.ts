/**
 * @lambforge/runtime - what a lambda running on Lambforge can tell the
 * platform. Works in any JavaScript lambda (plain function, Express,
 * @gapi/core...). The platform asks three addresses on the runtime port
 * (8888): /__lambforge/ready, /__lambforge/live and /__drain - the
 * Lambforge runtime images answer them from what is registered here.
 */
export {
  failAfterMs,
  HEALTH_REGISTRY,
  healthAnswer,
  HealthRegistry,
  healthRegistry,
  probe$,
  registerHealthCheck,
  unregisterHealthCheck,
} from './health';
export type {
  CheckResult,
  HealthAnswer,
  HealthCheck,
  HealthRegistryLike,
} from './health';
export { trackWork, WORK_COUNTER, WorkCounter, workCounter } from './work';
export type { WorkCounterLike } from './work';
export { drainOptionsFromEnv, waitForIdle$ } from './drain';
export type { DrainOptions } from './drain';
export {
  consoleLevel,
  currentRequestId,
  log,
  logLine,
  operationNameOf,
  QUIET_OPERATIONS,
  QUIET_PATHS,
  requestLine,
  requestLinesOn,
  writeRequestLine,
  patchConsole,
  REQUEST_CONTEXT,
  requestIdFrom,
  requestStorage,
  runWithRequestId,
} from './log';
export type { Logger, LogLevel, RequestContext, RequestSummary } from './log';
