"""Browser recipe using synthetic PCM impulses and explicitly mocked disk bridge."""
import argparse, base64, hashlib, io, json, struct, wave
from playwright.sync_api import sync_playwright, expect
p=argparse.ArgumentParser()
p.add_argument('--browser',required=True)
p.add_argument('--url',default='http://127.0.0.1:3197')
p.add_argument('--capture')
args=p.parse_args()
def wav(amp):
    f=io.BytesIO()
    with wave.open(f,'wb') as w:
        w.setparams((1,2,44100,44100,'NONE','not compressed'))
        w.writeframes(struct.pack('<h',amp)+bytes(88200-2))
    return f.getvalue()
paths={f'01_ONE_SHOTS/01_DRUMS/01_KICKS/{x}.wav':wav(v) for x,v in [('query',1000),('near',2000),('stale',3000),('far',4000)]}
rows=[dict(path=k,sha256=hashlib.sha256(v).hexdigest(),vector=vec) for (k,v),vec in zip(paths.items(),[[1,0,0],[.9,.2,0],[1,.01,0],[-1,0,0]])]
rows[2]['sha256']='0'*64
index=dict(schema='resonance-embeddings-pilot/1',provenance='synthetic',identity=dict(model='fixture-only-not-clap',revision='a'*40,taxonomy='fixture-v1',preprocessing='fixture-v1',dimension=3),rows=rows)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=args.browser,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--single-process','--no-zygote'])
    page=browser.new_page(viewport={'width':1440,'height':1000})
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(args.url) else route.abort())
    fixture=json.dumps({k:base64.b64encode(v).decode() for k,v in paths.items()})
    page.add_init_script("""(() => {
      const fixture=JSON.parse(%s), root='/synthetic-fixture';
      const source=p=>fixture[p]?Uint8Array.from(atob(fixture[p]),c=>c.charCodeAt(0)):null;
      window.fixtureReads=[];window.fixtureWrites=[];
      window.resonanceFS={
        getSetting:async key=>key==='libraryRoot'?root:null,
        setRoot:async path=>path===root?root:null,
        setSetting:async()=>true,
        mkdirp:async()=>true,readDir:async()=>[],
        stat:async path=>{const f=source(path);return {exists:!!f,isFile:!!f,isDir:false,size:f?.length??0,mtimeMs:1};},
        readFile:async(path,expected)=>{if(expected!==root)throw Error('wrong root');const f=source(path);if(!f)throw Error('not found');window.fixtureReads.push(path);return f.buffer;},
        watchStart:async()=>true,watchStop:async()=>true,onChange:()=>()=>{},
        writeFile:async p=>{window.fixtureWrites.push(p);throw Error('unexpected write');}
      };
    })()""" % json.dumps(fixture))
    page.goto(args.url)
    # Root restoration and empty initial manifest are asynchronous.
    page.wait_for_timeout(1200)
    page.evaluate("""async paths=>{
      const {useLibraryStore}=await import('/src/stores/libraryStore.ts');
      const base={name:'fixture',originalFileName:'fixture.wav',format:'wav',size:88244,duration:1,sampleRate:44100,bitDepth:16,channels:1,type:'kick',category:'one-shot',isLoop:false,genre:'Universal / Multi-Genre',tags:[],folderId:'f-os-drums-kicks',folderPath:'/01_ONE_SHOTS/01_DRUMS/01_KICKS',favorite:false,rating:0,spectralCentroid:2000,dynamicRangeDb:12,peakDb:-3,rmsDb:-15,lufs:-15,loudnessGainDb:0,zeroCrossingRate:.2,slices:[],blobUrl:'',dateAdded:1,measurementsAvailable:true};
      const items=paths.map((path,i)=>({...base,id:'src'+i,name:path.split('/').pop(),diskPath:path,zeroCrossingRate:.1*i}));
      useLibraryStore.getState().setSamples(items);
      useLibraryStore.getState().setSelectedSampleId('src0');
    }""",list(paths))
    page.locator('#view-timbre-tab').click()
    expect(page.get_by_role('heading',name='Carte timbrale 3D')).to_be_visible()
    page.get_by_role('button',name='Sons similaires',exact=True).click()
    panel=page.get_by_role('region',name='Sons similaires')
    expect(panel.get_by_role('button',name='Chercher les voisins')).to_be_disabled()
    panel.get_by_label('Index JSON pilote').set_input_files({'name':'test.json','mimeType':'application/json','buffer':json.dumps(index).encode()})
    expect(panel.get_by_text('FIXTURE SYNTHÉTIQUE',exact=False)).to_be_visible()
    panel.get_by_role('button',name='Chercher les voisins').click()
    expect(panel.get_by_role('status').filter(has_text='Référence SHA-256 vérifiée')).to_be_visible()
    lis=panel.locator('li')
    expect(lis).to_have_count(3)
    expect(lis.nth(0)).to_contain_text('stale.wav')
    expect(lis.nth(1)).to_contain_text('near.wav')
    expect(lis.nth(2)).to_contain_text('-1.0000')
    lis.nth(0).get_by_role('button',name='Écouter').click()
    expect(panel.get_by_role('status').filter(has_text='Source différente')).to_be_visible()
    lis.nth(1).get_by_role('button',name='Écouter').click()
    expect(panel.get_by_role('status').filter(has_text='Fichier vérifié au SHA-256 avant écoute')).to_be_visible()
    page.wait_for_function("""async()=>{const {audioEngine}=await import('/src/services/audioEngine.ts');return audioEngine.getState().sampleId==='src1' && audioEngine.getState().isPlaying;}""")
    page.evaluate("""async()=> (await import('/src/services/audioEngine.ts')).audioEngine.stop()""")
    expect(page.get_by_label('Sélectionner un point')).to_have_value('src1')
    if args.capture:page.screenshot(path=args.capture)
    bad={**index,'schema':'not-pilot'}
    panel.get_by_label('Index JSON pilote').set_input_files({'name':'bad.json','mimeType':'application/json','buffer':json.dumps(bad).encode()})
    expect(panel.get_by_role('status').filter(has_text='Format pilote non reconnu')).to_be_visible()
    expect(panel.locator('li')).to_have_count(0)
    assert page.evaluate('window.fixtureWrites')==[]
    assert not errors,errors
    print('PASS : carte réelle, import pilote, référence vérifiée, cosinus, candidat périmé refusé, audition PCM et sélection via transport partagé, rejet mauvais format, aucune écriture ni pageerror.')
    browser.close()
