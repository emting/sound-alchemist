from pathlib import Path
from tempfile import TemporaryDirectory
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import sys, threading
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=root))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{server.server_port}'
with sync_playwright() as pw, TemporaryDirectory() as evidence:
    browser = pw.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 390, 'height': 844}, service_workers='block')
    page.add_init_script("""
      const NativeAudio = window.AudioContext;
      window.__qaAudio = [];
      window.AudioContext = class extends NativeAudio {
        constructor(...args) { super(...args); window.__qaAudio.push(this); }
      };
    """)
    errors = []
    art_requests = []
    page.on('request', lambda request: art_requests.append(request.url) if '/assets/art/' in request.url else None)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(base + '/OPEN-RESONANCE.html')
    page.get_by_role('link', name='H.1｜ACT I 同步共鳴 · 75 秒試玩').click()
    page.locator('#score-open-bass').click()
    page.wait_for_function('resonance && scoreSeconds > .25')
    assert page.evaluate('TUTORIAL_STORAGE_KEY.includes("resonanceH") && BEST_WAVE_STORAGE_KEY.includes("resonanceH")')
    page.locator('#score-audio').click()
    expect(page.locator('#score-status')).to_contain_text('配樂播放中')
    page.locator('#score-start-bass').click()
    page.wait_for_function("scoreApi.snapshot().status === 'playing' && scoreSeconds > .30 && scoreSeconds < 1")
    timing = page.evaluate("""() => {
      // H.1 uses real Chrome AudioContext and decoded stems; hold only the page's main thread.
      const prev = scoreApi.snapshot().reanchors;
      setScoreBuild('melody','QA：換軌');
      const queued = scoreApi.snapshot().pending.at;
      const t = scoreSeconds, started = performance.now();
      while (performance.now() - started < 2400) {}
      return {prev, queued, t};
    }""")
    assert timing['queued'] == 2 and timing['t'] < 1, timing
    page.wait_for_function('scoreApi.snapshot().reanchors > '+str(timing['prev']))
    current = page.evaluate("scoreApi.snapshot()")
    assert current['pending']['at'] == 2 and current['build'] == 'bass', current
    expect(page.locator('#score-status')).to_contain_text('目前：高頻古樂', timeout=6500)
    assert page.evaluate('scoreApi.snapshot().pending === null')
    print('PASS real Chrome AudioContext after a 2.4s main-thread stall: preserved logical bar, re-anchor, correct mix label')
    page.locator('#score-start-bass').click()
    page.wait_for_function("scoreApi.snapshot().status === 'playing' && scoreSeconds > .25")
    page.evaluate("window.__qaAudio.at(-1).suspend()")
    expect(page.locator('#score-audio')).to_have_text('恢復配樂')
    time = page.evaluate('scoreSeconds')
    page.wait_for_function('scoreSeconds > '+str(time+.20))
    page.locator('#score-audio').click()
    expect(page.locator('#score-status')).to_contain_text('配樂播放中')
    print('PASS real Chrome AudioContext suspend: game advances and explicit resume restores playback')
    # Isolate enemy movement, while running real card effects and the real game frame loop.
    page.evaluate("""
() => {
    state.selectedLane = 1;
    state.enemies = [{...state.enemies[0], lane: 1, x:.65, hp:1800, maxHp:1800, speed:0}];
    for (const id of ['S01','C01','S01','C01']) {
        const card = ALL_CARDS.find(c => c.id === id);
        executeCardEffect(card,false);
    }
}
""")
    page.wait_for_function('scoreSummary?.total === 1', timeout=6500)
    data = page.evaluate("""() => ({beat:resonance.snapshot().beat, t:scoreSeconds,
        count:scoreSummary.total, first:scoreSummary.first, damage:scoreSummary.damage,
        recipe:[...scoreSummary.recipes.keys()][0],
        animated:!!resonanceCue})""")
    assert data['count'] == 1 and data['damage'] == 9 and data['recipe'] == '脈衝鎖定', data
    assert data['beat'] == int((data['t']+1e-9)/.5) and data['animated'], data
    print('PASS real card effects -> one 9 HP Pulse Lock on shared transport -> visual cue')
    page.locator('#score-audio').click()
    page.wait_for_function('scoreApi.snapshot().muted && scoreSeconds > 1')
    page.evaluate('document.querySelector("#guideModal").classList.remove("hidden")')
    expect(page.locator('#score-status')).to_contain_text('配樂靜音')
    page.wait_for_function('!scoreActive')
    before = page.evaluate('[scoreSeconds, resonance.snapshot().beat]')
    page.wait_for_timeout(650)
    assert page.evaluate('[scoreSeconds, resonance.snapshot().beat]') == before
    page.evaluate('document.querySelector("#guideModal").classList.add("hidden")')
    page.wait_for_function('scoreSeconds > '+str(before[0]+.5))
    assert page.evaluate('scoreSummary.total') == 1
    print('PASS music mute does not stop runtime; modal freezes both clocks; resume has no duplicate')
    page.evaluate('scoreSeconds=74.95; updateScore(.05)')
    expect(page.locator('#score-summary')).to_contain_text('75 秒挑戰結束')
    expect(page.locator('#score-resonance-summary')).to_contain_text('脈衝鎖定 ×1')
    expect(page.locator('#score-summary')).to_be_focused()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.screenshot(path=str(Path(evidence) / 'h1-mobile-390.png'), animations='disabled')
    page.locator('#score-replay').click()
    assert page.evaluate('!state.gameOver && scoreSummary.total === 0 && scoreResonanceClock < 1')
    page.evaluate('triggerGameOver(false)')
    expect(page.locator('#score-summary')).to_contain_text('塔已失守')
    expect(page.locator('#score-resonance-summary')).to_contain_text('尚未觸發共鳴')
    print('PASS timer result, accessible focus, 390px layout, reset and alternate defeat result')
    page.set_viewport_size({'width': 320, 'height': 568})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    print('PASS 320px no horizontal overflow on defeat summary')
    assert not art_requests, art_requests
    assert not errors, errors
    print("PASS uses built-in visuals only: no private-art requests")
    browser.close()
