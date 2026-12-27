interface Options<V> { maxWeight: number; ttlMs: number; weigh?: (value: V) => number; now?: () => number }
// A Map keeps insertion order, so re-inserting on read leaves the least recently used entry first.
export class LruCache<V> {
  private entries = new Map<string, { value: V; weight: number; expires: number }>();
  private weight = 0;
  constructor(private options: Options<V>) {}
  private now() { return (this.options.now ?? Date.now)(); }
  get(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (entry.expires <= this.now()) { this.weight -= entry.weight; return undefined; }
    this.entries.set(key, entry);
    return entry.value;
  }
  set(key: string, value: V) {
    this.delete(key);
    const weight = this.options.weigh?.(value) ?? 1;
    if (weight > this.options.maxWeight) return;
    this.entries.set(key, { value, weight, expires: this.now() + this.options.ttlMs });
    this.weight += weight;
    for (const oldest of this.entries.keys()) {
      if (this.weight <= this.options.maxWeight) break;
      this.delete(oldest);
    }
  }
  delete(key: string) {
    const entry = this.entries.get(key);
    if (entry && this.entries.delete(key)) this.weight -= entry.weight;
  }
}
