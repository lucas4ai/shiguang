import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DUE_REMINDER_VISIBLE_TICK_MS,
  createReminderTicker,
} from './reminderTicker';

/**
 * P0-6：可见时 60s tick 的纯逻辑（App.tsx 用同一模块接线）。
 * 用可注入的定时器手动推进时钟，不依赖真实计时与 DOM。
 */

interface ManualClock {
  setIntervalFn: (handler: () => void, ms: number) => unknown;
  clearIntervalFn: (handle: unknown) => void;
  /** 活跃定时器数量（应恒 ≤1）。 */
  activeCount: () => number;
  /** 当前定时器登记的间隔。 */
  intervalOf: (index: number) => number | null;
  /** 手动推进一次（触发所有活跃 handler）。 */
  tick: () => void;
}

function manualClock(): ManualClock {
  const handlers = new Map<number, { handler: () => void; ms: number }>();
  let nextId = 1;
  return {
    setIntervalFn: (handler, ms) => {
      const id = nextId++;
      handlers.set(id, { handler, ms });
      return id;
    },
    clearIntervalFn: (handle) => {
      handlers.delete(handle as number);
    },
    activeCount: () => handlers.size,
    intervalOf: (index) => Array.from(handlers.values())[index]?.ms ?? null,
    tick: () => {
      for (const entry of Array.from(handlers.values())) entry.handler();
    },
  };
}

function setup() {
  const clock = manualClock();
  let ticks = 0;
  const ticker = createReminderTicker({
    onTick: () => {
      ticks += 1;
    },
    setIntervalFn: clock.setIntervalFn,
    clearIntervalFn: clock.clearIntervalFn,
  });
  return { clock, ticker, tickCount: () => ticks };
}

test('默认间隔是 60s（P0-6：页面常开 90s 内必有一次检查）', () => {
  assert.equal(DUE_REMINDER_VISIBLE_TICK_MS, 60_000);
  const { clock, ticker } = setup();
  ticker.setVisible(true);
  assert.equal(clock.intervalOf(0), 60_000);
  ticker.stop();
});

test('可见时注册一个定时器，重复 setVisible(true) 不叠加', () => {
  const { clock, ticker } = setup();
  ticker.setVisible(true);
  ticker.setVisible(true);
  ticker.setVisible(true);
  assert.equal(clock.activeCount(), 1);
  assert.equal(ticker.isTicking(), true);
  ticker.stop();
});

test('隐藏立即清定时器，再可见重建（不是叠加）', () => {
  const { clock, ticker } = setup();
  ticker.setVisible(true);
  assert.equal(clock.activeCount(), 1);
  ticker.setVisible(false);
  assert.equal(clock.activeCount(), 0);
  assert.equal(ticker.isTicking(), false);
  ticker.setVisible(true);
  assert.equal(clock.activeCount(), 1);
  ticker.stop();
  assert.equal(clock.activeCount(), 0);
});

test('每次 tick 触发一次回调，stop 后不再触发', () => {
  const { clock, ticker, tickCount } = setup();
  ticker.setVisible(true);
  clock.tick();
  clock.tick();
  assert.equal(tickCount(), 2);
  ticker.stop();
  clock.tick();
  assert.equal(tickCount(), 2);
});

test('stop 幂等（重复卸载清理不报错）', () => {
  const { clock, ticker } = setup();
  ticker.setVisible(true);
  ticker.stop();
  ticker.stop();
  assert.equal(clock.activeCount(), 0);
  assert.equal(ticker.isTicking(), false);
});

test('隐藏状态下的 tick 不会漏到可见期（清干净的定时器不会触发回调）', () => {
  const { clock, ticker, tickCount } = setup();
  ticker.setVisible(true);
  ticker.setVisible(false);
  clock.tick();
  assert.equal(tickCount(), 0);
  ticker.setVisible(true);
  clock.tick();
  assert.equal(tickCount(), 1);
  ticker.stop();
});
