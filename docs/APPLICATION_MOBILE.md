# Sigma sur Android et iPhone

## Aujourd'hui : application installable (PWA)

Le site Sigma s'installe déjà comme une application, sans passer par les magasins :
- **Android (Chrome)** : menu ⋮ → « Installer l'application » (ou « Ajouter à l'écran d'accueil »).
- **iPhone (Safari)** : bouton Partager → « Sur l'écran d'accueil ».

L'icône Sigma apparaît sur le téléphone, l'application s'ouvre en plein écran, « Ma journée » fonctionne hors
connexion, et le pointage GPS comme les rondes de sécurité fonctionnent (le téléphone demande l'autorisation de
localisation). Condition : le site doit être en ligne en **HTTPS** (la localisation et l'installation ne marchent pas
sur une adresse `http://` autre que `localhost`).

## Publier sur Google Play et l'App Store

Le même site peut être emballé dans une application de magasin, sans réécrire Sigma :
- **Google Play** : une « Trusted Web Activity » (outil Bubblewrap) qui ouvre le site en plein écran.
- **App Store** : une enveloppe Capacitor (WebView), avec les écrans d'autorisation de localisation.

Ce qu'il faut décider et fournir (choix de la société, non faits dans le code) :
1. l'hébergement et le nom de domaine définitifs (l'application pointe vers cette adresse) ;
2. un compte développeur Google Play (25 USD, une fois) et Apple Developer (99 USD par an), au nom de la SARL ;
3. un Mac (ou un service de compilation en ligne) pour produire la version iPhone ;
4. les fiches des magasins : captures d'écran, description, politique de confidentialité (mention de la localisation).

Apple refuse parfois les applications qui ne sont « qu'un site » : la version iPhone doit mettre en avant les fonctions
de terrain (tâches, photos, pointage, rondes, notifications).

## Localisation : ce qui est fait, ce qui ne l'est pas

- **Fait** : position relevée à deux moments par tâche (début, fin) et à chaque passage de ronde. Jamais en continu.
- **Pas fait, volontairement** : le suivi permanent des agents en arrière-plan. Il demande une application native,
  vide la batterie, et relève d'un régime plus strict de la loi 09-08 (géolocalisation de salariés : information des
  agents, finalité limitée, déclaration ou autorisation CNDP). À décider avec un juriste avant de le construire.
