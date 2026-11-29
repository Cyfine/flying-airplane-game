"""Fly-by screenshots of the world: python3 tools/world-shots.py name:x:z[:alt[:heading_deg[:wait]]] ..."""
import sys, time, os
from playwright.sync_api import sync_playwright
OUT = os.environ.get('OUT', '/home/claude/cg2/tools/shots/')
W, H = 1100, 620
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': W, 'height': H}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'ERR_FAILED' not in m.text else None)
    pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
    pg.goto('http://localhost:' + os.environ.get('PORT', '8790') + '/index.html')
    for i in range(90):
        time.sleep(1)
        if pg.evaluate('() => window.game && window.game.state') == 'ready': break
    pg.evaluate('() => { const g = window.game; g.settings.set("hud", "simple"); g.settings.set("quality", "low"); }')
    pg.click('#hGo'); time.sleep(1)
    pg.evaluate('() => window.game.selectType("' + os.environ.get('PLANE', 'trainer') + '")')
    if os.environ.get('SEASON'): pg.evaluate('() => { const g = window.game; g.seasons.time = 75 * ' + os.environ['SEASON'] + ' + 12; g.seasons.update(0.01); }')
    for spec in sys.argv[1:]:
        parts = spec.split(':'); name, x, z = parts[0], float(parts[1]), float(parts[2])
        alt = float(parts[3]) if len(parts) > 3 else 400
        hdg = None
        if len(parts) > 5:      # look at a target point
            import math
            hdg = math.degrees(math.atan2(-(float(parts[4]) - x), -(float(parts[5]) - z)))
        wait = float(parts[6]) if len(parts) > 6 else 14
        pg.evaluate(f'''() => {{ const g = window.game; g.teleport({x}, {z}, {('null' if hdg is None else hdg * 3.14159 / 180)});
          const fm = g.plane.fm; fm.pos.y = Math.max(fm.pos.y, g.terrain.heightfield.height({x}, {z}) + {alt}); g.plane.reset(fm.pos.clone().setY(Math.max(g.terrain.heightfield.height({x}, {z}), 0) + {alt}), {('Math.atan2(-fm.vel.x, -fm.vel.z)' if hdg is None else hdg * 3.14159 / 180)}, 55); g.snapCamera(); g.state = 'paused'; }}''')
        t0 = time.time()
        while time.time() - t0 < wait:
            time.sleep(1.5)
            st = pg.evaluate('() => ({ n: window.game.terrain.loadedCount, f: window.game.terrain.inFlight })')
            if st['f'] == 0 and time.time() - t0 > 4: break
        pg.evaluate('() => { const g = window.game; g.state = "playing"; }'); time.sleep(0.5)
        pg.evaluate('() => { document.querySelector(".bubble").style.display = "none"; }')
        info = pg.evaluate('() => { const g = window.game, i = g.renderer.info.render; return { fps: +g.fps.toFixed(1), tris: i.triangles, calls: i.calls, chunks: g.terrain.loadedCount, alt: +g.plane.fm.pos.y.toFixed(0), gen: +g.terrain.stats.genMs.toFixed(0) }; }')
        pg.screenshot(path=OUT + f'r_{name}.png')
        pg.evaluate('() => { window.game.state = "paused"; }')
        print(name, info, f'{time.time() - t0:.0f}s')
    print('errors', errs[:6])
