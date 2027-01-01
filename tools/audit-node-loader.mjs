import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
registerHooks({resolve(specifier,context,next){
 if((specifier.startsWith('./')||specifier.startsWith('../'))&&context.parentURL){
  const u=new URL(specifier,context.parentURL);
  for(const ext of ['','.ts','.tsx','.mts','/index.ts']){
   const v=new URL(u.href+ext);
   if(existsSync(fileURLToPath(v))&&ext) return next(v.href,context);
  }
 }
 return next(specifier,context);
},load(url,context,next){
 if(url.startsWith("file:") && /\.m?ts$/.test(url)){
  const source=readFileSync(fileURLToPath(url),"utf8");
  const adjusted=source.replace(/import \{([^}]+)\} from (['"]\.\.\/types\/sample['"]);/g,"import type {$1} from $2;");
  if(adjusted!==source)return {format:"module-typescript",source:adjusted,shortCircuit:true};
 }
 return next(url,context);
}});
