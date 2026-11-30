/**
 * Ids of items the user has already been told about. Holds only ids that
 * still exist: deleted items are forgotten and every snapshot replaces the
 * set, so it cannot grow past what the server currently holds.
 */
export class KnownIds {
  private ids = new Set<string>();

  get size() { return this.ids.size; }

  /** Records the id; true if it had not been seen before. */
  noteNew(id: string) {
    if (this.ids.has(id)) return false;
    this.ids.add(id);
    return true;
  }

  forget(id: string) { this.ids.delete(id); }

  reset(ids: Iterable<string>) { this.ids = new Set(ids); }
}
