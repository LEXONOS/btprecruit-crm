# Le produit d'essai des usines : une gourde isotherme inventée, modelée ici (aucun fichier à garder dans le dépôt),
# avec ce qu'un vrai modèle reconstruit contient : plusieurs pièces, des matières différentes (peinture mate, inox,
# caoutchouc) et une texture (la bande de couleur et ses graduations). Exportée en GLB, comme le modèle que fal renvoie.
#   python3 produit.py --sortie gourde.glb
import argparse
import math

import bpy
import bmesh


def matiere(nom, couleur, metal=0.0, rugosite=0.5, image=None):
    m = bpy.data.materials.new(nom)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*couleur, 1.0)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rugosite
    if image is not None:
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = image
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    return m


def texture_bande(largeur=1024, hauteur=256):
    # une bande orange, un liseré clair, et des graduations : de quoi voir si la texture suit bien la pièce
    img = bpy.data.images.new('bande', largeur, hauteur)
    px = [0.0] * (largeur * hauteur * 4)
    for y in range(hauteur):
        for x in range(largeur):
            i = (y * largeur + x) * 4
            r, g, b = 0.93, 0.42, 0.10
            if y < 14 or y > hauteur - 15:
                r, g, b = 0.96, 0.94, 0.90
            elif x % 64 < 5 and 60 < y < 196:
                r, g, b = 0.10, 0.11, 0.13
            elif x % 256 < 9 and 36 < y < 220:
                r, g, b = 0.10, 0.11, 0.13
            px[i:i + 4] = (r, g, b, 1.0)
    img.pixels = px
    img.pack()
    return img


def tour(nom, profil, segments=64):
    # une pièce de révolution : le profil (rayon, hauteur) tourné autour de l'axe vertical, avec ses coordonnées de texture
    me = bpy.data.meshes.new(nom)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    anneaux = []
    for (r, z) in profil:
        anneaux.append([bm.verts.new((r * math.cos(2 * math.pi * k / segments), r * math.sin(2 * math.pi * k / segments), z)) for k in range(segments)])
    zmin, zmax = profil[0][1], profil[-1][1]
    for a in range(len(anneaux) - 1):
        for k in range(segments):
            k2 = (k + 1) % segments
            f = bm.faces.new((anneaux[a][k], anneaux[a][k2], anneaux[a + 1][k2], anneaux[a + 1][k]))
            f.smooth = True
            coins = [(k, a), (k + 1, a), (k + 1, a + 1), (k, a + 1)]
            for boucle, (ku, av) in zip(f.loops, coins):
                z = profil[av][1]
                boucle[uv].uv = (ku / segments, (z - zmin) / max(1e-6, zmax - zmin))
    # les deux bouts fermés
    for anneau, sens in ((anneaux[0], -1), (anneaux[-1], 1)):
        f = bm.faces.new(anneau if sens > 0 else list(reversed(anneau)))
        f.smooth = False
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(nom, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def construire():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    peinture = matiere('peinture', (0.09, 0.22, 0.20), 0.0, 0.42)
    inox = matiere('inox', (0.78, 0.79, 0.80), 1.0, 0.22)
    caoutchouc = matiere('caoutchouc', (0.03, 0.03, 0.035), 0.0, 0.85)
    bande = matiere('bande', (1, 1, 1), 0.0, 0.5, texture_bande())

    # le corps (mètres) : un pied arrondi, des flancs droits, une épaule
    corps = tour('corps', [(0.030, 0.000), (0.036, 0.004), (0.037, 0.012), (0.037, 0.070), (0.037, 0.160), (0.036, 0.176), (0.031, 0.190), (0.026, 0.198)])
    corps.data.materials.append(peinture)
    # la bande de couleur, à peine plus large que le corps
    b = tour('bande', [(0.0374, 0.074), (0.0376, 0.076), (0.0376, 0.118), (0.0374, 0.120)])
    b.data.materials.append(bande)
    # le goulot en inox et le bouchon
    goulot = tour('goulot', [(0.0255, 0.198), (0.0255, 0.212), (0.0245, 0.214)])
    goulot.data.materials.append(inox)
    bouchon = tour('bouchon', [(0.0285, 0.214), (0.0290, 0.218), (0.0290, 0.238), (0.0270, 0.246), (0.0180, 0.250)])
    bouchon.data.materials.append(inox)
    # la semelle en caoutchouc
    semelle = tour('semelle', [(0.0300, -0.003), (0.0372, -0.001), (0.0372, 0.008), (0.0371, 0.010)])
    semelle.data.materials.append(caoutchouc)
    # l'anse du bouchon : un anneau
    bpy.ops.mesh.primitive_torus_add(major_radius=0.017, minor_radius=0.0035, major_segments=48, minor_segments=16, location=(0, 0, 0.262), rotation=(math.pi / 2, 0, 0))
    anse = bpy.context.active_object
    anse.name = 'anse'
    anse.data.materials.append(caoutchouc)
    bpy.ops.object.shade_smooth()


if __name__ == '__main__':
    import sys
    p = argparse.ArgumentParser()
    p.add_argument('--sortie', required=True)
    o = p.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
    construire()
    bpy.ops.export_scene.gltf(filepath=o.sortie, export_format='GLB', export_apply=True, export_yup=True)
    print('produit d\'essai :', o.sortie)
