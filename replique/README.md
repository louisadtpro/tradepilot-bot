# Réplique — Sites vitrines pour commerces de proximité

Kit pour démarcher des commerces sans site internet, **100 % par email**.

## Contenu

| Dossier | Ce qu'il contient |
|---|---|
| `generateur/` | Le modèle de site et le script qui le remplit automatiquement |
| `clients/` | Une fiche (fichier `.json`) par commerce prospecté |
| `sites/` | Les sites générés, prêts à être mis en ligne |
| `prospection/emails.md` | Premier email, relances et réponses toutes prêtes |
| `prospection/devis-modele.md` | Modèle de devis avec les mentions obligatoires |

## Pour chaque commerce

1. **Repérer** sur Google Maps un commerce avec de bons avis et sans bouton « Site Web ».
2. **Créer sa fiche** : copier `clients/exemple-snack.json`, changer le nom du fichier et
   l'`identifiant`, remplir avec ses vraies informations (nom, horaires, adresse, quelques avis).
3. **Générer le site** :
   ```
   python replique/generateur/generer.py replique/clients/<fichier>.json
   ```
4. **Mettre la maquette en ligne** sur un lien privé (Netlify ou Vercel, gratuits).
5. **Envoyer le premier email** (`prospection/emails.md`), puis les relances à J+4 et J+10.
6. **Le client accepte** → devis, acompte, photos → passer `"maquette": false`
   dans sa fiche, regénérer, mettre en ligne sur son nom de domaine.

## Bon à savoir
- Tant que `"maquette": true`, le site affiche un bandeau « Maquette proposée par Réplique,
  exemple non officiel » et n'apparaît pas sur Google. **Ne jamais retirer ce bandeau avant
  l'accord du commerce** : sans lui, on pourrait croire que c'est son site officiel.
- Les photos (`photo_hero`, `photo_apropos` dans la fiche) ne sont ajoutées qu'avec celles
  fournies par le client. En attendant, un dégradé de couleur les remplace.
- Un suivi simple dans un tableau suffit : commerce, ville, email, date d'envoi, relance 1,
  relance 2, réponse, STOP.
