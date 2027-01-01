const { test } = require('node:test');
const assert = require('node:assert/strict');
const { assertExpectedRoot } = require('./fsJail.cjs');
test('la lecture d’une source reste liée à la bibliothèque active', () => {
  assert.doesNotThrow(() => assertExpectedRoot('/fixture/A', '/fixture/A/'));
  assert.throws(() => assertExpectedRoot('/fixture/B', '/fixture/A'), /Dossier de bibliothèque changé/);
  assert.throws(() => assertExpectedRoot(null, '/fixture/A'), /Dossier de bibliothèque changé/);
  assert.doesNotThrow(() => assertExpectedRoot('/fixture/A', undefined));
});

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { verifyAndRemoveFile } = require('./fsJail.cjs');
test('la suppression automatique refuse une source modifiée et retire seulement le contenu prouvé', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'resonance-root-test-'));
  try {
    const source = path.join(dir,'source.wav');
    const hash = createHash('sha256').update('fixture-before').digest('hex');
    await fs.writeFile(source,'fixture-after');
    assert.equal(await verifyAndRemoveFile(source,hash),false);
    assert.equal(await fs.readFile(source,'utf8'),'fixture-after');
    await fs.writeFile(source,'fixture-before');
    assert.equal(await verifyAndRemoveFile(source,hash),true);
    await assert.rejects(fs.stat(source));
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
});
