import mongoose from 'mongoose';

// Fail fast (503) instead of waiting forever when the database is unreachable
mongoose.set('bufferCommands', false);

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, trim: true, default: '' },
    passwordHash: { type: String, required: true },
    // bumped on password change / "sign out everywhere" -> older sign-in tokens stop working
    tokenVersion: { type: Number, default: 0 },
    // forgot-password: only a hash of the emailed token is stored
    resetHash: { type: String, default: null, index: true },
    resetExpires: { type: Date, default: null },
  },
  { timestamps: true },
);

// One document per saved setting (watchlist, indicators, drawings for a symbol, ...)
const userDataSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    key: { type: String, required: true },
    value: { type: String, required: true }, // stored exactly as the browser keeps it (JSON text)
  },
  { timestamps: true },
);
userDataSchema.index({ userId: 1, key: 1 }, { unique: true });

const User = mongoose.models.User || mongoose.model('User', userSchema);
const UserData = mongoose.models.UserData || mongoose.model('UserData', userDataSchema);

/** Everything the server needs about a user (never sent to the browser as-is). */
const toUser = (u) =>
  u && {
    id: String(u._id),
    email: u.email,
    name: u.name,
    createdAt: u.createdAt,
    passwordHash: u.passwordHash,
    tokenVersion: u.tokenVersion || 0,
    resetHash: u.resetHash || null,
    resetExpires: u.resetExpires || null,
  };

export class MongoStore {
  constructor(uri) {
    this.uri = uri;
    this.kind = 'mongo';
  }

  async connect() {
    mongoose.connection.on('connected', () => console.log('[db] MongoDB connected'));
    mongoose.connection.on('disconnected', () => console.warn('[db] MongoDB disconnected'));
    mongoose.connection.on('error', (err) => console.error('[db] MongoDB error:', err.message));
    try {
      await mongoose.connect(this.uri, { serverSelectionTimeoutMS: 8000 });
    } catch (err) {
      console.error('[db] Could not connect to MongoDB:', err.message);
      console.error('     Accounts are unavailable until the connection works. Check MONGODB_URI in backend/.env');
      console.error('     and that your IP is allowed in MongoDB Atlas → Network Access.');
    }
  }

  ready() {
    return mongoose.connection.readyState === 1;
  }

  async createUser({ email, name, passwordHash }) {
    return toUser(await User.create({ email, name, passwordHash }));
  }

  async findUserByEmail(email) {
    return toUser(await User.findOne({ email: email.toLowerCase().trim() }).lean());
  }

  async findUserById(id) {
    if (!mongoose.isValidObjectId(id)) return null;
    return toUser(await User.findById(id).lean());
  }

  async findUserByResetHash(hash) {
    return toUser(await User.findOne({ resetHash: hash }).lean());
  }

  async updateUser(id, patch) {
    return toUser(await User.findByIdAndUpdate(id, { $set: patch }, { new: true }).lean());
  }

  async deleteUser(id) {
    await UserData.deleteMany({ userId: id });
    await User.deleteOne({ _id: id });
  }

  async getAllData(userId) {
    const rows = await UserData.find({ userId }).lean();
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  async putData(userId, items) {
    const ops = Object.entries(items).map(([key, value]) =>
      value === null
        ? { deleteOne: { filter: { userId, key } } }
        : { updateOne: { filter: { userId, key }, update: { $set: { value } }, upsert: true } },
    );
    if (ops.length) await UserData.bulkWrite(ops, { ordered: false });
  }

  /** [{ userId, value }] for every account that has this key (used by the email-alert watcher) */
  async findDataByKey(key) {
    const rows = await UserData.find({ key }).lean();
    return rows.map((r) => ({ userId: String(r.userId), value: r.value }));
  }

  async countData(userId) {
    return UserData.countDocuments({ userId });
  }
}
