import { useEffect, useId, useState } from 'react';
import { useOp1Store } from '../stores/op1Store';
import { op1Bridge } from '../services/op1Machine';

const MIB=1024*1024;
const mib=(bytes:number)=>(bytes/MIB).toFixed(1)+' Mio';
const time=(seconds:number)=>Math.floor(seconds/60)+' min '+String(seconds%60).padStart(2,'0')+' s';

/** Same USB-only reserve control in both transfer windows. It defines a
 * budget equivalent, not a measurement of free tape time or internal flash. */
export function Op1StorageReserve({compact=false}: {compact?:boolean}) {
  const status=useOp1Store(s=>s.status);
  const storage=useOp1Store(s=>s.storage);
  const saveReserve=useOp1Store(s=>s.setReserveSeconds);
  const sliderId=useId();
  const actual=storage?.reserveSeconds;
  const [draft,setDraft]=useState<number|undefined>(undefined);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{setDraft(undefined);},[actual]);
  const free=storage?.freeBytes;
  const reserve=storage?.reserveBytes;
  const total=storage?.totalBytes;
  const known=status==='connected' && free!=null && total!=null && total>0 &&
    reserve!=null && storage?.measuredAt!=null;
  const canEdit=Boolean(op1Bridge()?.setReserve) && actual!=null &&
    storage?.minimumReserveSeconds!=null && storage.maximumReserveSeconds!=null &&
    storage.reserveStepSeconds!=null && storage.reserveFloorBytes!=null && storage.fourTrackBytesPerSecond!=null;
  const selected=draft??actual;
  const inventory=status==='connected' ? storage?.inventory : null;
  const preview=canEdit && selected!=null
    ? Math.max(storage!.reserveFloorBytes!,Math.ceil(selected*storage!.fourTrackBytesPerSecond!/MIB)*MIB)
    : reserve;
  const tone=!known || storage?.storageState==='protected' || storage?.storageState==='low'?'text-(--warning)':'text-(--focus)';
  const save=async()=>{
    if(!canEdit || selected==null || selected===actual)return;
    setBusy(true);setError('');
    const result=await saveReserve(selected);
    if(result.ok)setDraft(undefined);else setError(result.error || 'Réglage refusé.');
    setBusy(false);
  };
  if(compact)return status==='connected'?<span className={tone} title="Espace USB visible uniquement — lire FILE sur Hundekraft pour le stockage interne.">{known?'USB '+mib(free):'USB ?'}</span>:null;
  if(status!=='connected' && !op1Bridge()?.setReserve)return null;
  return <section data-testid="op1-storage-view" className="space-y-1 px-2 py-1 text-[10px] font-mono text-(--text-2)" aria-label="Réserve d’enregistrement OP-1">
    <strong className={tone} title={known?'Mesuré à '+new Date(storage!.measuredAt!).toLocaleTimeString():'Mesure indisponible'}>{known ? `USB : ${mib(free)} libres / ${mib(total)}` : 'Espace USB non mesuré'}</strong>
    {status==='ambiguous' && <p role="alert" className="text-(--warning)">Plusieurs volumes détectés : ne garder que le bon OP-1, puis rescanner. Transfert bloqué.</p>}
    {known && <><div className="h-1.5 rounded-full bg-(--rail) overflow-hidden border border-(--line)">
      <div className="h-full bg-(--ink)" style={{width:`${Math.max(0,Math.min(100,100*(total-free)/total))}%`}} />
    </div><p>Réserve protégée : {mib(reserve)} · hors réserve : {mib(Math.max(0,free-reserve))} (avant coût temporaire).</p>
      {storage?.storageState==='protected' && <p className={tone}>Transfert bloqué : réserve d’enregistrement.</p>}
      {storage?.storageState==='low' && <p className={tone}>Réserve proche : ne chargez que les sons utiles.</p>}</>}
    {status==='connected' && <div className="border-t border-(--line) pt-1">
      {inventory ? <>
        <p title={'Inventaire lu à '+new Date(inventory.scannedAt).toLocaleTimeString()}>Sons USB{inventory.status==='partial'?' (inventaire partiel)':''} : {inventory.families.drum.count} kits · {inventory.families.sampler.count} samplers · {inventory.families.preset.count} presets synthé déclarés</p>
        <p>{inventory.families.unknown.count} à vérifier{inventory.skipped>0 ? ' · '+inventory.skipped+' accès ignorés' : ''}. Emplacements internes non mesurés.</p>
      </> : <p>Sons USB : inventaire indisponible.</p>}
      <p className="text-(--text-2)">Repères Hundekraft 3.3.3 : 256 kits / 54 samplers / 1 024 presets. Vérifier la version réelle.</p>
    </div>}
    {canEdit && selected!=null && preview!=null && <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <label htmlFor={sliderId} className="font-semibold text-(--ink)">Réserver 4 pistes : {time(selected)}</label>
      <input id={sliderId} type="range" min={storage!.minimumReserveSeconds} max={storage!.maximumReserveSeconds} step={storage!.reserveStepSeconds}
        value={selected} disabled={busy} onChange={e=>{setDraft(Number(e.target.value));setError('');}}
        aria-valuetext={time(selected)+' · '+mib(preview)} className="min-w-36 flex-1 max-w-xs accent-(--focus)" />
      <span>{mib(preview)}</span>
      <button type="button" disabled={busy||selected===actual} onClick={()=>void save()} className="border border-(--line) bg-(--panel) px-2 py-0.5 rounded disabled:opacity-40">{busy?'Enregistrement…':'Appliquer'}</button>
      {selected!==actual && <span className="text-(--warning)">Non appliqué</span>}
    </div>}
    {error && <p role="alert" className="text-(--warning)">{error}</p>}
    <p>Équivalent PCM 4 pistes, pas le temps de tape restant. Flash interne : vérifier FILE sur Hundekraft.</p>
  </section>;
}
