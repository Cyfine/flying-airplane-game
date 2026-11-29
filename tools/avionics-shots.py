"""Avionics layer screenshots: python3 tools/avionics-shots.py"""
import time
from playwright.sync_api import sync_playwright
OUT = '/home/claude/cg2/tools/shots/'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 1440, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
    pg.goto('http://localhost:8790/index.html')
    for i in range(60):
        time.sleep(1)
        if pg.evaluate('() => window.game && window.game.state') == 'ready': break
    pg.evaluate('() => { const g = window.game; g.settings.set("hud", "pro"); g.settings.set("structure", "real"); g.settings.set("cards", false); }')
    pg.click('#hGo'); time.sleep(2)
    def page(i): pg.evaluate(f'() => window.game.hud.setPage({i})')
    def shot(name): time.sleep(0.6); pg.screenshot(path=OUT + name)
    pg.evaluate('() => window.game.selectType("jet")'); time.sleep(3)
    page(0); shot('92_av_jet.png')
    pg.keyboard.down('KeyS'); time.sleep(1.6); shot('93_av_jet_pull.png'); pg.keyboard.up('KeyS')
    pg.keyboard.down('ShiftLeft'); time.sleep(0.5); page(2); pg.keyboard.down('KeyD'); time.sleep(0.4); shot('94_av_fctl_roll.png'); pg.keyboard.up('KeyD'); pg.keyboard.up('ShiftLeft')
    page(1); pg.evaluate('() => { const fm = window.game.plane.fm; fm.vel.multiplyScalar(1.5); }'); pg.keyboard.down('KeyS'); time.sleep(1.2); shot('95_av_struct_pull.png'); pg.keyboard.up('KeyS')
    # break something: DIRECT law, fast, full pull
    pg.evaluate('() => { const g = window.game; g.selectType("trainer"); }'); time.sleep(2)
    pg.evaluate('() => { const fm = window.game.plane.fm; fm.fcs.setLaw("DIRECT"); fm.vel.setLength(95); }'); page(1)
    pg.keyboard.down('KeyS'); time.sleep(1.2); pg.keyboard.up('KeyS'); shot('99_av_broken.png')
    for t in ['camel', 'gossamer', 'glider']:
        pg.evaluate(f'() => window.game.selectType("{t}")'); time.sleep(2.5); page(0); shot(f'96_av_{t}.png')
    print('errors', errs)
