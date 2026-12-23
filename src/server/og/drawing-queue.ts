export type DrawingQueue = ReturnType<typeof createDrawingQueue>;

/**
 * Draws the link preview images one at a time, with a pause after each as long as the drawing took, so pages stay fast.
 * Past `maxInProgress` images a new one is refused.
 *
 * Not p-queue or p-limit: they start the next task as soon as one ends, and the pause and the limit are most of this.
 */
export function createDrawingQueue({ maxInProgress }: { maxInProgress: number }) {
  let inProgress = 0;
  let previous: Promise<unknown> = Promise.resolve();

  return {
    /** Runs `make` (loading an image's data and drawing it), or returns `undefined` when too many are in progress */
    admit<T>(make: () => Promise<T>): Promise<T> | undefined {
      if (inProgress >= maxInProgress) return undefined;
      inProgress++;
      return make().finally(() => inProgress--);
    },

    /** Runs `render` once the drawings before it are done, failed ones included */
    draw<T>(render: () => Promise<T>): Promise<T> {
      let took = 0;
      const drawing = previous.then(async () => {
        const start = performance.now();
        try {
          return await render();
        } finally {
          took = performance.now() - start;
        }
      });
      const pause = () => new Promise(resolve => setTimeout(resolve, took));
      previous = drawing.then(pause, pause);
      return drawing;
    },
  };
}
