import type { Task, TaskResult } from '../../shared/results-schema.js';

export interface Harness {
  name: string;
  envKeys: string[];
  // pricing.json provider key; explicit since it doesn't match `name` (e.g. 'browser-use-cloud' bills as 'browserusecloud').
  pricingProvider: string;
  // 'mcp-external-reasoner' is retired; kept only so already-published rows using it still read correctly.
  category: 'mcp-external-reasoner' | 'autonomous-hosted';
  // Whether aborting runTask stops provider-side work. Only abortable adapters may continue after a timeout;
  // provider-stop cannot prove a stop completed if the runner's synthetic fallback wins, and uncancellable
  // adapters have no stop hook, so either case ends the shard before another paid run can start.
  timeoutSafety: 'abortable' | 'provider-stop' | 'uncancellable';
  runTask: (task: Task, signal?: AbortSignal) => Promise<TaskResult>;
}
