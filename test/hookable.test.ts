// @ts-nocheck
import vm from "node:vm";
import { describe, test, beforeEach, expect, vi } from "vitest";
import { Hookable, HookableCore, flatHooks, mergeHooks } from "../src/index.ts";

describe("HookableCore", () => {
  test("basic functionality", async () => {
    const hookable = new HookableCore<{ test(): void }>();
    hookable.hook("test", async (obj: { called: boolean }) => {
      obj.called = true;
    });
    const obj = { called: false };
    await hookable.callHook("test", obj);
    expect(obj.called).toBe(true);
  });

  test("should run remaining hooks when a hook unregisters itself", async () => {
    const hookable = new HookableCore();
    let calls = 0;
    const unregister = hookable.hook("test", () => {
      unregister();
    });
    hookable.hook("test", () => {
      calls++;
    });
    await hookable.callHook("test");
    expect(calls).toBe(1);
  });
});

describe("hookable", () => {
  beforeEach(() => {
    for (const l of ["log", "warn", "error", "debug"]) {
      console[l] = vi.fn();
    }
  });

  test("should construct hook object", () => {
    const hook = new Hookable();

    expect(hook._hooks).toEqual({});
    expect(hook._deprecatedHooks).toEqual({});
    expect(hook.hook).toBeInstanceOf(Function);
    expect(hook.callHook).toBeInstanceOf(Function);
  });

  test("should register hook successfully", () => {
    const hook = new Hookable();
    hook.hook("test:hook", () => {});
    hook.hook("test:hook", () => {});

    expect(hook._hooks["test:hook"]).toHaveLength(2);
    expect(hook._hooks["test:hook"]).toBeInstanceOf(Array);
    expect(hook._hooks["test:hook"]).toEqual([expect.any(Function), expect.any(Function)]);
  });

  test("should ignore empty hook name", () => {
    const hook = new Hookable();
    hook.hook(0, () => {});
    hook.hook("", () => {});
    hook.hook(undefined, () => {});

    expect(hook._hooks[0]).toBeUndefined();
    expect(hook._hooks[""]).toBeUndefined();
    expect(hook._hooks[undefined]).toBeUndefined();
  });

  test("should ignore non-function hook", () => {
    const hook = new Hookable();
    hook.hook("test:hook", "");
    hook.hook("test:hook");

    expect(hook._hooks["test:hook"]).toBeUndefined();
  });

  test("should convert and display deprecated hooks", () => {
    const hook = new Hookable();
    hook.deprecateHook("a", "b");
    hook.deprecateHook("b", { to: "c" });
    hook.deprecateHook("x", { to: "y", message: "Custom" });

    hook.hook("a", () => {});
    hook.hook("a", () => {});
    hook.hook("b", () => {});
    hook.hook("c", () => {});
    hook.hook("x", () => {});

    expect(console.warn).toBeCalledWith("a hook has been deprecated, please use c");
    expect(console.warn).toBeCalledWith("b hook has been deprecated, please use c");
    expect(console.warn).toBeCalledWith("Custom");
    expect(console.warn).toBeCalledTimes(3);
    expect(hook._hooks.a).toBeUndefined();
    expect(hook._hooks.b).toBeUndefined();
    expect(hook._hooks.c).toEqual([
      expect.any(Function),
      expect.any(Function),
      expect.any(Function),
      expect.any(Function),
    ]);
  });

  test("allow hiding deprecation warns", () => {
    const hook = new Hookable();
    hook.deprecateHook("a", "b");
    hook.hook("a", () => {}, { allowDeprecated: true });
    expect(console.warn).toBeCalledTimes(0);
  });

  test("should handle deprecation after registering", () => {
    const hook = new Hookable();
    hook.hook("a", () => {});
    hook.hook("b", () => {});
    hook.deprecateHook("a", "b");
    expect(console.warn).toBeCalledWith("a hook has been deprecated, please use b");
    expect(hook._hooks.a).toBeUndefined();
    expect(hook._hooks.b).toEqual([expect.any(Function), expect.any(Function)]);
  });

  test("deprecateHooks", () => {
    const hook = new Hookable();
    hook.deprecateHooks({
      "test:hook": "test:before",
    });

    hook.hook("test:hook", () => {});

    expect(console.warn).toBeCalledWith(
      "test:hook hook has been deprecated, please use test:before",
    );
    expect(hook._hooks["test:hook"]).toBeUndefined();
    expect(hook._hooks["test:before"]).toEqual([expect.any(Function)]);
  });

  test("should call registered hook", async () => {
    const hook = new Hookable();
    hook.hook("test:hook", () => console.log("test:hook called"));

    await hook.callHook("test:hook");

    expect(console.log).toBeCalledWith("test:hook called");
  });

  test("should ignore unregistered hook", async () => {
    const hook = new Hookable();

    await hook.callHook("test:hook");

    expect(console.debug).not.toBeCalled();
  });

  test("should throw hook error", async () => {
    const hook = new Hookable();
    const error = new Error("Hook Error");
    hook.hook("test:hook", () => {
      throw error;
    });
    await expect(() => hook.callHook("test:hook")).rejects.toThrow(error);
  });

  test("should return a self-removal function", async () => {
    const hook = new Hookable();
    const remove = hook.hook("test:hook", () => {
      console.log("test:hook called");
    });

    await hook.callHook("test:hook");
    remove();
    await hook.callHook("test:hook");

    expect(console.log).toBeCalledTimes(1);
  });

  test("should clear only its own hooks", () => {
    const hook = new Hookable();
    const callback = () => {};

    hook.hook("test:hook", callback);
    const remove = hook.hook("test:hook", callback);
    hook.hook("test:hook", callback);

    expect(hook._hooks["test:hook"]).toEqual([callback, callback, callback]);

    remove();
    remove();
    remove();

    expect(hook._hooks["test:hook"]).toEqual([callback, callback]);
  });

  test("should clear removed hooks", () => {
    const hook = new Hookable();
    const callback = () => {};
    hook.hook("test:hook", callback);
    hook.hook("test:hook", callback);

    expect(hook._hooks["test:hook"]).toHaveLength(2);

    hook.removeHook("test:hook", callback);

    expect(hook._hooks["test:hook"]).toHaveLength(1);

    hook.removeHook("test:hook", callback);

    expect(hook._hooks["test:hook"]).toBeUndefined();
  });

  test("should call self-removing hooks once", async () => {
    const hook = new Hookable();
    const remove = hook.hook("test:hook", () => {
      console.log("test:hook called");
      remove();
    });

    expect(hook._hooks["test:hook"]).toHaveLength(1);

    await hook.callHook("test:hook");
    await hook.callHook("test:hook");

    expect(console.log).toBeCalledWith("test:hook called");
    expect(console.log).toBeCalledTimes(1);
    expect(hook._hooks["test:hook"]).toBeUndefined();
  });

  test("should return flat hooks", () => {
    const hooks = flatHooks({
      test: {
        hook: () => {},
        before: () => {},
      },
    });

    expect(hooks).toEqual({
      "test:hook": expect.any(Function),
      "test:before": expect.any(Function),
    });
  });

  test("should add object hooks", () => {
    const hook = new Hookable();
    hook.addHooks({
      test: {
        hook: () => {},
        before: () => {},
        // eslint-disable-next-line unicorn/no-null
        after: null,
      },
    });

    expect(hook._hooks).toEqual({
      "test:hook": expect.any(Array),
      "test:before": expect.any(Array),
      "test:after": undefined,
    });
    expect(hook._hooks["test:hook"]).toHaveLength(1);
    expect(hook._hooks["test:before"]).toHaveLength(1);
  });

  test("should clear multiple hooks", () => {
    const hook = new Hookable();
    const callback = () => {};

    const hooks = {
      test: {
        hook: () => {},
        before: () => {},
      },
    };

    hook.addHooks(hooks);

    hook.hook("test:hook", callback);

    expect(hook._hooks["test:hook"]).toHaveLength(2);
    expect(hook._hooks["test:before"]).toHaveLength(1);

    hook.removeHooks(hooks);

    expect(hook._hooks["test:hook"]).toEqual([callback]);
    expect(hook._hooks["test:before"]).toBeUndefined();
  });

  test("should clear all hooks", () => {
    const hook = new Hookable();
    const callback = () => {};

    const hooks = {
      test: {
        hook: () => {},
        before: () => {},
      },
    };

    hook.addHooks(hooks);

    hook.hook("test:hook", callback);

    expect(hook._hooks["test:hook"]).toHaveLength(2);
    expect(hook._hooks["test:before"]).toHaveLength(1);

    hook.removeAllHooks();

    expect(hook._hooks).toEqual({});
  });

  test("should clear all handlers for a specific hook", () => {
    const hook = new Hookable();
    hook.hook("test:hook", () => {});
    hook.hook("test:hook", () => {});
    hook.hook("test:other", () => {});

    expect(hook._hooks["test:hook"]).toHaveLength(2);
    expect(hook._hooks["test:other"]).toHaveLength(1);

    hook.clearHook("test:hook");

    expect(hook._hooks["test:hook"]).toBeUndefined();
    expect(hook._hooks["test:other"]).toHaveLength(1);
  });

  test("clearHook should be safe to call for non-existent hooks", () => {
    const hook = new Hookable();
    expect(() => hook.clearHook("test:nonexistent")).not.toThrow();
  });

  test("should clear only the hooks added by addHooks", () => {
    const hook = new Hookable();
    const callback1 = () => {};
    const callback2 = () => {};
    hook.hook("test:hook", callback1);

    const remove = hook.addHooks({
      test: {
        hook: () => {},
        before: () => {},
      },
    });

    hook.hook("test:hook", callback2);

    expect(hook._hooks["test:hook"]).toHaveLength(3);
    expect(hook._hooks["test:before"]).toHaveLength(1);

    remove();

    expect(hook._hooks["test:hook"]).toEqual([callback1, callback2]);
    expect(hook._hooks["test:before"]).toBeUndefined();
  });

  test("hook once", async () => {
    const hook = new Hookable();

    let x = 0;

    hook.hookOnce("test", () => {
      x++;
    });

    await hook.callHook("test");
    await hook.callHook("test");

    expect(x).toBe(1);
  });

  test("hook sync", () => {
    const hook = new Hookable();

    let x = 0;

    hook.hook("test", () => {
      x++;
    });

    const syncCaller = (hooks) => hooks.map((hook) => hook());
    hook.callHookWith(syncCaller, "test");
    hook.callHookWith(syncCaller, "test");

    expect(x).toBe(2);
  });

  test("beforeEach and afterEach spies", async () => {
    const hook = new Hookable<{ test(): void }>();

    let x = 0;

    const unreg = hook.beforeEach((event) => {
      unreg();
      expect(event.context.count).toBeUndefined();
      if (event.name === "test") {
        x++;
      }
      event.context.count = x;
    });
    hook.beforeEach((event) => {
      if (event.name === "test") {
        x++;
      }
      event.context.count = x;
    });
    hook.afterEach((event) => {
      expect(event.context.count).toEqual(x);
      if (event.name === "test") {
        x++;
      }
    });

    await hook.callHook("test");
    expect(x).toBe(3);

    await hook.callHookParallel("test");
    expect(x).toBe(5);
  });

  test("mergeHooks", () => {
    const function_ = () => {};
    const hooks1 = {
      foo: function_,
      bar: function_,
      "a:b": function_,
      "a:c": function_,
    };
    const hooks2 = {
      foo: function_,
      baz: function_,
      a: {
        b: function_,
        d: function_,
      },
    };

    const merged = mergeHooks(hooks1, hooks2);

    expect(Object.keys(merged)).toMatchObject(["foo", "bar", "a:b", "a:c", "baz", "a:d"]);
  });

  test("arguments", async () => {
    let result;
    const hooks = new Hookable();
    hooks.hook("test", (a: number, b: number) => (result = a + b));
    await hooks.callHook("test", 1, 2);
    expect(result).toBe(3);
  });

  test("callEachWith", async () => {
    let result = 0;
    const hooks = new Hookable();
    hooks.hookOnce("test", () => result++);
    hooks.hookOnce("test", () => result++);
    hooks.hookOnce("test", () => result++);
    const customSerialCaller = (hooks) => {
      for (const hook of hooks) {
        hook();
      }
    };
    await hooks.callHookWith(customSerialCaller, "test");
    expect(result).toBe(3);
  });

  // Regression: https://github.com/nitrojs/nitro/issues/4203
  // Cross-realm Promises (e.g. from jiti/vm) fail `instanceof Promise`,
  // so hookable must detect thenables and await them regardless.
  test("awaits cross-realm thenables returned by async hooks", async () => {
    const context = vm.createContext({});
    const foreignAsync = vm.runInContext(
      `(async (obj) => { await Promise.resolve(); obj.called = true; })`,
      context,
    );

    const probe = foreignAsync({ called: false });
    expect(typeof probe.then).toBe("function");
    expect(probe instanceof Promise).toBe(false);

    const hooks = new Hookable();
    hooks.hook("test", foreignAsync);

    const obj = { called: false };
    await hooks.callHook("test", obj);
    expect(obj.called).toBe(true);

    // Also verify the next hook runs *after* the foreign thenable settles.
    const order: string[] = [];
    const foreignOrderedAsync = vm.runInContext(
      `(async (arr) => { await Promise.resolve(); await Promise.resolve(); arr.push("first"); })`,
      context,
    );
    const hooks2 = new Hookable();
    hooks2.hook("t", foreignOrderedAsync);
    hooks2.hook("t", (arr: string[]) => {
      arr.push("second");
    });
    await hooks2.callHook("t", order);
    expect(order).toEqual(["first", "second"]);
  });

  // Regression: https://github.com/unjs/hookable/issues/114
  // Under Chrome/runtimes where console.createTask returns undefined or throws,
  // hookable must not crash with "Cannot read properties of undefined (reading 'run')".
  describe("console.createTask handling (#114)", () => {
    const originalCreateTask = console.createTask;

    test("handles console.createTask returning undefined without crashing", async () => {
      // @ts-ignore
      console.createTask = () => undefined;
      try {
        const hooks = new Hookable();
        let serialCalled = false;
        let parallelCalled = false;

        hooks.hook("test:serial", () => {
          serialCalled = true;
        });
        hooks.hook("test:parallel", () => {
          parallelCalled = true;
        });

        await hooks.callHook("test:serial");
        expect(serialCalled).toBe(true);

        await hooks.callHookParallel("test:parallel");
        expect(parallelCalled).toBe(true);
      } finally {
        console.createTask = originalCreateTask;
      }
    });

    test("handles console.createTask throwing an error without crashing", async () => {
      console.createTask = () => {
        throw new TypeError("Illegal invocation");
      };
      try {
        const hooks = new Hookable();
        let called = false;
        hooks.hook("test", () => {
          called = true;
        });

        await hooks.callHook("test");
        expect(called).toBe(true);

        called = false;
        await hooks.callHookParallel("test");
        expect(called).toBe(true);
      } finally {
        console.createTask = originalCreateTask;
      }
    });

    test("handles console.createTask returning object without run method", async () => {
      // @ts-ignore
      console.createTask = () => ({});
      try {
        const hooks = new Hookable();
        let called = false;
        hooks.hook("test", () => {
          called = true;
        });

        await hooks.callHook("test");
        expect(called).toBe(true);

        called = false;
        await hooks.callHookParallel("test");
        expect(called).toBe(true);
      } finally {
        console.createTask = originalCreateTask;
      }
    });

    test("handles console.createTask returning object with non-callable run", async () => {
      // @ts-ignore
      console.createTask = () => ({ run: true });
      try {
        const hooks = new Hookable();
        let called = false;
        hooks.hook("test", () => {
          called = true;
        });

        await hooks.callHook("test");
        expect(called).toBe(true);

        called = false;
        await hooks.callHookParallel("test");
        expect(called).toBe(true);
      } finally {
        console.createTask = originalCreateTask;
      }
    });

    test("uses valid console.createTask when available", async () => {
      let taskName = "";
      let taskRunCalled = false;
      // @ts-ignore
      console.createTask = (name?: string) => {
        taskName = name || "";
        return {
          run: (fn: () => any) => {
            taskRunCalled = true;
            return fn();
          },
        };
      };
      try {
        const hooks = new Hookable();
        let hookCalled = false;
        hooks.hook("test:custom", () => {
          hookCalled = true;
        });

        await hooks.callHook("test:custom");
        expect(taskName).toBe("test:custom");
        expect(taskRunCalled).toBe(true);
        expect(hookCalled).toBe(true);

        taskRunCalled = false;
        hookCalled = false;
        await hooks.callHookParallel("test:custom");
        expect(taskName).toBe("test:custom");
        expect(taskRunCalled).toBe(true);
        expect(hookCalled).toBe(true);
      } finally {
        console.createTask = originalCreateTask;
      }
    });
  });
});
