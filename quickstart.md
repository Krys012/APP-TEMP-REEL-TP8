# 🚀 Guide de Démarrage Rapide - CollabBoard v2

## Installation (2 minutes)

```bash
# 1. Installer les dépendances
npm install

# 2. Démarrer le serveur
npm start

# 3. Ouvrir dans le navigateur
# → http://localhost:3000
```

## Connexion

```
Pseudo: Alice          (votre nom)
Room: test             (ou créez-en une)
Token: 12345           (ou secret-token, demo-token)
```

## Test Basique

### 1️⃣ Ouvrir 2 onglets
- Onglet 1 : Alice dans room "test"
- Onglet 2 : Bob dans room "test"

### 2️⃣ Ajouter un item
- Onglet Alice : Taper "Bonjour" → Clic "Ajouter"
- Onglet Bob : L'item apparaît instantanément ✅

### 3️⃣ Modifier un item
- Onglet Bob : Clic "✏️ Modifier" → Changer en "Bonjour Alice"
- Onglet Alice : Voit la modification en temps réel ✅

### 4️⃣ Supprimer un item
- Onglet Alice : Clic "🗑️ Supprimer"
- Onglet Bob : Item disparaît ✅

## Test Reconnexion

```bash
# Terminal serveur
^C  (Ctrl+C pour stopper)

# Observer dans le navigateur
→ Point rouge 🔴 (déconnecté)
→ "Reconnexion... (1/10)"

# Redémarrer serveur
npm start

# Dans le navigateur
→ Point vert 🟢 (reconnecté)
→ Items toujours présents ✅ (persistance SQLite)
→ Vos notes restent éditables ✅ (session persistante)
```

## Test Déconnexion/Reconnexion Manuelle

### 1️⃣ Se déconnecter
- Clic sur "🚪 Se déconnecter"
- Retour à l'écran de login

### 2️⃣ Se reconnecter
- Re-saisir les mêmes identifiants (Pseudo/Room/Token)
- Ou confirmer la reconnexion automatique
- ✅ **Toutes vos notes sont présentes**
- ✅ **Vos notes restent éditables** (boutons Modifier/Supprimer)
- ✅ **Les notes des autres ne sont pas éditables** (lecture seule)

### 3️⃣ Vérifier persistance
```bash
# Fermer TOUS les onglets
# Redémarrer navigateur
# Retourner sur http://localhost:3000
# Se reconnecter avec mêmes credentials
→ ✅ Toutes les notes sont toujours là
→ ✅ Vos notes sont toujours éditables
```

## Test Sécurité

### Token invalide
```
Token: wrong-token
→ ❌ "Token invalide"
→ Déconnexion automatique
```

### Rate limiting
```javascript
// Copier dans Console navigateur
for(let i=0; i<25; i++) {
  window.addItem(); // Spam
}
→ ⚠️ "Trop de requêtes. Ralentissez!"
```

### XSS Protection
```
Item: <script>alert('XSS')</script>
→ Affiché comme texte : &lt;script&gt;alert('XSS')&lt;/script&gt;
→ Pas d'exécution ✅
```

## Monitoring

### Navigateur
- **Latence** : Affichée dans header (ex: 23ms)
- **Users** : Compteur en temps réel
- **Items** : Total + "Mes items"

### Serveur (Console)
```
📊 Events/min: 45 | Avg Latency: 23.5ms

========== STATUS SERVEUR ==========
👥 Connexions actives: 3
🚪 Rooms actives: 2
📈 Events/min: 45
  📁 Room "test": 2 users, 5 items
====================================
```

### Endpoints API
```bash
# Status JSON
curl http://localhost:3000/status

# Logs synchronisation
curl http://localhost:3000/logs
```

## Architecture Fichiers

```
collabboard/
├── server/
│   └── index.js          # Serveur Node.js + Socket.IO + SQLite
├── client/
│   ├── index.html        # Interface web
│   └── script.js         # Client Socket.IO
├── package.json          # Dépendances
├── README.md             # Documentation complète
├── answers.md            # Réponses théoriques
├── QUICKSTART.md         # Ce fichier
└── collabboard.db        # Base SQLite (généré auto)
```

## Commandes Utiles

```bash
# Démarrage normal
npm start

# Dev avec auto-reload
npm run dev

# Nettoyer la base de données
npm run clean
# ou
rm collabboard.db

# Inspecter SQLite
sqlite3 collabboard.db
sqlite> SELECT * FROM items;
sqlite> .quit
```

## Fonctionnalités Clés

✅ **Liste collaborative synchronisée**
✅ **Persistance SQLite locale**
✅ **Authentification token SHA-256**
✅ **Reconnexion automatique**
✅ **3+ règles de sécurité**
✅ **Monitoring temps réel**
✅ **CRDT LWW-Element-Set** (Bonus)

## Limites

- Max 50 items par utilisateur
- Max 500 caractères par item
- Max 20 actions / 10 secondes
- Tokens prédéfinis (12345, secret-token, demo-token)

## Troubleshooting

### Port 3000 déjà utilisé
```bash
# Changer le port
PORT=3001 npm start
```

### SQLite erreur "database locked"
```bash
# Supprimer et recréer
rm collabboard.db
npm start
```

### Items ne se synchronisent pas
```bash
# Vérifier logs serveur
→ Rechercher "❌" ou "ERROR"

# Vérifier Network tab (Chrome)
→ DevTools → Network → WS
→ Vérifier frames WebSocket
```

## Pour Aller Plus Loin

📖 **README.md** - Documentation architecture complète
📝 **answers.md** - Réponses partie théorique
💡 **server/index.js** - Code serveur commenté
🎨 **client/script.js** - Code client commenté

## Support

Questions ? Consulter :
1. README.md (section troubleshooting)
2. Logs serveur (console)
3. Chrome DevTools (Network WS, Console)

---

**Bon développement ! 🚀**