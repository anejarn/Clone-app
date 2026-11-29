# Performance et accessibilité (avant la mise en ligne)

Objectif (`TACHES_SIGMA.md`, « Avant la mise en ligne ») : les pages principales utilisables en moins de 2 secondes sur
un téléphone en 4G, accessibilité vérifiée.

## Méthode

Script `scripts/perf-measure.ts` (Playwright), sur un **build de production** (`pnpm build && pnpm start`) branché sur la
base de **test** (`sigma_test`, données de démonstration), mêmes variables que le serveur e2e (`playwright.config.ts`) :

```bash
PERF_BASE_URL=http://localhost:3200 BETTER_AUTH_SECRET=<celui du serveur> pnpm exec tsx scripts/perf-measure.ts
# PERF_RUNS=5 par défaut ; PERF_ONLY=/admin,/proprietaire pour quelques pages
```

- Émulation **Pixel 7** (412 × 915, densité 2,6), réseau ralenti au profil mobile de Lighthouse (« Slow 4G » :
  aller-retour 150 ms, 1,6 Mbit/s descendant, 750 kbit/s montant), processeur ralenti 4 fois.
- Chaque mesure dans un contexte neuf (cache du navigateur vide : première visite) ; une première passe non comptée
  réchauffe le serveur ; on garde la **médiane de 5 passes**.
- **Utilisable** : temps entre le début de la navigation et l'affichage du contenu principal de la page (un sélecteur
  par page : première carte de logement, titre de la fiche, cartes du tableau de bord, tâches de Ma journée, titre du
  portail propriétaire). On retient aussi le **LCP** (plus grand élément affiché, souvent la première photo), qui doit
  lui aussi rester sous 2 s.
- Limite : le serveur est local (le TTFB vaut l'aller-retour simulé). À re-mesurer sur l'hébergeur une fois choisi.

## Résultats (29/11/2026)

Avant (médiane de 3 passes, build du 29/11 avant corrections) :

| Page | Utilisable | TTFB | FCP | LCP | Transféré | dont JS | Requêtes |
|---|---:|---:|---:|---:|---:|---:|---:|
| Accueil public `/` | 0,46 s | 0,15 s | 1,06 s | 1,06 s | 3 386 Ko | 253 Ko | 94 |
| Recherche `/s/hivernage/homes` | 1,10 s | 0,15 s | 0,94 s | **2,78 s** | 1 255 Ko | 299 Ko | 52 |
| Fiche logement `/logements/1000` | 0,35 s | 0,15 s | 0,85 s | **2,06 s** | 601 Ko | 259 Ko | 34 |
| Tableau de bord `/admin` (associé) | 1,16 s | 0,15 s | 1,14 s | 1,14 s | 277 Ko | 177 Ko | 17 |
| Ma journée `/admin/ma-journee` (agent) | **2,75 s** | 0,15 s | 0,90 s | 0,90 s | 308 Ko | 215 Ko | 32 |
| Accueil propriétaire `/proprietaire` | 1,09 s | 0,15 s | 0,94 s | 0,94 s | 242 Ko | 165 Ko | 19 |

Après (médiane de 5 passes) :

| Page | Utilisable | TTFB | FCP | LCP | Transféré | dont JS | Requêtes |
|---|---:|---:|---:|---:|---:|---:|---:|
| Accueil public `/` | 0,50 s | 0,15 s | 1,07 s | 1,07 s | 995 Ko | 253 Ko | 50 |
| Recherche `/s/hivernage/homes` | 1,12 s | 0,15 s | 0,89 s | 1,89 s | 487 Ko | 253 Ko | 30 |
| Fiche logement `/logements/1000` | 0,33 s | 0,15 s | 0,85 s | 1,32 s | 479 Ko | 259 Ko | 30 |
| Tableau de bord `/admin` (associé) | 1,09 s | 0,15 s | 1,04 s | 1,04 s | 277 Ko | 177 Ko | 17 |
| Ma journée `/admin/ma-journee` (agent) | 1,10 s | 0,15 s | 0,90 s | 0,90 s | 295 Ko | 215 Ko | 19 |
| Accueil propriétaire `/proprietaire` | 1,09 s | 0,15 s | 0,90 s | 0,90 s | 242 Ko | 165 Ko | 19 |

Toutes les pages mesurées sont sous 2 s (utilisable et LCP).

## Ce qui a été corrigé (sans changer le comportement)

1. **Ma journée** attendait le JavaScript, puis IndexedDB, puis une seconde requête (`GET /api/admin/journee`) avant
   d'afficher les tâches. La page rend maintenant la journée côté serveur dans le HTML (`lib/server/operations/my-day.ts`,
   la même fonction que l'API) ; le téléphone la garde comme avant et la remplace par sa copie quand celle-ci est plus
   récente (file d'attente hors ligne, conflits et service worker inchangés).
2. **Photos des cartes** (accueil, recherche) : chaque carte chargeait ses 5 photos dès l'ouverture (le chargement
   différé de Chrome prend large dans les bandeaux horizontaux), en concurrence avec la première photo. Seule la première
   est chargée avec la page ; les suivantes dès que le visiteur touche, survole, fait défiler ou atteint le bandeau au
   clavier (`components/listing/ImageCarousel.tsx`). Accueil : 94 → 50 requêtes, 3,4 Mo → 1 Mo.
3. **Images** (`next.config.ts`) : AVIF d'abord (WebP sinon), et moins de largeurs candidates (6 + 3 au lieu de 8 + 7,
   plus de 2048 ni 3840 px : les photos ne dépassent pas un écran de téléphone × sa densité). Moins d'octets par photo et
   un HTML plus court (chaque largeur est une entrée de `srcset` dans chaque carte).

Vérifié et laissé tel quel :

- **Requêtes à la base** : temps serveur mesuré sans ralentissement, page entière : `/` 28 ms, recherche 41 ms, fiche
  66 ms, `/admin` 109 ms (une douzaine de requêtes en parallèle), Ma journée 34 ms, portail propriétaire 38 ms. Pas de
  requêtes N+1 qui pèsent ; le temps est côté réseau et navigateur.
- **Cache** : pages publiques prérendues (rendu partiel : coquille statique, données en flux), fichiers `/_next/static`
  immuables, images optimisées gardées en cache par le serveur ; pages équipe et propriétaire privées par nature.
- **JavaScript** : 165 à 260 Ko compressés selon la page ; les textes traduits de l'espace équipe ne sont pas envoyés au
  navigateur (seuls ceux de la page, en propriétés ; `lib/i18n/staff/text.ts` n'a aucun catalogue).

## Accessibilité

Contrôles axe (WCAG 2.1 A et AA, violations « serious » et « critical » bloquantes) dans les tests e2e, ordinateur et
téléphone. Ajoutés avec ce travail :

- Lot 11 : `/admin/stocks` (agent) — Qualité, fiche qualité, inspections, mandat et coffre-fort l'étaient déjà.
- Lot 12 : déjà couvert (`/admin/revenus`, revenus du logement, événements).
- Lot 13 : `/admin/parametres/ia` (notice et réglages, puis journal), textes (IA) d'un logement avec un brouillon à
  relire, `/admin/avis` avec un brouillon de réponse (`tests/e2e/ia.spec.ts`).
- Espace équipe en arabe (de droite à gauche) : tableau de bord et Ma journée (`tests/e2e/langue-equipe.spec.ts`).
