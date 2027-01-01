"""Browser smoke test for shared navigation and OG studios. Synthetic metadata/impulse only."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
p=argparse.ArgumentParser()
p.add_argument('--browser',required=True)
p.add_argument('--url',default='http://127.0.0.1:3196')
p.add_argument('--capture-dir',type=Path)
args=p.parse_args()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=args.browser,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--single-process','--no-zygote'])
    page=browser.new_page(viewport={'width':1430,'height':920})
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on("dialog",lambda d: d.accept()) # discard this synthetic unsaved fixture only
    page.route('**/*',lambda route: route.continue_() if route.request.url.startswith(args.url) else route.abort())
    page.goto(args.url)
    page.evaluate("""async()=>{
      const {useLibraryStore}=await import('/src/stores/libraryStore.ts');
      const ctx=new AudioContext(), audioBuffer=ctx.createBuffer(1,4410,44100);
      audioBuffer.getChannelData(0)[0]=.1;
      const base = {name:'fixture',originalFileName:'fixture.wav',format:'wav',size:1,duration:.1,sampleRate:44100,bitDepth:16,channels:1,type:'kick',category:'one-shot',isLoop:false,genre:'Universal / Multi-Genre',tags:[],folderId:'f-os-drums-kicks',folderPath:'/01_ONE_SHOTS/01_DRUMS/01_KICKS',favorite:false,rating:0,spectralCentroid:2000,dynamicRangeDb:12,peakDb:-3,rmsDb:-15,lufs:-15,loudnessGainDb:0,zeroCrossingRate:.2,slices:[],blobUrl:'',dateAdded:1,audioBuffer,measurementsAvailable:true};
      const items=Array.from({length:120},(_,i)=>({...base,id:'a'+i,name:'Fixture '+i}));
      items.push({...base,id:'perc',name:'Perc fixture',type:'percussion',folderId:'f-os-drums-percs',folderPath:'/01_ONE_SHOTS/01_DRUMS/06_PERCS'});
      useLibraryStore.getState().setSamples(items); await ctx.close();
    }""")
    expect(page.get_by_role('navigation',name='Arborescence Pro')).to_be_visible()
    for label,filename in [('Pack batterie','drum'),('Pack synthèse','synth')]:
        page.get_by_role('button',name=label,exact=True).click()
        dialog=page.get_by_role('dialog')
        tree=dialog.get_by_role('navigation',name='Arborescence Pro')
        expect(tree).to_be_visible()
        tree.get_by_role('button',name='01_KICKS',exact=True).click()
        expect(dialog.get_by_text('120 sons · page 1/3')).to_be_visible()
        dialog.get_by_role('button',name='Suivant →').click()
        dialog.get_by_role('button',name='Suivant →').click()
        expect(dialog.get_by_text('120 sons · page 3/3')).to_be_visible()
        expect(dialog.get_by_role('button',name='Fixture 119 kick · 0.10 s')).to_be_visible()
        tree.get_by_role('button',name='06_PERCS',exact=True).click()
        expect(dialog.get_by_text('1 sons · page 1/1')).to_be_visible()
        if filename=='drum':
            dialog.get_by_role('button',name='Clavier PC : ON').click()
            expect(dialog.get_by_role('button',name='Clavier PC : OFF')).to_be_visible()
            dialog.get_by_role('button',name='Clavier PC : OFF').click()
        if args.capture_dir:
            args.capture_dir.mkdir(parents=True,exist_ok=True)
            page.screenshot(path=str(args.capture_dir/(filename+'.png')))
        dialog.get_by_role('button',name='Fermer',exact=True).first.click()
        expect(dialog).not_to_be_visible()
    assert not errors,errors
    print('PASS : même arborescence accueil / drum / synth, 120 kicks 3 pages, percus, clavier PC on/off, 0 pageerror.')
    browser.close()
