// Experimental control plugin row (default off).
// This is a process-level control surface, not a new model-facing utility: when
// enabled it mounts the hardened C04b tree-budget monitor inside the Host.
import { join } from 'node:path';
import * as c04b from './c04b-alarm.js';

export const name = 'tool-control';
export const inject = ['tools', 'subagents', 'agents'];

const ENV_KEYS = [
  'ALARM_EMIT_LOG', 'C04B_BUDGET_CAP', 'C04B_TASK_ID', 'C04B_TREE_MONITOR',
  'C04B_MONITOR', 'C04B_TREE_LOG', 'C04B_INJECT_LOG', 'C04B_TREE_STATE_FILE',
  'C04B_TREE_SETTLED_ONLY',
];

export async function apply(ctx, config = {}) {
  if (config.enabled !== true) return; // keep ordinary sessions inert
  const cap = Number(config.cap);
  if (!(cap > 0)) throw new Error('tool-control: config.cap must be a positive number when enabled');
  if (config.settledOnly !== undefined && typeof config.settledOnly !== 'boolean') {
    throw new Error('tool-control: config.settledOnly must be boolean when provided');
  }
  const settledOnly = config.settledOnly === true;
  const alarmLog = config.alarmLog || join(process.cwd(), 'control-alarm.jsonl');
  const treeLog = config.treeLog || (alarmLog + '.tree.jsonl');
  const injectLog = config.injectLog || (alarmLog + '.inject.jsonl');
  const stateFile = config.stateFile || (treeLog + '.state.json');
  const taskId = config.taskId || 'control-tree-task';
  const overrides = {
    ALARM_EMIT_LOG: alarmLog,
    C04B_BUDGET_CAP: String(cap),
    C04B_TASK_ID: taskId,
    C04B_TREE_MONITOR: '1',
    C04B_MONITOR: '',
    C04B_TREE_LOG: treeLog,
    C04B_INJECT_LOG: injectLog,
    C04B_TREE_STATE_FILE: stateFile,
    C04B_TREE_SETTLED_ONLY: settledOnly ? '1' : '',
  };
  const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  try {
    for (const key of ENV_KEYS) {
      if (overrides[key] === undefined) continue;
      if (overrides[key] === '') delete process.env[key];
      else process.env[key] = overrides[key];
    }
    return await c04b.apply(ctx);
  } finally {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}
