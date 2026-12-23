# Plan : VintPilot Studio (création d'annonces façon Kavis, dans VintPilot)

> Statut : **préparation uniquement, rien n'est codé.** On attend le feu vert.

## Décisions prises

- **Téléphone : iPhone.** On cible l'app « Userscripts » dans Safari, comme sur l'iPad, et on n'optimise pas pour Android.
- **Pas de service payant pour les photos.** Seule la retouche gratuite sur l'appareil est prévue. La photo « portée » générée par IA et le défroissage sont retirés.
- **SKU : pas d'habitude pour l'instant.** La référence est facultative :
  - VintPilot en crée une courte tout seul (ex. `A042`), discrète en fin de description, et désactivable ;
  - si une étiquette écrite à la main apparaît sur une photo, l'IA la lit et l'utilise à la place ;
  - elle sert à relier l'annonce, la vente, le prix d'achat et l'emplacement de rangement.

## Objectif

Une seule appli qui réunit les deux :

- **Ce que VintPilot fait déjà** (inspiré d'autovint et Bleam) : republication, messages aux favoris, offres, réponses IA, messages après la vente, bordereaux, tableau de bord.
- **La création d'annonces façon Kavis** : des photos en vrac deviennent des annonces prêtes, que tu vérifies puis publies.

Elle doit marcher sur **téléphone, iPad et PC**, avec une interface soignée. On reprend les fonctions et le parcours de Kavis, mais avec l'identité de VintPilot (cintre, violet « mûre »), pas avec leur nom ni leur look.

## Où ça tourne (sans serveur, sans abonnement)

| Appareil | Comment | Peut publier ? |
|---|---|---|
| PC / Mac | Extension Chrome (déjà là) | Oui |
| iPad | Script de l'app « Userscripts » dans Safari (déjà là) | Oui |
| iPhone | Le même script (l'app Userscripts existe sur iPhone) | Oui, depuis le site mobile vinted.fr |
| Android | Firefox + Tampermonkey (même script) | Oui |

- Tout reste sur l'appareil : les photos et brouillons sont stockés en local (IndexedDB), et la clé IA aussi.
- Il n'y a pas de synchro entre appareils au départ. On peut l'ajouter plus tard par un export ou import de fichier.

## Le parcours « Créer » (nouvel onglet principal)

1. **Ton style** : une seule fois, l'IA lit tes 20 à 30 dernières annonces (titres, ton, formules, emoji, hashtags, mention de mesures) et en tire un « profil de style ». Tu peux le modifier dans Réglages.
2. **Déposer les photos** : tu choisis tout un lot dans la photothèque (iPhone/iPad) ou tu glisses un dossier (PC).
   - Les photos sont réduites sur l'appareil.
   - Elles sont mises dans l'ordre de prise de vue (date EXIF).
3. **Regroupement automatique** : l'IA regarde des miniatures et range les photos par article.
   - Tu corriges en glissant une photo d'un article à l'autre, en fusionnant ou en séparant.
   - Elle choisit aussi la meilleure photo de couverture.
4. **Rédaction de chaque fiche, en parallèle avec une limite** : l'IA remplit :
   - **titre** avec les mots-clés que tapent les acheteurs (modèle, coupe, matière, époque, taille) ;
   - **description** dans ton style ;
   - **catégorie, marque, taille, état, couleurs, matière** ;
   - **mesures lues sur les photos** (mètre ruban posé sur le vêtement) ;
   - **ta référence (SKU)** lue sur l'étiquette ou le papier dans la photo, ajoutée à la fin du titre ou de la description ;
   - **prix conseillé** (voir l'idée 1 plus bas) ;
   - **défauts repérés** sur les photos, signalés pour que tu confirmes.
5. **Vérification** : une carte par article.
   - Photos en carrousel, champs modifiables, champs incertains surlignés (« marque à confirmer »).
   - Boutons Valider ou Passer. Sur téléphone, on balaie à droite pour valider.
6. **Publication** : une file d'attente avec des délais au hasard, comme la republication.
   - Envoi des photos, puis création de l'annonce.
   - Correspondance automatique avec les listes Vinted (catégorie, marque, taille, état, couleurs, format de colis).
   - En secours : remplissage du formulaire « Vendre » de Vinted, que tu n'as plus qu'à valider.
   - Option « Brouillon Vinted » pour publier plus tard.
7. **Suivi** : chaque annonce garde son SKU et son prix d'achat. Le tableau de bord sait alors quelle annonce s'est vendue et avec quelle marge.

## Photos retouchées

- **Sans service payant**, directement sur l'appareil : recadrage droit, luminosité et contraste auto, balance des blancs. Le détourage sur fond uni, plus lourd, se fait sur l'appareil s'il est assez puissant (PC, iPad récent).
- ~~Photo « portée » et défroissage par IA~~ : abandonnés (décision : pas de service payant).

## Idées en plus (au-delà de Kavis et Bleam)

1. **Prix conseillé par comparaison** : chercher sur Vinted les annonces semblables (marque, type, taille, état). Montrer la fourchette de prix et la médiane, puis te proposer un prix « vente rapide » et un prix « bon prix ».
2. **Détection de doublon** : prévenir si une photo ou un article ressemble à une annonce déjà en ligne ou déjà vendue.
3. **Dictée** : sur téléphone, tu dictes « petit trou manche gauche, porté deux fois » et c'est ajouté aux notes de l'article.
4. **Modèles par catégorie** : des mesures attendues selon le type (jean : taille, entrejambe, longueur ; pull : aisselle à aisselle, longueur). L'IA dit ce qui manque.
5. **Lots** : proposer une remise lot automatique quand un même acheteur a plusieurs de tes articles en favoris.
6. **Calendrier de mise en ligne** : publier les annonces préparées petit à petit aux heures où il y a le plus d'acheteurs, au lieu de tout d'un coup.
7. **Baisse de prix progressive** : sur les annonces sans favori après X jours, en plus de la republication.
8. **Inventaire par SKU** : où est rangé l'article (bac, étagère), pour le retrouver vite au moment de l'envoi. Affiché aussi sur le bordereau.
9. **Statistiques de création** : temps gagné, délai moyen de vente des annonces créées par l'outil, articles qui stagnent.

## Interface (téléphone, iPad, PC)

- **Une seule appli plein écran**, avec la même navigation partout :
  - téléphone : barre d'onglets en bas ;
  - iPad : barre latérale plus contenu, avec la vérification en deux colonnes (photos à gauche, fiche à droite) ;
  - PC : barre latérale plus grille.
- **Onglets** : Accueil, Créer, Annonces, Acheteurs, Envois, Stats. Les réglages sont accessibles depuis l'en-tête.
- Le petit panneau flottant sur Vinted reste en raccourci : état, tâches en cours, bouton « Ouvrir le Studio ».
- Cibles tactiles de 44 px ou plus, glisser-déposer au doigt et à la souris, mode sombre, animations discrètes, accessible au clavier.

## Coûts estimés (IA, ta clé)

- Regroupement de 50 photos (miniatures) : environ 2 à 4 centimes.
- Rédaction d'une fiche (3 à 6 photos) : environ 1 à 3 centimes.
- Il n'y a ni abonnement ni quota.

## Risques et points à vérifier sur le vrai site

- Les adresses de l'API Vinted bougent : il y aura des secours par la page Vinted et un apprentissage automatique, comme pour les ventes.
- Publier beaucoup d'un coup peut alerter Vinted : file d'attente lente avec délais au hasard, et pas de multi-comptes.
- Safari sur iPhone limite la mémoire : on réduit les photos dès l'import et on traite par petits groupes.

## Ordre de construction proposé

1. Stockage local des brouillons et photos, et écran « Créer » (dépôt, tri, vérification), sur les trois tailles d'écran.
2. Profil de style, regroupement IA et rédaction complète (mesures, SKU, mots-clés).
3. Correspondance avec les listes Vinted et publication en file, avec le formulaire en secours.
4. Prix conseillé par comparaison, puis doublons, dictée et modèles de mesures.
5. Retouche photo sur l'appareil (gratuite).
6. Refonte de l'appli complète en « Studio » plein écran, avec le panneau flottant en raccourci.


## État (0.6.0)

Construit : étapes 1 à 6 (Studio plein écran, rangement et rédaction par l'IA, correspondance avec les listes Vinted, prix par comparaison, doublons, dictée, retouche sur l'appareil, référence et rangement). Testé sur un faux Vinted ; les adresses de l'API de Vinted pour les catégories, marques, tailles, couleurs et la création d'annonces restent à confirmer sur le vrai site.
