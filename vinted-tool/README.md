# ⚡ VintPilot — extension Chrome d'automatisation Vinted

Outil perso : un panneau intégré à vinted.fr pour automatiser les tâches répétitives, et un tableau de bord pour suivre ventes, marge et stock.
Aucune limite d'usage, aucun compte ni abonnement : tout reste dans ton navigateur (`chrome.storage.local`).
(Nom provisoire : remplace « VintPilot » dans `manifest.json`, `src/content/panel.js`, `src/popup/` et `src/options/`.)

![Tableau de bord](docs/dashboard.png)

![Panneau](docs/panel.png) ![Journal](docs/journal.png) ![Annonce par IA](docs/annonce-ia.png)

## Studio : des photos aux annonces (0.6)

Bouton **Créer des annonces** (accueil du panneau, onglet Annonces, fenêtre de l'extension).
Plein écran au-dessus de Vinted, pensé pour iPhone, iPad et ordinateur :

1. **Photos** : tout un lot d'un coup (glisser-déposer et dossiers sur ordinateur). Elles restent sur l'appareil (IndexedDB).
2. **Trier** : l'IA range les photos par article (ou sans IA, par heure de prise). On corrige en touchant
   des photos puis « Déplacer ici », « Nouvel article », « Couverture », « Tourner », ou en glissant.
   Notes par article, dictée au micro.
3. **Vérifier** : l'IA rédige titre, description, catégorie, marque, taille, état, couleurs, mesures, défauts,
   dans ton style (appris sur tes annonces). Catégorie, marque, taille et couleurs sont cherchées dans les listes
   de Vinted ; les champs douteux sont surlignés « à vérifier ». Prix conseillé d'après les annonces semblables
   en ligne (vendre vite / médiane / patient). Alerte doublon. Référence automatique (ex. A001) ou lue sur la photo.
   Rangement (imprimé sur le bordereau) et prix d'achat (marge du tableau de bord).
4. **Publier** : une par une avec les pauses au hasard, ou étalées (une toutes les N minutes), ou en brouillons
   Vinted. En cas de refus : « Ouvrir dans Vinted » pré-remplit le formulaire de vente.

Retouche photo automatique (lumière, contraste) faite sur l'appareil, gratuite, désactivable.

## Fonctionnalités (MVP)

| Module | Ce qu'il fait |
|---|---|
| 🔄 **Republication en masse** | Sélectionne des annonces (toutes, ou celles en ligne depuis plus de N jours), les recrée avec leurs photos réimportées, puis supprime l'ancienne. Variation de prix optionnelle (ex. −5 % à chaque repub). |
| 💙 **Messages auto aux favoris** | Toutes les N minutes, lit les notifications « ajouté en favori » et envoie un message personnalisé (`{username}`, `{title}`, `{price}`), plus une offre remisée en option. Chaque personne n'est contactée qu'une fois par article. |
| 💸 **Offres reçues** | Accepte automatiquement au-dessus d'un seuil (ex. 90 %), fait une contre-offre (ex. 85 %) ou refuse sous un minimum (ex. 60 %). |
| 💬 **Réponses rapides** | Modèles de message insérés en un clic dans la conversation ouverte. |
| 🤖 **Assistant IA (réponses)** | Onglet 💬 Messages. **✨ Suggérer une réponse** : l'IA lit la conversation ouverte et la fiche de l'article, puis écrit une réponse dans la zone de saisie ; tu relis et tu envoies. **Mode automatique** (optionnel) : répond seule aux messages non lus. Elle laisse la main (et l'écrit dans le journal) pour un litige, un colis, une demande de remise hors de tes règles ou une info qu'elle n'a pas. Les messages avec une offre en attente sont laissés au module Offres. |
| 📝 **Aide à la mise en ligne** | Onglet 📝 Annonce, sur le formulaire « Vendre » de Vinted : à partir de tes photos et de quelques notes, l'IA rédige le titre, la description (avec hashtags) et propose un prix, une catégorie, une taille et un état. **⤵ Remplir le formulaire** les met dans les champs de Vinted. Blocs de texte réutilisables (envoi, lots…) à ajouter d'un clic à la description. |
| 📦 **Bordereaux en un clic** | Onglet 📦 Envois : liste les ventes à expédier, récupère leurs bordereaux et les réunit dans **un seul PDF** prêt à imprimer, pour **imprimante thermique** (étiquette 10×15 ou 10×10 cm, bordereau tourné et agrandi), à 2 ou 4 par feuille A4, ou au format d'origine. Sous chaque bordereau : « 1/3 · article · acheteur · prix », et la même liste dans l'ordre s'affiche dans le panneau. Si Vinted fournit une page A4 avec le bordereau dans un coin, choisis la partie à garder. Les ventes déjà imprimées sont marquées. Bouton **📤 Envoyer vers Labelnize** : ouvre le menu Partager d'iOS avec le PDF pour l'envoyer à l'app de l'imprimante thermique. Sur iPad : ouvre le PDF puis Partager > Imprimer. |
| 🎁 **Messages après vente** | Un remerciement dès qu'un article est vendu, puis une demande d'avis N heures après la fin de la commande (24 h par défaut). Seules les ventes faites après l'activation sont concernées, et chaque message n'est envoyé qu'une fois. Vérifié lors de la synchro des ventes (toutes les 30 min). |
| 📋 **Journal** | Chaque action est journalisée. Pas de limite par jour. Le délai aléatoire entre deux actions (25 à 75 s par défaut, réglable dès 1 s) sert seulement à ne pas se faire repérer par Vinted. Bouton Arrêter. |
| 📊 **Tableau de bord** | Page de l'extension (popup > Tableau de bord). **Vue d'ensemble** : CA, marge, nombre de ventes, panier moyen, graphique CA et marge sur 12 mois, articles à republier. **Ventes** : toutes tes ventes Vinted synchronisées, avec prix d'achat, frais et notes saisis dans le tableau, ventes manuelles et export CSV. **Stock** : articles en ligne, prix d'achat (reporté sur la vente quand l'article part), marge potentielle, âge, favoris et vues. **Activité** : republications, messages et offres sur 30 jours, plus le journal. |
| 🔔 **Notifications de vente** | Synchro automatique toutes les 30 min tant qu'un onglet Vinted est ouvert, avec une notification Chrome « Article vendu ! » à chaque nouvelle vente. |

### Activer l'assistant IA

L'IA utilise **Claude** (Anthropic) avec ta propre clé API : c'est toi qui paies, à l'usage, sans abonnement.

1. Crée un compte sur https://console.anthropic.com, puis **Settings > Billing** : ajoute du crédit (5 € suffisent pour commencer).
2. **Settings > API Keys > Create Key** : copie la clé (elle commence par `sk-ant-`).
3. Dans VintPilot, ⚙ **Options > Assistant IA** : colle la clé, choisis le modèle, remplis ton profil de vendeur (délais d'envoi, remises sur les lots, ce que tu acceptes ou non), puis **Enregistrer**.

Coût indicatif avec Claude Opus 5.5 : environ 1 centime par réponse, 2 à 3 centimes par annonce avec photos. Sonnet 5.5 coûte deux fois moins.
La clé reste sur ton appareil : dans `chrome.storage.local` sur Chrome, dans le stockage privé de l'app Userscripts sur iPad (jamais dans le stockage de vinted.fr). Elle n'est envoyée qu'à `api.anthropic.com`.

La marge n'est calculée que sur les ventes dont tu as saisi le prix d'achat. Le nombre de ventes sans prix d'achat est indiqué à côté.

## Installation (mode développeur)

1. Ouvre `chrome://extensions` et active le **Mode développeur**.
2. Clique sur **Charger l'extension non empaquetée** et choisis le dossier `vinted-tool/`.
3. Va sur https://www.vinted.fr, connecte-toi et clique sur le bouton ⚡ en bas à droite.

Les automatisations planifiées (favoris, offres) tournent tant qu'**un onglet Vinted reste ouvert** dans Chrome.

## Installation sur iPad (sans Mac)

Sur iPad, Chrome n'accepte pas d'extensions. On utilise donc la **version script** (`dist/vintpilot.user.js`) avec l'app gratuite **Userscripts**.

1. Installe **Userscripts** (développeur Justin Wasack) depuis l'App Store et ouvre-la une fois.
2. **Réglages > Apps > Safari > Extensions > Userscripts** : active-la, puis dans « Autres sites web », choisis **Autoriser**.
3. Dans Safari, ouvre ce lien :
   https://raw.githubusercontent.com/louisadtpro/tradepilot-bot/claude/loving-hopper-gsespc/vinted-tool/dist/vintpilot.user.js
4. Touche l'icône **aA** (ou la pièce de puzzle) dans la barre d'adresse, puis **Userscripts** et **Installer**.
5. Va sur https://www.vinted.fr, connecte-toi : le bouton ⚡ apparaît en bas à droite.
   📊 dans le panneau ouvre le tableau de bord, ⚙ ouvre les options.

Différences avec la version Chrome :
- les données sont dans le stockage de vinted.fr sur l'iPad : elles ne sont pas partagées avec Chrome sur ordinateur ;
- les automatisations (favoris, offres, synchro des ventes) ne tournent que **pendant que l'onglet Vinted est ouvert et affiché** : iPadOS met en pause les onglets en arrière-plan ;
- « Article vendu ! » s'affiche en bandeau dans la page, pas en notification système.

Depuis la version 0.3 (assistant IA), le script demande l'accès à `api.anthropic.com` : accepte-le dans Userscripts si l'app le propose.

Pour mettre à jour : dans l'app Userscripts, appuie sur « Rechercher les mises à jour », ou réinstalle depuis le lien.
Pour regénérer le script après une modification : `node tools/build-userscript.js`.

## Tests

`npm run test:studio` : parcours complet du Studio sur iPhone simulé (faux Vinted, fausse IA).


```bash
npm install                                # SDK Anthropic + esbuild (pour regénérer src/lib/anthropic.bundle.js)
npm test                                   # logique (offres, compta, statistiques…)
NODE_PATH=$(npm root -g) npm run test:e2e  # extension, tableau de bord et IA dans Chromium face à un faux Vinted et une fausse API Claude
NODE_PATH=$(npm root -g) npm run test:ipad # version script, en émulation iPad tactile
```

## ⚠️ À savoir

- **API non officielle.** L'extension appelle l'API web interne de Vinted avec ta session. Les chemins sont des
  meilleures estimations, non vérifiées sur le vrai site. Ils sont tous regroupés dans `ENDPOINTS` (`src/lib/vinted-api.js`).
  Si une action échoue, ouvre F12 > Réseau sur vinted.fr, refais l'action à la main et corrige le chemin ou le corps de la requête.
  Points les plus fragiles : la détection des notifications de favoris (`FAVORITE_ENTRY_TYPES`), le format des offres reçues
  et la liste des ventes (`soldOrders`).
- **Conditions d'utilisation de Vinted.** L'automatisation peut aller contre les CGU de Vinted et entraîner une restriction du compte.
  Si tu baisses beaucoup les délais, le risque augmente. Teste d'abord sur un compte secondaire.
- **Adresses apprises.** Si les favoris, la synchro des ventes ou les bordereaux échouent (404, 401), ouvre une fois la page correspondante sur Vinted (la cloche 🔔 des notifications, Mes commandes > Vendus, ou un bordereau depuis une commande) : VintPilot repère l'adresse que le site utilise et la réutilise. Journal > 🔧 Diagnostic montre les adresses apprises et celles vues sur la page.
- Si l'identifiant de membre n'est pas détecté, renseigne-le dans les options.
- **Formulaire « Vendre ».** Le remplissage cherche les champs `title`, `description` et `price`. Si Vinted les nomme autrement, le texte est copié dans le presse-papiers ; les sélecteurs sont dans `FORM` (`src/content/panel.js`).
- **Réponses automatiques par IA.** L'IA peut se tromper : commence par les suggestions manuelles, et n'active le mode automatique qu'une fois ton profil de vendeur bien rempli.

## Prochaines étapes possibles

Planification des publications.
