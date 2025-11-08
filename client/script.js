// ========== VARIABLES GLOBALES ==========
let socket = null;
let currentUser = null;
let currentRoom = null;
let sessionToken = null; // Token de session persistant
let items = new Map(); // id -> item
let reconnectAttempts = 0;
let maxReconnectAttempts = 10;
let latencyHistory = [];
let pingInterval = null;

// ========== ÉLÉMENTS DOM ==========
const loginScreen = document.getElementById('login-screen');
const appScreen = document.getElementById('app-screen');
const joinBtn = document.getElementById('join-btn');
const pseudoInput = document.getElementById('pseudo');
const roomInput = document.getElementById('room');
const tokenInput = document.getElementById('token');
const errorContainer = document.getElementById('error-container');

const itemInput = document.getElementById('item-input');
const addBtn = document.getElementById('add-btn');
const itemsList = document.getElementById('items-list');

const usersList = document.getElementById('users-list');
const notificationsList = document.getElementById('notifications-list');
const userNameDisplay = document.getElementById('user-name');
const roomNameDisplay = document.getElementById('room-name');
const userCountDisplay = document.getElementById('user-count');
const latencyDisplay = document.getElementById('latency-display');
const statusIndicator = document.getElementById('status-indicator');
const syncIndicator = document.getElementById('sync-indicator');
const logoutBtn = document.getElementById('logout-btn');

const metricItems = document.getElementById('metric-items');
const metricMyItems = document.getElementById('metric-my-items');
const metricLatency = document.getElementById('metric-latency');
const metricCrdt = document.getElementById('metric-crdt');

// ========== CONNEXION ==========
joinBtn.addEventListener('click', () => {
  const pseudo = pseudoInput.value.trim();
  const room = roomInput.value.trim();
  const token = tokenInput.value.trim();

  errorContainer.innerHTML = '';

  if (!pseudo || !room || !token) {
    showError('Veuillez remplir tous les champs');
    return;
  }

  currentUser = pseudo;
  currentRoom = room;

  // Sauvegarder credentials pour reconnexion
  localStorage.setItem('collabboard_pseudo', pseudo);
  localStorage.setItem('collabboard_room', room);
  localStorage.setItem('collabboard_token', token);

  connectSocket(pseudo, room, token);
});

// Bouton de déconnexion
logoutBtn.addEventListener('click', () => {
  if (confirm('Êtes-vous sûr de vouloir vous déconnecter ?')) {
    logout();
  }
});

function logout() {
  if (socket && socket.connected) {
    socket.emit('logout');
  }

  // Nettoyer les données locales
  localStorage.removeItem('collabboard_pseudo');
  localStorage.removeItem('collabboard_room');
  localStorage.removeItem('collabboard_token');
  sessionToken = null;

  // Retour à l'écran de login
  appScreen.style.display = 'none';
  loginScreen.style.display = 'block';

  // Reset
  items.clear();
  currentUser = null;
  currentRoom = null;

  addNotification({
    type: 'leave',
    message: 'Vous avez été déconnecté',
    timestamp: Date.now()
  });
}

function connectSocket(pseudo, room, token) {
  // Connexion Socket.IO avec reconnexion automatique
  socket = io({
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    reconnectionAttempts: maxReconnectAttempts,
    timeout: 10000
  });

  setupSocketListeners(pseudo, room, token);
}

// ========== GESTION DES ERREURS ==========
function showError(message) {
  errorContainer.innerHTML = `<div class="error-message">${message}</div>`;
}

function addNotification(data) {
  const notif = document.createElement('div');
  notif.className = `notification ${data.type}`;
  notif.textContent = data.message;

  notificationsList.insertBefore(notif, notificationsList.firstChild);

  while (notificationsList.children.length > 5) {
    notificationsList.removeChild(notificationsList.lastChild);
  }

  setTimeout(() => {
    if (notif.parentElement) {
      notif.remove();
    }
  }, 10000);
}

// ========== SOCKET.IO LISTENERS ==========
function setupSocketListeners(pseudo, room, token) {
  socket.on('connect', () => {
    console.log('✅ Connecté au serveur');
    statusIndicator.className = 'status-indicator status-connected';
    reconnectAttempts = 0;

    socket.emit('join', { pseudo, room, token });

    // Démarrer le ping pour mesurer la latence
    startLatencyMonitoring();
  });

  socket.on('error', (data) => {
    showError(data.message);
    addNotification({ type: 'error', message: data.message });
  });

  socket.on('init', (data) => {
    console.log('📦 État initial reçu', data);

    loginScreen.style.display = 'none';
    appScreen.style.display = 'flex';
    userNameDisplay.textContent = pseudo;
    roomNameDisplay.textContent = room;

    // Sauvegarder le token de session
    sessionToken = data.sessionToken;
    localStorage.setItem('collabboard_session_token', sessionToken);

    // Charger les items
    items.clear();
    data.items.forEach(item => {
      items.set(item.id, item);
    });
    renderItems();

    // Afficher les utilisateurs
    updateUsersList(data.users);

    // Afficher latence initiale
    if (data.latency) {
      updateLatency(data.latency);
    }

    addNotification({
      type: 'join',
      message: `Connecté à la room "${room}" - Vos notes sont éditables`,
      timestamp: Date.now()
    });
  });

  socket.on('notification', (data) => {
    console.log('🔔 Notification:', data);
    addNotification(data);
    updateUsersList(data.users);
  });

  socket.on('item-added', (data) => {
    showSyncIndicator();
    items.set(data.item.id, data.item);
    renderItems();
    updateMetrics();

    if (data.latency) {
      updateLatency(data.latency);
    }
  });

  socket.on('item-updated', (data) => {
    showSyncIndicator();
    const item = items.get(data.id);
    if (item) {
      item.content = data.content;
      item.lww_timestamp = data.lww_timestamp;
      item.lww_site = data.lww_site;
      renderItems();
    }

    if (data.latency) {
      updateLatency(data.latency);
    }
  });

  socket.on('item-deleted', (data) => {
    showSyncIndicator();
    items.delete(data.id);
    renderItems();
    updateMetrics();

    if (data.latency) {
      updateLatency(data.latency);
    }
  });

  socket.on('pong', (data) => {
    const rtt = Date.now() - data.timestamp;
    updateLatency(rtt);
  });

  socket.on('disconnect', (reason) => {
    console.log('❌ Déconnecté du serveur:', reason);
    statusIndicator.className = 'status-indicator status-disconnected';

    if (pingInterval) {
      clearInterval(pingInterval);
      pingInterval = null;
    }

    addNotification({
      type: 'error',
      message: 'Connexion perdue. Reconnexion...',
      timestamp: Date.now()
    });
  });

  socket.on('reconnect', (attemptNumber) => {
    console.log('✅ Reconnecté après', attemptNumber, 'tentatives');
    statusIndicator.className = 'status-indicator status-connected';

    socket.emit('join', { pseudo, room, token });

    addNotification({
      type: 'join',
      message: 'Reconnecté avec succès',
      timestamp: Date.now()
    });

    startLatencyMonitoring();
  });

  socket.on('reconnect_attempt', (attemptNumber) => {
    reconnectAttempts = attemptNumber;
    console.log(`🔄 Tentative de reconnexion ${attemptNumber}/${maxReconnectAttempts}`);

    addNotification({
      type: 'error',
      message: `Reconnexion... (${attemptNumber}/${maxReconnectAttempts})`,
      timestamp: Date.now()
    });
  });

  socket.on('reconnect_failed', () => {
    console.log('❌ Reconnexion échouée après', maxReconnectAttempts, 'tentatives');

    addNotification({
      type: 'error',
      message: 'Impossible de se reconnecter. Rechargez la page.',
      timestamp: Date.now()
    });
  });

  socket.on('logged-out', () => {
    logout();
  });
}

// ========== MONITORING DE LATENCE ==========
function startLatencyMonitoring() {
  if (pingInterval) {
    clearInterval(pingInterval);
  }

  // Ping toutes les 5 secondes
  pingInterval = setInterval(() => {
    if (socket && socket.connected) {
      socket.emit('ping', Date.now());
    }
  }, 5000);
}

function updateLatency(latency) {
  latencyHistory.push(latency);
  if (latencyHistory.length > 10) {
    latencyHistory.shift();
  }

  const avgLatency = Math.round(
    latencyHistory.reduce((a, b) => a + b, 0) / latencyHistory.length
  );

  latencyDisplay.textContent = avgLatency;
  metricLatency.textContent = `${avgLatency}ms`;

  // Changer la couleur selon la latence
  if (avgLatency < 50) {
    latencyDisplay.style.color = '#4caf50';
  } else if (avgLatency < 150) {
    latencyDisplay.style.color = '#ff9800';
  } else {
    latencyDisplay.style.color = '#f44336';
  }
}

function showSyncIndicator() {
  syncIndicator.classList.add('active');
  setTimeout(() => {
    syncIndicator.classList.remove('active');
  }, 1000);
}

// ========== GESTION DES ITEMS ==========
addBtn.addEventListener('click', addItem);
itemInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    addItem();
  }
});

function addItem() {
  const content = itemInput.value.trim();

  if (!content) {
    return;
  }

  if (content.length > 500) {
    addNotification({
      type: 'error',
      message: 'Contenu trop long (max 500 caractères)',
      timestamp: Date.now()
    });
    return;
  }

  showSyncIndicator();

  socket.emit('add-item', {
    content,
    timestamp: Date.now(),
    site: socket.id
  });

  itemInput.value = '';
}

function editItem(id) {
  const item = items.get(id);
  if (!item) return;

  const newContent = prompt('Modifier l\'item:', item.content);
  if (newContent === null || newContent.trim() === '') return;

  const sanitized = newContent.trim();
  if (sanitized.length > 500) {
    addNotification({
      type: 'error',
      message: 'Contenu trop long (max 500 caractères)',
      timestamp: Date.now()
    });
    return;
  }

  showSyncIndicator();

  socket.emit('update-item', {
    id,
    content: sanitized,
    timestamp: Date.now(),
    site: socket.id
  });
}

function deleteItem(id) {
  if (!confirm('Êtes-vous sûr de vouloir supprimer cet item ?')) {
    return;
  }

  showSyncIndicator();

  socket.emit('delete-item', {
    id,
    timestamp: Date.now(),
    site: socket.id
  });
}

function renderItems() {
  itemsList.innerHTML = '';

  if (items.size === 0) {
    itemsList.innerHTML = '<li style="text-align: center; color: #999; padding: 20px;">Aucun item. Ajoutez-en un !</li>';
    updateMetrics();
    return;
  }

  // Trier par timestamp (plus récent en premier)
  const sortedItems = Array.from(items.values())
    .sort((a, b) => b.timestamp - a.timestamp);

  sortedItems.forEach(item => {
    const li = document.createElement('li');
    li.className = 'item';
    li.dataset.id = item.id;

    const isMyItem = item.author === currentUser;

    // Ajouter classe CSS pour distinguer mes items
    if (isMyItem) {
      li.classList.add('my-item');
    }

    const timeStr = new Date(item.timestamp).toLocaleTimeString('fr-FR');

    li.innerHTML = `
      <div class="item-content">
        <div class="item-text">${escapeHtml(item.content)}</div>
        <div class="item-meta">
          Par <strong>${escapeHtml(item.author)}</strong> à ${timeStr}
          ${isMyItem ? '<span style="color: #4caf50; font-weight: bold;">✓ Votre note</span>' : ''}
          ${item.lww_timestamp ? `<span style="color: #999; font-size: 10px;">(CRDT: ${item.lww_timestamp})</span>` : ''}
        </div>
      </div>
      ${isMyItem ? `
        <div class="item-actions">
          <button class="btn-edit" onclick="editItem('${item.id}')">✏️ Modifier</button>
          <button class="btn-delete" onclick="deleteItem('${item.id}')">🗑️ Supprimer</button>
        </div>
      ` : ''}
    `;

    itemsList.appendChild(li);
  });

  updateMetrics();
}

function escapeHtml(text) {
  const map = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  };
  return text.replace(/[&<>"']/g, m => map[m]);
}

// ========== MISE À JOUR DE L'INTERFACE ==========
function updateUsersList(users) {
  usersList.innerHTML = '';
  userCountDisplay.textContent = users.length;

  users.forEach(user => {
    const li = document.createElement('li');
    li.className = 'user-item';
    li.innerHTML = `
      <div class="user-avatar">${user.charAt(0).toUpperCase()}</div>
      <span>${escapeHtml(user)}</span>
      ${user === currentUser ? '<strong>(vous)</strong>' : ''}
    `;
    usersList.appendChild(li);
  });
}

function updateMetrics() {
  const totalItems = items.size;
  const myItems = Array.from(items.values())
    .filter(item => item.author === currentUser).length;

  metricItems.textContent = totalItems;
  metricMyItems.textContent = myItems;
}

// ========== REMPLISSAGE AUTOMATIQUE DU TOKEN (DEV) ==========
if (window.location.hostname === 'localhost') {
  tokenInput.value = '12345';

  // Auto-reconnexion si credentials sauvegardés
  const savedPseudo = localStorage.getItem('collabboard_pseudo');
  const savedRoom = localStorage.getItem('collabboard_room');
  const savedToken = localStorage.getItem('collabboard_token');

  if (savedPseudo && savedRoom && savedToken) {
    pseudoInput.value = savedPseudo;
    roomInput.value = savedRoom;
    tokenInput.value = savedToken;

    // Proposer la reconnexion
    const reconnect = confirm(`Se reconnecter en tant que ${savedPseudo} dans la room ${savedRoom} ?`);
    if (reconnect) {
      joinBtn.click();
    } else {
      // Effacer les credentials
      localStorage.removeItem('collabboard_pseudo');
      localStorage.removeItem('collabboard_room');
      localStorage.removeItem('collabboard_token');
    }
  }
}

// ========== EXPOSITION GLOBALE DES FONCTIONS ==========
window.editItem = editItem;
window.deleteItem = deleteItem;