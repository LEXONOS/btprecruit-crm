# Une police de la marque prête pour les sous-titres (libass) : le fichier woff2 de la tour (lib/sites/polices) devient
# un TTF à la graisse voulue (instance d'une police variable), sous un nom de famille unique (KTitre, KTexte, KLigne)
# pour que libass la trouve sans confusion avec une autre graisse.
#   python3 polices_pub.py <police.woff2> <graisse> <famille> <sortie.ttf>
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer


def main():
    source, graisse, famille, sortie = sys.argv[1], float(sys.argv[2]), sys.argv[3], sys.argv[4]
    f = TTFont(source)
    if "fvar" in f:
        loc = {}
        for a in f["fvar"].axes:
            if a.axisTag == "wght":
                loc["wght"] = max(a.minValue, min(a.maxValue, graisse))
            else:
                loc[a.axisTag] = a.defaultValue
        f = instancer.instantiateVariableFont(f, loc, updateFontNames=False)
    f.flavor = None
    nom = f["name"]
    # le nom de famille unique (Windows et Mac), le style « Regular » : la graisse est dans le dessin
    for rec in list(nom.names):
        if rec.nameID in (16, 17, 21, 22, 25):
            nom.removeNames(nameID=rec.nameID)
    for plateforme, encodage, langue in ((3, 1, 0x409), (1, 0, 0)):
        nom.setName(famille, 1, plateforme, encodage, langue)
        nom.setName("Regular", 2, plateforme, encodage, langue)
        nom.setName(famille, 4, plateforme, encodage, langue)
        nom.setName(famille.replace(" ", ""), 6, plateforme, encodage, langue)
    if "OS/2" in f:
        f["OS/2"].usWeightClass = 400
        f["OS/2"].fsSelection = (f["OS/2"].fsSelection & ~0b1100001) | 0b1000000
    if "head" in f:
        f["head"].macStyle = 0
    f.save(sortie)


if __name__ == "__main__":
    main()
