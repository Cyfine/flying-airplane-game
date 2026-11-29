"""Look down at a point from above: python3 tools/dive-shot.py name:tx:tz:height:back[:season] ..."""
import sys, time
from playwright.sync_api import sync_playwright
OUT = '/home/claude/cg2/tools/shots/'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 1100, 'height': 620}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://localhost:8790/index.html')
    for i in range(90):
        time.sleep(1)
        if pg.evaluate('() => window.game && window.game.state') == 'ready': break
    pg.evaluate('() => { const g = window.game; g.settings.set("quality", "low"); }')
    pg.click('#hGo'); time.sleep(1)
    for spec in sys.argv[1:]:
        parts = spec.split(':'); name, tx, tz, hgt, back = parts[0], float(parts[1]), float(parts[2]), float(parts[3]), float(parts[4])
        if len(parts) > 5: pg.evaluate('() => { const g = window.game; g.seasons.time = 75 * ' + parts[5] + ' + 12; g.seasons.update(0.01); }')
        pg.evaluate(f'''() => {{ const g = window.game, hf = g.terrain.heightfield; g.teleport({tx}, {tz} + {back}, 0);
          const top = Math.max(hf.height({tx}, {tz}), hf.waterLevel({tx}, {tz}));
          g.plane.reset(g.plane.fm.pos.clone().set({tx}, top + {hgt}, {tz} + {back}), 0, 50);
          const fm = g.plane.fm, pitch = -Math.atan2({hgt}, {back});
          fm.quat.setFromEuler(new fm.quat.constructor().constructor === Object ? null : {{ isEuler: true, _x: pitch, _y: 0, _z: 0, _order: 'YXZ' }});
          fm.vel.set(0, Math.sin(pitch) * 50, -Math.cos(pitch) * 50); g.plane.syncVisual?.(1); g.snapCamera(); g.state = 'paused'; }}''')
        t0 = time.time()
        while time.time() - t0 < 14:
            time.sleep(1.5)
            if pg.evaluate('() => window.game.terrain.inFlight') == 0 and time.time() - t0 > 4: break
        pg.evaluate('() => { const g = window.game; g.state = "playing"; }'); time.sleep(0.35)
        pg.evaluate('() => { window.game.state = "paused"; document.querySelector(".bubble").style.display = "none"; }'); time.sleep(0.3)
        pg.screenshot(path=OUT + f'd_{name}.png')
        print(name, pg.evaluate('() => { const g = window.game, p = g.plane.fm.pos; return [p.x|0, p.y|0, p.z|0, g.rig.pos.y|0]; }'))
    print('errors', errs[:4])
