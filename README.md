# LES ÉCHOS DU NÉANT — Paiement manuel MTN MoMo

Cette version garde les épisodes 1 à 3 gratuits et verrouille le contenu des épisodes 4 à 12 côté serveur. Le joueur envoie 500 FCFA sur le numéro configuré, saisit la référence MTN MoMo, puis attend. L'administrateur vérifie le transfert réellement reçu et confirme/refuse depuis `/admin`.

## Important
- Il s'agit d'une validation **manuelle**, pas d'une intégration API MTN. Le serveur ne peut pas vérifier automatiquement le compte MoMo personnel.
- Ne confirme jamais sur la base d'une capture d'écran : vérifie le crédit réel et la référence dans ton application/historique MoMo.
- Le contenu des épisodes payants est absent du HTML public et n'est renvoyé par `/api/story` qu'après approbation enregistrée dans PostgreSQL.
- Cette première version conserve la sauvegarde de progression dans le navigateur du joueur. La validation de paiement, elle, est conservée sur le serveur.

## Déploiement Render
1. Mets le contenu de ce dossier dans un nouveau dépôt GitHub (ou remplace le contenu du dépôt de ton jeu après sauvegarde de l'ancienne version).
2. Le dépôt GitHub `les-echos-du-neant` étant public, **ne pousse jamais `server/paid-scenes.json`** : ce fichier est ignoré par `.gitignore`. Sans `PAID_SCENES_JSON`, les épisodes gratuits restent accessibles, mais l'écran bloque tout paiement et la suite ne peut pas être chargée. Configure les scènes dans Render uniquement lorsque tu es prêt à les publier.
3. Sur Render, crée un **Blueprint** depuis ce dépôt : Render détectera `render.yaml` et proposera un service web **Free** et une base PostgreSQL **Free** (0 $ au démarrage). Vérifie que les deux ressources affichent bien le plan Free avant de cliquer sur Apply.
4. Dans les variables d'environnement du service, définis `ADMIN_PASSWORD` avec un mot de passe long et unique, `MOMO_RECEIVER_NUMBER` avec le numéro MoMo destinataire, et `PAID_SCENES_JSON` avec le contenu intégral du fichier `server/paid-scenes.json` (garde ce fichier hors de GitHub). `JWT_SECRET` est généré par le Blueprint et `DATABASE_URL` est relié à la base.
5. Déploie. Ouvre l'URL Render, puis `/admin` pour accéder à la validation des demandes.
6. Teste avec un paiement réel de 500 FCFA avant de partager le lien aux joueurs.

## Limites importantes de l’offre gratuite Render
- Le service web Free s’endort après 15 minutes sans trafic et peut prendre environ une minute à redémarrer. Les quotas mensuels peuvent aussi suspendre les services gratuits.
- PostgreSQL Free est limité à 1 Go et expire après 30 jours. Après expiration, les données restent récupérables pendant 14 jours si la base est mise à niveau, puis Render les supprime. Cette formule convient aux essais, pas à la conservation durable des paiements. Consulte les [limites actuelles des offres gratuites Render](https://render.com/docs/free) avant de créer les ressources.
- Render peut suspendre les services gratuits si les quotas mensuels sont atteints. Aucun service payant n’est demandé dans ce Blueprint.

## Test local
Prérequis : Node.js 20+ et PostgreSQL.

```bash
npm install
cp .env.example .env
# renseigner DATABASE_URL, ADMIN_PASSWORD, JWT_SECRET, MOMO_RECEIVER_NUMBER et PAID_SCENES_JSON
npm start
```

Ouvre `http://localhost:3000` pour jouer et `http://localhost:3000/admin` pour l'administration.

## Parcours de validation
- Joueur : saisit sa référence dans l'écran de paiement.
- Admin : vérifie le transfert entrant sur le compte MoMo, puis clique sur « Confirmer » ou « Refuser ».
- Joueur : clique sur « Vérifier ma demande » ; après approbation serveur, les scènes payantes sont récupérées et l'histoire reprend.

## Sécurité et limites
- Garde `ADMIN_PASSWORD`, `JWT_SECRET`, `DATABASE_URL`, `PAID_SCENES_JSON` et `MOMO_RECEIVER_NUMBER` secrets. Ne les place jamais dans le HTML ni dans GitHub.
- Le service web et PostgreSQL Render définis ici peuvent entraîner des frais récurrents : vérifie les montants affichés dans Render avant d'approuver le Blueprint.
- Change immédiatement les secrets d'exemple avant le déploiement.
- Le serveur limite les tentatives de connexion et les demandes de paiement, et empêche la réutilisation d'une même référence.
- Le compte personnel MoMo peut être soumis aux conditions MTN applicables. Demande l'autorisation MTN avant d'utiliser ce mécanisme pour des ventes régulières ; la validation manuelle n'est pas un substitut à un compte marchand/API officiel.

