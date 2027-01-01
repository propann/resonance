// Point d'entrée de l'application installée.
//
// L'outil des pochettes a besoin des images d'Electron. Une fois installée,
// l'application ne sait pas lancer un script donné en argument : elle se
// relance elle-même avec ce drapeau, et ne fait alors que cet outil.
const path = require('node:path');

if (process.argv[1] === '--outil=sync-pochettes') {
  require(path.join(process.resourcesPath, 'outils', 'sync-pochettes.cjs'));
} else {
  require('./main.cjs');
}
