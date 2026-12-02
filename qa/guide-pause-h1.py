from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading

from playwright.sync_api import expect, sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


root = Path(__file__).resolve().parents[1]
with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=root)) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}'
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 390, 'height': 844}, service_workers='block')
    page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(base + '/') else route.abort())
    page.goto(base + '/OPEN-RESONANCE.html')
    page.get_by_role('link', name='H.1｜ACT I 同步共鳴 · 75 秒試玩').click()
    page.locator('#score-open-bass').click()
    page.wait_for_function('resonance && scoreSeconds > .25')
    page.evaluate("""() => {
      state.selectedLane = 1;
      state.enemies = [{...state.enemies[0], lane: 1, x: .84, hp: 1800,
        maxHp: 1800, speed: .10, attackTimer: 50}];
      for (const id of ['S01', 'C01', 'S01', 'C01']) {
        executeCardEffect(ALL_CARDS.find(card => card.id === id), false);
      }
    }""")
    page.wait_for_function('state.enemies[0]?.x < .82 && scoreSummary.total === 1')
    page.locator('#score-audio').click()
    page.wait_for_function('scoreEnabled')
    page.locator('#score-audio').click()
    muted_at = page.evaluate('scoreSeconds')
    page.wait_for_function('scoreMuted && scoreSeconds > ' + str(muted_at + .15))

    if page.locator('#btnMobileMenu').is_visible():
        page.locator('#btnMobileMenu').click()
    # Seed a projectile and initiate a cast immediately before the real Guide click handler.
    page.evaluate("""() => {
      document.querySelector('#btnOpenGuide').addEventListener('pointerdown', () => {
        state.mana = 99;
        initiateCardCast(state.hand.findIndex(card => getEffectiveCardCharge(card) > .1));
        if (!state.activeCast) throw new Error('No active cast for pause check');
        state.activeCast.overloadAt = audioClock.heard() + .5;
        state.projectiles.push({ x: .13, y: .52, tx: .65, ty: .5, progress: 0 });
      }, { once: true });
    }""")
    page.locator('#btnOpenGuide').click()
    page.wait_for_function('!scoreActive')
    snapshot = """[state.enemies[0].x, state.enemies[0].attackTimer, scoreSeconds,
        resonance.snapshot().beat, scoreSummary.total, state.projectiles[0]?.progress,
        state.activeCast?.overloadAt, state.totalCasts, state.selectedLane]"""
    before = page.evaluate(snapshot)
    assert before[5] is not None and before[6] is not None, before
    for key in ('1', 'q', 'r'):
        page.keyboard.press(key)
    page.wait_for_timeout(650)
    during = page.evaluate(snapshot)
    assert during == before, (before, during)
    page.locator('#btnCloseGuide').click()
    page.wait_for_function("audio.ctx?.state === 'running'")
    resumed = page.evaluate(snapshot)
    assert 0 <= before[0] - resumed[0] < .015, (before, resumed)
    assert 0 <= resumed[2] - before[2] < .15, (before, resumed)
    assert 0 <= before[1] - resumed[1] < .15, (before, resumed)
    assert resumed[6] == before[6], (before, resumed)
    page.wait_for_function('state.projectiles[0]?.progress > ' + str(before[5] + .1))
    page.wait_for_function(
        f'state.enemies[0]?.x < {before[0] - .025} && scoreSeconds > {before[2] + .4}'
    )
    assert page.evaluate('scoreSummary.total') == 1
    assert page.evaluate('state.enemies[0].attackTimer') < before[1]
    page.locator('#btnOpenGuide').click()
    page.keyboard.press('Escape')
    expect(page.locator('#btnOpenGuide')).to_be_focused()
    print('PASS Guide buttons, Escape, mute independence, hotkeys, cast, movement, timer, projectile and resonance')
    browser.close()
