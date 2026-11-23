"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {disposer} = require("./.build/entry.cjs");
const {CompositeDisposable, fromTimeout, fromEventListener, fromEventBus, toDisposable} = disposer;

test("DisposerTree · LIFO 逆序销毁契约", () => {
    const trace = [];
    const tree = new CompositeDisposable();

    tree.add(() => trace.push("first"));
    tree.add(() => trace.push("second"));
    tree.add(() => trace.push("third"));

    assert.equal(tree.size, 3);
    tree.dispose();

    // 验证严格逆序：后添加先销毁
    assert.deepEqual(trace, ["third", "second", "first"]);
    assert.equal(tree.size, 0);
    assert.equal(tree.isDisposed(), true);
});

test("DisposerTree · Set 去重契约（同一引用重复 add 仅注册并执行一次）", () => {
    let callCount = 0;
    const cleanup = () => {
        callCount++;
    };

    const tree = new CompositeDisposable();
    tree.add(cleanup);
    tree.add(cleanup);
    tree.add(cleanup);

    assert.equal(tree.size, 1);
    tree.dispose();

    assert.equal(callCount, 1);
});

test("DisposerTree · 异常隔离沙箱（单个 cleanup 抛错不阻断其余项释放）", () => {
    const trace = [];
    const tree = new CompositeDisposable();

    tree.add(() => trace.push("step-1"));
    tree.add(() => {
        throw new Error("unexpected teardown error");
    });
    tree.add(() => trace.push("step-3"));

    // 不应抛出异常到外层
    assert.doesNotThrow(() => {
        tree.dispose();
    });

    // step-3 (LIFO 首位) 与 step-1 (LIFO 末位) 均成功执行
    assert.deepEqual(trace, ["step-3", "step-1"]);
});

test("DisposerTree · 100% 幂等性（多次 dispose 无副作用，disposed 后 add 立即执行）", () => {
    let callCount = 0;
    const tree = new CompositeDisposable();

    tree.add(() => {
        callCount++;
    });

    tree.dispose();
    tree.dispose();
    tree.dispose();
    assert.equal(callCount, 1);

    // 已释放容器加入新项，立即就地执行
    let lateExecuted = false;
    tree.add(() => {
        lateExecuted = true;
    });
    assert.equal(lateExecuted, true);
});

test("DisposerTree · 级联子作用域树生命周期管理", () => {
    const parent = new CompositeDisposable();
    const child1 = parent.createChildScope();
    const child2 = parent.createChildScope();

    let child1Cleaned = false;
    let child2Cleaned = false;
    let parentCleaned = false;

    child1.add(() => { child1Cleaned = true; });
    child2.add(() => { child2Cleaned = true; });
    parent.add(() => { parentCleaned = true; });

    // 独立销毁子作用域 1
    child1.dispose();
    assert.equal(child1Cleaned, true);
    assert.equal(child2Cleaned, false);
    assert.equal(parentCleaned, false);

    // 销毁父作用域，级联销毁子作用域 2
    parent.dispose();
    assert.equal(child2Cleaned, true);
    assert.equal(parentCleaned, true);
});

test("DisposerTree · 辅助工厂函数 (fromTimeout / fromEventListener / fromEventBus)", () => {
    // 1. fromTimeout
    let timerExecuted = false;
    const timer = setTimeout(() => { timerExecuted = true; }, 50);
    const timerDisposer = fromTimeout(timer);
    timerDisposer.dispose();

    // 2. fromEventListener
    let removedEvent = "";
    const mockTarget = {
        removeEventListener: (evt) => {
            removedEvent = evt;
        },
    };
    const listenerDisposer = fromEventListener(mockTarget, "custom-click", () => {});
    listenerDisposer.dispose();
    assert.equal(removedEvent, "custom-click");

    // 3. fromEventBus
    let offEvent = "";
    const mockBus = {
        off: (evt) => {
            offEvent = evt;
        },
    };
    const busDisposer = fromEventBus(mockBus, "open-menu-content", () => {});
    busDisposer.dispose();
    assert.equal(offEvent, "open-menu-content");
});
