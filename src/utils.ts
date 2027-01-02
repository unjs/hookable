import type { NestedHooks, HookCallback } from "./types.ts";

export function flatHooks<T>(
  configHooks: NestedHooks<T>,
  hooks: T = {} as T,
  parentName?: string,
): T {
  for (const key in configHooks) {
    const subHook = (configHooks as Record<string, any>)[key] as unknown;
    const name = parentName ? `${parentName}:${key}` : key;
    if (Array.isArray(subHook) || typeof subHook === "function") {
      for (const function_ of ([] as unknown[]).concat(subHook)) {
        if (typeof function_ === "function") {
          addFlatHook(hooks as FlatHooks, name, function_ as HookCallback);
        }
      }
    } else if (typeof subHook === "object" && subHook !== null) {
      flatHooks(subHook, hooks, name);
    }
  }
  return hooks;
}

export function mergeHooks<T>(...hooks: NestedHooks<T>[]): T {
  const finalHooks = {} as any;

  for (const hook of hooks) {
    const flatenHook = flatHooks(hook);
    for (const key in flatenHook) {
      const value = (flatenHook as FlatHooks)[key];
      const functions = ([] as HookCallback[]).concat(value);
      if (finalHooks[key]) {
        finalHooks[key].push(...functions);
      } else {
        finalHooks[key] = functions;
      }
    }
  }

  for (const key in finalHooks) {
    if (finalHooks[key].length > 1) {
      const array = finalHooks[key];
      finalHooks[key] = (...arguments_: any[]) =>
        serial(array, (function_: any) => function_(...arguments_));
    } else {
      finalHooks[key] = finalHooks[key][0];
    }
  }

  return finalHooks as any;
}

export function serial<T>(tasks: T[], function_: (task: T) => Promise<any> | any): Promise<any> {
  // eslint-disable-next-line unicorn/no-array-reduce
  return tasks.reduce((promise, task) => promise.then(() => function_(task)), Promise.resolve());
}

// https://developer.chrome.com/blog/devtools-modern-web-debugging/#linked-stack-traces

type CreateTask = (name?: string) => {
  run: (function_: () => Promise<any> | any) => Promise<any> | any;
};

declare global {
  interface Console {
    createTask?: CreateTask;
  }
}

const createTask = /* @__PURE__ */ (() => {
  if (console.createTask) {
    return console.createTask;
  }
  const defaultTask: ReturnType<CreateTask> = { run: (fn) => fn() };
  return () => defaultTask;
})();

export function callHooks(
  hooks: HookCallback[],
  args: any[],
  startIndex: number,
  task?: ReturnType<CreateTask>,
): Promise<any> | void {
  for (let i = startIndex; i < hooks.length; i += 1) {
    try {
      const result = task ? task.run(() => hooks[i](...args)) : hooks[i](...args);
      // Use thenable check to support cross-realm Promises (e.g. from vm/jiti).
      if (result && typeof (result as any).then === "function") {
        return Promise.resolve(result).then(() => callHooks(hooks, args, i + 1, task));
      }
    } catch (error) {
      return Promise.reject(error);
    }
  }
}

export function serialTaskCaller(
  hooks: HookCallback[],
  args: any[],
  name: string,
): Promise<any> | void {
  if (hooks.length > 0) {
    return callHooks(hooks, args, 0, createTask(name));
  }
}

export function parallelTaskCaller(
  hooks: HookCallback[],
  args: any[],
  name: string,
): Promise<any> | void {
  if (hooks.length > 0) {
    const task = createTask(name);
    return Promise.all(hooks.map((hook) => task.run(() => hook(...args))));
  }
}

/** @deprecated */
export function serialCaller(hooks: HookCallback[], arguments_?: any[]): Promise<any> {
  // eslint-disable-next-line unicorn/no-array-reduce
  return hooks.reduce(
    (promise, hookFunction) => promise.then(() => hookFunction(...(arguments_ || []))),
    Promise.resolve(),
  );
}

/** @deprecated */
export function parallelCaller(hooks: HookCallback[], args?: any[]): Promise<any> {
  return Promise.all(hooks.map((hook) => hook(...(args || []))));
}

export function callEachWith(callbacks: Array<(arg0: any) => any>, arg0?: any): void {
  // eslint-disable-next-line unicorn/no-useless-spread
  for (const callback of [...callbacks]) {
    callback(arg0);
  }
}

export type FlatHooks = Record<string, HookCallback | HookCallback[]>;

function addFlatHook(hooks: FlatHooks, name: string, function_: HookCallback): void {
  hooks[name] =
    hooks[name] === undefined ? function_ : ([] as HookCallback[]).concat(hooks[name]!, function_);
}
