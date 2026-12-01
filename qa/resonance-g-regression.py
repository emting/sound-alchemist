from pathlib import Path
import threading
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from playwright.sync_api import sync_playwright,expect
import sys
p=Path(sys.argv[1]); out=Path(sys.argv[2])
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(p)))
threading.Thread(target=srv.serve_forever,daemon=True).start()
root=f'http://127.0.0.1:{srv.server_port}'
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 c=b.new_context(viewport={'width':390,'height':844},service_workers='block')
 page=c.new_page(); errors=[]; remote=[]
 page.on('pageerror',lambda e:errors.append(str(e))); page.on('request',lambda r: remote.append(r.url) if '/assets/music/' in r.url or 'adaptive-score.js' in r.url else None)
 page.goto(root+'/sound_alchemist.html'); assert not page.locator('#score-lab,#score-title').count(); assert not remote
 print('PASS classic UI does not request score code or stems',flush=True)
 page.goto(root+'/OPEN-RESONANCE.html');page.get_by_role('link',name='G｜ACT I 戰鬥編曲 · 75 秒試玩').click()
 page.locator('#score-open-bass').click();expect(page.locator('#score-title')).to_be_visible(); assert not any('.mp3' in r for r in remote)
 page.locator('#score-audio').click();expect(page.locator('#score-status')).to_contain_text('配樂播放中',timeout=12000)
 snap=page.evaluate('scoreApi.snapshot()');assert snap['build']=='bass' and snap['status']=='playing',snap
 assert len([r for r in remote if '.mp3' in r])==3
 print('PASS 390px: start, manual audio enable, three real stem requests and Web Audio decoding',flush=True)
 page.evaluate("""() => {
   const idx = state.hand.findIndex(c => resonance.bandForCard(c.id)==='treble');
   if(idx<0){state.hand[0]=cloneCardInstance(ALL_CARDS.find(c=>c.id==='A01'),false);state.mana=9;renderHandUI();}
 }""")
 page.evaluate("""() => { const idx = state.hand.findIndex(c=>c.id==='A01'); if(idx===-1){state.hand[0]=cloneCardInstance(ALL_CARDS.find(c=>c.id==='A01'),false);state.mana=9;renderHandUI();} }""")
 card=page.locator('[data-card-id="A01"]').first
 if card.count()==0:
  card=page.get_by_text('瞬光打擊',exact=True).first
 card.click()
 expect(page.locator('#score-status')).to_contain_text('瞬光打擊')
 expect(page.locator('#score-status')).to_contain_text('目前：高頻古樂',timeout=7000)
 print('PASS actual card control updates build on next bar',flush=True)
 before=page.evaluate('scoreApi.snapshot().elapsed')
 page.locator('#score-audio').click()
 expect(page.locator('#score-audio')).to_have_attribute('aria-pressed','false')
 page.wait_for_function('scoreApi.snapshot().elapsed > '+str(before+0.25))
 assert page.evaluate('scoreApi.snapshot().muted && !state.gameOver')
 print('PASS BGM mute leaves simulation alive',flush=True)
 page.locator('#score-audio').click()
 page.evaluate("""() => { document.getElementById('guideModal').classList.remove('hidden'); }""")
 expect(page.locator('#score-status')).to_contain_text('配樂暫停')
 paused=page.evaluate('scoreApi.snapshot().elapsed')
 page.wait_for_timeout(280)
 assert page.evaluate('scoreApi.snapshot().elapsed')==paused
 page.evaluate("""() => { document.getElementById('guideModal').classList.add('hidden'); }""")
 expect(page.locator('#score-status')).to_contain_text('配樂播放中')
 print('PASS modal freeze/resume',flush=True)
 page.evaluate('scoreSeconds=74.9; updateScore(0.1);')
 expect(page.locator('#score-summary')).to_contain_text('75 秒')
 page.locator('#score-replay').click()
 assert not page.evaluate('state.gameOver')
 page.locator('#score-start-melody').click()
 assert page.evaluate("state.deckPreset==='music' && scoreApi.snapshot().build==='melody'")
 assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
 page.screenshot(path=str(out/'mobile.png'),animations='disabled')
 print('PASS deterministic 75-second finish, replay, second preset and 390px no horizontal overflow',flush=True)
 c2=b.new_context(viewport={'width':1280,'height':800},service_workers='block')
 missing=c2.new_page()
 missing.route('**/assets/music/bass.mp3',lambda r:r.fulfill(status=404,body='test fixture'))
 missing.goto(root+'/sound_alchemist.html?resonance=triad&score=act1')
 missing.locator('#score-open-melody').click()
 missing.locator('#score-audio').click()
 expect(missing.locator('#score-status')).to_contain_text('配樂不可用，仍可玩')
 assert missing.evaluate('!state.gameOver && !state.awaitingStart')
 print('PASS missing stem degrades to no BGM, combat remains available',flush=True)
 assert not errors,errors
 print('PASS no uncaught browser errors on exercised normal path',flush=True)
 b.close()
