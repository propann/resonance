import { useOp1Store } from '../stores/op1Store';

const mib = (bytes: number) => (bytes / (1024*1024)).toFixed(1) + ' Mio';

/** USB-only view, never conflate with the device's internal flash monitor. */
export function Op1StorageReserve({ compact=false }: {compact?: boolean}) {
  const status=useOp1Store(s=>s.status);
  const storage=useOp1Store(s=>s.storage);
  if(status!=='connected')return null;
  const free=storage?.freeBytes;
  const reserve=storage?.reserveBytes;
  const total=storage?.totalBytes;
  const known=free!=null && total!=null && total>0 && reserve!=null && storage?.measuredAt!=null;
  const tone=!known || storage?.storageState==='protected' || storage?.storageState==='low'?'text-(--warning)':'text-(--focus)';
  if(compact)return <span className={tone} title="Espace USB visible uniquement — lire FILE sur Hundekraft pour le stockage interne.">{known?'USB '+mib(free):'USB ?'}</span>;
  return <section data-testid="op1-storage-view" className="space-y-1 pt-1 text-[10px] font-mono text-(--text-2)" aria-label="Réserve d’enregistrement OP-1">
    <strong className={tone} title={known ? 'Mesuré à '+new Date(storage!.measuredAt!).toLocaleTimeString() : 'Mesure indisponible'}>{known ? `USB : ${mib(free)} libres / ${mib(total)}` : 'Espace USB non mesuré'}</strong>
    {known && <><div className="h-2 rounded-full bg-(--rail) overflow-hidden border border-(--line)">
      <div className="h-full bg-(--ink)" style={{width:`${Math.max(0,Math.min(100,100*(total-free)/total))}%`}} />
    </div><p>Réserve protégée : {mib(reserve)} · hors réserve : {mib(Math.max(0,free-reserve))} (avant coût temporaire).</p>
      {storage?.storageState==='protected' && <p className={tone}>Transfert bloqué : réserve d’enregistrement.</p>}
      {storage?.storageState==='low' && <p className={tone}>Réserve proche : ne chargez que les sons utiles.</p>}</>}
    <p>Flash interne : vérifier FILE sur Hundekraft. L’espace USB n’est pas sa mesure.</p>
  </section>;
}
