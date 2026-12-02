"""Génère le site d'un commerce à partir de sa fiche JSON.

Utilisation :
    python replique/generateur/generer.py replique/clients/exemple-snack.json

Le site est créé dans replique/sites/<identifiant>/index.html.
Par défaut, c'est une MAQUETTE : un bandeau indique qu'elle a été proposée
par Réplique et qu'elle n'est pas le site officiel du commerce, et elle est
cachée des moteurs de recherche. Mettre "maquette": false dans la fiche
quand le client a accepté et payé.
"""
import datetime
import html
import json
import re
import sys
import urllib.parse
from pathlib import Path

RACINE = Path(__file__).resolve().parent
MODELE = RACINE / "modele.html"
SORTIE = RACINE.parent / "sites"

# Fonds utilisés quand le commerce n'a pas encore fourni de photo.
FONDS_PAR_DEFAUT = {
    "hero": "linear-gradient(135deg, {c} 0%, #1a1a1a 100%)",
    "apropos": "linear-gradient(160deg, {c} 0%, #f6f4f1 140%)",
}


def e(texte):
    return html.escape(str(texte), quote=True)


def fond(fiche, cle):
    photo = fiche.get(f"photo_{cle}")
    if photo:
        return f'url("{e(photo)}")'
    return FONDS_PAR_DEFAUT[cle].format(c=fiche["couleur"])


def logo(nom):
    mots = nom.split()
    if len(mots) == 1:
        return e(nom)
    return f"{e(' '.join(mots[:-1]))} <span>{e(mots[-1])}</span>"


def etoiles(note):
    pleines = round(float(note))
    return "★" * pleines + "☆" * (5 - pleines)


def generer(chemin_fiche):
    fiche = json.loads(Path(chemin_fiche).read_text(encoding="utf-8"))
    maquette = fiche.get("maquette", True)
    tel_lien = re.sub(r"[^\d+]", "", fiche["telephone"])
    if tel_lien.startswith("0"):
        tel_lien = "+33" + tel_lien[1:]

    note = fiche.get("note_google")
    nb_avis = fiche.get("nombre_avis")
    note_hero = ""
    if note:
        note_hero = (
            f'<div class="note"><span class="etoiles">{etoiles(note)}</span>'
            f"{e(note)}/5 sur Google"
            + (f" · {e(nb_avis)} avis" if nb_avis else "")
            + "</div>"
        )

    avis = fiche.get("avis", [])
    section_avis = ""
    if avis:
        cartes = "".join(
            f'<div class="avi"><div class="etoiles">{etoiles(a.get("note", 5))}</div>'
            f'<p>« {e(a["texte"])} »</p><div class="auteur">{e(a["auteur"])}</div></div>'
            for a in avis
        )
        section_avis = (
            '<section><div class="wrap"><h2>Ce que disent nos clients</h2>'
            '<p class="sous">Avis publiés sur Google</p>'
            f'<div class="avis">{cartes}</div></div></section>'
        )

    reseaux = fiche.get("reseaux", {})
    liens_reseaux = "".join(
        f'<p>🔗 <a href="{e(url)}" target="_blank" rel="noopener">{e(nom)}</a></p>'
        for nom, url in reseaux.items()
    )

    bandeau = ""
    if maquette:
        bandeau = (
            '<div class="bandeau">Maquette proposée par <b>Réplique</b> — '
            "exemple non officiel, créé à partir des informations publiques "
            "de l'établissement.</div>"
        )

    valeurs = {
        "nom": e(fiche["nom"]),
        "logo": logo(fiche["nom"]),
        "type": e(fiche["type"]),
        "ville": e(fiche["ville"]),
        "accroche": e(fiche["accroche"]),
        "couleur": e(fiche["couleur"]),
        "fond_hero": fond(fiche, "hero"),
        "fond_apropos": fond(fiche, "apropos"),
        "telephone": e(fiche["telephone"]),
        "tel_lien": e(tel_lien),
        "adresse": e(fiche["adresse"]),
        "adresse_url": e(urllib.parse.quote_plus(fiche["adresse"])),
        "apropos_titre": e(fiche["apropos_titre"]),
        "apropos_texte": e(fiche["apropos_texte"]),
        "points_forts": "".join(f"<li>{e(p)}</li>" for p in fiche["points_forts"]),
        "offre_titre": e(fiche["offre_titre"]),
        "offre_sous_titre": e(fiche.get("offre_sous_titre", "")),
        "offre": "".join(
            f'<div class="plat"><div><h3>{e(o["nom"])}</h3>'
            f'<p>{e(o.get("description", ""))}</p></div>'
            f'<div class="prix">{e(o.get("prix", ""))}</div></div>'
            for o in fiche["offre"]
        ),
        "horaires": "".join(
            f"<tr><td>{e(jour)}</td><td>{e(h)}</td></tr>"
            for jour, h in fiche["horaires"].items()
        ),
        "note_hero": note_hero,
        "section_avis": section_avis,
        "liens_reseaux": liens_reseaux,
        "bandeau": bandeau,
        "robots": '<meta name="robots" content="noindex, nofollow">' if maquette else "",
        "annee": str(datetime.date.today().year),
    }

    page = MODELE.read_text(encoding="utf-8")
    for cle, valeur in valeurs.items():
        page = page.replace("{{" + cle + "}}", valeur)

    restants = re.findall(r"\{\{(\w+)\}\}", page)
    if restants:
        sys.exit(f"Champs non remplis dans le modèle : {sorted(set(restants))}")

    dossier = SORTIE / fiche["identifiant"]
    dossier.mkdir(parents=True, exist_ok=True)
    (dossier / "index.html").write_text(page, encoding="utf-8")
    return dossier / "index.html"


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("Utilisation : python generer.py <fiche.json> [<fiche2.json> ...]")
    for chemin in sys.argv[1:]:
        print("Site créé :", generer(chemin))
