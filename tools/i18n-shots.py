"""Walk the interface in one language, screenshot each state, and list any Chinese left on screen in English mode.

    python3 -m http.server 8790 --directory dist &
    python3 tools/i18n-shots.py en            # or zh;  W= H= TOUCH=1 PORT= OUT= in the environment
"""
import sys, time, json, os
from playwright.sync_api import sync_playwright

LANG = sys.argv[1] if len(sys.argv) > 1 else 'en'
PORT = os.environ.get('PORT', '8790')
W, H = int(os.environ.get('W', 1280)), int(os.environ.get('H', 720))
TOUCH = os.environ.get('TOUCH') == '1'
OUT = os.environ.get('OUT', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots', 'i18n', '')) + LANG + ('_touch' if TOUCH else '') + '_'
os.makedirs(os.path.dirname(OUT), exist_ok=True)
SWITCH = os.environ.get('SWITCH') == '1'      # load in the other language, then switch: tests changing it at run time
FIRST = ('zh' if LANG == 'en' else 'en') if SWITCH else LANG
URL = f'http://localhost:{PORT}/index.html?lang={FIRST}' + ('&touch' if TOUCH else '')

HAN_SCAN = '''() => { const han = /[\\u3400-\\u9fff]/, out = [];
  const vis = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) { if (e.hidden) return false; const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden') return false; } return true; };
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (han.test(n.nodeValue) && n.parentElement && !['SCRIPT','STYLE'].includes(n.parentElement.tagName) && vis(n.parentElement)) out.push(n.nodeValue.trim().slice(0, 80));
  for (const el of document.body.querySelectorAll('[title],[aria-label],[placeholder]')) for (const a of ['title','aria-label','placeholder']) { const v = el.getAttribute(a); if (v && han.test(v)) out.push(a + '=' + v); }
  return out; }'''

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=[
        '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    ctx = b.new_context(viewport={'width': W, 'height': H}, has_touch=TOUCH, is_mobile=TOUCH)
    pg = ctx.new_page()
    logs = []
    pg.on('console', lambda m: logs.append(f'[{m.type}] {m.text}') if m.type == 'error' else None)
    pg.on('pageerror', lambda e: logs.append(f'[pageerror] {e}'))
    pg.on('response', lambda r: logs.append(f'[{r.status}] {r.url}') if r.status >= 400 else None)
    pg.goto(URL, wait_until='load')
    left = {}

    def shot(name):
        pg.screenshot(path=OUT + name + '.png')
        if LANG == 'en':
            han = [h for h in pg.evaluate(HAN_SCAN) if h != '中文']
            if han: left[name] = han
        print('shot', name, flush=True)

    for i in range(90):
        time.sleep(1)
        if pg.evaluate('() => window.game && window.game.state') == 'ready': break
    if SWITCH:
        pg.evaluate(f"() => window.game.settings.set('lang', '{LANG}')"); time.sleep(0.5)
    shot('01_start')
    pg.click('#hSettings'); time.sleep(0.4); shot('02_settings')
    pg.keyboard.press('Escape'); time.sleep(0.3)
    pg.click('#hKeys'); time.sleep(0.4)
    pg.evaluate("() => { document.getElementById('mDeepKeys').hidden = false; }"); shot('03_keys')
    pg.keyboard.press('Escape'); time.sleep(0.3)
    pg.click('#hGo'); time.sleep(3); shot('04_flying')
    pg.keyboard.press('Escape'); time.sleep(0.4); shot('05_pause')
    pg.click('[data-go="aircraft"]'); time.sleep(0.4); shot('06_aircraft')
    pg.keyboard.press('Escape'); time.sleep(0.4)
    pg.evaluate("() => window.game.settings.set('hud', 'pro')"); time.sleep(3.2); shot('07_pro')
    for i in range(6):
        pg.evaluate("() => window.game.hud.cards.dismiss()"); time.sleep(0.5)
    pg.keyboard.press('KeyK'); time.sleep(0.8); shot('08_lab'); pg.keyboard.press('KeyK')
    pg.keyboard.press('KeyV'); time.sleep(0.6); shot('09_mfd_struct')
    pg.keyboard.press('KeyV'); time.sleep(0.6); shot('10_mfd_fctl')
    pg.keyboard.press('KeyU'); time.sleep(1.0); shot('11_workbench')
    pg.click('[data-more]'); time.sleep(4.0)
    for st in ['shape', 'command', 'protect', 'inner', 'plant']:
        pg.click(f'[data-stage="{st}"]'); time.sleep(0.4); shot('12_stage_' + st)
    pg.click('[data-preset="airbus"]'); time.sleep(3.5); shot('13_airbus')
    pg.keyboard.press('KeyU'); time.sleep(0.3)
    pg.keyboard.press('KeyN'); time.sleep(2.5); shot('14_map')
    pg.keyboard.press('KeyN'); time.sleep(0.3)
    # a few toasts and a crash bubble
    pg.evaluate('''() => { const g = window.game; g.plane.onStructure('yield', 'wingL'); g.plane.onFcs('degraded', 'sensor'); g.plane.onFcs('trim', 80); }''')
    time.sleep(0.5); shot('15_toasts')
    pg.evaluate("() => window.game.settings.set('hud', 'simple')"); time.sleep(0.5)
    pg.evaluate('''() => { const g = window.game, fm = g.plane.fm; fm.crash(fm.pos.clone(), 'test'); }''')
    time.sleep(1.2); shot('16_crash_simple')
    print('missing', json.dumps(pg.evaluate('() => [...window.game.i18n.missing]'), ensure_ascii=False))
    print('guessed', json.dumps(pg.evaluate('() => [...window.game.i18n.guessed]'), ensure_ascii=False))
    # switch language live, both ways
    other = 'zh' if LANG == 'en' else 'en'
    pg.evaluate(f"() => window.game.settings.set('lang', '{other}')"); time.sleep(0.8)
    pg.screenshot(path=OUT + '17_switched.png')
    pg.evaluate(f"() => window.game.settings.set('lang', '{LANG}')"); time.sleep(0.8)
    shot('18_switched_back')
    print('after switching: missing', json.dumps(pg.evaluate('() => [...window.game.i18n.missing]'), ensure_ascii=False))
    print('chinese left on screen', json.dumps(left, ensure_ascii=False, indent=1))
    print('errors', json.dumps(logs[:12], ensure_ascii=False, indent=1))
    b.close()
