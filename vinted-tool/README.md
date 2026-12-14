# ⚡ VintPilot — extension Chrome d'automatisation Vinted

Un panneau intégré à vinted.fr pour automatiser les tâches répétitives d'un vendeur.
(Nom provisoire : remplace « VintPilot » dans `manifest.json`, `src/content/panel.js`, `src/popup/` et `src/options/`.)

![Panneau](docs/panel.png) ![Journal](docs/journal.png)

## Fonctionnalités (MVP)

| Module | Ce qu'il fait |
|---|---|
| 🔄 **Republication en masse** | Sélectionne des annonces (toutes, ou celles en ligne depuis plus de N jours), les recrée avec leurs photos réimportées, puis supprime l'ancienne. Variation de prix optionnelle (ex. −5 % à chaque repub). |
| 💙 **Messages auto aux favoris** | Toutes les N minutes, lit les notifications « ajouté en favori » et envoie un message personnalisé (`{username}`, `{title}`, `{price}`), plus une offre remisée en option. Chaque personne n'est contactée qu'une fois par article. |
| 💸 **Offres reçues** | Accepte automatiquement au-dessus d'un seuil (ex. 90 %), fait une contre-offre (ex. 85 %) ou refuse sous un minimum (ex. 60 %). |
| 💬 **Réponses rapides** | Modèles de message insérés en un clic dans la conversation ouverte. |
| 📋 **Journal et quotas** | Chaque action est journalisée, avec des quotas par jour et des délais aléatoires entre actions (25 à 75 s par défaut). Bouton Arrêter. Export CSV dans les options. |

Popup : quotas du jour et interrupteurs des automatisations. Une notification Chrome s'affiche quand un quota est atteint ou qu'aucun onglet Vinted n'est ouvert.

## Installation (mode développeur)

1. Ouvre `chrome://extensions` et active le **Mode développeur**.
2. Clique sur **Charger l'extension non empaquetée** et choisis le dossier `vinted-tool/`.
3. Va sur https://www.vinted.fr, connecte-toi et clique sur le bouton ⚡ en bas à droite.

Les automatisations planifiées (favoris, offres) tournent tant qu'**un onglet Vinted reste ouvert** dans Chrome.

## Tests

```bash
npm test                                   # logique (offres, quotas, modèles…)
NODE_PATH=$(npm root -g) npm run test:e2e  # charge l'extension dans Chromium face à un faux Vinted
```

## ⚠️ À savoir

- **API non officielle.** L'extension appelle l'API web interne de Vinted avec ta session. Les chemins sont des
  meilleures estimations, non vérifiées sur le vrai site. Ils sont tous regroupés dans `ENDPOINTS` (`src/lib/vinted-api.js`).
  Si une action échoue, ouvre F12 > Réseau sur vinted.fr, refais l'action à la main et corrige le chemin ou le corps de la requête.
  Points les plus fragiles : la détection des notifications de favoris (`FAVORITE_ENTRY_TYPES`) et le format des offres reçues.
- **Conditions d'utilisation de Vinted.** L'automatisation peut aller contre les CGU de Vinted et entraîner une restriction du compte.
  Garde des quotas modestes et teste d'abord sur un compte secondaire.
- Si l'identifiant de membre n'est pas détecté, renseigne-le dans les options.

## Prochaines étapes possibles

Dashboard web (comptabilité CA/marge, export, multi-comptes), abonnements Stripe, suggestions de réponse par IA,
planification des publications, notifications push de vente, bordereaux PDF.
