import { MongoStore } from './mongoStore.js';
import { MemoryStore } from './memoryStore.js';

/** Returns the data store for accounts + cloud saving, or null when no database is configured. */
export function createStore(config) {
  if (config.dbDriver === 'memory') return new MemoryStore();
  if (!config.mongoUri) return null;
  return new MongoStore(config.mongoUri);
}
