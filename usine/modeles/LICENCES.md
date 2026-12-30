# Ce que contient ce dossier

- `RealESRGAN_General_x4_v3.param` et `.bin` : le réseau « general x4 v3 » de Real-ESRGAN, converti pour ncnn. Copyright (c) 2021, Xintao Wang, licence BSD à trois clauses (https://github.com/xinntao/Real-ESRGAN/blob/master/LICENSE). Il agrandit quatre fois la vraie photo du produit.
- `carton.ttf` : les seules lettres du tampon imprimé sur les cartons du décor, extraites d'Archivo (Copyright 2020 The Archivo Project Authors, https://github.com/Omnibus-Type/Archivo), licence SIL Open Font License 1.1 (https://openfontlicense.org).

Les modèles de détourage (ISNet, BiRefNet) ne sont pas ici : l'usine les télécharge au départ et vérifie leur empreinte (`usine/plateau.py`).
