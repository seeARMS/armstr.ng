/** A KV namespace, or anything with the same get and put. */
export interface Store {
  get(key: string, type: 'json'): Promise<unknown>
  put(key: string, value: string): Promise<void>
}
