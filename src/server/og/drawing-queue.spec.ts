// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDrawingQueue } from './drawing-queue';

describe('createDrawingQueue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** A drawing that holds the thread for `ms` */
  const drawFor = (ms: number) => vi.fn(async () => void vi.setSystemTime(Date.now() + ms));

  it('pauses after a drawing for as long as it took', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
    const queue = createDrawingQueue({ maxInProgress: 10 });
    const second = drawFor(0);
    await queue.draw(drawFor(80));
    const drawn = queue.draw(second);

    await vi.advanceTimersByTimeAsync(79);
    expect(second).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await drawn;
    expect(second).toHaveBeenCalledOnce();
  });

  it('goes on after a failed drawing, which gives its place back', async () => {
    const queue = createDrawingQueue({ maxInProgress: 1 });
    const failed = queue.admit(() => queue.draw(() => Promise.reject(new Error('Out of memory'))));
    expect(queue.admit(async () => 'refused')).toBeUndefined();
    await expect(failed).rejects.toThrow('Out of memory');

    const next = queue.admit(() => queue.draw(async () => 'drawn'));
    await vi.advanceTimersByTimeAsync(0);
    await expect(next).resolves.toBe('drawn');
  });
});
