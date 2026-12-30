# Le plateau d'Iris : le VRAI produit (une de ses vraies photos, détourée et agrandie) posé dans un décor de studio
# construit et éclairé par Blender (Cycles, sur le processeur). Rien n'est inventé : le décor est de la géométrie aux
# couleurs de la marque, le produit est sa photo, pixel pour pixel. Le même cadre se rend en plein jour et le soir (la
# lampe s'allume et éclaire vraiment le mur) : la vitrine fond l'un dans l'autre.
#   python3 plateau.py --commande commande.json --photos dossier --sortie dossier [--vues cle,cle] [--detoures]
# commande : { sources: [{ n, photo, angle: 'face'|'plongee', taille: 'table'|'sol', boite, point, trous, retirer, allume,
#              abat, jaune, degres, epaisseur }], vues: [{ cle, source, decor, lumiere: 'jour'|'soleil'|'soir', mur, objet,
#              sol, l, h, cote: -1|0|1, echelle, eteint, mot }], modele: 'isnet'|'birefnet' }
# (toutes les coordonnées sont des fractions de la photo d'origine, de 0 à 1)
import argparse, hashlib, json, math, os, sys, time, urllib.request
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ICI = os.path.dirname(os.path.abspath(__file__))


# ── 1. le vrai produit : détouré, agrandi ──
# Les modèles de détourage : ISNet (général), puis BiRefNet pour le second essai ; téléchargés une fois, vérifiés
MODELES = {
    'isnet': ('https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx', 'fc16ebd8b0c10d971d3513d564d01e29', (.5, .5, .5), (1., 1., 1.), False),
    'birefnet': ('https://github.com/danielgatis/rembg/releases/download/v0.0.0/BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx', '4fab47adc4ff364be1713e97b7e66334', (.485, .456, .406), (.229, .224, .225), True)
}


def modele(nom):
    url, md5, moy, ec, sig = MODELES[nom]
    dossier = os.environ.get('PLATEAU_MODELES') or os.path.join(os.path.expanduser('~'), '.plateau'); os.makedirs(dossier, exist_ok=True)
    f = os.path.join(dossier, nom + '.onnx')
    for essai in range(3):
        if not os.path.exists(f): urllib.request.urlretrieve(url, f)
        h = hashlib.md5()
        with open(f, 'rb') as x:
            for bloc in iter(lambda: x.read(1 << 20), b''): h.update(bloc)
        if h.hexdigest() == md5: break
        os.remove(f); time.sleep(4)
    else: raise RuntimeError('modèle de détourage abîmé : ' + nom)
    import onnxruntime as ort
    o = ort.SessionOptions(); o.intra_op_num_threads = os.cpu_count() or 2
    s = ort.InferenceSession(f, o, providers=['CPUExecutionProvider']); entree = s.get_inputs()[0].name

    def masque(im):
        a = np.asarray(im.convert('RGB').resize((1024, 1024), Image.Resampling.LANCZOS)).astype(np.float32); a = a / max(1e-6, a.max())
        a = ((a - np.array(moy, np.float32)) / np.array(ec, np.float32)).transpose(2, 0, 1)[None].astype(np.float32)
        p = s.run(None, {entree: a})[0][:, 0]; p = 1 / (1 + np.exp(-p)) if sig else p; p = np.squeeze((p - p.min()) / max(1e-6, float(p.max() - p.min())))
        return np.asarray(Image.fromarray((p * 255).astype('uint8'), 'L').resize(im.size, Image.Resampling.LANCZOS))
    return masque


def agrandisseur():
    # Real-ESRGAN (réseau général x4 v3, licence BSD-3) : quatre fois plus de pixels, sans rien inventer d'autre
    import ncnn
    net = ncnn.Net(); net.opt.use_vulkan_compute = False; net.opt.num_threads = os.cpu_count() or 2
    base = os.path.join(ICI, 'modeles', 'RealESRGAN_General_x4_v3'); net.load_param(base + '.param'); net.load_model(base + '.bin')

    def x4(rgb, tuile=192, bord=12):
        h, w, _ = rgb.shape; out = np.zeros((h * 4, w * 4, 3), np.float32)
        for y in range(0, h, tuile):
            for x in range(0, w, tuile):
                y0, x0 = max(0, y - bord), max(0, x - bord); y1, x1 = min(h, y + tuile + bord), min(w, x + tuile + bord)
                t = np.ascontiguousarray(rgb[y0:y1, x0:x1].transpose(2, 0, 1).astype(np.float32) / 255)
                ex = net.create_extractor(); ex.input('data', ncnn.Mat(t)); _, o = ex.extract('output'); o = np.array(o).transpose(1, 2, 0)
                yy, xx = min(h, y + tuile), min(w, x + tuile)
                out[y * 4:yy * 4, x * 4:xx * 4] = o[(y - y0) * 4:(yy - y0) * 4, (x - x0) * 4:(xx - x0) * 4]
        return np.clip(out * 255, 0, 255).astype(np.uint8)
    return x4


def elargir(bx, plein, src, W, H):
    # la boîte donnée à l'œil coupe parfois le produit (le haut d'un anneau) : tant que le même objet continue au-delà de
    # son bord, elle le suit ; pas s'il se fond dans un meuble ou tout le décor (la plus grande part serait dehors)
    import cv2
    m = (plein > 110).astype('uint8'); f = max(3, int(max(W, H) * .006)) | 1
    for r in src.get('retirer') or []: m[int(r[1] * H):int(r[3] * H) + 1, int(r[0] * W):int(r[2] * W) + 1] = 0
    n, lab, st, _ = cv2.connectedComponentsWithStats(cv2.dilate(m, np.ones((f, f), 'uint8')))
    p = src.get('point') or [(bx[0] + bx[2]) / 2 / W, (bx[1] + bx[3]) / 2 / H]; x, y = int(min(W - 1, p[0] * W)), int(min(H - 1, p[1] * H))
    k = lab[y, x]
    if not k:
        t = np.bincount(lab[bx[1]:bx[3], bx[0]:bx[2]].ravel(), minlength=n); t[0] = 0; k = int(t.argmax()) if t.max() else 0
    if not k: return bx
    objet = (lab == k) & (m > 0); tout = max(1, int(objet.sum())); dedans = int(objet[bx[1]:bx[3], bx[0]:bx[2]].sum())
    x0, y0, l, h = [int(v) for v in st[k][:4]]
    if dedans < .45 * tout or l * h > .86 * W * H: return bx
    g = int(max(W, H) * .02)
    return [max(0, min(bx[0], x0 - g)), max(0, min(bx[1], y0 - g)), min(W, max(bx[2], x0 + l + g)), min(H, max(bx[3], y0 + h + g))]


def detourer(src, photo, masque, x4, maxi=2200):
    # le produit visé (sa boîte, un point dedans), sans son fond ; les vides à l'intérieur (l'anneau d'une lampe, une anse)
    # se vident aussi ; rend l'image détourée et sa boîte dans la photo d'origine
    import cv2
    im = Image.open(photo).convert('RGB'); W, H = im.size
    b = src.get('boite') or [0, 0, 1, 1]; m = .035
    bx = [int(max(0, b[0] - m) * W), int(max(0, b[1] - m) * H), int(min(1, b[2] + m) * W), int(min(1, b[3] + m) * H)]
    entier = masque(im); bx = elargir(bx, entier, src, W, H)
    plein = entier[bx[1]:bx[3], bx[0]:bx[2]]; coupe = im.crop(bx)
    if (bx[2] - bx[0]) * (bx[3] - bx[1]) < .92 * W * H:
        # (vue de près aussi : ce qu'elle voit nettement complète la vue entière, qui perdait la base d'une lampe)
        pres = masque(coupe); a = np.maximum(plein, np.where(pres > 200, pres, 0))
    else: a = plein.copy()
    a = a.astype('uint8').copy(); h, w = a.shape; rgb = np.asarray(coupe).copy()
    vers = lambda p: (int(np.clip(p[0] * W - bx[0], 0, w - 1)), int(np.clip(p[1] * H - bx[1], 0, h - 1)))
    for r in src.get('retirer') or []:
        (x0, y0), (x1, y1) = vers(r[:2]), vers(r[2:]); a[y0:y1 + 1, x0:x1 + 1] = 0
    for t in src.get('trous') or []:
        # la couleur du fond, vue à travers : même teinte de proche en proche autour du point donné
        x, y = vers(t); g = np.zeros((h + 2, w + 2), 'uint8'); lisse = cv2.bilateralFilter(rgb, 7, 24, 5)
        cv2.floodFill(lisse.copy(), g, (x, y), 0, (9, 9, 9), (9, 9, 9), 4 | (255 << 8) | cv2.FLOODFILL_MASK_ONLY)
        t0 = g[1:-1, 1:-1]
        if 0 < (t0 > 0).sum() < .55 * max(1, (a > 90).sum()): a[cv2.dilate(t0, np.ones((3, 3), 'uint8')) > 0] = 0
    n, lab = cv2.connectedComponents((a > 90).astype('uint8'))
    if n < 2: raise RuntimeError('aucun objet détouré sur la photo ' + str(src.get('n')))
    x, y = vers(src.get('point') or [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]); k = lab[y, x]; t = np.bincount(lab.ravel()); t[0] = 0
    if k == 0 or t[k] < .05 * t.max(): k = int(t.argmax())
    # (les morceaux du même produit, séparés par un vide fin, restent avec lui)
    ok = [i for i in range(1, n) if i == k or t[i] > .12 * t[k]]
    g = cv2.dilate(np.isin(lab, ok).astype('uint8'), np.ones((5, 5), 'uint8')) > 0; a = np.where(g, a, 0).astype('uint8')
    ys, xs = np.where(a > 24); y0, y1, x0, x1 = int(ys.min()), int(ys.max()) + 1, int(xs.min()), int(xs.max()) + 1
    rgb = rgb[y0:y1, x0:x1]; a = a[y0:y1, x0:x1]; grand = max(rgb.shape[:2])
    if grand < 1500:
        gd = x4(rgb); al = cv2.resize(a, (gd.shape[1], gd.shape[0]), interpolation=cv2.INTER_CUBIC); f = 1.6
    else: gd = rgb; al = a; f = .8
    al = np.clip((al.astype(np.float32) - 40) * 1.28, 0, 255); al = cv2.GaussianBlur(al, (0, 0), f); al = np.clip((al - 70) * 1.62, 0, 255).astype('uint8')
    o = Image.fromarray(np.dstack([gd, al]), 'RGBA')
    if max(o.size) > maxi: o.thumbnail((maxi, maxi), Image.Resampling.LANCZOS)
    boite = [(bx[0] + x0) / W, (bx[1] + y0) / H, (bx[0] + x1) / W, (bx[1] + y1) / H]
    q = .004; bord = [boite[0] < q, boite[1] < q, boite[2] > 1 - q, boite[3] > 1 - q]
    return o, [round(v, 4) for v in boite], [k for k, v in zip(['gauche', 'haut', 'droite', 'bas'], bord) if v]


# ── 2. le plateau ──
import bpy
from mathutils import Vector


def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4) for x in c)


def teinter(h, f):
    # f > 0 : vers le blanc ; f < 0 : vers le noir
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) for i in (0, 2, 4)]; v = 255 if f > 0 else 0; f = abs(f)
    return '#%02x%02x%02x' % tuple(round(x + (v - x) * f) for x in c)


def charger(chemin):
    im = Image.open(chemin).convert('RGBA'); a = np.asarray(im)[:, :, 3]
    ys, xs = np.where(a > 24)
    return im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))


def zone_allumee(im, allume):
    # les parties qui eclairent : celle du point donne, et les autres aussi claires qu'elle
    if not allume: return None
    import cv2
    a = np.asarray(im).astype(np.float32); h, w = a.shape[:2]
    lum = a[:, :, :3].min(axis=2); m = ((lum > 205) & (a[:, :, 3] > 120)).astype('uint8')
    n, lab = cv2.connectedComponents(m)
    if n < 2: return None
    x, y = int(np.clip(allume[0] * w, 0, w - 1)), int(np.clip(allume[1] * h, 0, h - 1))
    r = max(3, int(max(w, h) * .03)); v = lab[max(0, y - r):y + r, max(0, x - r):x + r]; v = v[v > 0]
    t = np.bincount(lab.ravel()); t[0] = 0; k = np.bincount(v.ravel()).argmax() if len(v) else t.argmax()
    corps = max(1, int((a[:, :, 3] > 120).sum()))
    if t[k] < corps * .004: return None
    ok = [i for i in range(1, n) if i == k or (t[i] > max(corps * .006, t[k] * .08) and lum[lab == i].mean() > 236)]
    z = np.isin(lab, ok).astype('uint8')
    z = cv2.dilate(z, np.ones((3, 3), 'uint8'), iterations=max(1, int(max(w, h) / 500)))
    return cv2.GaussianBlur(z.astype(np.float32), (0, 0), max(1, max(w, h) / 700))


def neutraliser(im, jaune, zone):
    # une photo prise sous une lumiere jaune : la dominante est retiree (en partie) du corps du produit
    if not jaune: return im
    a = np.asarray(im).astype(np.float32); k = (a[:, :, 3] > 160) & (a[:, :, :3].max(axis=2) > 30)
    if zone is not None: k &= zone < .1
    if k.sum() < 200: return im
    m = a[:, :, :3][k].mean(axis=0); g = m.mean(); f = np.clip(g / np.maximum(m, 1), .6, 2.6); f = 1 + (f - 1) * float(jaune)
    c = a[:, :, :3] * f; c *= (a[:, :, :3].mean(axis=2, keepdims=True) + 1) / (c.mean(axis=2, keepdims=True) + 1)
    if zone is not None: c = c * (1 - zone[:, :, None]) + a[:, :, :3] * zone[:, :, None]
    return Image.fromarray(np.dstack([np.clip(c, 0, 255), a[:, :, 3:4]]).astype(np.uint8), 'RGBA')


def etalonner(im, lumiere, zone, eteint, mur, abat=None):
    # la photo prend la lumiere du plateau : le soir, ce que la lampe n'eclaire pas s'assombrit et bleuit ; eteinte en
    # plein jour, le verre redevient une matiere (opale, eclairee de gauche)
    a = np.asarray(im).astype(np.float32) / 255; rgb = a[:, :, :3] ** 2.2; al = a[:, :, 3:4]; h, w = rgb.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    if lumiere == 'soir':
        froid = np.array([.50, .57, .78], np.float32)
        if zone is not None:
            ys, xs = np.where(zone > .5); cy, cx = ys.mean(), xs.mean(); r = max(ys.std() + xs.std(), max(h, w) * .06)
            d = np.sqrt((yy - cy) ** 2 + (xx - cx) ** 2); g = (1 / (1 + (d / (r * 2.6)) ** 2))[:, :, None]
            corps = rgb * (froid * .55 + np.array([1.12, .92, .70], np.float32) * g * 1.0)
            z = zone[:, :, None]; lampe = np.clip(rgb, .82, 1) * np.array([1.0, .93, .80], np.float32) * 1.25
            rgb = corps * (1 - z) + lampe * z
        elif abat:
            # un abat-jour allume : le tissu rougeoie, le pied prend la lumiere qui tombe
            y1, y2 = abat[0] * h, abat[1] * h; cx = w * .5; r = w * .5
            d = np.sqrt((yy - y2) ** 2 + ((xx - cx) * .8) ** 2); g = np.where(yy > y2, 1 / (1 + (d / (r * .95)) ** 2), 0)[:, :, None]
            t = np.clip(1 - np.abs((yy - (y1 + y2) / 2) / max(1, (y2 - y1) * .75)), 0, 1)[:, :, None] * (yy <= y2)[:, :, None]
            rgb = rgb * (froid * .55 + np.array([1.25, .98, .70], np.float32) * g * 1.15 + np.array([2.4, 1.35, .70], np.float32) * t) + np.array([.055, .022, .006], np.float32) * t
        else: rgb = rgb * froid * .8
    elif zone is not None and eteint:
        ys, xs = np.where(zone > .5); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
        gx = np.clip((xx - x0) / max(1, x1 - x0), 0, 1); gy = np.clip((yy - y0) / max(1, y1 - y0), 0, 1)
        rr = np.sqrt((gx - .5) ** 2 + (gy - .5) ** 2); o = (.99 - .15 * gx - .16 * gy - .10 * np.clip((rr - .34) / .16, 0, 1) + .05 * np.exp(-(((gx - .30) / .15) ** 2 + ((gy - .24) / .15) ** 2)))[:, :, None] * np.array([1, .972, .925], np.float32)
        z = zone[:, :, None]; rgb = rgb * (1 - z) + (np.clip(o, 0, 1) ** 1.6) * z
    # le decor se reflete un peu sur les bords
    import cv2
    bord = al - cv2.erode(al, np.ones((3, 3), np.uint8), iterations=max(1, int(max(h, w) / 420)))[:, :, None]
    bord = cv2.GaussianBlur(bord, (0, 0), max(1, max(h, w) / 500))[:, :, None]
    m = np.array(lin(mur), np.float32) * (.35 if lumiere == 'soir' else 1.0)
    rgb = rgb * (1 - bord * .30) + m * bord * .30
    return Image.fromarray(np.dstack([np.clip(rgb, 0, 1) ** (1 / 2.2), al]).clip(0, 1).__mul__(255).astype(np.uint8), 'RGBA')


# ── Blender ──
class Plateau:
    def __init__(s, l, h, ech):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        s.sc = sc = bpy.context.scene; sc.render.engine = 'CYCLES'; c = sc.cycles; c.device = 'CPU'; c.samples = ech
        c.use_adaptive_sampling = True; c.adaptive_threshold = .03; c.use_denoising = True
        c.max_bounces = 6; c.diffuse_bounces = 4; c.transparent_max_bounces = 12; c.caustics_reflective = False; c.caustics_refractive = False
        sc.render.resolution_x = l; sc.render.resolution_y = h; sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.file_format = 'PNG'
        w = bpy.data.worlds.new('m'); sc.world = w; w.use_nodes = True; s.bg = w.node_tree.nodes['Background']; s.mats = {}

    def mat(s, coul, rug=.9, bump=.05, ech=14, genre=None):
        cle = (coul, rug, bump, ech, genre)
        if cle in s.mats: return s.mats[cle]
        m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rug
        L = nt.links.new; co = nt.nodes.new('ShaderNodeTexCoord')
        if genre == 'bois' or genre == 'parquet':
            mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1.2, 14, 14) if genre == 'bois' else (.9, 9, 1); L(co.outputs['Object'], mp.inputs[0])
            n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 3.2; n.inputs['Detail'].default_value = 9; n.inputs['Roughness'].default_value = .62; L(mp.outputs[0], n.inputs[0])
            r = nt.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .30; r.color_ramp.elements[1].position = .74
            r.color_ramp.elements[0].color = (*lin(teinter(coul, -.22)), 1); r.color_ramp.elements[1].color = (*lin(teinter(coul, .10)), 1); L(n.outputs[0], r.inputs[0])
            sortie = r.outputs[0]
            if genre == 'parquet':
                br = nt.nodes.new('ShaderNodeTexBrick'); br.inputs['Scale'].default_value = 1; br.inputs['Mortar Size'].default_value = .004; br.inputs['Brick Width'].default_value = 1.5; br.inputs['Row Height'].default_value = .17
                br.inputs['Color1'].default_value = (.93, .93, .93, 1); br.inputs['Color2'].default_value = (.70, .70, .70, 1); br.inputs['Mortar'].default_value = (.24, .24, .24, 1); br.offset = .37; L(co.outputs['Object'], br.inputs[0])
                mu = nt.nodes.new('ShaderNodeMix'); mu.data_type = 'RGBA'; mu.blend_type = 'MULTIPLY'; mu.inputs[0].default_value = 1
                L(sortie, mu.inputs[6]); L(br.outputs[0], mu.inputs[7]); sortie = mu.outputs[2]
            L(sortie, b.inputs['Base Color'])
        else: b.inputs['Base Color'].default_value = (*lin(coul), 1)
        if bump:
            n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = ech; n.inputs['Detail'].default_value = 7; bu = nt.nodes.new('ShaderNodeBump'); bu.inputs['Strength'].default_value = bump; bu.inputs['Distance'].default_value = .02
            L(co.outputs['Object'], n.inputs[0]); L(n.outputs[0], bu.inputs['Height']); L(bu.outputs[0], b.inputs['Normal'])
        s.mats[cle] = m; return m

    def _fin(s, o, m, bis=.012, seg=4):
        if bis:
            x = o.modifiers.new('b', 'BEVEL'); x.width = bis; x.segments = seg; x.limit_method = 'ANGLE'
        o.data.materials.clear(); o.data.materials.append(m)
        try:
            for q in o.data.polygons: q.use_smooth = True
            w = o.modifiers.new('n', 'WEIGHTED_NORMAL')
        except Exception: pass
        return o

    def boite(s, x, y, z, l, p, h, m, rot=0, bis=.012):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + h / 2)); o = bpy.context.object; o.scale = (l, p, h); bpy.ops.object.transform_apply(scale=True); o.rotation_euler = (0, 0, math.radians(rot)); return s._fin(o, m, bis)

    def cylindre(s, x, y, z, r, h, m, bis=.012, couche=False):
        bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=(x, y, z + (r if couche else h / 2)), vertices=192, rotation=(math.pi / 2, 0, 0) if couche else (0, 0, 0)); return s._fin(bpy.context.object, m, bis)

    def boule(s, x, y, z, r, m):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=(x, y, z + r), segments=96, ring_count=64); return s._fin(bpy.context.object, m, 0)

    def cyclo(s, coul, prof=1.9, r=.9):
        N = 32; pts = [(-6, 0)] + [(prof - r + r * math.sin(t * math.pi / 2 / N), r - r * math.cos(t * math.pi / 2 / N)) for t in range(N + 1)] + [(prof, 7)]
        v = []; f = []
        for y, z in pts: v += [(-12, y, z), (12, y, z)]
        for i in range(len(pts) - 1): f.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
        me = bpy.data.meshes.new('c'); me.from_pydata(v, [], f); me.update(); o = bpy.data.objects.new('c', me); s.sc.collection.objects.link(o)
        for q in me.polygons: q.use_smooth = True
        o.data.materials.append(s.mat(coul, .96, .04, 7)); return o

    def piece(s, mur, sol, prof=1.35, genre='parquet'):
        # un mur peint, sa plinthe, un sol
        s.boite(0, prof + .1, 0, 24, .2, 7, s.mat(mur, .96, .05, 9), bis=0)
        s.boite(0, prof - .012, 0, 24, .035, .13, s.mat(teinter(mur, .18), .6, 0), bis=.008)
        bpy.ops.mesh.primitive_plane_add(size=1, location=(0, prof - 6, 0)); o = bpy.context.object; o.scale = (24, 12, 1); bpy.ops.object.transform_apply(scale=True)
        o.data.materials.append(s.mat(sol, .42 if genre == 'parquet' else .8, .03, 30, genre)); return o

    def aire(s, loc, cible, taille, p, coul, spread=None):
        d = bpy.data.lights.new('a', 'AREA'); d.size = taille; d.energy = p; d.color = coul
        if spread: d.spread = math.radians(spread)
        o = bpy.data.objects.new('a', d); s.sc.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(cible) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o

    def point(s, loc, p, coul, r=.1):
        d = bpy.data.lights.new('p', 'POINT'); d.energy = p; d.color = coul; d.shadow_soft_size = r; o = bpy.data.objects.new('p', d); s.sc.collection.objects.link(o); o.location = loc; o.visible_camera = False; return o

    def soleil(s, depuis, vers, force, coul, angle=.9):
        d = bpy.data.lights.new('s', 'SUN'); d.energy = force; d.color = coul; d.angle = math.radians(angle); o = bpy.data.objects.new('s', d); s.sc.collection.objects.link(o); o.rotation_euler = (Vector(vers) - Vector(depuis)).to_track_quat('-Z', 'Y').to_euler(); return o

    def croisee(s, depuis, vers, l=1.5, h=2.1, nx=2, ny=3, ep=.07, d=3.0):
        # une fenetre hors champ : son ombre sur le mur
        dirv = (Vector(vers) - Vector(depuis)).normalized(); c = Vector(vers) - dirv * d; q = dirv.to_track_quat('-Z', 'Y'); noir = s.mat('#101010', 1, 0)
        ob = []
        G = 9
        def bande(x, y, a, b):
            bpy.ops.mesh.primitive_plane_add(size=1); o = bpy.context.object; o.scale = (a, b, 1); o.rotation_euler = q.to_euler(); o.location = c + q @ Vector((x, y, 0)); o.visible_camera = False; o.visible_diffuse = False; o.visible_glossy = False; o.data.materials.append(noir); ob.append(o)
        bande(-(l / 2 + G / 2), 0, G, G * 2 + h); bande(l / 2 + G / 2, 0, G, G * 2 + h); bande(0, h / 2 + G / 2, l, G); bande(0, -(h / 2 + G / 2), l, G)
        for i in range(1, nx): bande(-l / 2 + l * i / nx, 0, ep, h)
        for j in range(1, ny): bande(0, -h / 2 + h * j / ny, l, ep * .8)


def poser(P, im, x, y, z, haut, larg, chemin, frontal=True, rot=0.0):
    im.save(chemin)
    bpy.ops.mesh.primitive_plane_add(size=1, location=(x, y, z + haut / 2), rotation=(math.pi / 2, 0, 0)); o = bpy.context.object; o.scale = (larg, haut, 1)
    m = bpy.data.materials.new('p'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new; L = nt.links.new
    tx = N('ShaderNodeTexImage'); tx.image = bpy.data.images.load(chemin); tx.interpolation = 'Cubic'; tx.extension = 'CLIP'
    em = N('ShaderNodeEmission'); tr = N('ShaderNodeBsdfTransparent'); mx = N('ShaderNodeMixShader'); ou = N('ShaderNodeOutputMaterial'); lp = N('ShaderNodeLightPath')
    df = N('ShaderNodeBsdfDiffuse'); df.inputs[0].default_value = (.25, .25, .25, 1); m2 = N('ShaderNodeMixShader')
    # vu par la camera : les vrais pixels ; vu par la lumiere : une matiere qui fait de l'ombre
    L(tx.outputs[0], em.inputs[0]); L(lp.outputs['Is Camera Ray'], m2.inputs[0]); L(df.outputs[0], m2.inputs[1]); L(em.outputs[0], m2.inputs[2])
    L(tx.outputs[1], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(m2.outputs[0], mx.inputs[2]); L(mx.outputs[0], ou.inputs[0])
    o.data.materials.append(m)
    # le meme plan tourne d'un quart de tour, invisible : l'ombre d'un volume, pas celle d'une carte
    bpy.ops.mesh.primitive_plane_add(size=1, location=(x, y, z + haut / 2), rotation=(math.pi / 2, 0, math.pi / 2)); o2 = bpy.context.object; o2.scale = (larg * .8, haut, 1); o2.visible_camera = False; o2.data.materials.append(m)
    return o


def etiquette(P, mot, x, y, z, rot, l, p, h, sortie):
    # un mot imprimé sur la face d'un carton, comme au tampon : l'encre brune boit un peu dans le papier (les boîtes du
    # décor tournent autour de l'origine de la scène : le mot aussi)
    import cv2
    mot = ' '.join(str(mot).split())[:32].upper(); f = ImageFont.truetype(os.path.join(ICI, 'modeles', 'carton.ttf'), 210)
    mots = mot.split(' '); lignes = [mot]
    if len(mot) > 13 and len(mots) > 1:
        lignes = min(([' '.join(mots[:k]), ' '.join(mots[k:])] for k in range(1, len(mots))), key=lambda q: abs(len(q[0]) - len(q[1])))
    tailles = [f.getbbox(q) for q in lignes]; L = max(t[2] for t in tailles) + 60; hl = 196; H = hl * len(lignes) + 70
    im = Image.new('L', (L, H), 0); d = ImageDraw.Draw(im)
    for k, q in enumerate(lignes): d.text((30, 18 + k * hl), q, fill=255, font=f)
    a = np.asarray(im).astype(np.float32) / 255; rng = np.random.default_rng(3); n = cv2.GaussianBlur(rng.normal(0, 1, a.shape).astype(np.float32), (0, 0), 5); n = n / max(1e-6, float(np.abs(n).max()))
    a = np.clip(cv2.GaussianBlur(a, (0, 0), 1.2) * np.clip(.90 + n * .55, 0, 1), 0, 1); ch = os.path.join(sortie, '_mot.png')
    Image.fromarray(np.dstack([np.full((H, L, 3), (52, 34, 22), 'uint8'), (a * 235).astype('uint8')]), 'RGBA').save(ch)
    lg = min(l * .60, h * .50 * L / H); ht = lg * H / L; t = math.radians(rot); px, py = -l * .5 + lg * .5 + l * .09, -(p / 2 + .0035)
    bpy.ops.mesh.primitive_plane_add(size=1, location=((x + px) * math.cos(t) - (y + py) * math.sin(t), (x + px) * math.sin(t) + (y + py) * math.cos(t), z + h * .66), rotation=(math.pi / 2, 0, t)); o = bpy.context.object; o.scale = (lg, ht, 1)
    m = bpy.data.materials.new('mot'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = .95; tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = bpy.data.images.load(ch); tx.extension = 'CLIP'
    nt.links.new(tx.outputs[0], b.inputs['Base Color']); nt.links.new(tx.outputs[1], b.inputs['Alpha']); o.data.materials.append(m); o.visible_shadow = False


def base(im):
    # la largeur du pied (les 3 % du bas) et son centre, en fractions
    a = np.asarray(im)[:, :, 3] > 90; h, w = a.shape; b = a[int(h * .97):].any(axis=0); xs = np.where(b)[0]
    if not len(xs): return .5, .5
    return (xs.max() - xs.min() + 1) / w, (xs.max() + xs.min()) / 2 / w


def appuis(im):
    # les endroits ou le produit touche le sol : un pied plein, ou plusieurs (un trepied) ; [(centre, largeur)] en fractions
    a = np.asarray(im)[:, :, 3] > 90; h, w = a.shape; b = a[int(h * .975):].any(axis=0); out = []; d = None
    for i in range(w + 1):
        v = i < w and b[i]
        if v and d is None: d = i
        if not v and d is not None:
            if i - d > w * .004: out.append(((d + i) / 2 / w, (i - d) / w))
            d = None
    # (deux appuis presque collés n'en font qu'un)
    f = []
    for c, l in out:
        if f and (c - l / 2) - (f[-1][0] + f[-1][1] / 2) < .03: g = f[-1][0] - f[-1][1] / 2; f[-1] = ((g + c + l / 2) / 2, c + l / 2 - g)
        else: f.append((c, l))
    return f or [(.5, .5)]


def finir(chemin, soir, grain=1.0):
    # le developpement : le halo des hautes lumieres, un peu de contraste, le grain fin
    import cv2
    a = np.asarray(Image.open(chemin).convert('RGB')).astype(np.float32) / 255; h, w = a.shape[:2]
    hl = np.clip(a - (.80 if soir else .97), 0, 1) * (4.2 if soir else 2)
    g = cv2.GaussianBlur(hl, (0, 0), w / 90) * .34 + cv2.GaussianBlur(hl, (0, 0), w / 26) * .30 + cv2.GaussianBlur(hl, (0, 0), w / 9) * .22
    g = g * np.array([1, .80, .55], np.float32) if soir else g * .35
    a = 1 - (1 - np.clip(a, 0, 1)) * (1 - np.clip(g, 0, 1))
    a = a + (a - .5) * .05 * (1 - np.abs(a - .5) * 2)
    rng = np.random.default_rng(7); n = cv2.GaussianBlur(rng.normal(0, 1, (h, w)).astype(np.float32), (0, 0), .8)[:, :, None]
    a = np.clip(a + n * .006 * grain, 0, 1); Image.fromarray((a * 255 + .5).astype(np.uint8)).save(chemin)


def rendre(cmd, v, sortie, ech):
    # cmd : la source (le produit détouré, ses réglages) ; v : la vue
    t = time.time(); soir = v.get('lumiere') == 'soir'; soleil = v.get('lumiere') == 'soleil'
    L, H = int(v['l']), int(v['h']); mur = v['mur']; objet = v.get('objet') or teinter(mur, .10); sol = v.get('sol') or '#B98F63'
    P = Plateau(L, H, ech); large = L / H
    abat = cmd.get('abat'); im = charger(cmd['produit']); z = zone_allumee(im, cmd.get('allume')) if not abat else None; im = neutraliser(im, cmd.get('jaune'), z); im = etalonner(im, v.get('lumiere'), z, bool(v.get('eteint')), mur, abat)
    W0, H0 = im.size; decor = v['decor']; grand = cmd.get('taille') == 'sol'; plongee = cmd.get('angle') == 'plongee'
    e = float(v.get('echelle') or 1)
    haut = 1.0 * e; larg = haut * W0 / H0
    lim = (1.05 if not plongee else 1.15) * e
    if larg > lim: larg = lim; haut = larg * H0 / W0
    cote = float(v.get('cote') or 0)              # -1 : le produit a gauche ; 1 : a droite (la place du texte)
    fl, fc = base(im); bl = larg * fl; zb = 0; y0 = 0
    cadre = 1.95 if not grand else 1.42           # hauteur de l'image, en hauteurs de produit
    champ = cadre * (max(haut, .62) if not plongee else larg / 1.02)
    if large > 1.3: champ *= .86
    if large < .95: champ = max(champ, larg * 1.38 / large)
    x = cote * champ * large * .25
    ph = {'jour': 0, 'soleil': 0, 'soir': 0}
    cls = lambda f, r=.92, b=.05, e=18: P.mat(teinter(objet, f), r, b, e)
    # ── le decor ──
    if decor in ('socle', 'marches', 'arche', 'nu') or plongee:
        P.cyclo(mur, prof=1.7 if not plongee else 3.4)
        if plongee:
            if decor != 'nu':
                P.cylindre(x, .0, 0, larg * .78, .07, cls(.04)); zb = .07
                P.cylindre(x + larg * .92, larg * .62, 0, larg * .30, .22, cls(.10)); P.boule(x - larg * .86, larg * .46, 0, larg * .13, cls(.02))
        elif decor == 'socle':
            r = max(.30, bl * .92); P.cylindre(x, 0, 0, r, .20 * e, cls(0)); zb = .20 * e
            P.cylindre(x + r * 1.55, .62, 0, r * .62, .52 * e, cls(.05)); P.boule(x - r * 1.30, .34, 0, r * .26, cls(.12, .5))
        elif decor == 'marches':
            r = max(.34, bl * .9); P.boite(x, .10, 0, r * 2.0, .95, .16 * e, cls(0)); P.boite(x + r * 1.75, .22, 0, r * 1.5, .95, .36 * e, cls(.05)); P.boite(x + r * 2.9, .34, 0, r * 0.9, .95, .60 * e, cls(.10)); zb = .16 * e
            P.boule(x + r * 1.75, .05, .36 * e, r * .22, cls(.16, .5))
        elif decor == 'arche':
            r = max(.32, bl * .95); P.cylindre(x, 0, 0, r, .10 * e, cls(.02)); zb = .10 * e; o = P.cylindre(x, .85, -.12, .62 * e, .10, cls(.10), couche=True)
            P.boite(x - r * 2.2, .45, 0, r * 1.0, .4, .34 * e, cls(.04))
    elif decor == 'carton':
        P.piece(mur, sol, prof=.92 if abat else 1.35); kr = P.mat('#B4855A', .92, .10, 70); kr2 = P.mat('#A87B52', .92, .10, 70); sc = P.mat('#8B6339', .30, .02, 30)
        if grand:
            P.boite(x - .78, .62, 0, .62, .5, .42, kr, 7, .006); P.boite(x - .78, .62, .4205, .622, .07, .002, sc, 7, 0); P.boite(x - .70, .66, .423, .46, .38, .30, kr2, -8, .006); P.boite(x - .70, .66, .7235, .462, .06, .002, sc, -8, 0)
            P.boite(x + .92, .70, 0, .52, .46, .36, kr2, -12, .006); P.boite(x + .92, .70, .3605, .522, .07, .002, sc, -12, 0)
        else:
            l = max(.86, bl * 2.2); P.boite(x, .10, 0, l, .66, .50 * e, kr, -8, .006); P.boite(x, .10, .5005 * e, l + .003, .085, .002, sc, -8, 0); zb = .5025 * e
            if v.get('mot'): etiquette(P, v['mot'], x, .10, 0, -8, l, .66, .50 * e, sortie)
            P.boite(x + l * 1.02, .52, 0, l * .72, .5, .74 * e, kr2, 9, .006); P.boite(x + l * 1.02, .52, .7405 * e, l * .72 + .003, .075, .002, sc, 9, 0)
            P.boite(x - l * .98, .60, 0, l * .60, .46, .34 * e, kr2, 14, .006); P.boite(x - l * .98, .60, .3405 * e, l * .60 + .003, .07, .002, sc, 14, 0)
    elif decor == 'piece':
        P.piece(mur, sol, prof=.92 if abat else 1.35)
        if grand:
            P.boite(x + .98, .72, 0, .95, .52, .40, cls(.02), 0, .03); P.boite(x + .98, .72, .40, .86, .46, .10, P.mat(teinter(objet, .34), .95, .10, 40), 0, .045)
            P.boite(x - .82, 1.02, 0, .62, .035, .86, P.mat(teinter(mur, .30), .9, .03, 20), 0, .006); P.boite(x + 1.12, .70, .50, .30, .22, .035, cls(.30), 12, .006); P.boite(x + 1.12, .70, .535, .25, .19, .03, cls(-.18), -6, .006)
        else:
            P.boite(x + .15, .30, 0, 2.3, .62, .50 * e, P.mat(sol, .5, .03, 30, 'bois'), 0, .012); zb = .50 * e
            P.boite(x + .72, .34, zb, .36, .27, .045, cls(.05), 10, .006); P.boite(x + .73, .34, zb + .045, .32, .24, .04, cls(.30), -5, .006); P.cylindre(x - .62, .36, zb, .10, .24, cls(.22, .5), .02)
    elif decor == 'table':
        P.boite(0, 1.45, -2, 24, .2, 8, P.mat(mur, .96, .05, 9), bis=0); P.boite(x, .28, -.09, 5.4, 1.25, .09, P.mat(sol, .45, .03, 30, 'bois'), 0, .014)
        P.boite(x + .74, .42, 0, .40, .29, .05, cls(.02), 8, .006); P.boite(x + .75, .42, .05, .36, .26, .042, cls(.26), -6, .006); P.cylindre(x - .70, .40, 0, .115, .27, cls(.16, .5), .02)
    # ── la camera ──
    cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); P.sc.collection.objects.link(co); P.sc.camera = co
    cam.sensor_fit = 'VERTICAL'; cam.sensor_height = 24; cam.lens = 78; d = champ * cam.lens / 24
    if plongee:
        tilt = math.radians(float(cmd.get('degres') or 34)); vise = Vector((0, 0, zb + haut * .30)); co.location = vise + Vector((0, -math.cos(tilt) * d, math.sin(tilt) * d))
    else:
        vise = Vector((0, 0, zb + haut * (.46 if not grand else .50))); tilt = math.radians(4.5 if not grand else 2.6); co.location = vise + Vector((0, -math.cos(tilt) * d, math.sin(tilt) * d))
    co.rotation_euler = (vise - co.location).to_track_quat('-Z', 'Y').to_euler()
    # ── le produit ──
    ch = os.path.join(sortie, '_p.png')
    if plongee:
        # un plan qui regarde la camera, pose au sol par son bord avant ; son volume (invisible) porte l'ombre
        im.save(ch); bpy.ops.mesh.primitive_plane_add(size=1); o = bpy.context.object; o.scale = (larg, haut, 1); o.rotation_euler = (math.pi / 2 - tilt, 0, 0)
        up = Vector((0, math.sin(tilt), math.cos(tilt))); bas = Vector((x, -haut * .42, zb + .002)); o.location = bas + up * (haut / 2)
        m = bpy.data.materials.new('p'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new; LK = nt.links.new
        tx = N('ShaderNodeTexImage'); tx.image = bpy.data.images.load(ch); tx.interpolation = 'Cubic'; tx.extension = 'CLIP'; em = N('ShaderNodeEmission'); tr = N('ShaderNodeBsdfTransparent'); mx = N('ShaderNodeMixShader'); ou = N('ShaderNodeOutputMaterial')
        LK(tx.outputs[0], em.inputs[0]); LK(tx.outputs[1], mx.inputs[0]); LK(tr.outputs[0], mx.inputs[1]); LK(em.outputs[0], mx.inputs[2]); LK(mx.outputs[0], ou.inputs[0]); o.data.materials.append(m); o.visible_shadow = False; o.visible_diffuse = False
        import cv2
        ep = float(cmd.get('epaisseur') or .22) * larg; hp = int(round(ep * math.cos(tilt) / haut * H0))
        a = (np.asarray(im)[:, :, 3] > 110).astype('uint8'); d2 = np.zeros_like(a); d2[hp:] = a[:H0 - hp]; a = a & d2
        q = max(3, int(W0 * .020)); a = cv2.erode(cv2.copyMakeBorder(a, q, q, q, q, cv2.BORDER_CONSTANT), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (q * 2 + 1, q * 2 + 1)))[q:-q, q:-q]
        cs, _ = cv2.findContours(a, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE); c = max(cs, key=cv2.contourArea); c = cv2.approxPolyDP(c, 1.5, True)[:, 0, :]; v3 = []
        for px, py in c:
            w = bas + Vector(((px / W0 - .5) * larg, 0, 0)) + up * ((1 - py / H0) * haut); r = (w - co.location); k = (zb - co.location.z) / r.z; g = co.location + r * k; v3.append((g.x, g.y, zb + .001))
        n = len(v3); vs = v3 + [(a1, b1, zb + ep * .92) for a1, b1, _ in v3]
        fs = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
        me = bpy.data.meshes.new('v'); me.from_pydata(vs, [], fs); me.update(); vo = bpy.data.objects.new('v', me); P.sc.collection.objects.link(vo); vo.visible_camera = False; vo.data.materials.append(P.mat('#8a8a8a', .9, 0))
        centre = Vector((x, 0, zb + ep))
    else:
        poser(P, im, x, y0, zb - .003, haut, larg, ch)
        for ac, al in appuis(im):
            ra = max(.008, al * larg * .40)
            bpy.ops.mesh.primitive_cylinder_add(radius=ra, depth=.03 if ra > .03 else .012, location=(x + (ac - .5) * larg, y0 + ra * .25, zb + (.016 if ra > .03 else .007)), vertices=64); o = bpy.context.object; o.visible_camera = False; o.data.materials.append(P.mat('#777777', .9, 0))
        centre = Vector((x, 0, zb + haut * .5))
    # ── la lumiere ──
    if soir:
        P.bg.inputs[0].default_value = (.42, .52, .86, 1); P.bg.inputs[1].default_value = .055
        P.soleil((-3.2, -2.2, 2.6), (x, .8, .7), .42, (.45, .60, 1), 2.5); P.croisee((-3.2, -2.2, 2.6), (x - .42 * champ * large, 1.2, zb + haut * .75), 1.25, 1.7)
        P.aire((3.0, -3.0, 2.2), (x, 0, .6), 2.6, 5, (.55, .66, 1))
        if z is not None:
            ys, xs = np.where(z > .5); hx, hy = xs.mean() / W0, ys.mean() / H0; lx = x + (hx - .5) * larg; lz = zb + (1 - hy) * haut; f = float(v.get('force') or 1)
            P.point((lx, -.16, lz), 11 * f, (1, .70, .40), .10); P.point((lx, .30, lz), 26 * f, (1, .70, .40), .12)
        elif abat:
            # l'abat-jour (un cylindre cache) laisse sortir la lumiere en haut et en bas : ses deux cones sur le mur
            za, zc = zb + (1 - abat[1]) * haut, zb + (1 - abat[0]) * haut; f = float(v.get('force') or 1); yl = .40 if decor in ('piece', 'carton') else .30
            bpy.ops.mesh.primitive_cylinder_add(radius=larg * .40, depth=zc - za, location=(x, yl, (za + zc) / 2), vertices=96, end_fill_type='NOTHING'); o = bpy.context.object; o.visible_camera = False; o.data.materials.append(P.mat('#C9A27C', .9, 0))
            P.point((x, yl, (za + zc) / 2), 34 * f, (1, .70, .40), .05); P.point((x, -.05, za - .03), 3.2 * f, (1, .70, .40), .10)
    elif soleil:
        P.bg.inputs[0].default_value = (.95, .96, 1, 1); P.bg.inputs[1].default_value = .74
        P.soleil((-3.0, -2.6, 2.9), (x, .8, .7), 2.7, (1, .91, .78), .7); P.croisee((-3.0, -2.6, 2.9), (x + .06, 1.0, zb + haut * .60), 1.75, 2.1); P.aire((3.4, -2.6, 2.0), (x, 0, .6), 3.0, 26, (.92, .95, 1))
    else:
        P.bg.inputs[0].default_value = (1, .975, .95, 1); P.bg.inputs[1].default_value = .42
        P.aire((-2.9, -2.7, 3.7), tuple(centre), 1.0, 175, (1, .955, .90)); P.aire((3.3, -2.5, 2.2), tuple(centre), 3.0, 36, (1, .95, .91))
        if z is not None and not v.get('eteint'):
            ys, xs = np.where(z > .5); hx, hy = xs.mean() / W0, ys.mean() / H0; P.point((x + (hx - .5) * larg, .30, zb + (1 - hy) * haut), 9, (1, .78, .5), .12)
    f = os.path.join(sortie, v['cle'] + '.png'); P.sc.render.filepath = f; bpy.ops.render.render(write_still=True); finir(f, soir)
    Image.open(f).convert('RGB').save(os.path.join(sortie, v['cle'] + '.jpg'), quality=91, optimize=True, progressive=True, subsampling=0); os.remove(f)
    s = round(time.time() - t, 1); print('rendu', v['cle'], L, 'x', H, s, 's', flush=True); return s


def reglages(src, boite, produit):
    # les repères donnés sur la photo entière, ramenés au produit détouré
    lx, ly = max(1e-6, boite[2] - boite[0]), max(1e-6, boite[3] - boite[1]); f = lambda v: float(min(1, max(0, v)))
    al, ab = src.get('allume'), src.get('abat')
    return {'produit': produit, 'angle': src.get('angle') or 'face', 'taille': src.get('taille') or 'table', 'degres': src.get('degres'), 'epaisseur': src.get('epaisseur'), 'jaune': min(.4, float(src.get('jaune') or 0)),
            'allume': [f((al[0] - boite[0]) / lx), f((al[1] - boite[1]) / ly), .1] if al else None, 'abat': [f((ab[0] - boite[1]) / ly), f((ab[1] - boite[1]) / ly)] if ab else None}


if __name__ == '__main__':
    p = argparse.ArgumentParser(); p.add_argument('--commande', required=True); p.add_argument('--photos', required=True); p.add_argument('--sortie', required=True); p.add_argument('--echantillons', type=int, default=44); p.add_argument('--vues', default=''); p.add_argument('--detoures', action='store_true'); p.add_argument('--budget', type=int, default=1500); a = p.parse_args()
    t0 = time.time(); cmd = json.load(open(a.commande)); os.makedirs(a.sortie, exist_ok=True); voulues = [x for x in a.vues.split(',') if x]
    vues = [v for v in cmd['vues'] if not voulues or v['cle'] in voulues]; utiles = {int(v['source']) for v in vues}
    compte = {'detoures': [], 'vues': [], 'erreurs': []}; masque = modele(cmd.get('modele') if cmd.get('modele') in MODELES else 'isnet'); x4 = agrandisseur(); prets = {}
    for src in cmd['sources']:
        n = int(src['n'])
        if n not in utiles and not a.detoures: continue
        try:
            o, boite, bord = detourer(src, os.path.join(a.photos, src['photo']), masque, x4); f = os.path.join(a.sortie, 'd%d.png' % n); o.save(f); prets[n] = reglages(src, boite, f); d = {'n': n, 'l': o.width, 'h': o.height, 'boite': boite, 'bord': bord}
            if a.detoures:
                w = o.copy(); w.thumbnail((1700, 1700), Image.Resampling.LANCZOS); w.save(os.path.join(a.sortie, 'detoure-%d.webp' % n), quality=88, method=6, alpha_quality=96); d.update(l=w.width, h=w.height)
            compte['detoures'].append(d); print('detoure', n, o.size, boite, bord, flush=True)
        except Exception as e: compte['erreurs'].append('source %d : %s' % (n, str(e)[:160])); print('source', n, e, flush=True)
    for v in vues:
        if int(v['source']) not in prets: continue
        # (une machine lente : les vues qui restent se rendent plus vite plutôt que pas du tout)
        ech = a.echantillons if time.time() - t0 < a.budget * .6 else max(16, a.echantillons // 2)
        if time.time() - t0 > a.budget: compte['erreurs'].append('temps écoulé avant ' + v['cle']); break
        try: compte['vues'].append({'cle': v['cle'], 'secondes': rendre(prets[int(v['source'])], v, a.sortie, ech)})
        except Exception as e: compte['erreurs'].append('%s : %s' % (v['cle'], str(e)[:160])); print('vue', v['cle'], e, flush=True)
    compte['secondes'] = round(time.time() - t0); json.dump(compte, open(os.path.join(a.sortie, 'compte.json'), 'w'), ensure_ascii=False); print('fini', json.dumps(compte, ensure_ascii=False), flush=True)
