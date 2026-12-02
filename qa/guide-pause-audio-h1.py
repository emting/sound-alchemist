from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading
from playwright.sync_api import expect, sync_playwright

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

root = Path(__file__).resolve().parents[1]
with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=root)) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}'
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width':390,'height':844}, service_workers='block')
    page.set_default_timeout(7000)
    page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(base + '/') else r.abort())
    page.goto(base+'/OPEN-RESONANCE.html')
    page.get_by_role('link', name='H.1｜ACT I 同步共鳴 · 75 秒試玩').click()
    page.locator('#score-open-bass').click()
    page.wait_for_function("audio.ctx?.state==='running' && state.enemies.length>0")
    page.locator('#btnMobileMenu').click()
    page.locator('#btnOpenGuide').click()
    expect(page.locator('#btnCloseGuide')).to_be_focused()
    page.locator('#guideModal h2').click()
    for key in ('Shift+Tab','Tab','Tab'):
        page.keyboard.press(key)
        assert page.evaluate('document.querySelector("#guideModal").contains(document.activeElement)'), 'Guide lost keyboard focus'
    page.evaluate('document.querySelector("#btnDrawFullHand").focus()')
    assert page.evaluate('document.activeElement?.id !== "btnDrawFullHand"'), 'Background remained focusable'
    page.keyboard.press('Escape')
    expect(page.locator('#btnOpenGuide')).to_be_focused()
    print('PASS reverse Tab, background inert, Escape and focus restoration')

    # Prime the actual game cue and a real synthesized charge just before opening the guide.
    # Isolate them from damage or expiry caused by unrelated combat.
    page.evaluate("""() => {
      document.querySelector('#btnOpenGuide').addEventListener('pointerdown', () => {
        state.mana = 99;
        initiateCardCast(state.hand.findIndex(card => getEffectiveCardCharge(card) > .3));
        const e = state.enemies[0];
        e.attackTimer = 1.2;
        audioClock.lastTickHadCtx = true;
        const now = audioClock.heard();
        audioClock.telegraph(e, now, 0);
        e.cuePending = false;
        e.telegraphing = true;
        e.strikeAt = null;
        window.testGuideCue = e.cueNodes;
        window.testGuideCast = state.activeCast;
        if (!testGuideCue?.length || !testGuideCast) throw Error('No real cue or cast');
      }, {once:true});
    }""")
    page.locator('#btnOpenGuide').click()
    page.wait_for_function("audio.ctx.state==='suspended'")
    snap='[audio.ctx.currentTime,state.activeCast.elapsed,state.activeCast.held,state.enemies[0].attackTimer,state.totalCasts,scoreSeconds,resonance.snapshot().beat]'
    before=page.evaluate(snap)
    page.wait_for_timeout(550)
    after=page.evaluate(snap)
    assert before==after,(before,after)
    assert page.evaluate('state.enemies[0].cueNodes===testGuideCue && state.activeCast===testGuideCast')
    page.locator('#btnCloseGuide').click()
    page.wait_for_function("audio.ctx.state==='running'")
    page.wait_for_function('audio.ctx.currentTime > '+str(before[0]+.04))
    assert page.evaluate('state.enemies[0].cueNodes===testGuideCue && state.activeCast===testGuideCast')
    resumed=page.evaluate(snap)
    assert 0<resumed[0]-before[0]<.30 and 0<=resumed[1]-before[1]<.30,(before,resumed)
    assert 0<=before[3]-resumed[3]<.30 and before[4]==resumed[4],(before,resumed)
    print('PASS actual Web Audio transport suspends and resumes same cue, cast timing, and enemy state without catch-up')
    browser.close()
