# Le studio 3D de l'usine : des rendus photoréalistes (Blender, moteur Cycles) du modèle 3D d'un VRAI produit,
# reconstruit à partir de ses photos. Rien n'est inventé : la caméra et la lumière tournent autour du modèle.
#   python3 rendu3d.py --glb modele.glb --sortie dossier --quoi controle,packshots,tour,approche,revele
#                      [--fond '#E6E6E8'] [--accent '#F59E0B'] [--sombre '#14161B'] [--rapide]
# Sorties (dans --sortie) :
#   controle-face.png, -droite, -dos, -gauche, -34 : vues neutres pour vérifier que le modèle ressemble aux photos
#   pack-1.png ... pack-4.png : packshots carrés pour la fiche produit (fond studio clair, ombre douce ; le 4e sur la
#     couleur de la marque adoucie)
#   plan-tour/, plan-approche/, plan-revele/ : les images 9:16 des plans animés (24 images/s), encodées par l'usine
# Le modèle est mis à l'échelle (30 cm au plus grand), posé au sol, face vers la caméra (-Y : l'avant du glTF).
import argparse
import json
import math
import os
import sys
import time

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

TAILLE = 0.3          # la plus grande dimension du produit, en mètres
FOCALE = 70


def args():
    p = argparse.ArgumentParser()
    p.add_argument('--glb', required=True)
    p.add_argument('--sortie', required=True)
    p.add_argument('--quoi', default='controle,packshots,tour,approche,revele')
    p.add_argument('--fond', default='#E6E6E8')
    p.add_argument('--accent', default='#F59E0B')
    p.add_argument('--sombre', default='#14161B')
    p.add_argument('--rapide', action='store_true')
    p.add_argument('--echantillons', type=int, default=0)   # pour les plans : forcer le nombre d'échantillons
    p.add_argument('--fps', type=int, default=24)
    p.add_argument('--largeur', type=int, default=720)
    p.add_argument('--budget', type=int, default=840)       # secondes par plan animé : au-delà, on allège (0 : sans limite)
    return p.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])


def lineaire(hexa):
    # couleur sRGB (#rrggbb) -> linéaire (ce que Blender attend)
    h = hexa.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c)


def scene_vide():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    c = sc.cycles
    c.device = 'CPU'
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.03
    c.use_denoising = True
    for k, v in (('denoiser', 'OPENIMAGEDENOISE'), ('denoising_input_passes', 'RGB_ALBEDO_NORMAL')):
        try:
            setattr(c, k, v)
        except Exception:
            pass
    c.max_bounces = 6
    c.diffuse_bounces = 3
    c.glossy_bounces = 3
    c.transmission_bounces = 6
    c.transparent_max_bounces = 8
    c.volume_bounces = 0
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.sample_clamp_indirect = 4
    sc.render.film_transparent = False
    sc.render.use_persistent_data = True
    sc.view_settings.view_transform = 'AgX'
    for look in ('AgX - Medium High Contrast', 'Medium High Contrast'):
        try:
            sc.view_settings.look = look
            break
        except Exception:
            continue
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGB'
    sc.render.threads_mode = 'AUTO'
    return sc


def boite(mesh):
    mini = Vector((1e9, 1e9, 1e9))
    maxi = Vector((-1e9, -1e9, -1e9))
    for o in mesh:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            mini = Vector((min(mini[i], w[i]) for i in range(3)))
            maxi = Vector((max(maxi[i], w[i]) for i in range(3)))
    return mini, maxi


def importer(chemin):
    avant = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=chemin)
    objs = [o for o in bpy.data.objects if o not in avant]
    for o in [o for o in objs if o.type in ('CAMERA', 'LIGHT')]:
        objs.remove(o)
        bpy.data.objects.remove(o, do_unlink=True)
    mesh = [o for o in objs if o.type == 'MESH']
    if not mesh:
        raise SystemExit('aucun maillage dans le modèle')
    # tout sous un pivot : l'échelle, la position au sol, la rotation des plans animés
    pivot = bpy.data.objects.new('produit', None)
    bpy.context.scene.collection.objects.link(pivot)
    for o in [o for o in objs if o.parent is None]:
        o.parent = pivot
    bpy.context.view_layer.update()
    mini, maxi = boite(mesh)
    dim = maxi - mini
    k = TAILLE / max(dim)
    pivot.scale = (k, k, k)
    centre = (mini + maxi) / 2
    pivot.location = (-centre.x * k, -centre.y * k, -mini.z * k)
    bpy.context.view_layer.update()
    return pivot, mesh, dim * k


def materiau(nom, couleur, rugosite=0.55):
    m = bpy.data.materials.new(nom)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*couleur, 1)
    b.inputs['Roughness'].default_value = rugosite
    return m


def cyclorama(couleur):
    # un fond de studio sans angle : le sol remonte en courbe derrière le produit (vers +Y)
    import bmesh
    me = bpy.data.meshes.new('cyclo')
    bm = bmesh.new()
    prof = [(-4.0 + i * (4.6 / 13), 0.0) for i in range(14)]
    r = 1.2
    prof += [(0.6 + r * math.sin(math.pi / 2 * i / 16), r - r * math.cos(math.pi / 2 * i / 16)) for i in range(1, 17)]
    prof += [(0.6 + r, r + i * 0.6) for i in range(1, 8)]
    rangs = [[bm.verts.new((x, y, z)) for (y, z) in prof] for x in (-5.0, -2.5, 0.0, 2.5, 5.0)]
    for a, b in zip(rangs, rangs[1:]):
        for i in range(len(prof) - 1):
            bm.faces.new((a[i], b[i], b[i + 1], a[i + 1]))
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new('cyclo', me)
    bpy.context.scene.collection.objects.link(ob)
    ob.data.materials.append(materiau('fond', couleur, 0.62))
    return ob


def couleur_fond(cyclo, c):
    cyclo.data.materials[0].node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (*c, 1)


def lampe(nom, pos, vise, puissance, taille, couleur=(1, 1, 1), forme='RECTANGLE', taille_y=None):
    l = bpy.data.lights.new(nom, 'AREA')
    l.energy = puissance
    l.shape = forme
    l.size = taille
    if taille_y:
        l.size_y = taille_y
    l.color = couleur
    ob = bpy.data.objects.new(nom, l)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = pos
    ob.rotation_euler = (Vector(vise) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
    return ob


def eclairage(centre, taille):
    # trois boîtes à lumière et un plafonnier : la lumière d'un studio photo produit
    h = taille.z
    return {
        'cle': lampe('cle', (-0.9, -1.0, 0.75 + h), centre, 52, 1.1, (1.0, 0.98, 0.95)),
        'debouche': lampe('debouche', (1.1, -0.7, 0.35 + h * 0.5), centre, 17, 1.6),
        'contre': lampe('contre', (0.5, 0.9, 0.6 + h), centre, 42, 1.2, taille_y=0.25),
        'haut': lampe('haut', (0.0, -0.15, 1.3 + h), centre, 14, 1.4, forme='DISK'),
    }


def monde(couleur, force):
    w = bpy.data.worlds.new('monde')
    w.use_nodes = True
    bg = w.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value = (*couleur, 1)
    bg.inputs['Strength'].default_value = force
    bpy.context.scene.world = w
    return bg


def camera():
    c = bpy.data.cameras.new('cam')
    c.lens = FOCALE
    c.sensor_width = 36
    c.sensor_fit = 'AUTO'
    c.clip_start = 0.01
    c.clip_end = 100
    ob = bpy.data.objects.new('cam', c)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.scene.camera = ob
    return ob


def viser(cam, cible, azimut, elevation, distance):
    # azimut 0 : de face (caméra en -Y) ; 90 : à droite (+X)
    a, e = math.radians(azimut), math.radians(elevation)
    pos = Vector((cible[0] + distance * math.cos(e) * math.sin(a), cible[1] - distance * math.cos(e) * math.cos(a), cible[2] + distance * math.sin(e)))
    cam.location = pos
    cam.rotation_euler = (Vector(cible) - pos).to_track_quat('-Z', 'Y').to_euler()


def tourner_fond(cyclo, azimut):
    # le fond de studio fait toujours face à la caméra
    cyclo.rotation_euler = (0, 0, math.radians(azimut))


def cadrer(sc, cam, mesh, azimut, elevation, marge, centre, tous_angles=False):
    # la distance et le point visé qui font tenir tout le produit dans l'image, centré, avec la marge voulue
    # (tous_angles : le produit va tourner sur lui-même, on cadre l'enveloppe de toutes ses positions)
    coins = [o.matrix_world @ Vector(c) for o in mesh for c in o.bound_box]
    if tous_angles:
        r = max(math.hypot(p.x, p.y) for p in coins)
        zs = [p.z for p in coins]
        coins = [Vector((r * math.cos(a), r * math.sin(a), z)) for a in [k * math.pi / 8 for k in range(16)] for z in (min(zs), max(zs))]
    cible = Vector(centre)
    d = 1.0
    for _ in range(8):
        viser(cam, cible, azimut, elevation, d)
        bpy.context.view_layer.update()
        pts = [world_to_camera_view(sc, cam, p) for p in coins]
        x0, x1 = min(p.x for p in pts), max(p.x for p in pts)
        y0, y1 = min(p.y for p in pts), max(p.y for p in pts)
        d *= max(0.3, min(3.0, max(x1 - x0, y1 - y0) * marge))
        # recentrer : décaler la cible dans le plan de l'image
        droite = cam.matrix_world.to_3x3() @ Vector((1, 0, 0))
        haut = cam.matrix_world.to_3x3() @ Vector((0, 1, 0))
        ratio = sc.render.resolution_x / sc.render.resolution_y
        larg = 2 * d * math.tan(cam.data.angle / 2) * (1 if ratio >= 1 else ratio)
        haute = larg / ratio
        cible = cible + droite * (((x0 + x1) / 2 - 0.5) * larg) + haut * (((y0 + y1) / 2 - 0.5) * haute)
    viser(cam, cible, azimut, elevation, d)
    return cible, d


def regler(sc, largeur, hauteur, echantillons):
    sc.render.resolution_x = largeur
    sc.render.resolution_y = hauteur
    sc.render.resolution_percentage = 100
    sc.cycles.samples = echantillons


def rendre(sc, chemin):
    sc.render.filepath = chemin
    bpy.ops.render.render(write_still=True)


# Un plan animé, image par image, dans un temps donné. Les machines de l'usine ne vont pas toutes à la même vitesse
# (du simple au triple, mesuré sur GitHub) : après chaque image on projette la fin, et si le plan ne tient pas dans
# son budget, le nombre d'échantillons baisse juste ce qu'il faut (le débruiteur rattrape, et le grain reste fixe
# d'une image à l'autre). Jamais sous ECH_MIN : en dessous, l'image se dégrade ; le plan finit alors en retard
# plutôt que laid. Le nombre d'échantillons ne remonte jamais en cours de plan (pas de saut de qualité visible).
ECH_MIN = 3


def rendre_plan(sc, dossier, n, budget):
    debut = time.time()
    depart = ech = sc.cycles.samples
    t_ref, i_ref = None, 0
    allure = []                                   # [échantillons, images, secondes] par palier : ce que la machine a vraiment fait
    for i in range(n):
        t_image = time.time()
        sc.frame_set(i + 1)
        sc.render.filepath = os.path.join(dossier, '%04d' % (i + 1))
        bpy.ops.render.render(write_still=True)
        maintenant = time.time()
        if allure and allure[-1][0] == ech and i > 1:        # la première image, qui porte la mise en place, reste à part
            allure[-1][1] += 1
            allure[-1][2] += maintenant - t_image
        else:
            allure.append([ech, 1, maintenant - t_image])
        if t_ref is None:
            # la première image porte la mise en place de la scène : l'allure se mesure après elle
            t_ref, i_ref = maintenant, i
            continue
        reste = n - i - 1
        if not budget or not reste or ech <= ECH_MIN:
            continue
        par_image = (maintenant - t_ref) / (i - i_ref)
        fait = maintenant - debut
        if fait + reste * par_image > budget:
            # le temps qui reste, partagé entre les images qui restent, rapporté au coût actuel d'une image
            cible = ech * max(0.0, budget - fait) / (reste * par_image)
            ech = max(ECH_MIN, min(ech - 1, int(cible)))
            sc.cycles.samples = ech
            t_ref, i_ref = maintenant, i
    return {'images': n, 'echantillons': [depart, ech], 'duree': round(time.time() - debut, 1), 'budget': budget,
            'allure': [[e, k, round(t / k, 1)] for e, k, t in allure]}


def cle(obj, chemin, image, valeur=None):
    if valeur is not None:
        setattr(obj, chemin, valeur)
    obj.keyframe_insert(data_path=chemin, frame=image)


def main():
    o = args()
    os.makedirs(o.sortie, exist_ok=True)
    quoi = set(x.strip() for x in o.quoi.split(',') if x.strip())
    journal = {'debut': time.time(), 'etapes': {}}
    sc = scene_vide()
    pivot, mesh, taille = importer(o.glb)
    centre = (0.0, 0.0, taille.z / 2)
    fond, sombre, accent = lineaire(o.fond), lineaire(o.sombre), lineaire(o.accent)
    cyclo = cyclorama(fond)
    cam = camera()
    ciel = monde((0.9, 0.92, 0.95), 0.12)
    lum = eclairage(centre, taille)
    r = o.rapide

    def chrono(nom, t0):
        journal['etapes'][nom] = round(time.time() - t0, 1)

    # 1. les vues de contrôle : fond gris clair, cinq angles, pour comparer aux vraies photos
    if 'controle' in quoi:
        t0 = time.time()
        couleur_fond(cyclo, lineaire('#E9EBEF'))
        regler(sc, 640, 640, 12 if r else 24)
        for nom, az, el in (('face', 0, 8), ('droite', 90, 8), ('dos', 180, 8), ('gauche', 270, 8), ('34', -35, 22)):
            tourner_fond(cyclo, az)
            cadrer(sc, cam, mesh, az, el, 1.25, centre)
            rendre(sc, os.path.join(o.sortie, 'controle-' + nom + '.png'))
        couleur_fond(cyclo, fond)
        chrono('controle', t0)

    # 2. les packshots : carrés, fond studio clair ; le dernier sur la couleur de la marque, adoucie
    if 'packshots' in quoi:
        t0 = time.time()
        cote = 700 if r else 1400
        regler(sc, cote, cote, 16 if r else 48)
        for nom, az, el, coul in (('1', -32, 16, None), ('2', 0, 7, None), ('3', 58, 24, None), ('4', -20, 12, accent)):
            couleur_fond(cyclo, tuple(c * 0.5 + f * 0.5 for c, f in zip(coul, fond)) if coul else fond)
            tourner_fond(cyclo, az)
            cadrer(sc, cam, mesh, az, el, 1.32, centre)
            rendre(sc, os.path.join(o.sortie, 'pack-' + nom + '.png'))
        couleur_fond(cyclo, fond)
        chrono('packshots', t0)

    # 3. les plans animés (9:16, 24 images/s), rendus d'un seul tenant (les mouvements sont posés image par image)
    plans = [p for p in ('tour', 'approche', 'revele') if p in quoi]
    if plans:
        L = o.largeur
        H = int(round(L * 16 / 9 / 2) * 2)
        regler(sc, L, H, o.echantillons or (6 if r else 10))
        sc.render.fps = o.fps
        duree = {'tour': 4.0, 'approche': 3.0, 'revele': 3.0}
        base = {k: v.data.energy for k, v in lum.items()}
        for nom in plans:
            t0 = time.time()
            n = max(2, int((0.6 if r else duree[nom]) * o.fps))
            for ob in [pivot, cam, cam.data] + [l.data for l in lum.values()]:
                ob.animation_data_clear()
            for k, v in base.items():
                lum[k].data.energy = v
            pivot.rotation_euler = (0, 0, 0)
            tourner_fond(cyclo, {'tour': -18, 'approche': -22, 'revele': -10}[nom])
            cam.data.dof.use_dof = nom == 'approche'
            couleur_fond(cyclo, sombre if nom == 'revele' else fond)
            ciel.inputs['Strength'].default_value = 0.02 if nom == 'revele' else 0.12
            if nom == 'tour':
                cible, d = cadrer(sc, cam, mesh, -18, 10, 1.1, centre, True)
            elif nom == 'approche':
                cible, d = cadrer(sc, cam, mesh, -28, 14, 1.06, centre)
            else:
                cible, d = cadrer(sc, cam, mesh, -10, 7, 1.12, centre, True)
            for i in range(n):
                u = i / (n - 1)
                f = i + 1
                if nom == 'tour':
                    cle(pivot, 'rotation_euler', f, (0, 0, -2 * math.pi * u))
                    viser(cam, cible, -18, 10, d)
                elif nom == 'approche':
                    e = u * u * (3 - 2 * u)
                    dist = d * (1.0 - 0.4 * e)
                    viser(cam, (cible[0], cible[1], cible[2] + taille.z * 0.1 * e), -28 + 16 * e, 14 - 6 * e, dist)
                    cam.data.dof.aperture_fstop = 2.8
                    cle(cam.data.dof, 'focus_distance', f, dist)
                else:
                    e = min(1.0, u / 0.65)
                    e = e * e * (3 - 2 * e)
                    cle(lum['cle'].data, 'energy', f, base['cle'] * (0.03 + 0.97 * e))
                    cle(lum['debouche'].data, 'energy', f, base['debouche'] * 0.35 * e)
                    cle(lum['haut'].data, 'energy', f, base['haut'] * 0.4 * e)
                    cle(lum['contre'].data, 'energy', f, base['contre'] * (0.7 + 1.1 * min(1.0, u * 2)))
                    cle(pivot, 'rotation_euler', f, (0, 0, math.radians(-25 + 35 * u)))
                    viser(cam, cible, -10, 7 + 4 * u, d * (1.04 - 0.06 * u))
                cle(cam, 'location', f)
                cle(cam, 'rotation_euler', f)
            dossier = os.path.join(o.sortie, 'plan-' + nom)
            os.makedirs(dossier, exist_ok=True)
            sc.frame_start, sc.frame_end = 1, n
            sc.cycles.samples = o.echantillons or (6 if r else 10)
            journal.setdefault('plans', {})[nom] = rendre_plan(sc, dossier, n, o.budget)
            chrono('plan-' + nom, t0)
            journal.setdefault('images', {})[nom] = n

    journal['total'] = round(time.time() - journal['debut'], 1)
    journal['taille'] = [round(x, 3) for x in taille]
    with open(os.path.join(o.sortie, 'journal-' + '-'.join(sorted(quoi)) + '.json'), 'w') as f:
        json.dump(journal, f)
    print(json.dumps(journal))


if __name__ == '__main__':
    main()
