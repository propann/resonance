/** Réécrit les tableaux de CONVENTION.md et docs/convention-sons.json depuis le code. */
import fs from 'node:fs';
import { conventionTables, fillConvention, soundConvention } from '../src/services/soundConvention';

fs.writeFileSync('CONVENTION.md', fillConvention(fs.readFileSync('CONVENTION.md', 'utf8'), conventionTables()));
fs.writeFileSync('docs/convention-sons.json', `${JSON.stringify(soundConvention(), null, 2)}\n`);
console.log('CONVENTION.md et docs/convention-sons.json sont à jour.');
