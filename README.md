# 📋 CollabBoard v2 - Application Collaborative Temps Réel

Application de collaboration en temps réel permettant à plusieurs utilisateurs de gérer une liste d'items synchronisée avec persistance locale SQLite et implémentation CRDT.

## 📋 Table des matières

- [Fonctionnalités](#fonctionnalités)
- [Installation](#installation)
- [Architecture Logique](#architecture-logique)
- [Choix Technologiques](#choix-technologiques)
- [Plan de Sécurité](#plan-de-sécurité)
- [Gestion des Erreurs](#gestion-des-erreurs)
- [Monitoring](#monitoring)
- [CRDT Implementation](#crdt-implementation)
- [Limites et Améliorations](#limites-et-améliorations)

---

## 🎯 Fonctionnalités

### Fonctionnalités Principales
- ✅ **Liste d'items synchronisée** : Ajout, modification, suppression en temps réel
- ✅ **WebSocket (Socket.IO)** : Communication bidirectionnelle temps réel
- ✅ **SQLite local** : Persistance des données sur disque
- ✅ **Authentification** : Pseudo + token hashé (SHA-256)
- ✅ **Session persistante** : Reconnexion automatique avec conservation des permissions
- ✅ **Édition sélective** : Seul l'auteur peut modifier/supprimer ses notes
- ✅ **Reconnexion automatique** : Gestion intelligente des déconnexions
- ✅ **Monitoring complet** : Latence, connexions, événements, logs
- ✅ **Rooms isolées** : Espaces de travail séparés

### Sécurité (≥3 règles)
1. **Limitation par utilisateur** : Max 50 items par utilisateur
2. **Validation et sanitisation** : Protection XSS, limite 500 caractères
3. **Rate limiting** : Max 20 actions/10 secondes par utilisateur
4. **Token hashé** : SHA-256 côté serveur, jamais en clair
5. **Validation serveur** : Toutes les actions vérifiées côté serveur

### Bonus (CRDT)
- ✅ **LWW-Element-Set** : CRDT (Conflict-free Replicated Data Type)
- ✅ **Logs de synchronisation** : Visualisation des opérations CRDT

---

## 🚀 Installation

### Prérequis
- Node.js 14+
- npm ou yarn

### Installation rapide

```bash
# Cloner le projet
git clone <repository-url>
cd collabboard

# Installer les dépendances
npm install

# Démarrer le serveur
npm start
```

### Dépendances requises

```json
{
   "dependencies": {
      "express": "^4.18.2",
      "socket.io": "^4.6.1",
      "sqlite3": "^5.1.6"
   }
}
```

### Premier démarrage

1. **Lancer le serveur**
   ```bash
   node server/index.js
   ```

2. **Accéder à l'application**
   - URL: `http://localhost:3000`
   - Status: `http://localhost:3000/status`
   - Logs: `http://localhost:3000/logs`

3. **Se connecter**
   - Pseudo: Votre nom
   - Room: `test` (ou créez-en une)
   - Token: `12345` (ou `secret-token`, `demo-token`)

4. **Tester la synchronisation**
   - Ouvrir 2+ onglets
   - Ajouter/modifier/supprimer des items
   - Observer la synchronisation instantanée

---

## 🏗️ Architecture Logique

### Vue d'ensemble

```
┌─────────────────────────────────────────┐
│           CLIENT (Browser)              │
│  ┌───────────────────────────────────┐  │
│  │  Interface Web (HTML/CSS/JS)      │  │
│  │  - Liste d'items                  │  │
│  │  - Formulaire d'ajout             │  │
│  │  - Monitoring temps réel          │  │
│  │  - Bouton déconnexion             │  │
│  └─────────────┬─────────────────────┘  │
│                │                         │
│  ┌─────────────▼─────────────────────┐  │
│  │  LocalStorage                     │  │
│  │  - Credentials (pseudo/room/token)│  │
│  │  - Session token                  │  │
│  └─────────────┬─────────────────────┘  │
│                │ WebSocket               │
│                ▼                         │
│  ┌───────────────────────────────────┐  │
│  │  Socket.IO Client                 │  │
│  │  - Connexion/Reconnexion auto     │  │
│  │  - Gestion événements             │  │
│  │  - Mesure latence (ping/pong)     │  │
│  └───────────────────────────────────┘  │
└─────────────────────────────────────────┘
                 │
                 │ WebSocket
                 ▼
┌─────────────────────────────────────────┐
│        SERVEUR (Node.js)                │
│  ┌───────────────────────────────────┐  │
│  │     Express HTTP Server           │  │
│  │  - Routes: /, /status, /logs      │  │
│  └─────────────┬─────────────────────┘  │
│                │                         │
│  ┌─────────────▼─────────────────────┐  │
│  │     Socket.IO Server              │  │
│  │  - Gestion des rooms              │  │
│  │  - Authentication (token SHA-256) │  │
│  │  - Session management             │  │
│  │  - Broadcasting événements        │  │
│  │  - Rate limiting                  │  │
│  └─────────────┬─────────────────────┘  │
│                │                         │
│  ┌─────────────▼─────────────────────┐  │
│  │     CRDT LWW-Element-Set          │  │
│  │  - Résolution conflits            │  │
│  │  - Timestamps + Site ID           │  │
│  │  - Add/Remove sets                │  │
│  └─────────────┬─────────────────────┘  │
│                │                         │
│                ▼                         │
│  ┌───────────────────────────────────┐  │
│  │     SQLite Database               │  │
│  │  Tables:                          │  │
│  │  - items (persistance items)      │  │
│  │  - sessions (sockets actifs)      │  │
│  │  - user_sessions (persistantes)   │  │
│  │  - sync_logs (monitoring)         │  │
│  └───────────────────────────────────┘  │
└─────────────────────────────────────────┘
```

### Flux de données (Reconnexion)

```
1. User ferme navigateur / perd connexion
2. Serveur: session socket supprimée
3. Serveur: user_sessions CONSERVÉE ✅
4. User rouvre navigateur
5. Client: credentials en localStorage
6. Client: Propose auto-reconnexion
7. Client: emit('join', {pseudo, room, token})
8. Serveur: 
   - Hash token
   - Cherche user_sessions(pseudo, room, token_hash)
   - Trouve session existante ✅
   - Retourne session_token
9. Client: 
   - Reçoit items + session_token
   - Identifie ses items (author === pseudo)
   - Affiche boutons Modifier/Supprimer sur SES items uniquement
10. ✅ User retrouve ses notes éditables
```

### Flux de données (Ajout d'item)

```
1. User tape dans input → Clique "Ajouter"
2. Client: emit('add-item', {content, timestamp, site})
3. Serveur: 
   - Valide authentification
   - Check rate limiting
   - Sanitise content
   - Check limite items/user
   - CRDT.add(id, timestamp, site)
   - INSERT INTO items
   - emit('item-added') → tous clients room
4. Clients reçoivent: 
   - Ajoutent item à items Map
   - Re-render liste
   - Affichent indicateur sync
```

---

## 🔧 Choix Technologiques

### 1. **Socket.IO vs WebSocket natif**

**Choix : Socket.IO** ✅

**Raisons :**
- ✅ Fallback automatique (polling si WebSocket indisponible)
- ✅ Reconnexion automatique native
- ✅ Gestion des rooms intégrée
- ✅ Broadcasting simplifié (`io.to(room).emit()`)
- ✅ Plus rapide à développer
- ✅ Meilleure compatibilité navigateurs

**Alternative rejetée : WebSocket natif**
- ❌ Nécessite implémentation manuelle reconnexion
- ❌ Pas de gestion rooms native
- ❌ Plus de code boilerplate

---

### 2. **SQLite vs autres BDD**

**Choix : SQLite** ✅

**Raisons :**
- ✅ Persistance locale (fichier unique)
- ✅ Zero configuration
- ✅ Aucune dépendance externe
- ✅ Performance excellente pour petites/moyennes données
- ✅ ACID compliant
- ✅ Transactions natives

**Alternatives rejetées :**
- **PostgreSQL/MySQL** : ❌ Trop lourd, nécessite serveur séparé
- **MongoDB** : ❌ Overhead inutile pour structure simple
- **En mémoire seul** : ❌ Perte de données au redémarrage

---

### 3. **CRDT LWW-Element-Set**

**Choix : Last-Write-Wins Element Set** ✅

**Raisons :**
- ✅ Simple à implémenter
- ✅ Résolution automatique des conflits
- ✅ Pas besoin de coordination centrale
- ✅ Convergence garantie
- ✅ Timestamps + Site ID pour départager

**Fonctionnement :**
```javascript
class LWWElementSet {
   addSet = new Map();    // id -> {timestamp, site}
   removeSet = new Map(); // id -> {timestamp, site}

   exists(id) {
      // Compare timestamps : plus récent gagne
      // Si égalité : site ID comme tie-breaker
   }
}
```

**Alternatives rejetées :**
- **G-Counter** : ❌ Trop simple (compteur uniquement)
- **OR-Set** : ❌ Plus complexe, nécessite tombstones
- **RGA** : ❌ Trop complexe pour liste simple

---

### 4. **Authentification Token + SHA-256**

**Choix : Token simple hashé + Session persistante** ✅

**Raisons :**
- ✅ Simple et rapide à implémenter
- ✅ SHA-256 = hash sécurisé
- ✅ Validation côté serveur obligatoire
- ✅ **Session persistante** : User retrouve ses notes après reconnexion
- ✅ Suffisant pour scope projet (pas de données sensibles)

**Architecture Sessions :**
```javascript
// Table user_sessions : persistante (survit aux déconnexions)
{
   pseudo: 'Alice',
           room: 'test',
        token_hash: 'abc123...',
        session_token: 'xyz789...',  // Identifie la session
        created_at: 1699354800000,
        last_seen: 1699354900000
}

// Table sessions : éphémère (socket actif uniquement)
{
   socket_id: 'socket-123',
           pseudo: 'Alice',
        room: 'test',
        session_token: 'xyz789...',  // Référence user_sessions
        connected_at: 1699354800000
}

// Lors d'une reconnexion :
1. Client envoie : {pseudo, room, token}
2. Serveur hash token
3. Cherche user_sessions(pseudo, room, token_hash)
4. Si existe : retourne session_token ✅
5. Client sait que c'est SA session
6. Peut modifier/supprimer SES items
```

**Code :**
```javascript
// Serveur : Obtenir ou créer session
function getOrCreateUserSession(pseudo, room, tokenHash, callback) {
   db.get(
           'SELECT session_token FROM user_sessions WHERE pseudo = ? AND room = ? AND token_hash = ?',
           [pseudo, room, tokenHash],
           (err, row) => {
              if (row) {
                 // Session existante ✅
                 callback(row.session_token);
              } else {
                 // Nouvelle session
                 const sessionToken = crypto.randomBytes(32).toString('hex');
                 db.run(
                         'INSERT INTO user_sessions (pseudo, room, token_hash, session_token, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)',
                         [pseudo, room, tokenHash, sessionToken, Date.now(), Date.now()],
                         () => callback(sessionToken)
                 );
              }
           }
   );
}

// Client : Vérifier ownership
const isMyItem = item.author === currentUser;
if (isMyItem) {
   // Afficher boutons Modifier/Supprimer
}
```

**Production réelle nécessiterait :**
- ⚠️ JWT (JSON Web Tokens)
- ⚠️ HTTPS obligatoire
- ⚠️ Refresh tokens
- ⚠️ Salt + bcrypt

---

### 5. **Rate Limiting en mémoire**

**Choix : Compteur par utilisateur** ✅

**Raisons :**
- ✅ Simple et efficace
- ✅ Pas de dépendance externe
- ✅ Reset automatique toutes les 10s

**Code :**
```javascript
const user = {
  actionCount: 0,
  lastReset: Date.now()
};

if (now - user.lastReset > 10000) {
  user.actionCount = 0;
  user.lastReset = now;
}

user.actionCount++;
if (user.actionCount > 20) {
  return error('Trop de requêtes');
}
```

---

## 🔒 Plan de Sécurité

### Règle 1 : Limitation par Utilisateur

**Problème :** Spam, DoS par création massive d'items

**Solution :**
```javascript
const MAX_ITEMS_PER_USER = 50;

// Vérification avant ajout
db.get('SELECT COUNT(*) FROM items WHERE author = ?', [user], (err, row) => {
  if (row.count >= MAX_ITEMS_PER_USER) {
    return error('Limite atteinte');
  }
});
```

**Impact :**
- ✅ Protection contre spam
- ✅ Équité entre utilisateurs
- ✅ Limitation croissance DB

---

### Règle 2 : Validation et Sanitisation

**Problème :** XSS, injection, contenu malveillant

**Solution :**
```javascript
const MAX_ITEM_LENGTH = 500;

function sanitizeContent(content) {
  return content
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .slice(0, MAX_ITEM_LENGTH);
}

// Côté client aussi
const escaped = text.replace(/[&<>"']/g, m => map[m]);
```

**Protection contre :**
- ✅ XSS (Cross-Site Scripting)
- ✅ HTML injection
- ✅ Contenu trop long → crash

---

### Règle 3 : Rate Limiting

**Problème :** Flood, DoS, abus API

**Solution :**
```javascript
const RATE_LIMIT = {
  WINDOW: 10000,      // 10 secondes
  MAX_ACTIONS: 20     // 20 actions max
};

function checkRateLimit(socketId) {
  const user = users.get(socketId);
  
  if (now - user.lastReset > WINDOW) {
    user.actionCount = 0;
    user.lastReset = now;
  }
  
  user.actionCount++;
  return user.actionCount <= MAX_ACTIONS;
}
```

**Impact :**
- ✅ Protection flood
- ✅ Limitation charge serveur
- ✅ Équitable pour tous

---

### Règle 4 : Token Hashé (Bonus)

**Problème :** Tokens en clair dans code/DB

**Solution :**
```javascript
// Jamais de token en clair
const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

// Stockage uniquement du hash
users.set(socketId, { tokenHash });
```

---

### Règle 5 : Validation Serveur Systématique (Bonus)

**Principe :** Never trust the client

**Implémentation :**
```javascript
socket.on('add-item', (data) => {
  // 1. Auth check
  if (!user.authenticated) return error();
  
  // 2. Rate limit
  if (!checkRateLimit()) return error();
  
  // 3. Sanitize
  const clean = sanitizeContent(data.content);
  
  // 4. Validate length
  if (!clean || clean.length === 0) return error();
  
  // 5. Check limits
  if (userItemCount >= MAX) return error();
  
  // 6. Process
  // ...
});
```

---

## 🚨 Gestion des Erreurs

### 1. Erreurs Réseau

**Problème :** Déconnexion, timeout, perte paquets

**Solution :**
```javascript
// Client
socket = io({
  reconnection: true,
  reconnectionAttempts: 10,
  reconnectionDelay: 1000,
  timeout: 10000
});

socket.on('reconnect', (attemptNumber) => {
  // Ré-authentification automatique
  socket.emit('join', { pseudo, room, token });
  
  // Notification utilisateur
  notify('Reconnecté avec succès');
});

socket.on('reconnect_failed', () => {
  notify('Impossible de reconnecter. Rechargez la page.');
});
```

**Gestion :**
- ✅ Reconnexion auto avec backoff
- ✅ Notification utilisateur
- ✅ Ré-authentification transparente
- ✅ Indicateur visuel (point vert/rouge)

---

### 2. Erreurs Base de Données

**Problème :** Échec lecture/écriture SQLite

**Solution :**
```javascript
db.run('INSERT INTO items ...', (err) => {
  if (err) {
    console.error('❌ Erreur DB:', err);
    socket.emit('error', { 
      message: 'Erreur sauvegarde. Réessayez.' 
    });
    return;
  }
  
  // Success
  io.to(room).emit('item-added', item);
});
```

**Logging :**
- ✅ Console.error pour debug
- ✅ Notification utilisateur
- ✅ Pas de crash serveur

---

### 3. Erreurs Validation

**Problème :** Données invalides, limites dépassées

**Solution :**
```javascript
// Messages clairs et spécifiques
if (content.length > MAX_ITEM_LENGTH) {
  return socket.emit('error', {
    message: `⚠️ Contenu trop long (max ${MAX_ITEM_LENGTH} caractères)`
  });
}

if (userItemCount >= MAX_ITEMS_PER_USER) {
  return socket.emit('error', {
    message: `⚠️ Limite atteinte: ${MAX_ITEMS_PER_USER} items max`
  });
}
```

**Principes :**
- ✅ Messages explicites
- ✅ Emoji pour visibilité
- ✅ Valeurs limites affichées
- ✅ Pas de leak d'infos sensibles

---

### 4. Erreurs CRDT

**Problème :** Conflits timestamps, updates concurrents

**Solution :**
```javascript
// LWW : Le plus récent gagne
db.run(
  `UPDATE items 
   SET content = ?, lww_timestamp = ?
   WHERE id = ? AND lww_timestamp <= ?`, // ← Condition critique
  [content, newTimestamp, id, newTimestamp],
  function(err) {
    if (this.changes === 0) {
      // Conflit : notre update est plus ancien
      console.log('⚠️ Conflit CRDT ignoré:', id);
      return; // Silencieux = normal en CRDT
    }
    
    // Success
    io.to(room).emit('item-updated', {...});
  }
);
```

**Gestion :**
- ✅ Conflits résolus automatiquement
- ✅ Pas d'erreur utilisateur (normal en CRDT)
- ✅ Logs pour debug

---

## 📊 Monitoring

### 1. Métriques Temps Réel

**Côté Serveur :**
```javascript
// Compteurs
let eventsCounter = 0;
let eventsPerMinute = 0;
let totalLatency = 0;
let latencyCount = 0;

// Affichage toutes les 30s
setInterval(() => {
  console.log('========== STATUS ==========');
  console.log('👥 Connexions:', users.size);
  console.log('🚪 Rooms:', rooms.size);
  console.log('📈 Events/min:', eventsPerMinute);
  console.log('⏱️ Latence moy:', avgLatency, 'ms');
}, 30000);
```

**Côté Client :**
```javascript
// Mesure latence ping/pong
socket.emit('ping', Date.now());

socket.on('pong', (data) => {
  const rtt = Date.now() - data.timestamp;
  updateLatency(rtt);
});

// Affichage UI
latencyDisplay.textContent = `${avgLatency}ms`;
```

---

### 2. Endpoints Monitoring

**GET /status**
```json
{
  "timestamp": "2025-11-07T10:30:00.000Z",
  "connections": 5,
  "eventsPerMinute": 45,
  "avgLatencyMs": 23.5,
  "rooms": [
    {
      "name": "test",
      "users": 3,
      "userList": ["Alice", "Bob", "Charlie"],
      "itemCount": 12
    }
  ]
}
```

**GET /logs**
```json
{
  "logs": [
    {
      "timestamp": 1699354800000,
      "event_type": "add-item",
      "room": "test",
      "user": "Alice",
      "details": "{\"id\":\"...\",\"latency\":15}"
    }
  ]
}
```

---

### 3. Logs de Synchronisation (CRDT)

**Console Serveur :**
```
🔄 CRDT add: alice-1699354800-abc123 at 1699354800 by socket-xyz
🔄 CRDT remove: bob-1699354700-def456 at 1699354850 by socket-abc
⚠️ Conflit CRDT ignoré: charlie-1699354500-ghi789
```

**SQLite sync_logs :**
```sql
SELECT * FROM sync_logs ORDER BY timestamp DESC LIMIT 10;

| timestamp     | event_type | room | user  | details              |
|---------------|------------|------|-------|----------------------|
| 1699354800000 | add-item   | test | Alice | {"id":"...","lat":15}|
| 1699354750000 | delete-item| test | Bob   | {"id":"...","lat":12}|
```

---

## 🧬 CRDT Implementation

### Principe LWW-Element-Set

**Last-Write-Wins Element Set** = CRDT pour sets avec résolution automatique des conflits

**Propriétés :**
- ✅ **Commutativité** : Ordre des opérations n'importe pas
- ✅ **Associativité** : Groupement n'importe pas
- ✅ **Idempotence** : Appliquer 2x = appliquer 1x
- ✅ **Convergence** : Tous les replicas convergent vers même état

---

### Structure de Données

```javascript
class LWWElementSet {
  constructor() {
    this.addSet = new Map();    // id -> {timestamp, site}
    this.removeSet = new Map(); // id -> {timestamp, site}
  }
}
```

**Exemple :**
```javascript
// Alice ajoute item à t=100
addSet.set('item1', {timestamp: 100, site: 'alice'});

// Bob supprime item à t=150
removeSet.set('item1', {timestamp: 150, site: 'bob'});

// exists('item1') ?
// removeSet.timestamp (150) > addSet.timestamp (100)
// → false (item supprimé)
```

---

### Opérations

**1. Add (ajout/modification)**
```javascript
add(id, timestamp, site) {
  const current = this.addSet.get(id);
  
  // Ajouter si :
  // - Pas d'entrée existante
  // - Nouveau timestamp > ancien
  // - Timestamps égaux mais site > ancien (tie-breaker)
  if (!current || 
      timestamp > current.timestamp || 
      (timestamp === current.timestamp && site > current.site)) {
    this.addSet.set(id, {timestamp, site});
  }
}
```

**2. Remove (suppression)**
```javascript
remove(id, timestamp, site) {
  const current = this.removeSet.get(id);
  
  if (!current || 
      timestamp > current.timestamp || 
      (timestamp === current.timestamp && site > current.site)) {
    this.removeSet.set(id, {timestamp, site});
  }
}
```

**3. Exists (vérification)**
```javascript
exists(id) {
  const addEntry = this.addSet.get(id);
  const removeEntry = this.removeSet.get(id);

  if (!addEntry) return false;
  if (!removeEntry) return true;

  // LWW : comparer timestamps
  if (removeEntry.timestamp > addEntry.timestamp) return false;
  if (removeEntry.timestamp < addEntry.timestamp) return true;
  
  // Égalité : tie-breaker avec site ID
  return addEntry.site > removeEntry.site;
}
```

**4. Merge (synchronisation)**
```javascript
merge(other) {
  // Fusionner les add sets
  for (const [id, entry] of other.addSet) {
    this.add(id, entry.timestamp, entry.site);
  }
  
  // Fusionner les remove sets
  for (const [id, entry] of other.removeSet) {
    this.remove(id, entry.timestamp, entry.site);
  }
}
```

---

### Exemple Scénario

**Situation :** Alice et Bob modifient le même item simultanément

```
t=0   : Item créé par Alice "Hello"
t=100 : Alice (offline) modifie → "Hello World" (timestamp=100, site=alice)
t=150 : Bob (online) modifie → "Bonjour" (timestamp=150, site=bob)
t=200 : Alice reconnecte, envoie sa modif

CRDT Résolution :
- Server reçoit Alice update: timestamp=100
- Server a déjà Bob update: timestamp=150
- 150 > 100 → Bob gagne
- Alice update ignorée silencieusement
- Résultat final : "Bonjour" (Bob)
```

**Code SQLite :**
```sql
UPDATE items 
SET content = ?, lww_timestamp = ?
WHERE id = ? AND lww_timestamp <= ?
-- ↑ Condition critique : accepte que si nouveau timestamp >= ancien
```

---

### Avantages CRDT ici

- ✅ **Pas de coordination** : Pas besoin de lock/mutex
- ✅ **Offline-first** : Modifs offline fusionnées au retour
- ✅ **Performance** : Pas de latence pour coordination
- ✅ **Scalabilité** : Fonctionne avec N replicas

---

## ⚠️ Limites et Améliorations

### Limites Actuelles

**1. Persistance SQLite unique**
- ❌ Données perdues si serveur crashe sans shutdown graceful
- ❌ Pas de backup automatique
- ❌ Mono-instance (pas de clustering direct)

**Solutions :**
- ✅ Backup SQLite périodique (cron)
- ✅ Redis Adapter pour multi-instances
- ✅ Réplication SQLite (Litestream)

---

**2. Sécurité Token Simple**
- ❌ Tokens statiques en configuration
- ❌ Pas d'expiration
- ❌ Pas de révocation

**Solutions production :**
- ✅ JWT avec expiration
- ✅ Refresh tokens
- ✅ Base de données tokens
- ✅ OAuth2/OIDC

---

**3. Rate Limiting en Mémoire**
- ❌ Perdu au redémarrage
- ❌ Pas partagé entre instances

**Solutions :**
- ✅ Redis pour rate limiting distribué
- ✅ Nginx rate limiting (niveau reverse proxy)

---

**4. CRDT Timestamps Locaux**
- ❌ Dépend de l'horloge client (peut être faussée)
- ❌ Pas de causalité stricte

**Solutions :**
- ✅ Vector clocks (plus complexe)
- ✅ Lamport timestamps
- ✅ Hybrid logical clocks (HLC)

---

**5. Pas de Rollback**
- ❌ Modification/suppression définitive
- ❌ Pas d'historique des versions

**Solutions :**
- ✅ Table `item_history` avec versions
- ✅ Soft delete avec `deleted_at`
- ✅ Event sourcing

---

### Améliorations Possibles

**Performance :**
- [ ] Cache Redis pour items fréquents
- [ ] Compression WebSocket (permessage-deflate)
- [ ] Pagination liste items (lazy loading)
- [ ] Index SQLite optimisés

**Fonctionnalités :**
- [ ] Tags/catégories pour items
- [ ] Recherche full-text (FTS5)
- [ ] Pièces jointes (images)
- [ ] Mentions utilisateurs (@user)
- [ ] Notifications push

**Sécurité :**
- [ ] HTTPS/WSS obligatoire
- [ ] CORS configuré strictement
- [ ] CSP headers
- [ ] Helmet.js middleware
- [ ] SQL injection prevention (prepared statements ✅ déjà fait)

**Monitoring :**
- [ ] Prometheus + Grafana
- [ ] Sentry pour error tracking
- [ ] APM (Application Performance Monitoring)
- [ ] Alerting (email/SMS sur erreurs)

**DevOps :**
- [ ] Docker + docker-compose
- [ ] CI/CD (GitHub Actions)
- [ ] Tests unitaires (Jest)
- [ ] Tests E2E (Playwright)
- [ ] Load testing (k6)

---

## 🧪 Tests

### Test de Base

1. **Ouvrir 2 onglets** sur `http://localhost:3000`
2. **Se connecter** avec différents pseudos dans même room
3. **Ajouter item** dans onglet 1 → Vérifie apparition onglet 2
4. **Modifier item** dans onglet 2 → Vérifie mise à jour onglet 1
5. **Supprimer item** → Vérifie suppression synchronisée

### Test Session Persistante (Important !)

**Scénario 1 : Alice crée une note, se déconnecte, se reconnecte**
```
1. Alice se connecte (pseudo: Alice, room: test, token: 12345)
2. Alice ajoute note "Réunion à 14h"
3. Alice clique "🚪 Se déconnecter"
4. Alice se reconnecte (mêmes credentials)
5. ✅ Note "Réunion à 14h" est visible
6. ✅ Boutons "✏️ Modifier" et "🗑️ Supprimer" présents
7. ✅ Alice peut modifier/supprimer SA note
```

**Scénario 2 : Bob essaie de modifier la note d'Alice**
```
1. Bob se connecte (pseudo: Bob, room: test, token: 12345)
2. Bob voit la note d'Alice "Réunion à 14h"
3. ❌ Pas de boutons "✏️ Modifier" / "🗑️ Supprimer"
4. ✅ Bob peut uniquement LIRE la note d'Alice
5. Bob ajoute sa propre note "OK je serai là"
6. ✅ Bob peut modifier/supprimer SA note uniquement
```

**Scénario 3 : Persistance après fermeture navigateur**
```
1. Alice et Bob dans room "test"
2. Alice ajoute 3 notes
3. Bob ajoute 2 notes
4. FERMER tous les onglets + fermer navigateur
5. Rouvrir navigateur
6. Alice se reconnecte → ✅ Voit ses 3 notes + 2 de Bob
7. Alice peut éditer ses 3 notes, pas celles de Bob
8. Bob se reconnecte → ✅ Voit ses 2 notes + 3 d'Alice
9. Bob peut éditer ses 2 notes, pas celles d'Alice
```

### Test Reconnexion

1. **Stopper serveur** (`Ctrl+C`)
2. **Observer** tentatives reconnexion client
3. **Redémarrer serveur**
4. **Vérifier** reconnexion auto + data persistée

### Test Sécurité

1. **Token invalide** → Connexion refusée
2. **Ajouter 51 items** → Bloqué à 50
3. **Spam 21 actions en 5s** → Rate limited
4. **Contenu 501 chars** → Tronqué à 500
5. **Script XSS** `<script>alert('XSS')</script>` → Échappé en `&lt;script&gt;`

### Test CRDT

1. **Onglet A offline** (Network → Offline)
2. **Onglet B modifie item** à t=100
3. **Onglet A modifie même item** à t=50 (timestamp plus ancien)
4. **Onglet A reconnecte**
5. **Vérifier** : Modification B gagne (LWW)

---

## 📜 Licence

MIT - Projet éducatif libre d'utilisation

---

## 👥 Auteur

Développé pour l'évaluation "Développement pratique temps réel" - 2025