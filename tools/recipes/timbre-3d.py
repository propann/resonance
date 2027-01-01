"""Isolated browser smoke: run Vite on loopback, pass --browser to local Chromium."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
p=argparse.ArgumentParser()
p.add_argument('--browser',required=True)
p.add_argument('--url',default='http://127.0.0.1:3197')
p.add_argument('--capture',type=Path)
args=p.parse_args()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=args.browser,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--single-process','--no-zygote'])
    page=browser.new_page(viewport={'width':1440,'height':1000})
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.route('**/*',lambda route: route.continue_() if route.request.url.startswith(args.url) else route.abort())
    page.goto(args.url)
    page.locator('#view-timbre-tab').click()
    expect(page.get_by_role('heading',name='Carte timbrale 3D')).to_be_visible()
    expect(page.get_by_text('Aucun point mesuré dans cette vue.',exact=False)).to_be_visible()
    page.evaluate("""async () => {
      const {useLibraryStore}=await import('/src/stores/libraryStore.ts');
      const ctx=new AudioContext(), audioBuffer=ctx.createBuffer(1,44100,44100);
      audioBuffer.getChannelData(0)[0]=.1; // single synthetic impulse, no music
      const base = {name:'fixture',originalFileName:'fixture.wav',format:'wav',size:1,duration:1,sampleRate:44100,bitDepth:16,channels:1,type:'kick',category:'one-shot',isLoop:false,genre:'Universal / Multi-Genre',tags:[],folderId:'f-drums',folderPath:'/',favorite:false,rating:0,spectralCentroid:2000,dynamicRangeDb:12,peakDb:-3,rmsDb:-15,lufs:-15,loudnessGainDb:0,zeroCrossingRate:.2,slices:[],blobUrl:'',dateAdded:1,audioBuffer,measurementsAvailable:true};
      const items=Array.from({length:80},(_,i)=>({...base,id:'a'+i,name:'Fixture '+i,duration:.1+i*.04,zeroCrossingRate:i/100,dynamicRangeDb:i%25,type:i%2?'kick':'pad'}));
      items.push({...base,id:'raw',name:'Non mesuré',measurementsAvailable:false});
      useLibraryStore.getState().setSamples(items);
      window.fixtureBase=base; await ctx.close();
    }""")
    expect(page.get_by_role('status').filter(has_text='80 mesurés')).to_be_visible()
    expect(page.get_by_label('Sélectionner un point').locator('option')).to_have_count(81)
    page.get_by_label('Famille').select_option('pad')
    expect(page.get_by_role('status').filter(has_text='40 mesurés')).to_be_visible()
    page.get_by_label('Famille').select_option('all')
    page.get_by_label('Sélectionner un point').select_option('a4')
    expect(page.get_by_role('button',name='Écouter',exact=True)).to_be_enabled()
    page.get_by_role('button',name='Écouter',exact=True).click()
    page.wait_for_function("""async () => (await import('/src/services/audioEngine.ts')).audioEngine.getState().isPlaying""")
    page.evaluate("""async ()=>(await import('/src/services/audioEngine.ts')).audioEngine.stop()""")
    cv=page.locator('#timbre-galaxy-canvas')
    before=cv.evaluate('(el)=>el.toDataURL()')
    bbox=cv.bounding_box()
    page.mouse.move(bbox['x']+bbox['width']/2,bbox['y']+bbox['height']/2)
    page.mouse.down();page.mouse.move(bbox['x']+bbox['width']/2+60,bbox['y']+bbox['height']/2+30,steps=6);page.mouse.up()
    assert before!=cv.evaluate('(el)=>el.toDataURL()')
    assert page.get_by_label('Sélectionner un point').input_value()=='a4'
    cv.press('Enter')
    assert page.get_by_label('Sélectionner un point').input_value()!='a4'
    page.get_by_role('button',name='Recentrer').click()
    page.get_by_label('Rechercher un sample').fill('Fixture 79')
    expect(page.get_by_role('status').filter(has_text='1 mesurés')).to_be_visible()
    point=page.evaluate("""async ()=>{
      const {useLibraryStore}=await import('/src/stores/libraryStore.ts');
      const {coordinates,project,HOME}=await import('/src/services/timbreSpace.ts');
      const cv=document.querySelector('#timbre-galaxy-canvas'), r=cv.getBoundingClientRect();
      const p=project(coordinates(useLibraryStore.getState().samples.find(s=>s.id==='a79')),HOME,r.width,r.height);
      return {x:r.left+p.x,y:r.top+p.y};
    }""")
    page.mouse.move(point['x'],point['y'])
    expect(page.get_by_role('tooltip').filter(has_text='Fixture 79')).to_be_visible()
    page.mouse.click(point['x'],point['y'])
    assert page.get_by_label('Sélectionner un point').input_value()=='a79'
    page.get_by_label('Rechercher un sample').fill('')
    page.get_by_role('button',name='Analyser : Non mesuré').click()
    expect(page.get_by_role('status').filter(has_text='81 mesurés')).to_be_visible()
    if args.capture: page.screenshot(path=str(args.capture))
    page.evaluate("""async ()=>{
      const {useLibraryStore}=await import('/src/stores/libraryStore.ts');
      useLibraryStore.getState().setSamples(Array.from({length:106001},(_,i)=>({...window.fixtureBase,id:'large'+i,name:'Large '+i,zeroCrossingRate:(i%100)/100,dynamicRangeDb:i%40,duration:.2+(i%200)/10})));
      useLibraryStore.getState().setSelectedSampleId('large106000');
    }""")
    expect(page.get_by_role('status').filter(has_text='106001 mesurés')).to_be_visible(timeout=20000)
    expect(page.get_by_label('Sélectionner un point').locator('option')).to_have_count(5001)
    assert page.get_by_label('Sélectionner un point').input_value()=='large106000'
    page.get_by_label('Rechercher un sample').fill('Large 106000')
    expect(page.get_by_role('status').filter(has_text='1 mesurés')).to_be_visible()
    assert not errors, errors
    print('PASS : entrée application, vide, mesures, filtre, écoute explicite, orbite, clavier, analyse ponctuelle, 106001 points / 5000 LOD, sélection conservée, aucun pageerror.')
    browser.close()
