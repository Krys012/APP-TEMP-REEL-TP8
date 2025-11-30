# CollabBoard v2 - Application Collaborative Temps Réel

Application de collaboration en temps réel avec liste d'items synchronisée, persistance SQLite et CRDT.

## Installation

```bash
npm install
npm start
# http://localhost:3000
```

Tokens valides : `12345`, `secret-token`, `demo-token`

## Fonctionnalités

- Liste d'items synchronisée en temps réel (WebSocket Socket.IO)
- Persistance locale (SQLite)
- Authentification (token SHA-256)
- Sessions persistantes (reconnexion avec conservation permissions)
- Ownership des notes (seul l'auteur peut modifier/supprimer)
- Reconnexion automatique
- Rate limiting et sanitisation
- CRDT LWW-Element-Set (résolution conflits)
- Monitoring (latence, connexions, logs)

## Architecture

```
Client (Browser)
  └── Socket.IO Client
       └── WebSocket
            └── Serveur Node.js
                 ├── Socket.IO Server (auth, rooms, broadcast)
                 ├── CRDT LWW-Element-Set
                 └── SQLite (items, sessions, logs)
```

## Structure

```
collabboard/
├── server/index.js          # Serveur Node.js + Socket.IO + SQLite
├── client/
│   ├── index.html           # Interface
│   └── script.js            # Client Socket.IO
├── package.json
└── collabboard.db           # Base SQLite (auto-généré)
```

## Sécurité (5 règles)

1. **Limitation utilisateur** : Max 50 items/user
2. **Sanitisation** : Anti-XSS, max 500 chars
3. **Rate limiting** : 20 actions/10s
4. **Token hashé** : SHA-256
5. **Validation serveur** : Toutes actions vérifiées

## CRDT LWW-Element-Set

```javascript
class LWWElementSet {
  addSet = new Map();     // id -> {timestamp, site}
  removeSet = new Map();  // id -> {timestamp, site}
  
  exists(id) {
    // Le plus récent timestamp gagne
    // Si égalité : site ID comme tie-breaker
  }
}
```

**Avantages** : Pas de coordination, résolution auto conflits, convergence garantie

## Sessions Persistantes

```javascript
// Reconnexion avec mêmes credentials
user_sessions: (pseudo, room, token_hash) → session_token

// Client compare
isMyItem = item.author === currentUser
// → Affiche boutons Modifier/Supprimer si true
```

## Endpoints

- `GET /` : Application
- `GET /status` : Métriques JSON
- `GET /logs` : Logs synchronisation

## Tests

```bash
# 1. Ouvrir 2 onglets, pseudos différents, même room
# 2. Ajouter item → synchronisation instantanée
# 3. Se déconnecter/reconnecter → notes toujours éditables
# 4. Vérifier ownership (boutons sur ses notes uniquement)
```

## Commandes

```bash
npm start           # Démarrer serveur
npm run dev         # Mode développement
npm run clean       # Supprimer DB
sqlite3 collabboard.db  # Inspecter DB
```

