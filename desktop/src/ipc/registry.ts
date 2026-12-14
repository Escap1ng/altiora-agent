import type { PayloadResult } from "../ipc-payloads.js";

export type IpcListener = (payload: unknown) => unknown | Promise<unknown>;
export type IpcRegistrar = (channel: string, listener: IpcListener) => void;

export interface IpcRegistry {
  register: IpcRegistrar;
  channels(): string[];
  invoke(channel: string, payload?: unknown): Promise<unknown>;
}

export function createIpcRegistry(registrar?: IpcRegistrar): IpcRegistry {
  const handlers = new Map<string, IpcListener>();
  const register: IpcRegistrar = (channel, listener) => {
    if (handlers.has(channel)) throw new Error(`duplicate ipc channel: ${channel}`);
    handlers.set(channel, listener);
    registrar?.(channel, listener);
  };
  return {
    register,
    channels: () => [...handlers.keys()],
    invoke: async (channel, payload) => {
      const listener = handlers.get(channel);
      if (listener === undefined) throw new Error(`unknown ipc channel: ${channel}`);
      return listener(payload);
    },
  };
}

export function handler<T>(
  parse: (value: unknown) => PayloadResult<T>,
  run: (value: T) => unknown | Promise<unknown>,
): IpcListener {
  return (payload) => {
    const parsed = parse(payload);
    if (!parsed.ok) return parsed;
    return run(parsed.value);
  };
}

export function validate<T>(
  parse: (value: unknown) => PayloadResult<T>,
  run: (value: T) => unknown | Promise<unknown>,
): IpcListener {
  return handler(parse, run);
}
