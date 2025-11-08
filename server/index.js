const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const crypto = require('crypto');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// ========== CONFIGURATION ==========
const PORT = process.env.PORT || 3000;
const VALID_TOKENS = {
  '12345': crypto.createHash('sha256').update('12345').digest('hex'),
  'secret-token': crypto.createHash('sha256').update('secret-token').digest('hex'),
  'demo-token': crypto.createHash('sha256').update('demo-token').digest('hex')
};

// Règles de sécurité
const SECURITY_RULES = {
  MAX_ITEMS_PER_USER: 50,        // Règle 1: Limitation par utilisateur
  MAX_ITEM_LENGTH: 500,          // Règle 2: Limitation taille content
  RATE_LIMIT_WINDOW: 10000,      // Règle 3: Rate limiting (10s)
  RATE_LIMIT_MAX_ACTIONS: 20     // Max 20 actions en 10s
};

// ========== SQLITE DATABASE ==========
const db = new sqlite3.Database('./collabboard.db', (err) => {
  if (err) {
    console.error('❌ Erreur SQLite:', err);
  } else {
    console.log('✅ SQLite connecté');
    initDatabase();
  }
});

function initDatabase() {
  // Table items avec CRDT LWW (Last-Write-Wins)
  db.run(`
      CREATE TABLE IF NOT EXISTS items (
                                           id TEXT PRIMARY KEY,
                                           room TEXT NOT NULL,
                                           content TEXT NOT NULL,
                                           author TEXT NOT NULL,
                                           timestamp INTEGER NOT NULL,
                                           deleted INTEGER DEFAULT 0,
                                           lww_timestamp INTEGER NOT NULL,
                                           lww_site TEXT NOT NULL
      )
  `);

  // Table pour les sessions utilisateurs
  db.run(`
      CREATE TABLE IF NOT EXISTS sessions (
                                              socket_id TEXT PRIMARY KEY,
                                              pseudo TEXT NOT NULL,
                                              room TEXT NOT NULL,
                                              token_hash TEXT NOT NULL,
                                              connected_at INTEGER NOT NULL,
                                              last_action INTEGER NOT NULL,
                                              session_token TEXT NOT NULL UNIQUE
      )
  `);

  // Table pour mapper pseudo+room+token → session persistante
  db.run(`
      CREATE TABLE IF NOT EXISTS user_sessions (
                                                   id INTEGER PRIMARY KEY AUTOINCREMENT,
                                                   pseudo TEXT NOT NULL,
                                                   room TEXT NOT NULL,
                                                   token_hash TEXT NOT NULL,
                                                   session_token TEXT NOT NULL UNIQUE,
                                                   created_at INTEGER NOT NULL,
                                                   last_seen INTEGER NOT NULL,
                                                   UNIQUE(pseudo, room, token_hash)
          )
  `);

  // Table pour le monitoring
  db.run(`
      CREATE TABLE IF NOT EXISTS sync_logs (
                                               id INTEGER PRIMARY KEY AUTOINCREMENT,
                                               timestamp INTEGER NOT NULL,
                                               event_type TEXT NOT NULL,
                                               room TEXT NOT NULL,
                                               user TEXT NOT NULL,
                                               details TEXT
      )
  `);

  console.log('✅ Tables SQLite initialisées');
}

// ========== DONNÉES EN MÉMOIRE ==========
const rooms = new Map(); // room -> { users: Set, crdtSet: Map }
const users = new Map(); // socketId -> { pseudo, room, tokenHash, authenticated, actionCount, lastReset }
let eventsCounter = 0;
let eventsPerMinute = 0;
let totalLatency = 0;
let latencyCount = 0;

// ========== CRDT LWW-Element-Set Implementation ==========
class LWWElementSet {
  constructor() {
    this.addSet = new Map(); // id -> { timestamp, site }
    this.removeSet = new Map(); // id -> { timestamp, site }
  }

  add(id, timestamp, site) {
    const current = this.addSet.get(id);
    if (!current || timestamp > current.timestamp ||
      (timestamp === current.timestamp && site > current.site)) {
      this.addSet.set(id, { timestamp, site });
      this.logSync('add', id, timestamp, site);
    }
  }

  remove(id, timestamp, site) {
    const current = this.removeSet.get(id);
    if (!current || timestamp > current.timestamp ||
      (timestamp === current.timestamp && site > current.site)) {
      this.removeSet.set(id, { timestamp, site });
      this.logSync('remove', id, timestamp, site);
    }
  }

  exists(id) {
    const addEntry = this.addSet.get(id);
    const removeEntry = this.removeSet.get(id);

    if (!addEntry) return false;
    if (!removeEntry) return true;

    // LWW: compare timestamps
    if (removeEntry.timestamp > addEntry.timestamp) return false;
    if (removeEntry.timestamp < addEntry.timestamp) return true;

    // If equal timestamps, use site ID as tiebreaker
    return addEntry.site > removeEntry.site;
  }

  getAll() {
    const result = [];
    for (const id of this.addSet.keys()) {
      if (this.exists(id)) {
        result.push(id);
      }
    }
    return result;
  }

  logSync(operation, id, timestamp, site) {
    console.log(`🔄 CRDT ${operation}: ${id} at ${timestamp} by ${site}`);
  }

  merge(other) {
    // Merge add sets
    for (const [id, entry] of other.addSet) {
      this.add(id, entry.timestamp, entry.site);
    }

    // Merge remove sets
    for (const [id, entry] of other.removeSet) {
      this.remove(id, entry.timestamp, entry.site);
    }
  }
}

// ========== MONITORING ==========
setInterval(() => {
  eventsPerMinute = eventsCounter;
  eventsCounter = 0;
  const avgLatency = latencyCount > 0 ? (totalLatency / latencyCount).toFixed(2) : 0;
  console.log(`📊 Events/min: ${eventsPerMinute} | Avg Latency: ${avgLatency}ms`);
  totalLatency = 0;
  latencyCount = 0;
}, 60000);

setInterval(() => {
  console.log('\n========== STATUS SERVEUR ==========');
  console.log(`👥 Connexions actives: ${users.size}`);
  console.log(`🚪 Rooms actives: ${rooms.size}`);
  console.log(`📈 Events/min: ${eventsPerMinute}`);
  rooms.forEach((roomData, roomName) => {
    console.log(`  📁 Room "${roomName}": ${roomData.users.size} users, ${roomData.crdtSet.getAll().length} items`);
  });
  console.log('====================================\n');
}, 30000);

// ========== FONCTIONS UTILITAIRES ==========
function validateToken(token) {
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  return Object.values(VALID_TOKENS).includes(hash);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function sanitizeContent(content) {
  // Règle 2: Sanitisation contre XSS
  return content
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .slice(0, SECURITY_RULES.MAX_ITEM_LENGTH);
}

function checkRateLimit(socketId) {
  // Règle 3: Rate limiting
  const user = users.get(socketId);
  if (!user) return false;

  const now = Date.now();
  if (now - user.lastReset > SECURITY_RULES.RATE_LIMIT_WINDOW) {
    user.actionCount = 0;
    user.lastReset = now;
  }

  user.actionCount++;
  return user.actionCount <= SECURITY_RULES.RATE_LIMIT_MAX_ACTIONS;
}

function logSync(eventType, room, user, details) {
  const stmt = db.prepare(`
      INSERT INTO sync_logs (timestamp, event_type, room, user, details)
      VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(Date.now(), eventType, room, user, JSON.stringify(details));
  stmt.finalize();
}

function initRoom(roomName) {
  if (!rooms.has(roomName)) {
    const crdtSet = new LWWElementSet();

    // Charger les items depuis SQLite
    db.all(
      'SELECT * FROM items WHERE room = ? AND deleted = 0',
      [roomName],
      (err, rows) => {
        if (err) {
          console.error('❌ Erreur chargement items:', err);
        } else {
          rows.forEach(row => {
            crdtSet.add(row.id, row.lww_timestamp, row.lww_site);
          });
          console.log(`📦 Room "${roomName}": ${rows.length} items chargés depuis SQLite`);
        }
      }
    );

    rooms.set(roomName, {
      users: new Set(),
      crdtSet: crdtSet
    });
    console.log(`🆕 Room créée: ${roomName}`);
  }
  return rooms.get(roomName);
}

function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

function getOrCreateUserSession(pseudo, room, tokenHash, callback) {
  db.get(
    'SELECT session_token FROM user_sessions WHERE pseudo = ? AND room = ? AND token_hash = ?',
    [pseudo, room, tokenHash],
    (err, row) => {
      if (err) {
        console.error('❌ Erreur récupération session:', err);
        return callback(null);
      }

      if (row) {
        // Session existante trouvée
        db.run(
          'UPDATE user_sessions SET last_seen = ? WHERE session_token = ?',
          [Date.now(), row.session_token]
        );
        callback(row.session_token);
      } else {
        // Créer nouvelle session
        const sessionToken = generateSessionToken();
        db.run(
          `INSERT INTO user_sessions (pseudo, room, token_hash, session_token, created_at, last_seen)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [pseudo, room, tokenHash, sessionToken, Date.now(), Date.now()],
          (err) => {
            if (err) {
              console.error('❌ Erreur création session:', err);
              return callback(null);
            }
            callback(sessionToken);
          }
        );
      }
    }
  );
}

function removeUserFromRoom(socketId) {
  const user = users.get(socketId);
  if (user && user.room) {
    const room = rooms.get(user.room);
    if (room) {
      room.users.delete(user.pseudo);
      if (room.users.size === 0) {
        rooms.delete(user.room);
        console.log(`🗑️ Room supprimée: ${user.room}`);
      }
    }

    // Supprimer session socket (mais garder user_sessions pour reconnexion)
    db.run('DELETE FROM sessions WHERE socket_id = ?', [socketId]);
  }
}

// ========== ROUTES EXPRESS ==========
app.use(express.static(path.join(__dirname, '../client')));

app.get('/status', (req, res) => {
  const avgLatency = latencyCount > 0 ? (totalLatency / latencyCount).toFixed(2) : 0;

  const status = {
    timestamp: new Date().toISOString(),
    connections: users.size,
    eventsPerMinute: eventsPerMinute,
    avgLatencyMs: parseFloat(avgLatency),
    rooms: Array.from(rooms.entries()).map(([name, data]) => ({
      name,
      users: data.users.size,
      userList: Array.from(data.users),
      itemCount: data.crdtSet.getAll().length
    }))
  };
  res.json(status);
});

app.get('/logs', (req, res) => {
  db.all(
    'SELECT * FROM sync_logs ORDER BY timestamp DESC LIMIT 100',
    [],
    (err, rows) => {
      if (err) {
        res.status(500).json({ error: err.message });
      } else {
        res.json({ logs: rows });
      }
    }
  );
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../client/index.html'));
});

// ========== SOCKET.IO ==========
io.on('connection', (socket) => {
  console.log(`🔌 Nouvelle connexion: ${socket.id}`);
  const connectTime = Date.now();

  socket.on('join', ({ pseudo, room, token }) => {
    const joinStartTime = Date.now();

    // Validation du token (Sécurité: Authentification)
    if (!validateToken(token)) {
      socket.emit('error', { message: '❌ Token invalide' });
      socket.disconnect();
      return;
    }

    if (!pseudo || !room) {
      socket.emit('error', { message: '❌ Pseudo et room requis' });
      return;
    }

    const tokenHash = hashToken(token);

    // Obtenir ou créer session persistante
    getOrCreateUserSession(pseudo, room, tokenHash, (sessionToken) => {
      if (!sessionToken) {
        socket.emit('error', { message: '❌ Erreur création session' });
        return;
      }

      // Enregistrer session dans SQLite
      db.run(
        `INSERT INTO sessions (socket_id, pseudo, room, token_hash, connected_at, last_action, session_token)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [socket.id, pseudo, room, tokenHash, Date.now(), Date.now(), sessionToken]
      );

      // Enregistrer utilisateur en mémoire
      users.set(socket.id, {
        pseudo,
        room,
        tokenHash,
        sessionToken,
        authenticated: true,
        actionCount: 0,
        lastReset: Date.now()
      });

      const roomData = initRoom(room);
      roomData.users.add(pseudo);
      socket.join(room);

      console.log(`✅ ${pseudo} a rejoint la room "${room}" (session: ${sessionToken.substr(0, 8)}...)`);

      // Charger items depuis SQLite
      db.all(
        'SELECT * FROM items WHERE room = ? AND deleted = 0',
        [room],
        (err, rows) => {
          if (err) {
            console.error('❌ Erreur chargement items:', err);
            socket.emit('error', { message: 'Erreur chargement données' });
            return;
          }

          const joinLatency = Date.now() - joinStartTime;
          totalLatency += joinLatency;
          latencyCount++;

          socket.emit('init', {
            items: rows,
            users: Array.from(roomData.users),
            latency: joinLatency,
            sessionToken: sessionToken, // Envoyer au client pour stockage
            userPseudo: pseudo, // Pour identifier ses items
            crdtState: {
              addSet: Array.from(roomData.crdtSet.addSet.entries()),
              removeSet: Array.from(roomData.crdtSet.removeSet.entries())
            }
          });

          socket.to(room).emit('notification', {
            type: 'join',
            pseudo,
            message: `${pseudo} a rejoint la session`,
            users: Array.from(roomData.users),
            timestamp: Date.now()
          });

          logSync('join', room, pseudo, { socketId: socket.id, latency: joinLatency });
          eventsCounter++;
        }
      );
    });
  });

  socket.on('add-item', ({ content, timestamp, site }) => {
    const actionStartTime = Date.now();
    const user = users.get(socket.id);

    if (!user || !user.authenticated) {
      socket.emit('error', { message: '❌ Non authentifié' });
      return;
    }

    // Règle 3: Rate limiting
    if (!checkRateLimit(socket.id)) {
      socket.emit('error', { message: '⚠️ Trop de requêtes. Ralentissez!' });
      return;
    }

    // Règle 2: Sanitisation
    const sanitized = sanitizeContent(content);

    if (!sanitized || sanitized.length === 0) {
      socket.emit('error', { message: '❌ Contenu invalide' });
      return;
    }

    const roomData = rooms.get(user.room);
    if (!roomData) return;

    // Règle 1: Limitation items par utilisateur
    db.get(
      'SELECT COUNT(*) as count FROM items WHERE room = ? AND author = ? AND deleted = 0',
      [user.room, user.pseudo],
      (err, row) => {
        if (err) {
          console.error('❌ Erreur vérification limite:', err);
          return;
        }

        if (row.count >= SECURITY_RULES.MAX_ITEMS_PER_USER) {
          socket.emit('error', {
            message: `⚠️ Limite atteinte: ${SECURITY_RULES.MAX_ITEMS_PER_USER} items max par utilisateur`
          });
          return;
        }

        const id = `${user.pseudo}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        const lwwTimestamp = timestamp || Date.now();
        const lwwSite = site || socket.id;

        // CRDT: Ajouter au set
        roomData.crdtSet.add(id, lwwTimestamp, lwwSite);

        // Persister dans SQLite
        db.run(
          `INSERT INTO items (id, room, content, author, timestamp, deleted, lww_timestamp, lww_site)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
          [id, user.room, sanitized, user.pseudo, Date.now(), lwwTimestamp, lwwSite],
          (err) => {
            if (err) {
              console.error('❌ Erreur insertion item:', err);
              return;
            }

            const item = {
              id,
              room: user.room,
              content: sanitized,
              author: user.pseudo,
              timestamp: Date.now(),
              deleted: 0,
              lww_timestamp: lwwTimestamp,
              lww_site: lwwSite
            };

            const actionLatency = Date.now() - actionStartTime;
            totalLatency += actionLatency;
            latencyCount++;

            // Diffuser aux autres
            io.to(user.room).emit('item-added', {
              item,
              latency: actionLatency
            });

            logSync('add-item', user.room, user.pseudo, { id, content: sanitized, latency: actionLatency });
            eventsCounter++;
          }
        );
      }
    );
  });

  socket.on('update-item', ({ id, content, timestamp, site }) => {
    const actionStartTime = Date.now();
    const user = users.get(socket.id);

    if (!user || !user.authenticated) {
      socket.emit('error', { message: '❌ Non authentifié' });
      return;
    }

    if (!checkRateLimit(socket.id)) {
      socket.emit('error', { message: '⚠️ Trop de requêtes' });
      return;
    }

    const sanitized = sanitizeContent(content);
    const roomData = rooms.get(user.room);
    if (!roomData) return;

    const lwwTimestamp = timestamp || Date.now();
    const lwwSite = site || socket.id;

    // Vérifier que l'item existe dans le CRDT
    if (!roomData.crdtSet.exists(id)) {
      socket.emit('error', { message: '❌ Item introuvable' });
      return;
    }

    db.run(
      `UPDATE items
       SET content = ?, lww_timestamp = ?, lww_site = ?
       WHERE id = ? AND room = ? AND lww_timestamp <= ?`,
      [sanitized, lwwTimestamp, lwwSite, id, user.room, lwwTimestamp],
      function(err) {
        if (err) {
          console.error('❌ Erreur update item:', err);
          return;
        }

        if (this.changes === 0) {
          // Conflit CRDT: timestamp plus ancien, ignorer
          console.log(`⚠️ Conflit CRDT ignoré: ${id}`);
          return;
        }

        const actionLatency = Date.now() - actionStartTime;
        totalLatency += actionLatency;
        latencyCount++;

        io.to(user.room).emit('item-updated', {
          id,
          content: sanitized,
          lww_timestamp: lwwTimestamp,
          lww_site: lwwSite,
          latency: actionLatency
        });

        logSync('update-item', user.room, user.pseudo, { id, latency: actionLatency });
        eventsCounter++;
      }
    );
  });

  socket.on('delete-item', ({ id, timestamp, site }) => {
    const actionStartTime = Date.now();
    const user = users.get(socket.id);

    if (!user || !user.authenticated) {
      socket.emit('error', { message: '❌ Non authentifié' });
      return;
    }

    if (!checkRateLimit(socket.id)) {
      socket.emit('error', { message: '⚠️ Trop de requêtes' });
      return;
    }

    const roomData = rooms.get(user.room);
    if (!roomData) return;

    const lwwTimestamp = timestamp || Date.now();
    const lwwSite = site || socket.id;

    // CRDT: Marquer comme supprimé
    roomData.crdtSet.remove(id, lwwTimestamp, lwwSite);

    db.run(
      `UPDATE items
       SET deleted = 1, lww_timestamp = ?, lww_site = ?
       WHERE id = ? AND room = ?`,
      [lwwTimestamp, lwwSite, id, user.room],
      (err) => {
        if (err) {
          console.error('❌ Erreur delete item:', err);
          return;
        }

        const actionLatency = Date.now() - actionStartTime;
        totalLatency += actionLatency;
        latencyCount++;

        io.to(user.room).emit('item-deleted', {
          id,
          lww_timestamp: lwwTimestamp,
          lww_site: lwwSite,
          latency: actionLatency
        });

        logSync('delete-item', user.room, user.pseudo, { id, latency: actionLatency });
        eventsCounter++;
      }
    );
  });

  socket.on('ping', (timestamp) => {
    socket.emit('pong', { timestamp, serverTime: Date.now() });
  });

  socket.on('disconnect', () => {
    const user = users.get(socket.id);

    if (user) {
      console.log(`👋 ${user.pseudo} s'est déconnecté (mais peut se reconnecter)`);
      removeUserFromRoom(socket.id);

      const roomData = rooms.get(user.room);

      socket.to(user.room).emit('notification', {
        type: 'leave',
        pseudo: user.pseudo,
        message: `${user.pseudo} a quitté la session`,
        users: roomData ? Array.from(roomData.users) : [],
        timestamp: Date.now()
      });

      users.delete(socket.id);
      logSync('disconnect', user.room, user.pseudo, { socketId: socket.id });
      eventsCounter++;
    }

    console.log(`🔌 Déconnexion: ${socket.id}`);
  });

  // Nouvelle route : Déconnexion manuelle (logout)
  socket.on('logout', () => {
    const user = users.get(socket.id);

    if (user) {
      console.log(`🚪 ${user.pseudo} se déconnecte volontairement`);

      // Supprimer la session persistante pour un vrai logout
      db.run('DELETE FROM user_sessions WHERE session_token = ?', [user.sessionToken]);

      socket.emit('logged-out');
      socket.disconnect();
    }
  });
});

// ========== DÉMARRAGE DU SERVEUR ==========
server.listen(PORT, () => {
  console.log('\n╔═══════════════════════════════════════╗');
  console.log(`║  🚀 CollabBoard serveur démarré       ║`);
  console.log(`║  📡 Port: ${PORT}                         ║`);
  console.log(`║  🌐 URL: http://localhost:${PORT}        ║`);
  console.log(`║  📊 Status: http://localhost:${PORT}/status ║`);
  console.log(`║  📜 Logs: http://localhost:${PORT}/logs   ║`);
  console.log('╚═══════════════════════════════════════╝\n');
  console.log('🔐 Tokens valides:', Object.keys(VALID_TOKENS).join(', '));
  console.log('🛡️ Règles de sécurité:');
  console.log(`   - Max items/user: ${SECURITY_RULES.MAX_ITEMS_PER_USER}`);
  console.log(`   - Max item length: ${SECURITY_RULES.MAX_ITEM_LENGTH} chars`);
  console.log(`   - Rate limit: ${SECURITY_RULES.RATE_LIMIT_MAX_ACTIONS} actions/${SECURITY_RULES.RATE_LIMIT_WINDOW}ms`);
  console.log('');
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n👋 Arrêt du serveur...');
  db.close(() => {
    console.log('✅ SQLite fermé');
    server.close(() => {
      console.log('✅ Serveur HTTP fermé');
      process.exit(0);
    });
  });
});