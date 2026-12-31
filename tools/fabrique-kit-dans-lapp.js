/**
 * Fabricate a real OP-1 drum kit inside the running app, over the DevTools
 * protocol — the exact path the studio takes, with real library sounds.
 *
 *   npx vite --port 3000 --host 127.0.0.1 &
 *   RESONANCE_DEV_URL=http://127.0.0.1:3000 npx electron desktop/main.cjs --remote-debugging-port=9222 &
 *   node tools/eval-in-app.mjs "$(cat tools/fabrique-kit-dans-lapp.js)"
 *
 * Picks drum samples from the loaded library, decodes them, runs the measured
 * placement (autoPopulate24Op1Slots), stitches the 12 s composite, encodes the
 * .aif and writes it with its convention table into
 * 03_HARDWARE/OP-1_DRUM_PATCHES. The workshop's own tools can then re-read
 * the file and must derive the same table (see docs/CONTINUATION.md,
 * session 2026-12-31: 6/6 with the corrected x12/2^31 marker unit).
 */
(async () => {
  const { useLibraryStore } = await import('/src/stores/libraryStore.ts');
  const enc = await import('/src/services/op1PatchEncoder.ts');
  const { audioEngine } = await import('/src/services/audioEngine.ts');
  const { desktopFS, isDesktop } = await import('/src/services/desktopBridge.ts');

  const all = useLibraryStore.getState().samples;
  const wanted = { kick: 4, snare: 3, clap: 2, hihat: 4, cymbal: 2, percussion: 4, '808': 2, bass: 1 };
  const picked = [];
  for (const [type, n] of Object.entries(wanted)) {
    picked.push(...all.filter((s) => s.type === type && s.diskPath).slice(0, n));
  }

  // Decode for real — this is what the kit builder works on.
  const loaded = [];
  for (const sample of picked) {
    try {
      const data = await desktopFS().readFile(sample.diskPath);
      const buffer = await audioEngine.decodeAudioData(data);
      loaded.push({ ...sample, audioBuffer: buffer });
    } catch (e) {
      // keep going, the planner notes unmeasured sounds
    }
  }

  // The exact path the studio takes: measured placement, 12 s stitch, AIFF.
  const t0 = performance.now();
  const slots = enc.autoPopulate24Op1Slots(loaded);
  const { audioBuffer, calculatedSlices } = await enc.buildOp1DrumBuffer(slots, {
    useMono: true,
    loudnessMatch: true,
    maxTotalDurationSec: 12.0,
  });
  const kitName = 'AZ_Kit_Mesure_2026-12-31';
  const aiff = enc.encodeOp1AiffPatch(audioBuffer, calculatedSlices, kitName);
  const convention = enc.kitConventionFromSlices(audioBuffer, calculatedSlices);
  const ms = Math.round(performance.now() - t0);

  // Write the patch and its strike table where the kit builder writes kits.
  const dir = '03_HARDWARE/OP-1_DRUM_PATCHES';
  await desktopFS().mkdirp(dir);
  const okAif = await desktopFS().writeFile(dir + '/' + kitName + '.aif', await aiff.arrayBuffer());
  const table = {
    does: 'convention de frappe du séquenceur rythmes : une ligne = un pad, par kit',
    source: 'mesures Resonance (portage de tools/op1drumstudy.py du dépôt Az-OP-1-firmware-) sur les pads du kit',
    rows: ['kick', 'snare', 'chat', 'ohat', 'clap', 'tom'],
    labels: { kick: 'grosse caisse', snare: 'caisse claire', chat: 'charleston fermé', ohat: 'charleston ouvert', clap: 'clap', tom: 'tom bas' },
    kits: [{ name: kitName, file: kitName + '.aif', rows: convention.rows, evidence: convention.evidence, notes: convention.notes }],
  };
  const okJson = await desktopFS().writeFile(dir + '/' + kitName + '.convention-pads.json', new TextEncoder().encode(JSON.stringify(table, null, 2)));

  const pads = calculatedSlices.map((s, i) => ({ pad: i + 1, key: enc.OP1_KEY_NAMES[i], name: s.name, type: s.type, sec: +(s.endSec - s.startSec).toFixed(2) })).filter((p) => p.name);

  return {
    isDesktop: isDesktop(),
    sonsDecodes: loaded.length,
    fabricationMs: ms,
    bufferSec: +audioBuffer.duration.toFixed(2),
    aifBytes: aiff.size,
    ecrit: { aif: okAif, json: okJson },
    convention: { rows: convention.rows, evidence: convention.evidence, notes: convention.notes },
    pads,
  };
})()
