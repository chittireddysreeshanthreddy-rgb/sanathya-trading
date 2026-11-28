// In-memory version of the store (same methods as MongoStore). Used for testing only.
export class MemoryStore {
  constructor() {
    this.kind = 'memory';
    this.users = new Map(); // id -> user
    this.data = new Map(); // userId -> Map(key -> value)
    this.seq = 0;
  }

  async connect() {
    console.warn('[db] Using the in-memory store — accounts and saved data are lost when the server stops');
  }

  ready() {
    return true;
  }

  async createUser({ email, name, passwordHash }) {
    const e = email.toLowerCase().trim();
    if ([...this.users.values()].some((u) => u.email === e)) {
      const err = new Error('duplicate');
      err.code = 11000;
      throw err;
    }
    const u = { id: `u${++this.seq}`, email: e, name, passwordHash, tokenVersion: 0, resetHash: null, resetExpires: null, createdAt: new Date() };
    this.users.set(u.id, u);
    return { ...u };
  }

  async findUserByEmail(email) {
    const e = email.toLowerCase().trim();
    const u = [...this.users.values()].find((x) => x.email === e);
    return u ? { ...u } : null;
  }

  async findUserById(id) {
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }

  async findUserByResetHash(hash) {
    const u = [...this.users.values()].find((x) => x.resetHash && x.resetHash === hash);
    return u ? { ...u } : null;
  }

  async updateUser(id, patch) {
    const u = this.users.get(id);
    if (!u) return null;
    Object.assign(u, patch);
    return { ...u };
  }

  async deleteUser(id) {
    this.users.delete(id);
    this.data.delete(id);
  }

  async getAllData(userId) {
    return Object.fromEntries(this.data.get(userId) || []);
  }

  async putData(userId, items) {
    if (!this.data.has(userId)) this.data.set(userId, new Map());
    const m = this.data.get(userId);
    for (const [k, v] of Object.entries(items)) {
      if (v === null) m.delete(k);
      else m.set(k, v);
    }
  }

  async findDataByKey(key) {
    const out = [];
    for (const [userId, m] of this.data) if (m.has(key)) out.push({ userId, value: m.get(key) });
    return out;
  }

  async countData(userId) {
    return (this.data.get(userId) || new Map()).size;
  }
}
