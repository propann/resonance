/** A plan for a reviewed sound index, never a playable or saved drumkit. */
import {open,lstat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {proposeAssistantKit} from '../src/services/assistantKitProposal';
const LIMIT=4*1024*1024;
async function main(){
  const args=process.argv.slice(2);
  if(args.length!==2 || args[0]!=='--input')throw new Error('Usage: npx tsx tools/propose-assistant-kit.mts --input <index.json> (résultat sur stdout uniquement)');
  const input=args[1];
  const before=await lstat(input);
  if(!before.isFile() || before.isSymbolicLink() || before.size<1 || before.size>LIMIT)throw new Error('Manifeste ordinaire ≤4 Mio requis.');
  const handle=await open(input,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
  let text:string;
  try {
    const stat=await handle.stat();
    if(stat.dev!==before.dev || stat.ino!==before.ino || stat.size!==before.size)throw new Error('Manifeste changé.');
    const buffer=Buffer.alloc(stat.size);
    let offset=0;
    while(offset<buffer.length){
      const {bytesRead}=await handle.read(buffer,offset,buffer.length-offset,offset);
      if(!bytesRead)throw new Error('Manifeste tronqué.');
      offset+=bytesRead;
    }
    const after=await handle.stat();
    if(after.size!==stat.size || after.mtimeMs!==stat.mtimeMs)throw new Error('Manifeste changé pendant lecture.');
    text=new TextDecoder('utf-8',{fatal:true}).decode(buffer);
  } finally {await handle.close();}
  const proposal=proposeAssistantKit(JSON.parse(text));
  process.stdout.write(JSON.stringify(proposal,null,2)+'\n');
}
main().catch(e=>{process.stderr.write((e instanceof Error?e.message:String(e))+'\n');process.exitCode=2;});
