/**
 * Fabricate a wave of replacement drum kits inside the running app, over CDP.
 * Pools are selected by the tri's FAMILY FOLDERS (the store's coarse types
 * misfile long kit-strips as 'loop'), optionally narrowed to one source pack
 * by a name prefix — the AZ_ convention names keep the vendor name inside.
 * Each pool is decoded, placed by measurement, stitched, encoded and written
 * to 03_HARDWARE/OP-1_DRUM_PATCHES with its convention table.
 *
 *   node tools/eval-in-app.mjs "$(cat tools/.fabrique-vague-kits.js)"
 */
(async () => {
  const { useLibraryStore } = await import('/src/stores/libraryStore.ts');
  const enc = await import('/src/services/op1PatchEncoder.ts');
  const { audioEngine } = await import('/src/services/audioEngine.ts');
  const { desktopFS } = await import('/src/services/desktopBridge.ts');

  // Family folders of the tri, balanced quotas per kit.
  const FAMILIES = [
    ['01_KICKS', 5], ['02_SNARES', 4], ['03_HATS', 4], ['04_CLAPS', 3],
    ['05_CYMBALS', 3], ['06_PERCS', 3], ['02_BASS_808', 2],
  ];

  const KITS = [
    { name: 'AZ_808_KIT', pack: /(^|_)808/i },
    { name: 'AZ_VENGE_KIT', pack: /(VDX1|Electroshock|Essential_Club|VEC)/i },
    { name: 'AZ_CYCDH_KIT', pack: /CYCdh/i },
    { name: 'AZ_MIX_KIT', pack: null },
  ];

  const all = useLibraryStore.getState().samples;
  const out = [];

  for (const kit of KITS) {
    const pool = [];
    for (const [family, n] of FAMILIES) {
      pool.push(
        ...all
          .filter(
            (s) =>
              (s.diskPath || '').includes(`/${family}/`) &&
              (!kit.pack || kit.pack.test(s.name))
          )
          .slice(0, n)
      );
    }
    if (pool.length < 6) {
      out.push({ kit: kit.name, skipped: `trop peu de sons correspondants (${pool.length})` });
      continue;
    }

    const loaded = [];
    for (const sample of pool.slice(0, 24)) {
      try {
        const data = await desktopFS().readFile(sample.diskPath);
        const buffer = await audioEngine.decodeAudioData(data);
        loaded.push({ ...sample, audioBuffer: buffer });
      } catch (e) {
        // the planner notes unmeasured sounds
      }
    }

    const slots = enc.autoPopulate24Op1Slots(loaded);
    const { audioBuffer, calculatedSlices } = await enc.buildOp1DrumBuffer(slots, {
      useMono: true,
      loudnessMatch: true,
      maxTotalDurationSec: 12.0,
    });
    const aiff = enc.encodeOp1AiffPatch(audioBuffer, calculatedSlices, kit.name);
    const convention = enc.kitConventionFromSlices(audioBuffer, calculatedSlices);

    const dir = '03_HARDWARE/OP-1_DRUM_PATCHES';
    await desktopFS().mkdirp(dir);
    const okAif = await desktopFS().writeFile(dir + '/' + kit.name + '.aif', await aiff.arrayBuffer());
    const table = {
      does: 'convention de frappe du séquenceur rythmes : une ligne = un pad, par kit',
      source: 'mesures Resonance (portage de tools/op1drumstudy.py du dépôt Az-OP-1-firmware-) sur les pads du kit',
      rows: ['kick', 'snare', 'chat', 'ohat', 'clap', 'tom'],
      labels: { kick: 'grosse caisse', snare: 'caisse claire', chat: 'charleston fermé', ohat: 'charleston ouvert', clap: 'clap', tom: 'tom bas' },
      kits: [{ name: kit.name, file: kit.name + '.aif', rows: convention.rows, evidence: convention.evidence, notes: convention.notes }],
    };
    await desktopFS().writeFile(dir + '/' + kit.name + '.convention-pads.json', new TextEncoder().encode(JSON.stringify(table, null, 2)));

    out.push({
      kit: kit.name,
      sons: loaded.length,
      aifBytes: aiff.size,
      ecrit: okAif,
      convention: convention.rows,
      notes: convention.notes,
    });
  }
  return out;
})()
