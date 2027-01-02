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

  test("should flatten array hooks", () => {
    const first = () => {};
    const second = () => {};

    expect(
      flatHooks({
        hook1: first,
        hook2: [first, second],
        hook3: [first],
        hook4: [],
        test: {
          before: [first, second],
        },
      }),
    ).toEqual({
      hook1: first,
      hook2: [first, second],
      hook3: first,
      "test:before": [first, second],
    });
  });

  test("should add array hooks in order and unregister all of them", async () => {
    const hooks = new Hookable();
    const calls: string[] = [];
    const remove = hooks.addHooks({
      hook1: () => calls.push("hook1"),
      hook2: [() => calls.push("a"), () => calls.push("b")],
      test: {
        before: [() => calls.push("c"), () => calls.push("d")],
      },
    });

    await hooks.callHook("hook1");
    await hooks.callHook("hook2");
    await hooks.callHook("test:before");
    expect(calls).toEqual(["hook1", "a", "b", "c", "d"]);

    remove();
    expect(hooks._hooks["hook1"]).toBeUndefined();
    expect(hooks._hooks["hook2"]).toBeUndefined();
    expect(hooks._hooks["test:before"]).toBeUndefined();

    calls.length = 0;
    await hooks.callHook("hook2");
    await hooks.callHook("test:before");
    expect(calls).toEqual([]);
  });

  test("should only remove array hooks added by addHooks", async () => {
    const hooks = new Hookable();
    const calls: string[] = [];
    const existing = () => calls.push("existing");
    hooks.hook("hook2", existing);

    const remove = hooks.addHooks({
      hook2: [() => calls.push("a"), () => calls.push("b")],
    });
    expect(hooks._hooks["hook2"]).toHaveLength(3);

    remove();
    expect(hooks._hooks["hook2"]).toEqual([existing]);

    await hooks.callHook("hook2");
    expect(calls).toEqual(["existing"]);
  });

  test("should call async array hooks sequentially in order", async () => {
    const hooks = new Hookable();
    const calls: string[] = [];
    hooks.addHooks({
      hook2: [
        async () => {
          await Promise.resolve();
          calls.push("a");
        },
        () => calls.push("b"),
        async () => {
          await Promise.resolve();
          calls.push("c");
        },
      ],
    });

    await hooks.callHook("hook2");
    expect(calls).toEqual(["a", "b", "c"]);
  });

  test("should remove array hooks", async () => {
    const hooks = new Hookable();
    const calls: number[] = [];
    const first = () => calls.push(1);
    const second = () => calls.push(2);
    const remaining = () => calls.push(3);
    hooks.addHooks({
      hook2: [first, second],
      test: { before: [first, second] },
      other: remaining,
    });

    expect(hooks._hooks["hook2"]).toHaveLength(2);
    expect(hooks._hooks["test:before"]).toHaveLength(2);

    hooks.removeHooks({
      hook2: [first, second],
      test: { before: [first, second] },
    });

    expect(hooks._hooks["hook2"]).toBeUndefined();
    expect(hooks._hooks["test:before"]).toBeUndefined();
    expect(hooks._hooks.other).toEqual([remaining]);

    await hooks.callHook("hook2");
    await hooks.callHook("test:before");
    await hooks.callHook("other");
    expect(calls).toEqual([3]);
  });

  test("should merge array hooks in order", async () => {
    const calls: number[] = [];
    const first = () => calls.push(1);
    const second = () => calls.push(2);
    const merged = mergeHooks(
      { hook2: [first, second], single: () => calls.push(10) },
      { hook2: () => calls.push(3), single: [() => calls.push(20)] },
    );

    await merged.hook2();
    await merged.single();
    expect(calls).toEqual([1, 2, 3, 10, 20]);
  });

  test("should ignore empty hook arrays", async () => {
    const hooks = new Hookable();
    const calls: string[] = [];
    const remove = hooks.addHooks({
      hook2: [],
      test: { before: [] },
    });

    await hooks.callHook("hook2");
    await hooks.callHook("test:before");
    expect(calls).toEqual([]);
    expect(hooks._hooks).toEqual({});
    expect(() => remove()).not.toThrow();
  });

  test("should run flat and nested hooks that resolve to the same name", async () => {
    const hooks = new Hookable();
    const calls: string[] = [];
    hooks.addHooks({
      "a:b": () => calls.push("flat"),
      a: { b: () => calls.push("nested") },
    });

    await hooks.callHook("a:b");
    expect(calls).toEqual(["flat", "nested"]);

    const reversedHooks = new Hookable();
    const reversedCalls: string[] = [];
    reversedHooks.addHooks({
      a: { b: () => reversedCalls.push("nested") },
      "a:b": () => reversedCalls.push("flat"),
    });

    await reversedHooks.callHook("a:b");
    expect(reversedCalls).toEqual(["nested", "flat"]);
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
});
