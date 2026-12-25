// Experimental default-off blackboard row. It is a local file coordination
// prototype, not an OS/security boundary; tasks are owned by claims and only
// the claimant can complete. Notes use compare-and-swap revisions.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  claimTask, compareAndSwapNote, completeTask, initBoard, readMeta, readNote, taskStates,
} from './blackboard.mjs';

export const name = 'tool-blackboard';
export const inject = ['tools'];
const OUTPUT = { type: 'object' };
const render = (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }];
const agentId = (exec) => String(exec?.agent?.session?.id ?? exec?.agent?.id ?? 'unknown');

export async function apply(ctx, config = {}) {
  if (config.enabled !== true) return; // ordinary sessions stay inert
  const dir = config.dir || process.env.C06B_BOARD_DIR;
  if (!dir) throw new Error('tool-blackboard: config.dir is required when enabled');
  if (Array.isArray(config.tasks) && config.tasks.length && !existsSync(join(dir, 'meta.json'))) {
    initBoard(dir, config.tasks);
  }
  if (!existsSync(join(dir, 'meta.json'))) throw new Error('tool-blackboard: board meta.json missing; provide config.tasks or initialize the board first');

  ctx.tools.register({
    name: 'claim_task',
    description: 'Atomically claim one task id on the shared blackboard. Returns ok:true only for the unique winner.',
    parameters: { type: 'object', properties: { taskId: { type: 'string' } }, required: ['taskId'], additionalProperties: false },
    output: { schema: OUTPUT, render },
    host: 'bound',
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      return JSON.parse(JSON.stringify(await claimTask(dir, String(args.taskId), agentId(exec))));
    },
  });
  ctx.tools.register({
    name: 'board_list',
    description: 'List shared tasks with open/claimed/completed status and owner.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: OUTPUT, render },
    host: 'bound',
    isConcurrencySafe: () => true,
    async execute() { return JSON.parse(JSON.stringify({ tasks: taskStates(dir) })); },
  });
  ctx.tools.register({
    name: 'board_note_read',
    description: 'Read a versioned shared note from the blackboard.',
    parameters: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'], additionalProperties: false },
    output: { schema: OUTPUT, render },
    host: 'bound',
    isConcurrencySafe: () => true,
    async execute(args) { return JSON.parse(JSON.stringify(readNote(dir, String(args.key)))); },
  });
  ctx.tools.register({
    name: 'board_note_write',
    description: 'Compare-and-swap write a shared note; expectedRevision must equal the current revision (0 for new).',
    parameters: {
      type: 'object',
      properties: {
        key: { type: 'string' }, expectedRevision: { type: 'integer', minimum: 0 }, value: { type: 'string' },
      },
      required: ['key', 'expectedRevision', 'value'], additionalProperties: false,
    },
    output: { schema: OUTPUT, render },
    host: 'bound',
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const result = await compareAndSwapNote(dir, String(args.key), Number(args.expectedRevision), String(args.value), agentId(exec));
      return JSON.parse(JSON.stringify(result));
    },
  });
  ctx.tools.register({
    name: 'complete_task',
    description: 'Mark a claimed task completed. Only the current claimant can complete it; completion is recorded once.',
    parameters: { type: 'object', properties: { taskId: { type: 'string' } }, required: ['taskId'], additionalProperties: false },
    output: { schema: OUTPUT, render },
    host: 'bound',
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      return JSON.parse(JSON.stringify(await completeTask(dir, String(args.taskId), agentId(exec))));
    },
  });
}
