// La bibliothèque de la Bourse : ce que les livres, les études et les pros disent de la lecture des courbes, de l'élan,
// du carnet d'ordres, des dérivés, des actualités, du risque, des coûts et de la façon de ne pas se mentir. Chaque
// principe est résumé avec nos mots (aucun passage recopié), dit à quoi il sert dans la salle, qui l'applique, et s'il
// est appliqué en code (les bureaux, Garance, Zélie) ou seulement lu par le stratège IA (Céleste, Achille et Noor), qui
// reçoit toute la bibliothèque à chaque appel (mise en cache : elle ne coûte presque rien à relire).
'use strict';

const scholar = (q) => 'https://scholar.google.com/scholar?q=' + encodeURIComponent(q);

const DOMAINES = [
  { id: 'courbe', nom: 'Lire une courbe' },
  { id: 'elan', nom: 'Élan et tendance' },
  { id: 'moyenne', nom: 'Retour à la moyenne' },
  { id: 'micro', nom: 'Carnet d\'ordres et exécution' },
  { id: 'derives', nom: 'Dérivés et positionnement' },
  { id: 'actus', nom: 'Actualités et sentiment' },
  { id: 'risque', nom: 'Risque et taille' },
  { id: 'couts', nom: 'Les coûts' },
  { id: 'tete', nom: 'Discipline' },
  { id: 'preuve', nom: 'Ne pas se mentir' },
  { id: 'etudes', nom: 'Ce que disent les chiffres' }
];

// qui : les agents de la salle (lib/bourse/index.js) ; code : appliqué par une règle calculée, sinon lu par le stratège
const PRINCIPES = [
  /* ── lire une courbe ── */
  { id: 'C1', d: 'courbe', titre: 'La tendance, c\'est la structure', qui: ['mael', 'aurele'], code: true,
    idee: `Une tendance haussière enchaîne des plus hauts et des plus bas de plus en plus hauts. Tant que le dernier plus bas tient, la tendance tient ; quand il casse, elle est en doute.`,
    regle: `Chercher l'achat dans le sens de la tendance de l'unité supérieure (4 h, 1 jour). Un prix sous sa moyenne longue qui perd son dernier creux n'est pas un achat de tendance.`,
    src: [['Edwards et Magee (1948)', 'Technical Analysis of Stock Trends'], ['John Murphy (1999)', 'Technical Analysis of the Financial Markets']] },
  { id: 'C2', d: 'courbe', titre: 'Supports et résistances sont des zones', qui: ['zelie', 'celeste'], code: false,
    idee: `Un niveau où le prix a déjà réagi attire des ordres. C'est une zone, pas une ligne au centime, et plus elle est testée, plus elle s'use.`,
    regle: `Un achat juste sous une résistance récente a peu de place pour monter : réduire l'ambition ou attendre la sortie franche.`,
    src: [['John Murphy (1999)', 'Technical Analysis of the Financial Markets']] },
  { id: 'C3', d: 'courbe', titre: 'Le volume confirme le prix', qui: ['zelie', 'soren'], code: true,
    idee: `Une sortie de couloir avec beaucoup d'échanges montre que des acheteurs y croient. Sans volume, beaucoup de cassures retombent.`,
    regle: `Une cassure ne compte pleinement qu'avec un volume au moins 1,5 fois la moyenne (3 fois pour le sprint de 5 minutes).`,
    src: [['John Murphy (1999)', 'Technical Analysis of the Financial Markets'], ['Richard Wyckoff (années 1930)', 'méthode d\'accumulation et de distribution']] },
  { id: 'C4', d: 'courbe', titre: 'Les figures de chandeliers seules prédisent peu', qui: ['celeste', 'noor'], code: false,
    idee: `Marteau, avalement, étoile du soir : les tests sur de longues périodes trouvent peu de pouvoir prédictif à une figure isolée. Elles comptent à un niveau clé, avec du volume.`,
    regle: `Ne jamais acheter sur une figure seule ; s'en servir pour confirmer ce que disent la tendance et le volume.`,
    src: [['Steve Nison (1991)', 'Japanese Candlestick Charting Techniques'], ['Marshall, Young et Cahan (2008)', 'Are candlestick technical trading strategies profitable in the Japanese equity market?', scholar('Marshall Young Cahan candlestick technical trading strategies profitable Japanese equity market')]] },
  { id: 'C5', d: 'courbe', titre: 'Les moyennes mobiles filtrent, elles ne prédisent pas', qui: ['mael', 'aurele'], code: true,
    idee: `Une moyenne lisse le bruit mais arrive en retard. Les règles de moyennes ont gagné de l'argent par le passé sur les actions, puis leur avantage s'est réduit à mesure qu'elles se sont répandues.`,
    regle: `Utiliser les moyennes pour dire dans quel régime on est (au-dessus ou en dessous), pas comme un signal d'achat à elles seules.`,
    src: [['Brock, Lakonishok et LeBaron (1992)', 'Simple Technical Trading Rules and the Stochastic Properties of Stock Returns', scholar('Brock Lakonishok LeBaron Simple Technical Trading Rules Stochastic Properties of Stock Returns')], ['Lo, Mamaysky et Wang (2000)', 'Foundations of Technical Analysis', scholar('Lo Mamaysky Wang Foundations of Technical Analysis')]] },
  { id: 'C6', d: 'courbe', titre: 'Lire en haut, entrer en bas', qui: ['aurele', 'zelie'], code: true,
    idee: `Le régime se lit sur une unité de temps plus longue que celle de l'entrée : on ne prend une poussée de 5 minutes que si l'heure et les 4 heures ne disent pas le contraire.`,
    regle: `Un sprint de 5 minutes contre un avis horaire franchement vendeur est refusé (sauf en profil Audacieux).`,
    src: [['Alexander Elder (1993)', 'Trading for a Living (le triple écran)']] },
  { id: 'C7', d: 'courbe', titre: 'La volatilité vient en grappes', qui: ['garance'], code: true,
    idee: `Les grands mouvements suivent les grands mouvements. Un écart fixe en pourcentage est trop serré un jour agité et trop large un jour calme.`,
    regle: `Placer les stops en multiples de l'ATR récent (la taille moyenne d'une bougie), jamais en pourcentage fixe.`,
    src: [['Benoît Mandelbrot (2004)', 'The (Mis)Behavior of Markets'], ['Robert Engle (1982)', 'ARCH : la volatilité conditionnelle', scholar('Engle 1982 Autoregressive Conditional Heteroscedasticity')]] },
  { id: 'C8', d: 'courbe', titre: 'Les queues sont épaisses', qui: ['garance', 'noor'], code: true,
    idee: `Les chutes de 10 % en un jour arrivent bien plus souvent que la loi normale ne le prévoit, surtout en crypto. Un stop peut être sauté et s'exécuter plus bas.`,
    regle: `Jamais de position sans stop, et jamais une taille qui ruine la salle si le stop s'exécute deux fois plus loin que prévu.`,
    src: [['Nassim Taleb (2001)', 'Fooled by Randomness'], ['Benoît Mandelbrot (2004)', 'The (Mis)Behavior of Markets']] },

  /* ── élan et tendance ── */
  { id: 'E1', d: 'elan', titre: 'Ce qui monte tend à continuer', qui: ['livia', 'mael'], code: true,
    idee: `Sur des dizaines de marchés et plus d'un siècle, un actif qui a monté sur les derniers mois a plus de chances de continuer que de se retourner : c'est l'élan en séries temporelles.`,
    regle: `Préférer acheter ce qui monte déjà plutôt que deviner les creux.`,
    src: [['Moskowitz, Ooi et Pedersen (2012)', 'Time Series Momentum', scholar('Moskowitz Ooi Pedersen Time Series Momentum')], ['Hurst, Ooi et Pedersen (2017)', 'A Century of Evidence on Trend-Following Investing', scholar('Hurst Ooi Pedersen A Century of Evidence on Trend-Following Investing')]] },
  { id: 'E2', d: 'elan', titre: 'En crypto, l\'élan est court', qui: ['livia'], code: true,
    idee: `Les études sur les cryptomonnaies trouvent un élan marqué à une ou quelques semaines, et un lien avec l'attention du public. L'effet s'use plus vite qu'en actions.`,
    regle: `Regarder les rendements de 1 à 3 jours et la force face aux autres paires ; sortir quand l'élan s'essouffle plutôt que tenir des mois.`,
    src: [['Liu et Tsyvinski (2021)', 'Risks and Returns of Cryptocurrency', scholar('Liu Tsyvinski Risks and Returns of Cryptocurrency')], ['Liu, Tsyvinski et Wu (2022)', 'Common Risk Factors in Cryptocurrency', scholar('Liu Tsyvinski Wu Common Risk Factors in Cryptocurrency')]] },
  { id: 'E3', d: 'elan', titre: 'Acheter le plus fort', qui: ['livia'], code: true,
    idee: `Classer les paires entre elles et choisir la plus forte donne un meilleur départ que choisir au hasard ; c'est aussi l'idée des robots de rotation entre cryptos.`,
    regle: `À conviction égale, prendre la paire la mieux classée sur 3 jours ; éviter la dernière du classement.`,
    src: [['Jegadeesh et Titman (1993)', 'Returns to Buying Winners and Selling Losers', scholar('Jegadeesh Titman Returns to Buying Winners and Selling Losers')], ['binance-trade-bot (dépôt open source)', 'rotation vers la crypto la plus forte']] },
  { id: 'E4', d: 'elan', titre: 'Petites pertes, gros gains', qui: ['garance', 'eliott'], code: true,
    idee: `Le suivi de tendance perd souvent un peu et gagne rarement beaucoup. Tout son résultat tient aux quelques grosses tendances qu'il laisse courir.`,
    regle: `Couper vite (stop initial), ne jamais vendre un gagnant par peur : le stop suiveur décide de la sortie.`,
    src: [['Michael Covel (2004)', 'Trend Following'], ['Andreas Clenow (2012)', 'Following the Trend']] },
  { id: 'E5', d: 'elan', titre: 'Cassure de canal : simple et piégeuse', qui: ['zelie'], code: true,
    idee: `Acheter le plus haut des N dernières périodes (la règle des Tortues) attrape les grands départs, mais les fausses sorties sont fréquentes.`,
    regle: `Exiger volume et régime favorable ; une bougie qui sort puis revient dans le couloir est un signal contraire.`,
    src: [['Curtis Faith (2007)', 'Way of the Turtle'], ['Perry Kaufman (2019)', 'Trading Systems and Methods']] },
  { id: 'E6', d: 'elan', titre: 'Les poussées intrajournalières s\'épuisent vite', qui: ['zelie'], code: true,
    idee: `Une poussée de 5 minutes portée par un gros volume et des acheteurs pressés se prolonge parfois une heure ou deux, puis s'arrête net.`,
    regle: `Sur le sprint : entrer seulement quand le volume explose et que le prix sort de son plus haut de 2 heures ; sortir au bout de 2 heures si le gain n'est pas venu.`,
    src: [['Kissell (2013)', 'The Science of Algorithmic Trading and Portfolio Management'], ['Cartea, Jaimungal et Penalva (2015)', 'Algorithmic and High-Frequency Trading']] },

  /* ── retour à la moyenne ── */
  { id: 'M1', d: 'moyenne', titre: 'À court terme, les excès se corrigent', qui: ['octave'], code: true,
    idee: `Sur quelques heures ou jours, un mouvement très violent dans un marché sans tendance est souvent en partie repris.`,
    regle: `Le retour à la moyenne ne sert que quand la tendance est absente (ADX bas, prix qui tourne en rond).`,
    src: [['Lehmann (1990)', 'Fads, Martingales, and Market Efficiency', scholar('Lehmann 1990 Fads Martingales and Market Efficiency')], ['Jegadeesh (1990)', 'Evidence of Predictable Behavior of Security Returns', scholar('Jegadeesh 1990 Evidence of Predictable Behavior of Security Returns')]] },
  { id: 'M2', d: 'moyenne', titre: 'Survendu peut le rester', qui: ['octave', 'noor'], code: true,
    idee: `Un RSI sous 30 dans une tendance baissière annonce souvent la suite de la baisse, pas un rebond.`,
    regle: `Jamais d'achat de rebond contre une tendance de fond baissière sans signe de retournement (volume, structure).`,
    src: [['J. Welles Wilder (1978)', 'New Concepts in Technical Trading Systems']] },
  { id: 'M3', d: 'moyenne', titre: 'D\'abord le régime, ensuite l\'outil', qui: ['aurele', 'octave'], code: true,
    idee: `Les règles d'élan gagnent en tendance et perdent en marché plat ; celles de retour à la moyenne font l'inverse.`,
    regle: `Mesurer la force de la tendance (ADX, efficience de Kaufman) avant de pondérer l'élan ou le retour à la moyenne.`,
    src: [['Perry Kaufman (2019)', 'Trading Systems and Methods (le ratio d\'efficience)']] },

  /* ── carnet d'ordres et exécution ── */
  { id: 'F1', d: 'micro', titre: 'L\'écart acheteur-vendeur est un coût certain', qui: ['eliott'], code: true,
    idee: `Acheter au marché, c'est payer le vendeur le plus bas ; revendre, c'est accepter l'acheteur le plus haut. Les paires en euros de Binance sont bien plus minces que les paires en dollars : l'écart y est plus large.`,
    regle: `Pas d'achat si l'écart dépasse 0,20 % (0,15 % pour le sprint).`,
    src: [['Larry Harris (2003)', 'Trading and Exchanges: Market Microstructure for Practitioners']] },
  { id: 'F2', d: 'micro', titre: 'Le flux d\'ordres pousse le prix', qui: ['soren', 'zelie'], code: true,
    idee: `Quand les ordres d'achat agressifs dépassent nettement les ventes agressives, le prix monte dans les secondes et minutes qui suivent. C'est l'un des rares effets solides à très court terme.`,
    regle: `Lire la part du volume prise par des acheteurs pressés comme une confirmation (au moins 55 % sur une poussée), jamais comme un signal seul.`,
    src: [['Cont, Kukanov et Stoikov (2014)', 'The Price Impact of Order Book Events', scholar('Cont Kukanov Stoikov The Price Impact of Order Book Events')]] },
  { id: 'F3', d: 'micro', titre: 'Le très court terme appartient aux pros équipés', qui: ['celeste', 'garance'], code: false,
    idee: `Ceux qui gagnent sur des secondes sont des teneurs de marché : ils encaissent l'écart, paient des frais réduits ou reçoivent des rabais, et sont branchés au plus près de la bourse. Un particulier à 0,10 % par ordre joue contre eux.`,
    regle: `Ne pas chercher d'avantage sur des secondes ; chercher des mouvements de plusieurs heures où les frais pèsent peu.`,
    src: [['Avellaneda et Stoikov (2008)', 'High-frequency trading in a limit order book', scholar('Avellaneda Stoikov High-frequency trading in a limit order book')], ['Larry Harris (2003)', 'Trading and Exchanges']] },
  { id: 'F4', d: 'micro', titre: 'Arriver après la nouvelle coûte cher', qui: ['ulysse', 'celeste'], code: false,
    idee: `Les fils d'actualité payants des pros livrent les annonces en une fraction de seconde. Une machine qui relève les titres toutes les quelques minutes voit la nouvelle après que le prix a bougé.`,
    regle: `Ne jamais acheter un mouvement déjà fait sur une annonce ; se servir des nouvelles pour freiner ou sortir, pas pour courir après.`,
    src: [['Tree News, Newsquawk, Benzinga Pro', 'fils de nouvelles à faible latence pour traders']] },
  { id: 'F5', d: 'micro', titre: 'Quand les informés agissent, la liquidité s\'en va', qui: ['soren', 'noor'], code: false,
    idee: `Un flux d'ordres très déséquilibré signale souvent des acteurs mieux informés ; les teneurs de marché se retirent et les mouvements s'accélèrent.`,
    regle: `Une chute avec un volume vendeur écrasant n'est pas le moment d'acheter le rebond.`,
    src: [['Easley, López de Prado et O\'Hara (2012)', 'Flow Toxicity and Liquidity in a High-frequency World', scholar('Easley Lopez de Prado O\'Hara Flow Toxicity and Liquidity in a High-frequency World')]] },

  /* ── dérivés et positionnement ── */
  { id: 'D1', d: 'derives', titre: 'Le taux de financement dit qui est à levier', qui: ['celeste', 'achille', 'noor'], code: false,
    idee: `Sur les contrats perpétuels, les acheteurs paient les vendeurs quand le taux est positif. Très positif : la foule est longue à levier, chère, et fragile. Négatif : les vendeurs paient, des positions courtes peuvent être forcées de racheter.`,
    regle: `Taux de financement très élevé (au-delà de 0,05 % par 8 h) : prudence sur les achats. Taux négatif pendant une hausse : carburant possible.`,
    src: [['He, Manela, Ross et von Wachter (2022)', 'Fundamentals of Perpetual Futures', scholar('He Manela Ross von Wachter Fundamentals of Perpetual Futures')]] },
  { id: 'D2', d: 'derives', titre: 'Les positions ouvertes donnent le sens', qui: ['celeste'], code: false,
    idee: `Prix et positions ouvertes qui montent ensemble : de l'argent neuf entre. Prix qui monte avec des positions qui fondent : des vendeurs rachètent, l'élan est plus fragile. Positions qui s'effondrent : liquidations.`,
    regle: `Une hausse sans positions nouvelles mérite moins de confiance qu'une hausse qui attire de nouveaux acheteurs.`,
    src: [['Binance Futures', 'statistiques publiques des positions ouvertes']] },
  { id: 'D3', d: 'derives', titre: 'La foule a tort aux extrêmes', qui: ['celeste', 'noor'], code: false,
    idee: `Quand presque tous les comptes sont du même côté (ratio long/short extrême), le mouvement qui leur ferait mal devient probable.`,
    regle: `Ratio long/short des comptes très élevé : se méfier d'un achat de plus dans la même direction.`,
    src: [['Binance Futures', 'ratio long/short des comptes']] },
  { id: 'D4', d: 'derives', titre: 'Les cascades de liquidations', qui: ['diane', 'garance', 'celeste'], code: true,
    idee: `Les chutes accélèrent quand des positions à levier sont fermées de force : les ventes forcées appellent d'autres ventes forcées. Le rebond qui suit existe, mais il est petit : mesuré sur un an et huit contrats Binance (207 cascades), acheter le premier rebond a rendu -0,42 % par chasse après frais, autant que des entrées au hasard avec les mêmes sorties (-0,35 %).`,
    regle: `Ni vendre au fond d'une cascade par panique, ni l'acheter par principe : Diane note chaque cascade et ce qu'aurait donné la chasse, sans acheter, tant que sa mesure en direct n'est pas positive sur au moins 50 chasses.`,
    src: [['Brunnermeier et Pedersen (2009)', 'Market Liquidity and Funding Liquidity', scholar('Brunnermeier Pedersen Market Liquidity and Funding Liquidity')], ['Binance Futures', 'données de liquidations et de positions ouvertes'], ['Mesure de la tour', 'un an de bougies de 5 minutes, 18/12/2026']] },

  /* ── actualités et sentiment ── */
  { id: 'A1', d: 'actus', titre: 'Peur et avidité : contrarien, mais lent', qui: ['celeste'], code: false,
    idee: `L'indice de peur et d'avidité aux extrêmes a souvent marqué de bonnes zones d'achat ou de vente sur des semaines, pas sur des heures. Une peur extrême peut durer pendant que la baisse continue.`,
    regle: `Peur extrême : ne pas vendre en panique ce qui est sain ; mais ne pas acheter contre la tendance pour autant. Avidité extrême : resserrer les sorties.`,
    src: [['alternative.me', 'Crypto Fear and Greed Index']] },
  { id: 'A2', d: 'actus', titre: 'Une mauvaise nouvelle grave passe avant tout', qui: ['celeste', 'noor'], code: false,
    idee: `Piratage, faille exploitée, procès d'un régulateur, retrait de la cote : ces nouvelles cassent un jeton en minutes et le prix peut ne pas revenir.`,
    regle: `Sur un jeton tenu, une telle nouvelle de source sérieuse justifie de sortir d'abord ; sur un jeton visé, l'achat est refusé.`,
    src: [['CoinDesk, The Block, Cointelegraph, Decrypt', 'fils d\'actualité professionnels']] },
  { id: 'A3', d: 'actus', titre: 'Les annonces de cotation font des sommets', qui: ['celeste', 'zelie'], code: false,
    idee: `Une cotation sur une grande plateforme fait bondir le jeton en secondes ; beaucoup de ces bonds sont repris ensuite.`,
    regle: `Ne pas acheter après la bougie de l'annonce ; une cotation n'est un argument que si la tendance et le volume tiennent ensuite.`,
    src: [['Binance', 'annonces de nouvelles cotations']] },
  { id: 'A4', d: 'actus', titre: 'Le calendrier américain bouge le Bitcoin', qui: ['garance', 'zelie'], code: true,
    idee: `Inflation (CPI), emploi, décisions de la Fed : à l'heure du chiffre, le Bitcoin fait souvent un aller-retour violent.`,
    regle: `Pas de nouvel achat de sprint de 20 minutes avant à 20 minutes après un chiffre américain à fort impact (sauf profil Audacieux).`,
    src: [['Calendrier économique (Forex Factory)', 'chiffres américains à fort impact']] },
  { id: 'A5', d: 'actus', titre: 'Acheter la rumeur, vendre la nouvelle', qui: ['celeste'], code: false,
    idee: `Un événement attendu (fonds indiciel, mise à jour, décision connue) est souvent déjà dans le prix le jour où il arrive.`,
    regle: `Une bonne nouvelle attendue n'est pas un argument d'achat le jour même.`,
    src: [['Edwin Lefèvre (1923)', 'Reminiscences of a Stock Operator']] },
  { id: 'A6', d: 'actus', titre: 'Recouper les titres', qui: ['ulysse', 'celeste', 'diane'], code: true,
    idee: `Un titre seul peut être faux, exagéré ou ancien, et les fausses nouvelles visent précisément les robots qui lisent les titres : en janvier 2024, un faux message posté depuis le compte piraté de la SEC a fait bondir le Bitcoin, puis le prix est retombé une fois le démenti publié.`,
    regle: `Chaque titre porte son recoupement : officiel (une annonce de Binance), recoupé (une autre rédaction dit la même chose dans les 6 heures) ou seul. Un titre seul ne justifie jamais de grossir une mise ; Diane classe chaque cascade selon la nouvelle qui l'accompagne.`,
    src: [['Pratique des desks de nouvelles', 'vérification des sources'], ['The Block (9 janvier 2024)', 'le faux message de la SEC sur les ETF Bitcoin', 'https://theblock.co/news/ecosystems/2024-01-09-bitcoin-price-spikes-and-dips-following-fake-sec-spot-bitcoin-etf-approval-271380']] },

  /* ── risque et taille ── */
  { id: 'R1', d: 'risque', titre: 'Risquer une part fixe du capital', qui: ['garance'], code: true,
    idee: `Chaque position risque un même pourcentage du capital du moment : ce qui est gagné grossit la position suivante, ce qui est perdu la réduit. C'est la seule façon de composer sans se ruiner.`,
    regle: `Risque par position : 1 % (Prudent), 2 % (Équilibré), 3 % (Offensif), 6 % (Audacieux).`,
    src: [['Van K. Tharp (1998)', 'Trade Your Way to Financial Freedom']] },
  { id: 'R2', d: 'risque', titre: 'Penser en R', qui: ['heloise', 'celeste'], code: true,
    idee: `Un résultat se mesure en multiple du risque pris (R). L'espérance d'une méthode : chance de gain × gain moyen, moins chance de perte × perte moyenne, frais déduits.`,
    regle: `Pas d'achat si l'espérance estimée, frais compris, est sous +0,05 R.`,
    src: [['Van K. Tharp (1998)', 'Trade Your Way to Financial Freedom']] },
  { id: 'R3', d: 'risque', titre: 'Kelly : la mise juste est plus petite qu\'on croit', qui: ['garance'], code: false,
    idee: `La formule de Kelly donne la mise qui fait croître le capital le plus vite si l'avantage est connu. Comme l'avantage estimé est presque toujours surestimé, les pros misent une fraction de Kelly.`,
    regle: `Ne jamais dépasser la moitié de la mise de Kelly calculée sur les résultats passés.`,
    src: [['John Kelly (1956)', 'A New Interpretation of Information Rate', scholar('Kelly 1956 A New Interpretation of Information Rate')], ['Edward Thorp (2006)', 'The Kelly Criterion in Blackjack, Sports Betting and the Stock Market', scholar('Thorp Kelly Criterion in Blackjack Sports Betting and the Stock Market')]] },
  { id: 'R4', d: 'risque', titre: 'Une perte de 50 % demande +100 %', qui: ['garance'], code: true,
    idee: `Les pertes et les gains ne sont pas symétriques : plus la baisse est profonde, plus la remontée est longue.`,
    regle: `Les disjoncteurs coupent tôt : pause puis arrêt complet selon le profil.`,
    src: [['Arithmétique des rendements composés', '']] },
  { id: 'R5', d: 'risque', titre: 'Volatilité cible', qui: ['garance'], code: true,
    idee: `Quand la volatilité monte, la même taille fait courir plus de risque. Les gérants systématiques ajustent la taille à la volatilité.`,
    regle: `La taille se calcule à partir de la distance du stop (en ATR) : stop large, position plus petite.`,
    src: [['Robert Carver (2015)', 'Systematic Trading']] },
  { id: 'R6', d: 'risque', titre: 'En crypto, tout suit le Bitcoin', qui: ['garance', 'aurele'], code: true,
    idee: `Les cryptomonnaies sont très corrélées entre elles : trois positions en altcoins ressemblent à une grosse position sur le marché.`,
    regle: `Le régime du Bitcoin décide d'abord ; le nombre de positions monte seulement avec le capital (paliers).`,
    src: [['Liu, Tsyvinski et Wu (2022)', 'Common Risk Factors in Cryptocurrency', scholar('Liu Tsyvinski Wu Common Risk Factors in Cryptocurrency')]] },
  { id: 'R7', d: 'risque', titre: 'Le risque de ruine des profils osés', qui: ['garance'], code: false,
    idee: `Avec 40 % de trades gagnants, une série de 10 pertes de suite arrive en moyenne une fois tous les 400 trades. À 6 % risqués par position, cette série coûte environ 46 % du capital.`,
    regle: `Le profil Audacieux accepte cette variance en connaissance de cause ; son disjoncteur s'arrête à 60 % de baisse.`,
    src: [['Calcul des séries de pertes', '']] },
  { id: 'R8', d: 'risque', titre: 'Miser plus petit dans le creux', qui: ['apolline', 'garance'], code: true,
    idee: `Plus une perte s'approche de la limite qu'on s'est fixée, plus il faut miser petit : c'est ce qui empêche une mauvaise série de toucher le fond, sans jamais tout couper.`,
    regle: `Au-delà de la moitié du seuil de pause de Garance, Apolline divise la mise par deux ; elle la rend quand la baisse est reprise aux trois quarts. Après un disjoncteur, la simulation repart à demi-mise.`,
    src: [['Grossman et Zhou (1993)', 'Optimal Investment Strategies for Controlling Drawdowns', scholar('Grossman Zhou Optimal Investment Strategies for Controlling Drawdowns')]] },

  /* ── les coûts ── */
  { id: 'K1', d: 'couts', titre: 'Un aller-retour coûte au moins 0,20 %', qui: ['celeste', 'garance'], code: true,
    idee: `Au tarif de base de Binance, chaque ordre coûte 0,10 % (0,075 % en payant les frais en BNB), plus l'écart et le glissement.`,
    regle: `Le gain visé doit couvrir largement le coût : le sprint refuse un trade dont le coût dépasse 35 % du risque.`,
    src: [['Binance', 'grille des frais', 'https://www.binance.com/en/fee/schedule']] },
  { id: 'K2', d: 'couts', titre: 'Sur 20 secondes, les frais gagnent', qui: ['celeste', 'zelie', 'garance'], code: true,
    idee: `Mesuré sur Binance le 18 décembre 2026 : sur 20 secondes, le Bitcoin bouge de 0,024 % (médiane) et seules 1,9 % des fenêtres bougent plus que les frais d'un aller-retour ; sur une heure, 72 % des fenêtres les dépassent.`,
    regle: `La machine analyse souvent mais garde ses positions des heures : l'horizon de détention doit être long devant les frais.`,
    src: [['Mesure de la tour', 'bougies d\'1 seconde et d\'1 minute de Binance, 18 décembre 2026']] },
  { id: 'K3', d: 'couts', titre: 'Trader plus, c\'est payer plus', qui: ['celeste'], code: true,
    idee: `Chaque trade paie les frais ; un avantage faible disparaît vite si on tourne trop. Dans les concours d'IA qui tradent, les modèles les plus actifs ont le plus perdu.`,
    regle: `Une entrée au plus par heure sur la voie de fond, une position de sprint à la fois.`,
    src: [['Barber et Odean (2000)', 'Trading Is Hazardous to Your Wealth', scholar('Barber Odean Trading Is Hazardous to Your Wealth')], ['Alpha Arena (Nof1)', 'concours d\'IA qui tradent de l\'argent réel', 'https://nof1.ai']] },
  { id: 'K4', d: 'couts', titre: 'L\'IA est un frais de plus', qui: ['celeste'], code: true,
    idee: `Chaque appel au modèle coûte quelques dixièmes de centime. Sur un petit capital, une IA appelée trop souvent coûte plus qu'elle ne peut rapporter.`,
    regle: `Le stratège n'est appelé que quand un achat est proposé et une fois par heure, dans un budget mensuel fixe ; la salle mesure ce qu'il apporte face à une copie sans IA.`,
    src: [['Grille des prix de l\'API Claude', '']] },

  /* ── discipline ── */
  { id: 'P1', d: 'tete', titre: 'Penser en probabilités', qui: ['celeste'], code: false,
    idee: `Un trade perdant n'est pas une erreur si la règle était bonne : sur cent trades, l'avantage se voit ; sur un seul, c'est du hasard.`,
    regle: `Juger les décisions sur la série, pas sur le dernier résultat.`,
    src: [['Mark Douglas (2000)', 'Trading in the Zone']] },
  { id: 'P2', d: 'tete', titre: 'Jamais de revanche', qui: ['garance'], code: true,
    idee: `Après des pertes, l'envie de « se refaire » pousse à grossir les positions au pire moment.`,
    regle: `Après trois stops en 12 heures, pause ; après deux pertes sur une paire, elle se repose 24 heures.`,
    src: [['Jack Schwager (1989)', 'Market Wizards']] },
  { id: 'P3', d: 'tete', titre: 'Tenir un journal et se juger', qui: ['heloise'], code: true,
    idee: `Écrire chaque décision avec sa raison, puis comparer à ce qui s'est passé, est ce qui sépare l'apprentissage de l'impression.`,
    regle: `Héloïse juge chaque avis des bureaux contre le prix réel et ajuste leur poids.`,
    src: [['Brett Steenbarger (2003)', 'The Psychology of Trading']] },
  { id: 'P4', d: 'tete', titre: 'Garder les perdants, vendre les gagnants : le biais', qui: ['celeste', 'garance'], code: true,
    idee: `On a tendance à encaisser vite les petits gains et à garder les pertes en espérant. C'est exactement l'inverse de ce qui paie.`,
    regle: `Les sorties sont mécaniques : stop, stop au prix d'entrée, stop suiveur, temps.`,
    src: [['Shefrin et Statman (1985)', 'The Disposition to Sell Winners Too Early and Ride Losers Too Long', scholar('Shefrin Statman Disposition to Sell Winners Too Early and Ride Losers Too Long')]] },
  { id: 'P5', d: 'tete', titre: 'Juger sur une fenêtre qui avance', qui: ['apolline'], code: true,
    idee: `Un marché change de visage. Ce qui a marché il y a six mois dit peu de chose de demain : on juge sur les trades récents, et on rejuge chaque fois que la fenêtre avance, au lieu de régler une fois pour toutes.`,
    regle: `Apolline juge chaque voie sur ses 60 derniers trades (90 jours au plus) : en jeu, à demi-mise ou en observation, rejugée chaque heure. Une voie en observation revient quand ses 15 derniers trades gagnent.`,
    src: [['Robert Pardo (2008)', 'The Evaluation and Optimization of Trading Strategies']] },

  /* ── ne pas se mentir ── */
  { id: 'V1', d: 'preuve', titre: 'Le sur-ajustement', qui: ['heloise'], code: true,
    idee: `Essayer des centaines de réglages sur le même passé garantit d'en trouver un magnifique par pur hasard. Il échouera en vrai.`,
    regle: `Peu de réglages, juger sur une période que les réglages n'ont pas vue, et se méfier d'une courbe trop belle.`,
    src: [['Bailey, Borwein, López de Prado et Zhu (2017)', 'The Probability of Backtest Overfitting', scholar('Bailey Borwein Lopez de Prado Zhu The Probability of Backtest Overfitting')], ['Marcos López de Prado (2018)', 'Advances in Financial Machine Learning']] },
  { id: 'V2', d: 'preuve', titre: 'Dégonfler les beaux résultats', qui: ['heloise'], code: false,
    idee: `Plus on a fait d'essais, plus le meilleur résultat doit être rabattu avant d'y croire.`,
    regle: `Un banc d'essai flatteur sur une seule période n'est pas une preuve.`,
    src: [['Bailey et López de Prado (2014)', 'The Deflated Sharpe Ratio', scholar('Bailey Lopez de Prado The Deflated Sharpe Ratio')], ['Harvey et Liu (2015)', 'Backtesting', scholar('Harvey Liu Backtesting 2015')]] },
  { id: 'V3', d: 'preuve', titre: 'Décider à la clôture, payer à l\'ouverture', qui: ['heloise', 'eliott'], code: true,
    idee: `Un test qui achète au prix qui a servi à décider, ou qui oublie les frais, ment toujours dans le bon sens.`,
    regle: `Le banc décide sur la bougie terminée, exécute à l'ouverture suivante, avec frais et glissement.`,
    src: [['Ernest Chan (2008)', 'Quantitative Trading']] },
  { id: 'V4', d: 'preuve', titre: 'La plupart des règles techniques ne passent pas le test', qui: ['heloise', 'celeste'], code: false,
    idee: `Testées honnêtement, avec correction pour le nombre de règles essayées, très peu de règles d'analyse technique gardent un avantage.`,
    regle: `Une règle n'entre dans la salle que si elle a un sens économique (frais, flux, comportement) et pas seulement une belle courbe.`,
    src: [['David Aronson (2006)', 'Evidence-Based Technical Analysis']] },
  { id: 'V5', d: 'preuve', titre: 'Le seul vrai test est le temps réel', qui: ['celeste'], code: true,
    idee: `Le passé ne contient pas les frais réels, les pannes, les écarts du moment ni ses propres erreurs.`,
    regle: `Simulation sur le vrai marché d'abord, puis petit argent, puis seulement davantage.`,
    src: [['Robert Carver (2015)', 'Systematic Trading']] },
  { id: 'V6', d: 'preuve', titre: 'Juger contre un témoin', qui: ['apolline', 'heloise'], code: true,
    idee: `Pour savoir si un changement aide, il faut une copie qui ne change rien, soumise au même marché au même moment. Sans elle, on prête au réglage ce que le marché a fait tout seul.`,
    regle: `Le témoin d'Apolline joue toutes les voies sans filtre ni IA : chaque voie et chaque leçon se jugent sur ses trades, et le stratège IA se juge contre l'ombre, la même salle sans lui.`,
    src: [['Kohavi, Tang et Xu (2020)', 'Trustworthy Online Controlled Experiments']] },
  { id: 'V7', d: 'preuve', titre: 'Qui fouille beaucoup doit viser plus haut', qui: ['apolline'], code: true,
    idee: `Quand on teste des dizaines de conditions, certaines semblent perdre (ou gagner) par pur hasard. Le seuil habituel ne suffit plus : après des centaines d'essais, la finance recommande un t d'au moins 3.`,
    regle: `Une leçon ne naît que sur 25 trades au moins, avec un t sous −3 et une perte plus forte qu'ailleurs ; elle tombe dès que le témoin montre qu'elle ne tient plus.`,
    src: [['Harvey, Liu et Zhu (2016)', '… and the Cross-Section of Expected Returns', scholar('Harvey Liu Zhu and the Cross-Section of Expected Returns')]] },

  /* ── ce que disent les chiffres ── */
  { id: 'S1', d: 'etudes', titre: 'Le day trading perd presque toujours', qui: ['celeste'], code: false,
    idee: `Au Brésil, parmi tous les particuliers qui ont fait du day trading plus de 300 jours, 97 % ont perdu de l'argent ; une infime part a gagné plus qu'un salaire minimum.`,
    regle: `Ne pas confondre activité et rentabilité.`,
    src: [['Chague, De-Losso et Giovannetti (2019)', 'Day Trading for a Living?', 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=3423101']] },
  { id: 'S2', d: 'etudes', titre: 'Les IA qui tradent seules perdent souvent', qui: ['celeste'], code: false,
    idee: `Dans le concours Alpha Arena, quatre grands modèles sur six ont fini en perte en crypto ; dans la saison suivante sur les actions, seuls 6 essais sur 32 ont gagné. Les modèles qui tradaient le plus ont perdu le plus.`,
    regle: `L'IA freine, recoupe et explique ; les règles chiffrées et le risque restent maîtres.`,
    src: [['Alpha Arena (Nof1)', 'saisons 1 et 1.5', 'https://nof1.ai']] },
  { id: 'S3', d: 'etudes', titre: 'Les modèles de langage lisent mal les chiffres', qui: ['celeste'], code: false,
    idee: `Les modèles de langage sont faibles sur les longues séries de prix et bons pour lire des textes et du contexte.`,
    regle: `Les indicateurs sont calculés en code ; l'IA reçoit des résumés chiffrés et les actualités.`,
    src: [['TradingAgents (Xiao et al., 2024)', 'Multi-Agents LLM Financial Trading Framework', scholar('TradingAgents Multi-Agents LLM Financial Trading Framework')]] }
];

const PAR_ID = Object.fromEntries(PRINCIPES.map((p) => [p.id, p]));

// Ce que la page reçoit : les domaines et les principes, avec leurs sources
function vue() {
  return { domaines: DOMAINES, principes: PRINCIPES.map((p) => ({ id: p.id, d: p.d, titre: p.titre, idee: p.idee, regle: p.regle, qui: p.qui, code: p.code, sources: p.src.map((s) => ({ ref: s[0], titre: s[1] || '', lien: s[2] || null })) })) };
}

// Le texte que reçoit le stratège IA : la bibliothèque entière, compacte (mise en cache à chaque appel)
let TEXTE = null;
function texte() {
  if (TEXTE) return TEXTE;
  const out = ['# La bibliothèque de la salle', 'Chaque principe porte un code (ex. E2) : cite les codes qui fondent ton avis.'];
  DOMAINES.forEach((d) => {
    out.push('', '## ' + d.nom);
    PRINCIPES.filter((p) => p.d === d.id).forEach((p) => {
      out.push('- ' + p.id + ' · ' + p.titre + '. ' + p.idee.replace(/\s+/g, ' ') + ' Règle : ' + p.regle.replace(/\s+/g, ' ') + ' (' + p.src.map((s) => s[0]).join(' ; ') + ')');
    });
  });
  TEXTE = out.join('\n');
  return TEXTE;
}

module.exports = { DOMAINES, PRINCIPES, PAR_ID, vue, texte };
