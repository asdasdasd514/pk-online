const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { MongoClient, GridFSBucket, Binary } = require('mongodb');

const PORT = Number(process.env.PORT) || 3000;
const MONGODB_URI = (process.env.MONGODB_URI || '').trim();
const MONGODB_DB = (process.env.MONGODB_DB || 'pokeweb').trim();
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');
const ROMS_DIR = path.join(DATA_DIR, 'roms');
const SAVES_DIR = path.join(DATA_DIR, 'saves');
const ROOMS_FILE = path.join(DATA_DIR, 'rooms.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');

// Ensure data directories exist
for (const dir of [DATA_DIR, ROMS_DIR, SAVES_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

let mongoClient = null;
let mongoDb = null;
let romsBucket = null;

function loadJsonFile(filePath, fallback = {}) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.error(`Failed to parse ${path.basename(filePath)}:`, err.message);
    return fallback;
  }
}

// Load or initialize rooms, users & sessions metadata
let rooms = loadJsonFile(ROOMS_FILE, {});
let users = loadJsonFile(USERS_FILE, {});
let sessions = loadJsonFile(SESSIONS_FILE, {});

function persistRooms() {
  fs.writeFileSync(ROOMS_FILE, JSON.stringify(rooms, null, 2), 'utf8');
}

function persistUsers() {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
}

function persistSessions() {
  fs.writeFileSync(SESSIONS_FILE, JSON.stringify(sessions, null, 2), 'utf8');
}

function mongoUpsert(collectionName, id, doc) {
  if (!mongoDb) return Promise.resolve();
  return mongoDb
    .collection(collectionName)
    .updateOne({ _id: id }, { $set: { ...doc, _id: id } }, { upsert: true })
    .catch((err) => console.error(`[MongoDB] Upsert ${collectionName}/${id} error:`, err.message));
}

function mongoDelete(collectionName, id) {
  if (!mongoDb) return Promise.resolve();
  return mongoDb
    .collection(collectionName)
    .deleteOne({ _id: id })
    .catch((err) => console.error(`[MongoDB] Delete ${collectionName}/${id} error:`, err.message));
}

async function uploadRomToGridFS(filePath, filename) {
  if (!romsBucket) return;
  const existing = await mongoDb.collection('roms.files').findOne({ filename });
  if (existing) {
    await romsBucket.delete(existing._id).catch(() => {});
  }
  await new Promise((resolve, reject) => {
    const readStream = fs.createReadStream(filePath);
    const uploadStream = romsBucket.openUploadStream(filename);
    readStream.on('error', reject);
    uploadStream.on('error', reject);
    uploadStream.on('finish', resolve);
    readStream.pipe(uploadStream);
  });
}

async function deleteRomFromGridFS(filename) {
  if (!romsBucket || !mongoDb || !filename) return;
  const files = await mongoDb.collection('roms.files').find({ filename }).toArray();
  for (const f of files) {
    await romsBucket.delete(f._id).catch(() => {});
  }
}

async function ensureRomOnDisk(room) {
  if (!room || !room.romFilename) return null;
  const romPath = path.join(ROMS_DIR, room.romFilename);
  if (fs.existsSync(romPath)) return romPath;

  if (room.romUrl) {
    const res = await fetch(room.romUrl, { redirect: 'follow' });
    if (!res.ok || !res.body) {
      throw new Error(`Không tải được ROM từ URL (HTTP ${res.status})`);
    }
    const tmpPath = `${romPath}.downloading`;
    const { Readable } = require('stream');
    await new Promise((resolve, reject) => {
      const readStream = Readable.fromWeb(res.body);
      const writeStream = fs.createWriteStream(tmpPath);
      readStream.on('error', reject);
      writeStream.on('error', reject);
      writeStream.on('finish', resolve);
      readStream.pipe(writeStream);
    });
    fs.renameSync(tmpPath, romPath);
    return romPath;
  }

  if (!romsBucket || !mongoDb) return null;

  const fileDoc = await mongoDb.collection('roms.files').findOne({ filename: room.romFilename });
  if (!fileDoc) return null;

  const tmpPath = `${romPath}.downloading`;
  await new Promise((resolve, reject) => {
    const downloadStream = romsBucket.openDownloadStream(fileDoc._id);
    const writeStream = fs.createWriteStream(tmpPath);
    downloadStream.on('error', reject);
    writeStream.on('error', reject);
    writeStream.on('finish', resolve);
    downloadStream.pipe(writeStream);
  });
  fs.renameSync(tmpPath, romPath);
  return romPath;
}

async function initMongoStorage() {
  if (!MONGODB_URI) {
    console.log('💾 Chế độ lưu trữ: Local JSON & Disk (data/)');
    return;
  }
  mongoClient = new MongoClient(MONGODB_URI);
  await mongoClient.connect();
  mongoDb = mongoClient.db(MONGODB_DB);
  romsBucket = new GridFSBucket(mongoDb, { bucketName: 'roms' });

  const [userDocs, sessionDocs, roomDocs] = await Promise.all([
    mongoDb.collection('users').find({}).toArray(),
    mongoDb.collection('sessions').find({}).toArray(),
    mongoDb.collection('rooms').find({}).toArray(),
  ]);

  const nextUsers = {};
  for (const doc of userDocs) {
    const { _id, ...rest } = doc;
    nextUsers[_id] = rest;
  }
  users = nextUsers;

  const nextSessions = {};
  for (const doc of sessionDocs) {
    const { _id, ...rest } = doc;
    nextSessions[_id] = rest;
  }
  sessions = nextSessions;

  const nextRooms = {};
  for (const doc of roomDocs) {
    const { _id, ...rest } = doc;
    nextRooms[_id] = rest;
  }
  rooms = nextRooms;

  console.log(
    `🍃 Đã kết nối MongoDB Atlas (${MONGODB_DB}): ${userDocs.length} users, ${roomDocs.length} rooms`
  );
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password, user) {
  if (!user || !user.salt || !user.passwordHash) return false;
  const derived = crypto.scryptSync(password, user.salt, 64);
  const stored = Buffer.from(user.passwordHash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch (_) {
      out[k] = v;
    }
  }
  return out;
}

const ADMIN_USERNAME = 'nqbu';

function isAdminUser(user) {
  return Boolean(user && user.usernameLower === ADMIN_USERNAME);
}

function getAuthUserFromToken(token) {
  if (!token || typeof token !== 'string') return null;
  const sess = sessions[token];
  if (!sess) return null;
  const user = users[sess.usernameLower];
  if (!user) return null;
  return {
    username: user.username,
    usernameLower: sess.usernameLower,
    isAdmin: sess.usernameLower === ADMIN_USERNAME,
    token,
  };
}

function getAuthUser(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const u = getAuthUserFromToken(authHeader.slice(7).trim());
    if (u) return u;
  }
  const cookies = parseCookies(req.headers.cookie);
  return getAuthUserFromToken(cookies.pokeweb_token);
}

function setSessionCookie(res, token) {
  res.setHeader(
    'Set-Cookie',
    `pokeweb_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 3600}`
  );
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'pokeweb_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

function sanitizeKey(str, fallback = 'unknown') {
  const cleaned = String(str || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);
  return cleaned || fallback;
}

function generateRoomId() {
  let id;
  do {
    id = crypto.randomBytes(3).toString('hex').toUpperCase();
  } while (rooms[id]);
  return id;
}

function detectSystemFromExt(filename) {
  const ext = path.extname(filename || '').toLowerCase();
  if (ext === '.gba') return 'gba';
  if (ext === '.nds') return 'nds';
  if (ext === '.gbc') return 'gbc';
  if (ext === '.gb') return 'gb';
  return null;
}

function defaultCoreForSystem(system) {
  if (system === 'nds') return 'desmume';
  if (system === 'gb' || system === 'gbc') return 'gambatte';
  return 'mgba';
}

function readGbaGameCode(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0xA0);
    fs.closeSync(fd);
    if (bytesRead < 16) return null;
    const code = buf.subarray(12, 16).toString('ascii').replace(/[^A-Z0-9]/g, '');
    return code.length === 4 ? code : null;
  } catch (_) {
    return null;
  }
}

// Auto-discover gSaveBlock1Ptr IWRAM offset candidates for ANY Gen 3 ROM / decomp hack
const SCAN_VERSION = 2;

function scanGbaSaveBlockCandidates(filePath) {
  const defaults = [0x5D8C, 0x5008]; // Vanilla Emerald, Vanilla FireRed/LG
  try {
    const stat = fs.statSync(filePath);
    const scanLen = Math.min(stat.size, 6 * 1024 * 1024); // First 6MB covers code + literal pools
    const buf = Buffer.alloc(scanLen);
    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, buf, 0, scanLen, 0);
    fs.closeSync(fd);

    const counts = new Map();
    for (let i = 0; i + 4 <= scanLen; i += 4) {
      const v = buf.readUInt32LE(i);
      if (v >= 0x03001000 && v < 0x03007F00 && (v & 3) === 0) {
        const off = v - 0x03000000;
        counts.set(off, (counts.get(off) || 0) + 1);
      }
    }

    // Sort purely by reference count: gSaveBlock1Ptr is almost always the #1 most-referenced IWRAM pointer
    const scored = [];
    for (const [off, count] of counts.entries()) {
      if (count < 25) continue;
      scored.push({ off, count });
    }
    scored.sort((a, b) => b.count - a.count);

    const result = [];
    for (const item of scored.slice(0, 14)) {
      if (!result.includes(item.off)) result.push(item.off);
    }
    for (const d of defaults) {
      if (!result.includes(d)) result.push(d);
    }
    return result;
  } catch (_) {
    return defaults;
  }
}

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 5 * 1024 * 1024, // 5MB for spectate frames
});

app.get('/healthz', (_req, res) => {
  res.json({ ok: true, storage: mongoDb ? 'mongodb' : 'local' });
});

// Enable crossOriginIsolated (SharedArrayBuffer) so EmulatorJS can use multi-threaded WASM cores for 60 FPS NDS
app.use((_req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  next();
});

app.use(express.json());
app.use(
  express.static(path.join(__dirname, 'public'), {
    setHeaders: (res, filePath) => {
      if (/\.(html|js|css)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-store');
      }
    },
  })
);

// Multer storage for ROM uploads (up to 512MB for NDS ROMs)
const romStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, ROMS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const base = sanitizeKey(path.basename(file.originalname, ext), 'rom');
    cb(null, `${Date.now()}-${base}${ext}`);
  },
});

const uploadRom = multer({
  storage: romStorage,
  limits: { fileSize: 512 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['.gba', '.nds', '.gb', '.gbc', '.zip'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowed.includes(ext)) {
      return cb(new Error('Chỉ hỗ trợ file ROM: .gba, .nds, .gb, .gbc, .zip'));
    }
    cb(null, true);
  },
});

// Live in-memory room state
// roomOnline: { [roomId]: Map<socketId, { socketId, playerName, joinedAt, sharingScreen }> }
const roomOnline = new Map();
// roomMessages: { [roomId]: Array<{ id, type, playerName, text, timestamp }> }
const roomMessages = new Map();
// spectators: Map<targetSocketId, Set<watcherSocketId>>
const spectators = new Map();
// watcherTarget: Map<watcherSocketId, targetSocketId>
const watcherTarget = new Map();

function getRoomUsersList(roomId) {
  const map = roomOnline.get(roomId);
  if (!map) return [];
  return Array.from(map.values()).map((u) => ({
    socketId: u.socketId,
    playerName: u.playerName,
    sharingScreen: u.sharingScreen,
    spectatorCount: spectators.get(u.socketId)?.size || 0,
    pos: u.pos || null,
  }));
}

function pushRoomMessage(roomId, msg) {
  if (!roomMessages.has(roomId)) roomMessages.set(roomId, []);
  const list = roomMessages.get(roomId);
  list.push(msg);
  if (list.length > 80) list.shift();
  return msg;
}

// ---------- Auth APIs ----------

app.get('/api/auth/me', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Chưa đăng nhập' });
  res.json({ user: { username: user.username, isAdmin: user.isAdmin } });
});

app.post('/api/auth/register', (req, res) => {
  const rawUser = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  if (!/^[a-zA-Z0-9_-]{3,20}$/.test(rawUser)) {
    return res.status(400).json({
      error: 'Tên tài khoản phải dài 3-20 ký tự (chỉ gồm chữ, số, _ hoặc -).',
    });
  }
  if (password.length < 4) {
    return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 4 ký tự.' });
  }

  const usernameLower = rawUser.toLowerCase();
  if (users[usernameLower]) {
    return res.status(409).json({ error: 'Tên tài khoản đã tồn tại!' });
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(password, salt);
  users[usernameLower] = {
    username: rawUser,
    passwordHash,
    salt,
    createdAt: Date.now(),
  };
  persistUsers();
  mongoUpsert('users', usernameLower, users[usernameLower]);

  const token = crypto.randomBytes(32).toString('hex');
  sessions[token] = { usernameLower, createdAt: Date.now() };
  persistSessions();
  mongoUpsert('sessions', token, sessions[token]);
  setSessionCookie(res, token);

  res.status(201).json({
    ok: true,
    user: { username: rawUser, isAdmin: usernameLower === ADMIN_USERNAME },
  });
});

app.post('/api/auth/login', (req, res) => {
  const rawUser = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const usernameLower = rawUser.toLowerCase();
  const user = users[usernameLower];

  if (!user || !verifyPassword(password, user)) {
    return res.status(401).json({ error: 'Sai tên tài khoản hoặc mật khẩu!' });
  }

  const token = crypto.randomBytes(32).toString('hex');
  sessions[token] = { usernameLower, createdAt: Date.now() };
  persistSessions();
  mongoUpsert('sessions', token, sessions[token]);
  setSessionCookie(res, token);

  res.json({
    ok: true,
    user: { username: user.username, isAdmin: usernameLower === ADMIN_USERNAME },
  });
});

app.post('/api/auth/logout', (req, res) => {
  const user = getAuthUser(req);
  if (user && user.token) {
    delete sessions[user.token];
    persistSessions();
    mongoDelete('sessions', user.token);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

// ---------- REST APIs ----------

app.post('/api/debug-sync', (req, res) => {
  console.log('[SYNC DEBUG]', JSON.stringify(req.body));
  res.json({ ok: true });
});

app.get('/api/rooms', (_req, res) => {
  const list = Object.values(rooms)
    .map((r) => ({
      ...r,
      onlineCount: roomOnline.get(r.id)?.size || 0,
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
  res.json(list);
});

app.get('/api/rooms/:roomId', async (req, res) => {
  const room = rooms[req.params.roomId.toUpperCase()];
  if (!room) return res.status(404).json({ error: 'Không tìm thấy phòng' });
  if (room.system === 'gba') {
    const romPath = await ensureRomOnDisk(room).catch(() => null);
    if (romPath) {
      let dirty = false;
      if (!room.gameCode) {
        const code = readGbaGameCode(romPath);
        if (code) {
          room.gameCode = code;
          dirty = true;
        }
      }
      if (!Array.isArray(room.ptrCandidates) || room.ptrCandidates.length === 0 || room.scanVersion !== SCAN_VERSION) {
        room.ptrCandidates = scanGbaSaveBlockCandidates(romPath);
        room.scanVersion = SCAN_VERSION;
        dirty = true;
      }
      if (dirty) {
        persistRooms();
        mongoUpsert('rooms', room.id, room);
      }
    }
  }
  res.json({
    ...room,
    onlineCount: roomOnline.get(room.id)?.size || 0,
    users: getRoomUsersList(room.id),
  });
});

app.post('/api/rooms', uploadRom.single('rom'), async (req, res) => {
  try {
    const authUser = getAuthUser(req);
    if (!authUser) {
      if (req.file && fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch (_) {}
      }
      return res.status(401).json({ error: 'Vui lòng đăng nhập để tạo phòng!' });
    }
    if (!isAdminUser(authUser)) {
      if (req.file && fs.existsSync(req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch (_) {}
      }
      return res.status(403).json({ error: 'Chỉ tài khoản Admin (nqbu) mới có quyền thêm ROM game!' });
    }
    const rawRomUrl = String(req.body?.romUrl || '').trim();
    if (!req.file && !rawRomUrl) {
      return res.status(400).json({ error: 'Vui lòng chọn file ROM hoặc dán link tải ROM (.nds, .gba...)' });
    }
    if (!req.file && !/^https?:\/\/.+/i.test(rawRomUrl)) {
      return res.status(400).json({ error: 'Link ROM phải bắt đầu bằng http:// hoặc https://' });
    }

    let originalName = req.file ? req.file.originalname : '';
    if (!originalName && rawRomUrl) {
      try {
        originalName = decodeURIComponent(path.basename(new URL(rawRomUrl).pathname)) || 'rom.nds';
      } catch (_) {
        originalName = 'rom.nds';
      }
    }

    const detected = detectSystemFromExt(originalName);
    const system = (req.body.system || detected || 'gba').toLowerCase();
    const validSystems = ['gba', 'nds', 'gb', 'gbc'];
    const finalSystem = validSystems.includes(system) ? system : 'gba';
    const core = req.body.core || defaultCoreForSystem(finalSystem);
    const roomName = (req.body.name || '').trim().slice(0, 60) || path.basename(originalName, path.extname(originalName));
    const createdBy = authUser.username;

    const id = generateRoomId();
    const gameCode = req.file && finalSystem === 'gba' ? readGbaGameCode(req.file.path) : null;
    const ptrCandidates = req.file && finalSystem === 'gba' ? scanGbaSaveBlockCandidates(req.file.path) : [];

    if (req.file && romsBucket) {
      try {
        await uploadRomToGridFS(req.file.path, req.file.filename);
      } catch (gridErr) {
        if (fs.existsSync(req.file.path)) {
          try { fs.unlinkSync(req.file.path); } catch (_) {}
        }
        return res.status(507).json({
          error: `Không thể lưu ROM lên MongoDB Atlas (có thể vượt quá 512MB gói Free): ${gridErr.message}`,
        });
      }
    }

    const ext = path.extname(originalName).toLowerCase() || `.${finalSystem}`;
    const romFilename = req.file
      ? req.file.filename
      : `${Date.now()}-${sanitizeKey(path.basename(originalName, ext), 'rom')}${ext}`;

    const room = {
      id,
      name: roomName,
      system: finalSystem,
      core,
      gameCode,
      ptrCandidates,
      scanVersion: SCAN_VERSION,
      romFilename,
      romOriginalName: originalName,
      romSize: req.file ? req.file.size : 0,
      romUrl: req.file ? null : rawRomUrl,
      createdBy,
      createdAt: Date.now(),
    };

    rooms[id] = room;
    persistRooms();
    await mongoUpsert('rooms', id, room);

    res.status(201).json(room);
  } catch (err) {
    console.error('Create room error:', err);
    res.status(500).json({ error: err.message || 'Lỗi tạo phòng' });
  }
});

app.delete('/api/rooms/:roomId', async (req, res) => {
  const authUser = getAuthUser(req);
  if (!authUser) return res.status(401).json({ error: 'Vui lòng đăng nhập!' });
  if (!isAdminUser(authUser)) {
    return res.status(403).json({ error: 'Chỉ tài khoản Admin (nqbu) mới có quyền xóa phòng!' });
  }
  const id = req.params.roomId.toUpperCase();
  const room = rooms[id];
  if (!room) return res.status(404).json({ error: 'Không tìm thấy phòng' });

  const romPath = path.join(ROMS_DIR, room.romFilename);
  if (fs.existsSync(romPath)) {
    try { fs.unlinkSync(romPath); } catch (_) {}
  }

  const saveDir = path.join(SAVES_DIR, id);
  if (fs.existsSync(saveDir)) {
    try { fs.rmSync(saveDir, { recursive: true, force: true }); } catch (_) {}
  }

  delete rooms[id];
  persistRooms();
  roomMessages.delete(id);

  if (mongoDb) {
    await deleteRomFromGridFS(room.romFilename).catch(() => {});
    await mongoDb.collection('saves').deleteMany({ roomId: id }).catch(() => {});
    await mongoDelete('rooms', id);
  }

  io.to(id).emit('room_deleted', { roomId: id });
  res.json({ ok: true });
});

app.get('/api/roms/:roomId', async (req, res) => {
  const room = rooms[req.params.roomId.toUpperCase()];
  if (!room) return res.status(404).json({ error: 'Không tìm thấy phòng' });
  const romPath = await ensureRomOnDisk(room).catch(() => null);
  if (!romPath || !fs.existsSync(romPath)) {
    return res.status(404).json({ error: 'File ROM không còn tồn tại trên server' });
  }
  res.setHeader('Cache-Control', 'public, max-age=604800');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(room.romOriginalName)}"`);
  res.sendFile(romPath);
});

// Cloud Save endpoints (raw binary, strictly tied to authenticated account)
app.get('/api/saves/:roomId/:playerName', async (req, res) => {
  const authUser = getAuthUser(req);
  if (!authUser) return res.status(401).json({ error: 'Chưa đăng nhập' });
  const roomId = sanitizeKey(req.params.roomId.toUpperCase());
  const playerKey = sanitizeKey(authUser.username.toLowerCase());
  const savePath = path.join(SAVES_DIR, roomId, `${playerKey}.sav`);

  if (!fs.existsSync(savePath) && mongoDb) {
    const doc = await mongoDb.collection('saves').findOne({ _id: `${roomId}:${playerKey}` }).catch(() => null);
    if (doc && doc.data) {
      const buf = Buffer.isBuffer(doc.data) ? doc.data : Buffer.from(doc.data.buffer || doc.data);
      fs.mkdirSync(path.join(SAVES_DIR, roomId), { recursive: true });
      fs.writeFileSync(savePath, buf);
      res.setHeader('X-Save-Updated', String(doc.updatedAt || Date.now()));
      res.setHeader('Content-Type', 'application/octet-stream');
      return res.send(buf);
    }
  }

  if (!fs.existsSync(savePath)) {
    return res.status(404).json({ error: 'Chưa có Cloud Save' });
  }
  const stat = fs.statSync(savePath);
  res.setHeader('X-Save-Updated', String(stat.mtimeMs));
  res.setHeader('Content-Type', 'application/octet-stream');
  res.sendFile(savePath);
});

app.post(
  '/api/saves/:roomId/:playerName',
  express.raw({ type: 'application/octet-stream', limit: '16mb' }),
  async (req, res) => {
    const authUser = getAuthUser(req);
    if (!authUser) return res.status(401).json({ error: 'Chưa đăng nhập' });
    const roomId = sanitizeKey(req.params.roomId.toUpperCase());
    if (!rooms[roomId]) return res.status(404).json({ error: 'Không tìm thấy phòng' });
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'Dữ liệu save rỗng' });
    }

    const playerKey = sanitizeKey(authUser.username.toLowerCase());
    const roomSaveDir = path.join(SAVES_DIR, roomId);
    fs.mkdirSync(roomSaveDir, { recursive: true });
    const savePath = path.join(roomSaveDir, `${playerKey}.sav`);
    fs.writeFileSync(savePath, req.body);

    const updatedAt = Date.now();
    if (mongoDb) {
      await mongoDb
        .collection('saves')
        .updateOne(
          { _id: `${roomId}:${playerKey}` },
          {
            $set: {
              _id: `${roomId}:${playerKey}`,
              roomId,
              playerKey,
              data: new Binary(req.body),
              updatedAt,
            },
          },
          { upsert: true }
        )
        .catch((err) => console.error('[MongoDB] Save upsert error:', err.message));
    }

    res.json({
      ok: true,
      bytes: req.body.length,
      updatedAt,
    });
  }
);

// Multer error handler
app.use((err, _req, res, _next) => {
  if (err) {
    return res.status(400).json({ error: err.message || 'Lỗi upload file' });
  }
});

// ---------- Socket.IO Multiplayer ----------

function stopSpectating(watcherId) {
  const prevTarget = watcherTarget.get(watcherId);
  if (!prevTarget) return;
  watcherTarget.delete(watcherId);
  const set = spectators.get(prevTarget);
  if (set) {
    set.delete(watcherId);
    io.to(prevTarget).emit('spectator_count', { count: set.size });
    io.to(prevTarget).emit('rtc_watcher_left', { watcherId });
    if (set.size === 0) spectators.delete(prevTarget);
  }
}

io.on('connection', (socket) => {
  let currentRoomId = null;
  let currentPlayerName = null;

  function getSocketAuthUser() {
    const cookies = parseCookies(socket.handshake.headers.cookie);
    return getAuthUserFromToken(cookies.pokeweb_token || socket.handshake.auth?.token);
  }

  socket.on('join_room', ({ roomId }) => {
    const authUser = getSocketAuthUser();
    if (!authUser) {
      socket.emit('room_error', { message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại!' });
      return;
    }
    const id = String(roomId || '').toUpperCase();
    const room = rooms[id];
    if (!room) {
      socket.emit('room_error', { message: 'Phòng không tồn tại hoặc đã bị xóa.' });
      return;
    }

    // Leave previous room if any
    if (currentRoomId) {
      socket.leave(currentRoomId);
      const prevMap = roomOnline.get(currentRoomId);
      if (prevMap) prevMap.delete(socket.id);
      io.to(currentRoomId).emit('room_users', getRoomUsersList(currentRoomId));
    }

    currentRoomId = id;
    currentPlayerName = authUser.username;
    socket.join(id);

    if (!roomOnline.has(id)) roomOnline.set(id, new Map());
    roomOnline.get(id).set(socket.id, {
      socketId: socket.id,
      playerName: currentPlayerName,
      joinedAt: Date.now(),
      sharingScreen: true,
    });

    socket.emit('chat_history', roomMessages.get(id) || []);
    if (room.calibratedHint) {
      socket.emit('world_calibrated_hint', room.calibratedHint);
    }
    // Send existing players' overworld positions
    const snapshot = [];
    for (const u of roomOnline.get(id).values()) {
      if (u.socketId !== socket.id && u.pos) {
        snapshot.push({ socketId: u.socketId, playerName: u.playerName, pos: u.pos });
      }
    }
    socket.emit('world_snapshot', snapshot);

    const sysMsg = pushRoomMessage(id, {
      id: crypto.randomUUID(),
      type: 'system',
      text: `${currentPlayerName} đã vào phòng.`,
      timestamp: Date.now(),
    });
    io.to(id).emit('chat_message', sysMsg);
    io.to(id).emit('room_users', getRoomUsersList(id));
  });

  socket.on('chat_message', ({ text }) => {
    if (!currentRoomId || !currentPlayerName) return;
    const cleanText = String(text || '').trim().slice(0, 400);
    if (!cleanText) return;

    const msg = pushRoomMessage(currentRoomId, {
      id: crypto.randomUUID(),
      type: 'user',
      playerName: currentPlayerName,
      socketId: socket.id,
      text: cleanText,
      timestamp: Date.now(),
    });
    io.to(currentRoomId).emit('chat_message', msg);
  });

  socket.on('save_notify', () => {
    if (!currentRoomId || !currentPlayerName) return;
    const msg = pushRoomMessage(currentRoomId, {
      id: crypto.randomUUID(),
      type: 'system',
      text: `💾 ${currentPlayerName} vừa đồng bộ Cloud Save.`,
      timestamp: Date.now(),
    });
    io.to(currentRoomId).emit('chat_message', msg);
  });

  socket.on('toggle_screen_share', ({ enabled }) => {
    if (!currentRoomId) return;
    const user = roomOnline.get(currentRoomId)?.get(socket.id);
    if (!user) return;
    user.sharingScreen = Boolean(enabled);
    if (user.sharingScreen) {
      const watchers = spectators.get(socket.id);
      if (watchers) {
        for (const watcherId of watchers) {
          socket.emit('rtc_watcher_joined', { watcherId });
        }
      }
    }
    io.to(currentRoomId).emit('room_users', getRoomUsersList(currentRoomId));
  });

  socket.on('spectate_start', ({ targetSocketId }) => {
    stopSpectating(socket.id);
    if (!currentRoomId || !targetSocketId || targetSocketId === socket.id) return;

    const targetUser = roomOnline.get(currentRoomId)?.get(targetSocketId);
    if (!targetUser) return;

    watcherTarget.set(socket.id, targetSocketId);
    if (!spectators.has(targetSocketId)) spectators.set(targetSocketId, new Set());
    const set = spectators.get(targetSocketId);
    set.add(socket.id);

    io.to(targetSocketId).emit('spectator_count', { count: set.size });
    io.to(targetSocketId).emit('rtc_watcher_joined', { watcherId: socket.id });
    io.to(currentRoomId).emit('room_users', getRoomUsersList(currentRoomId));
  });

  socket.on('rtc_signal', ({ to, signal }) => {
    if (!currentRoomId || !to || !signal) return;
    const targetUser = roomOnline.get(currentRoomId)?.get(to);
    if (!targetUser) return;
    io.to(to).emit('rtc_signal', { from: socket.id, signal });
  });

  socket.on('rtc_fallback_start', ({ targetSocketId }) => {
    if (!currentRoomId || !targetSocketId) return;
    const targetUser = roomOnline.get(currentRoomId)?.get(targetSocketId);
    if (!targetUser) return;
    io.to(targetSocketId).emit('rtc_fallback_enable');
  });

  socket.on('spectate_stop', () => {
    stopSpectating(socket.id);
    if (currentRoomId) {
      io.to(currentRoomId).emit('room_users', getRoomUsersList(currentRoomId));
    }
  });

  socket.on('screen_frame', ({ image }) => {
    const watchers = spectators.get(socket.id);
    if (!watchers || watchers.size === 0 || !image) return;
    for (const watcherId of watchers) {
      io.to(watcherId).emit('spectate_frame', {
        fromSocketId: socket.id,
        playerName: currentPlayerName,
        image,
      });
    }
  });

  // Overworld Shared World Sync (position, map, inOverworld & live sprite)
  socket.on('player_pos', (pos) => {
    if (!currentRoomId || !pos || typeof pos !== 'object') return;
    const user = roomOnline.get(currentRoomId)?.get(socket.id);
    if (!user) return;
    const hasNewSprite = typeof pos.sprite === 'string' && pos.sprite.length > 0 && pos.sprite.length < 12000;
    const spriteToStore = hasNewSprite ? pos.sprite : (user.pos?.sprite || null);
    const cleanPos = {
      mapGroup: Number(pos.mapGroup) || 0,
      mapNum: Number(pos.mapNum) || 0,
      x: Number(pos.x) || 0,
      y: Number(pos.y) || 0,
      subX: Number.isFinite(Number(pos.subX)) ? Number(pos.subX) : (Number(pos.x) || 0),
      subY: Number.isFinite(Number(pos.subY)) ? Number(pos.subY) : (Number(pos.y) || 0),
      dir: Number(pos.dir) || 1,
      inOverworld: pos.inOverworld !== false,
      sprite: spriteToStore,
      spriteKey: typeof pos.spriteKey === 'string' ? pos.spriteKey : (user.pos?.spriteKey || ''),
      spriteW: Number(pos.spriteW) || user.pos?.spriteW || 16,
      spriteH: Number(pos.spriteH) || user.pos?.spriteH || 32,
      updatedAt: Date.now(),
    };
    const prevMap = user.pos ? `${user.pos.mapGroup}:${user.pos.mapNum}` : '';
    const nextMap = `${cleanPos.mapGroup}:${cleanPos.mapNum}`;
    if (!user.pos || user.pos.x !== cleanPos.x || user.pos.y !== cleanPos.y || prevMap !== nextMap || user.pos.inOverworld !== cleanPos.inOverworld) {
      console.log(`[POS] ${currentPlayerName} map=${nextMap} x=${cleanPos.x} y=${cleanPos.y} ow=${cleanPos.inOverworld} sprite=${cleanPos.sprite ? cleanPos.sprite.length : 0}`);
    }
    user.pos = cleanPos;

    // Only include heavy sprite PNG in broadcast when it actually changed
    const broadcastPos = hasNewSprite
      ? cleanPos
      : { ...cleanPos, sprite: undefined };

    socket.to(currentRoomId).emit('player_pos_update', {
      socketId: socket.id,
      playerName: currentPlayerName,
      pos: broadcastPos,
    });

    if (prevMap !== nextMap) {
      io.to(currentRoomId).emit('room_users', getRoomUsersList(currentRoomId));
    }
  });

  socket.on('world_calibrated', (hint) => {
    if (!currentRoomId || !hint || typeof hint !== 'object') return;
    const room = rooms[currentRoomId];
    if (!room) return;
    room.calibratedHint = {
      mode: hint.mode === 'static' ? 'static' : 'ptr',
      addr: Number(hint.addr) || 0,
    };
    persistRooms();
    mongoUpsert('rooms', room.id, room);
    socket.to(currentRoomId).emit('world_calibrated_hint', room.calibratedHint);
  });

  socket.on('disconnect', () => {
    stopSpectating(socket.id);

    // Notify anyone who was spectating this disconnected socket
    const myWatchers = spectators.get(socket.id);
    if (myWatchers) {
      for (const w of myWatchers) {
        watcherTarget.delete(w);
        io.to(w).emit('spectate_ended', { targetSocketId: socket.id });
      }
      spectators.delete(socket.id);
    }

    if (currentRoomId) {
      const map = roomOnline.get(currentRoomId);
      if (map) {
        map.delete(socket.id);
        if (map.size === 0) roomOnline.delete(currentRoomId);
      }
      const sysMsg = pushRoomMessage(currentRoomId, {
        id: crypto.randomUUID(),
        type: 'system',
        text: `${currentPlayerName} đã rời phòng.`,
        timestamp: Date.now(),
      });
      io.to(currentRoomId).emit('player_left_world', { socketId: socket.id });
      io.to(currentRoomId).emit('chat_message', sysMsg);
      io.to(currentRoomId).emit('room_users', getRoomUsersList(currentRoomId));
    }
  });
});

initMongoStorage()
  .then(() => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`\n🎮 PokeWeb Online Server đang chạy tại: http://localhost:${PORT}\n`);
    });
  })
  .catch((err) => {
    console.error('❌ Lỗi kết nối MongoDB Atlas:', err);
    process.exit(1);
  });
