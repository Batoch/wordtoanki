# ⚡ Word to Anki HTML Converter

Petit outil web (une seule page HTML, sans dépendance) qui convertit un tableau ou du texte copié depuis **Microsoft Word** en HTML propre, prêt à être collé dans l'éditeur HTML d'une carte **Anki**.

👉 **En ligne : [wordtoanki.batoch.fr](https://wordtoanki.batoch.fr)**

## Fonctionnalités

- **Collage riche** : récupère le HTML brut du presse-papiers (et pas seulement le texte).
- **Nettoyage du HTML Word** : supprime les styles `mso-*`, les attributs `class`, les commentaires conditionnels Word et les `<span>` vides.
- **Tableaux** : ajoute automatiquement un style de bordure lisible (`border-collapse`, largeur 100 %).
- **Mode Enhanced** : en plus du nettoyage, force `margin-bottom: 0cm` sur tous les paragraphes pour des cartes plus compactes.
- **Auto-convert** au collage (Standard ou Enhanced, via les mini-interrupteurs sur les boutons).
- **Auto-copy** : le résultat est copié directement dans le presse-papiers.
- **Auto-paste** (optionnel) : un clic dans la zone d'entrée lit le presse-papiers (le navigateur demande l'autorisation).

## Utilisation

1. Copier le tableau / texte dans Word.
2. Coller (`Ctrl` + `V`) dans la zone **Input** de la page.
3. Le HTML nettoyé apparaît dans **Output** et est copié automatiquement.
4. Dans Anki, ouvrir l'éditeur HTML du champ (`Ctrl` + `Shift` + `X`) et coller.

### Raccourcis

| Raccourci | Action |
|---|---|
| `Ctrl` + `Enter` | Conversion standard |
| `Ctrl` + `Shift` + `Enter` | Conversion Enhanced |

## Utilisation hors ligne

Tout tourne dans le navigateur, aucune donnée n'est envoyée. Il suffit de télécharger `index.html` et de l'ouvrir localement.

## Hébergement

Le site est servi par **GitHub Pages** depuis la branche `main` (racine du dépôt), avec le domaine personnalisé défini dans le fichier `CNAME`.
