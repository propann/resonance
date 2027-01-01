/** Read-only kit planning for a human-reviewed audio index. No decoding,
 * filesystem access, materialisation, publication, or device transfer here.
 * Source and PCM digests MUST originate in the qualified single-read pipeline.
 */
import { OP1_DEFAULT_CATEGORIES } from './op1Composite';
import { ROLE_PADS, CONVENTION_ROLES } from './op1KitPlacement';
import { OP1_MAX_DRUM_SEC, OP1_SAMPLE_RATE } from './hardware/op1og';
import { FACTORY_STYLES } from './kitCatalogue';
import type { SampleType, SampleCategory } from '../types/sample';

export interface AssistantModelScope {
  model: string;
  revision: string;
  weightsSha256: string;
  taxonomy: string;
}
export interface AssistantCandidate {
  source: string;
  sourceSha256: string;
  /** Canonical audible segment PCM hash, independent of container/name. */
  pcmSha256: string;
  sourceFrames: number;
  sampleRate: number;
  startFrame: number;
  endFrame: number;
  /** AC signal after mono conversion, measured on this exact segment. */
  monoAcPeak: number;
  family: SampleType;
  structure: SampleCategory;
  hat?: 'closed' | 'open';
  evidence: 'human' | 'model-proposal';
  modelScope?: AssistantModelScope;
  /** Optional cosine against one explicit sonic query; not probability. */
  similarity?: number;
  queryId?: string;
}
export interface AssistantKitRequest {
  schemaVersion: 1;
  /** Style is operator intent, not an automatic genre classification. */
  factoryStyle: keyof typeof FACTORY_STYLES;
  queryId?: string;
  modelScope?: AssistantModelScope;
  candidates: AssistantCandidate[];
}
export interface AssistantProposalPad {
  pad: number;
  label: string;
  expected: SampleType;
  candidate: AssistantCandidate | null;
  /** Same-family substitutes, not inserted automatically. */
  alternatives: AssistantCandidate[];
  reason: 'available-for-review' | 'no-candidate' | 'duration-budget';
}
export interface AssistantKitProposal {
  schemaVersion: 1;
  mode: 'review-only';
  kitName: string;
  styleIntent: string;
  pads: AssistantProposalPad[];
  placed: number;
  distinctPcm: number;
  estimatedFrames: number;
  maxFrames: number;
  /** Full proposal is still not a verified or materialised kit. */
  status: 'partial' | 'awaiting-review';
  rejected: {source:string;reason:string}[];
  missingPads: number[];
}

const SHA=/^[a-f0-9]{64}$/i;
const MAX_CANDIDATES=4096;
const MAX_FRAMES=OP1_MAX_DRUM_SEC*OP1_SAMPLE_RATE;
const MAX_PAD_FRAMES=Math.floor(2.5*OP1_SAMPLE_RATE);
const TYPES = new Set(OP1_DEFAULT_CATEGORIES.map(c=>c.suggestedType));
const sourceOk=(p:unknown):p is string=>typeof p==='string' && p.length>0 && p.length<=512 &&
  !/[\\:<>|?*"]/.test(p) && ![...p].some(ch=>ch.charCodeAt(0)<32) && p.split('/').every(part=>part.length>0 && part!=='.' && part!=='..' &&
    !/[. ]$/.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
const int=(x:unknown):x is number=>typeof x==='number' && Number.isSafeInteger(x);
const validScope=(x:unknown):x is AssistantModelScope=>{
  const s=x as AssistantModelScope;
  return !!s && typeof s==='object' && typeof s.model==='string' && s.model.length>0 && s.model.length<=80 &&
    typeof s.revision==='string' && s.revision.length>0 && s.revision.length<=128 &&
    typeof s.weightsSha256==='string' && SHA.test(s.weightsSha256) &&
    typeof s.taxonomy==='string' && s.taxonomy.length>0 && s.taxonomy.length<=128;
};
const sameScope=(a:AssistantModelScope,b:AssistantModelScope)=>a.model===b.model && a.revision===b.revision &&
  a.weightsSha256.toLowerCase()===b.weightsSha256.toLowerCase() && a.taxonomy===b.taxonomy;
function validCandidate(x:unknown,queryId?:string,modelScope?:AssistantModelScope):x is AssistantCandidate {
  if(!x || typeof x!=='object')return false;
  const c=x as AssistantCandidate;
  return sourceOk(c.source) && typeof c.sourceSha256==='string' && SHA.test(c.sourceSha256) &&
    typeof c.pcmSha256==='string' && SHA.test(c.pcmSha256) &&
    int(c.sourceFrames) && c.sourceFrames>0 && c.sourceFrames<=0x7fffffff && int(c.sampleRate) && c.sampleRate>=8000 && c.sampleRate<=192000 &&
    int(c.startFrame) && c.startFrame>=0 && int(c.endFrame) && c.endFrame>c.startFrame && c.endFrame<=c.sourceFrames &&
    typeof c.monoAcPeak==='number' && Number.isFinite(c.monoAcPeak) && c.monoAcPeak>=1/32768 && c.monoAcPeak<=2 &&
    TYPES.has(c.family) && (c.evidence==='human' || (c.evidence==='model-proposal' && validScope(c.modelScope) && !!modelScope && sameScope(c.modelScope,modelScope))) &&
    (c.hat===undefined || c.hat==='closed' || c.hat==='open') &&
    (c.family==='loop' ? c.structure==='loop' : c.structure==='one-shot') &&
    (c.similarity===undefined || (typeof c.similarity==='number' && Number.isFinite(c.similarity) &&
      c.similarity>=-1 && c.similarity<=1 && typeof queryId==='string' && queryId.length>0 && c.queryId===queryId));
}
const frames=(c:AssistantCandidate)=>Math.max(1,Math.ceil((c.endFrame-c.startFrame)*OP1_SAMPLE_RATE/c.sampleRate));
const canonical=(s:string)=>s.normalize('NFC').toLowerCase();
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
/** Orient the plan by the documented six anchor pads, not an additional kit
 * layout. Missing families stay missing and no cut is made to fit a budget. */
export function proposeAssistantKit(input:unknown):AssistantKitProposal {
  if(!input || typeof input!=='object')throw new Error('Requête de kit invalide.');
  const req=input as AssistantKitRequest;
  if(req.schemaVersion!==1 || typeof req.factoryStyle!=='string' ||
      !Object.hasOwn(FACTORY_STYLES,req.factoryStyle) || !Array.isArray(req.candidates) ||
      req.candidates.length>MAX_CANDIDATES || (req.modelScope!==undefined && !validScope(req.modelScope)) || (req.queryId!==undefined && (typeof req.queryId!=='string' || !req.queryId || req.queryId.length>128)))
    throw new Error('Requête invalide : style catalogue et 4096 candidats maximum.');
  const rejected:AssistantKitProposal['rejected']=[];
  const valid:AssistantCandidate[]=[];
  for(const x of req.candidates as unknown[]) {
    if(!validCandidate(x,req.queryId,req.modelScope)) {
      const source=x && typeof x==='object' && 'source' in x ? x.source : undefined;
      rejected.push({source:sourceOk(source)?source:'(candidat illisible)',reason:'Mesure, source, structure ou provenance à vérifier.'});
      continue;
    }
    if(frames(x)>MAX_PAD_FRAMES) {
      rejected.push({source:x.source,reason:'Tranche supérieure à 2,5 s : découpe à revoir, aucune troncature automatique.'});
      continue;
    }
    valid.push({...x,sourceSha256:x.sourceSha256.toLowerCase(),pcmSha256:x.pcmSha256.toLowerCase()});
  }
  // An index containing two versions of the same relative path is stale or
  // contradictory. Do not select either one; the decoder must re-index.
  const versions=new Map<string,Set<string>>();
  const names=new Map<string,Set<string>>();
  const pcmLabels=new Map<string,Set<string>>();
  for(const x of valid){
    const key=canonical(x.source);
    if(!versions.has(key))versions.set(key,new Set());
    versions.get(key)!.add(x.sourceSha256);
    if(!names.has(key))names.set(key,new Set());
    names.get(key)!.add(x.source);
    if(!pcmLabels.has(x.pcmSha256))pcmLabels.set(x.pcmSha256,new Set());
    pcmLabels.get(x.pcmSha256)!.add(x.family+'|'+x.structure+'|'+(x.hat??''));
  }
  const eligible=valid.filter(c=>{
    const key=canonical(c.source);
    if(versions.get(key)!.size>1 || names.get(key)!.size>1) {
      rejected.push({source:c.source,reason:'Chemin ambigu ou versions SHA contradictoires : réindexer.'});
      return false;
    }
    if(pcmLabels.get(c.pcmSha256)!.size>1){
      rejected.push({source:c.source,reason:'Le même PCM porte des familles contradictoires : écoute requise.'});
      return false;
    }
    return true;
  });
  const ordered=[...eligible].sort((a,b)=>
    Number(b.evidence==='human')-Number(a.evidence==='human') ||
    (b.similarity??-2)-(a.similarity??-2) || frames(a)-frames(b) ||
    cmp(a.pcmSha256,b.pcmSha256) || cmp(a.source,b.source) || a.startFrame-b.startFrame);
  const pads:AssistantProposalPad[]=OP1_DEFAULT_CATEGORIES.map(p=>({pad:p.padIndex+1,label:p.label,expected:p.suggestedType,candidate:null,alternatives:[],reason:'no-candidate'}));
  const order=[...new Set([...CONVENTION_ROLES.map(r=>ROLE_PADS[r]-1),...pads.map(p=>p.pad-1)])];
  const used=new Set<string>();
  let total=0;
  for(const index of order){
    const pad=pads[index];
    const expectedHat=pad.expected==='hihat'?(pad.label.includes('Open')?'open':'closed'):undefined;
    const pool=ordered.filter(c=>c.family===pad.expected && (!expectedHat || c.hat===expectedHat) && !used.has(c.pcmSha256));
    const selected=pool.find(c=>total+frames(c)<=MAX_FRAMES);
    if(!selected){pad.reason=pool.length?'duration-budget':'no-candidate';continue;}
    used.add(selected.pcmSha256);
    total+=frames(selected);
    pad.candidate=selected;
    pad.reason='available-for-review';
  }
  // A substitute shall not duplicate another chosen pad or exceed the
  // remaining natural-duration budget. Return only distinct candidates.
  for(const pad of pads){
    const hat=pad.expected==='hihat'?(pad.label.includes('Open')?'open':'closed'):undefined;
    const replaced=pad.candidate?frames(pad.candidate):0;
    const seen=new Set<string>();
    for(const c of ordered){
      if(c.family!==pad.expected || (hat && c.hat!==hat) || used.has(c.pcmSha256) || seen.has(c.pcmSha256) ||
          total-replaced+frames(c)>MAX_FRAMES)continue;
      pad.alternatives.push(c);
      seen.add(c.pcmSha256);
      if(pad.alternatives.length===3)break;
    }
  }
  const missingPads=pads.filter(p=>!p.candidate).map(p=>p.pad);
  return {schemaVersion:1,mode:'review-only',kitName:req.factoryStyle,styleIntent:FACTORY_STYLES[req.factoryStyle],
    pads,placed:used.size,distinctPcm:used.size,estimatedFrames:total,maxFrames:MAX_FRAMES,
    status:missingPads.length?'partial':'awaiting-review',rejected,missingPads};
}
