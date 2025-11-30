# Réponses Examen - Développement Web Temps Réel

## Question 1 – Services cloud temps réel

**a) Deux services managés:**
Firebase Realtime Database et Supabase Realtime

**b) Comparaison:**
Firebase utilise un modèle NoSQL avec une structure en arbre JSON. Les données sont persistées automatiquement dans le cloud de Google, on attache des listeners sur les branches pour écouter les changements, et la scalabilité est gérée automatiquement par leur infrastructure.

Supabase repose sur PostgreSQL donc on bénéficie de toutes les garanties ACID. L'écoute des modifications passe par le système LISTEN/NOTIFY natif de Postgres, et la scalabilité se fait par ajout de read replicas.

**c) Cas d'usage:**
Firebase convient particulièrement bien aux applications de chat temps réel. La structure arborescente (salons contenant des messages) correspond bien au modèle de données, et la propagation est très rapide.

Supabase est plus adapté pour un dashboard analytique nécessitant des requêtes SQL complexes avec jointures et où l'intégrité transactionnelle est importante.

## Question 2 – Sécurité temps réel

**a) Trois risques et protections:**
Le DDoS via ouverture massive de connexions WebSocket peut saturer le serveur. Protection : rate limiting strict par IP et authentification obligatoire avant établissement de connexion.

L'injection de données malveillantes dans les messages échangés pose problème. Solution : validation de tous les inputs côté serveur avec des schémas définis et sanitisation avant broadcast aux autres clients.

L'écoute non autorisée de canaux privés représente un risque important. Il faut un système de permissions vérifiant les droits d'accès avant autorisation d'abonnement à un canal, avec chiffrement TLS sur toutes les communications.

**b) Gestion des identités:**
Chaque connexion WebSocket doit être associée à un utilisateur authentifié. Cela permet de contrôler finement les accès aux canaux, d'appliquer les règles métier spécifiques à chaque utilisateur et de conserver une trace pour l'audit sécurité.

## Question 3 – WebSockets vs Webhooks

**a) Définitions:**
WebSocket crée une connexion TCP persistante bidirectionnelle. Les messages peuvent être envoyés du client vers le serveur et inversement sans réouverture de connexion.

Webhook est un pattern où le serveur A envoie une requête HTTP POST au serveur B lors d'un événement. Communication unidirectionnelle et asynchrone.

**b) Avantages et limites:**
WebSocket offre une latence ultra-faible et permet au serveur de pusher des données instantanément. Cependant la gestion de l'état des connexions est complexe et la consommation mémoire côté serveur est importante.

Webhook est simple à implémenter et ne nécessite pas de maintenir des connexions ouvertes. En revanche on subit la latence HTTP complète à chaque notification et le destinataire doit exposer un endpoint public.

**c) Préférence Webhook:**
Les Webhooks sont adaptés aux intégrations entre services backend. Exemples : notifications de paiement Stripe ou événements CI/CD GitHub. Le destinataire traite l'information de manière asynchrone sans besoin de réponse immédiate, donc maintenir une connexion WebSocket serait surdimensionné.

## Question 4 – CRDT & Collaboration

**a) Définition:**
Un CRDT (Conflict-free Replicated Data Type) est une structure de données réplicable sur plusieurs nœuds. Chaque réplique peut être modifiée indépendamment, et les modifications fusionnent automatiquement vers le même état final sans coordinateur central.

**b) Exemple concret:**
Éditeur de texte collaboratif type Google Docs. Quand plusieurs utilisateurs tapent simultanément, chaque caractère inséré reçoit un identifiant unique avec position logique. Cela permet le merge automatique des éditions concurrentes sans verrouillage serveur.

**c) Évitement conflits:**
Les opérations CRDT sont commutatives et associatives par conception mathématique.

Exemple avec G-Counter : chaque nœud incrémente uniquement son compteur local, la valeur totale est la somme de tous les compteurs. L'ordre d'application des incréments n'affecte pas le résultat car l'addition est commutative, donc aucun conflit structurel n'est possible.

## Question 5 – Monitoring temps réel

**a) Trois métriques clés:**
Nombre de connexions WebSocket actives pour dimensionner l'infrastructure et anticiper les saturations.

Latence moyenne des messages en round-trip pour identifier dégradation réseau ou surcharge serveur.

Taux d'erreurs de synchronisation pour détecter bugs applicatifs ou problèmes de cohérence données.

**b) Prometheus/Grafana:**
Prometheus scrape régulièrement les métriques exposées par le serveur WebSocket et les stocke en time-series. Grafana crée des dashboards temps réel avec possibilité de configurer des alertes sur seuils critiques. Détection proactive des anomalies avant impact utilisateur.

**c) Différences:**
Logs : événements individuels avec contexte textuel complet, utiles pour debugging détaillé.

Traces : suivi d'une requête à travers tous les services distribués pour comprendre le flux complet.

Métriques : agrégation de valeurs numériques pour analyser tendances de performance globale.

Les trois sont complémentaires pour une observabilité complète du système.

## Question 6 – Déploiement & Connexions persistantes

**a) Impact WebSockets:**
Le load balancing nécessite des sticky sessions car une connexion client doit rester routée vers le même serveur backend. Distribution round-robin classique impossible.

La scalabilité horizontale impose un message broker comme Redis Pub/Sub pour synchroniser l'état entre instances de serveur.

Chaque connexion active consomme de la mémoire, limitant le nombre de connexions gérables par machine.

**b) Kubernetes:**
Kubernetes facilite l'autoscaling horizontal sur métriques personnalisées (nombre de connexions par pod plutôt que CPU uniquement).

Les service mesh comme Istio gèrent le routing intelligent avec sticky sessions.

Les StatefulSets maintiennent une identité stable par pod, utile pour gérer les reconnexions clients.

Les readiness probes empêchent le routage vers pods surchargés.

## Question 7 – Stratégies de résilience client

**a) Trois mécanismes:**
Reconnexion automatique avec logique de retry dès détection de déconnexion, permet restauration de session sans intervention utilisateur.

Queue locale stockant temporairement les messages non envoyés pendant coupure réseau, avec réémission automatique au retour de connexion.

Système de heartbeat envoyant ping/pong périodiques pour détecter connexions mortes avant timeout système, couplé à feedback visuel sur état de connexion.

**b) Exponential backoff:**
Algorithme augmentant exponentiellement le délai entre tentatives de reconnexion (1s, 2s, 4s, 8s, 16s...). Évite de surcharger un serveur en difficulté.

Généralement combiné avec jitter aléatoire pour désynchroniser les clients et plafond maximum pour éviter attente infinie.