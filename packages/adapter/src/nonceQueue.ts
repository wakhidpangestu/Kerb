/** Serializes async jobs per key (one wallet = one key) so nonces and vault intent nonces never race. */
export class SerialQueue {
  private readonly tails = new Map<string, Promise<unknown>>();

  run<T>(key: string, job: () => Promise<T>): Promise<T> {
    const k = key.toLowerCase();
    const prev = this.tails.get(k) ?? Promise.resolve();
    const next = prev.then(job, job);
    const settled = next.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(k, settled);
    void settled.then(() => {
      if (this.tails.get(k) === settled) this.tails.delete(k);
    });
    return next;
  }
}
