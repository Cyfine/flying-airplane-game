"""Crash an aircraft into a chosen kind of ground and look at what it leaves.

    python3 -m http.server 8790 --directory dist &
    python3 tools/impact-shots.py name:aircraft:ground:angle°:km/h[:season[:slope°min-max]] ...
    ground = soil | sand | rock | snow | water;  season 0 spring … 3 winter
Writes tools/shots/impact/<name>_{hit,after,over}.png and prints the impact report.
"""
import sys, time, json, os
from playwright.sync_api import sync_playwright
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots', 'impact', '')
os.makedirs(OUT, exist_ok=True)
PORT = os.environ.get('PORT', '8790')
WAIT = float(os.environ.get('WAIT', 0))      # extra seconds of simulation before the look from above (an avalanche takes its time)
CLEAN = os.environ.get('CLEAN') == '1'       # hide the crash bubble and the report for the look from above
WIDE = float(os.environ.get('WIDE', 1))      # how far back that look is taken from

FIND = '''([kind, s0, s1]) => { const g = window.game, T = g.terrain, o = {}; let best = null;
  const cx = g.plane.fm.pos.x, cz = g.plane.fm.pos.z;
  for (let r = 0; r < 9000 && !best; r += 60) for (let a = 0; a < 6.283; a += Math.max(0.05, 40 / (r + 1))) {
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, q = T.groundAt(x, z, o), deg = q.slope * 57.3;
    const wet = g.water.heightAt(x, z) > q.height + 0.5;
    if (kind === 'water' ? wet && g.water.heightAt(x, z) > q.height + 4 : !wet && q.kind === kind && deg >= s0 && deg <= s1 && q.height > 3) { best = [x, z, q.kind, deg, q.snowDepth]; break; }
  }
  return best; }'''
PLACE = '''([x, z, ang, V, T]) => { const g = window.game, fm = g.plane.fm, a = ang * Math.PI / 180;
  const top = Math.max(g.world.groundHeight(x, z), g.world.waterHeight(x, z));
  const P = fm.pos.clone().set(x, top + Math.sin(a) * V * T + 0.6, z + Math.cos(a) * V * T);
  g.plane.reset(P, 0, V);
  fm.quat.setFromEuler({ isEuler: true, _x: -a, _y: 0, _z: 0, _order: 'YXZ' });
  fm.vel.set(0, -Math.sin(a) * V, -Math.cos(a) * V); fm.controls.throttle = 0.5; g.snapCamera(); }'''
REPORT = '''() => { const g = window.game, r = g.impacts.report; if (!r) return null;
  const o = {}; for (const k in r) { const v = r[k]; if (v && v.isVector3) o[k] = [v.x, v.y, v.z].map((n) => +n.toFixed(1)); else if (k !== 'G') o[k] = typeof v === 'number' ? +v.toFixed(3) : v; }
  o.stamps = g.terrain.scars.count; o.debris = g.debris.count; o.reason = g.plane.fm.crashReason;
  let cells = 0; for (const c of g.terrain.chunks.values()) cells += c.scarCells ? c.scarCells.size : 0;
  o.cells = cells; o.scarMs = +(g.terrain.stats.scarMs ?? 0).toFixed(1); o.fps = Math.round(1000 / (g.pipeline.frameMs ?? 16)); return o; }'''

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 1100, 'height': 620}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and '404' not in m.text else None)
    pg.goto(f'http://localhost:{PORT}/index.html?lang=en')
    for i in range(90):
        time.sleep(1)
        if pg.evaluate('() => window.game && window.game.state') == 'ready': break
    pg.evaluate('() => { const g = window.game; g.settings.set("quality", "low"); g.settings.set("cards", false); try { localStorage.removeItem("flying-airplane.scars"); } catch {} g.impacts.clear(); }')
    pg.click('#hGo'); time.sleep(1)
    def sim(dt, cap=90):
        t0 = pg.evaluate('() => window.game.time'); w0 = time.time()
        while pg.evaluate('() => window.game.time') - t0 < dt and time.time() - w0 < cap: time.sleep(0.25)
    for spec in sys.argv[1:]:
        f = spec.split(':'); name, craft, ground, ang, kmh = f[0], f[1], f[2], float(f[3]), float(f[4])
        season = int(f[5]) if len(f) > 5 else 1
        s0, s1 = (float(v) for v in f[6].split('-')) if len(f) > 6 else (0, 12)
        pg.evaluate(f'() => {{ const g = window.game; g.debugCam = null; g.selectType("{craft}"); g.seasons.time = 75 * {season} + 12; g.seasons.update(0.01); }}')
        time.sleep(0.5)
        spot = pg.evaluate(FIND, [ground, s0, s1])
        if not spot: print(name, 'no such ground found'); continue
        pg.evaluate('([x, z]) => { const g = window.game; g.teleport(x, z + 60, 0); g.state = "paused"; }', spot[:2])
        t0 = time.time()
        while time.time() - t0 < 25:
            time.sleep(1.5)
            if pg.evaluate('() => window.game.terrain.inFlight') == 0 and time.time() - t0 > 4: break
        pg.evaluate(PLACE, [spot[0], spot[1], ang, kmh / 3.6, 0.45])
        pg.evaluate('() => { window.game.state = "playing"; }')
        sim(1.1); pg.screenshot(path=OUT + name + '_hit.png')
        sim(7.0); pg.screenshot(path=OUT + name + '_after.png')
        if WAIT: sim(WAIT, 260)
        rep = pg.evaluate(REPORT)
        at = (rep or {}).get('at') or [spot[0], 0, spot[1]]
        R = max(4.0, ((rep or {}).get('crater') or {}).get('length', 4.0)) * WIDE
        pg.evaluate('([x, y, z, R]) => { const g = window.game; g.debugCam = { pos: [x + R * 1.3, y + R * 1.5 + 3, z + R * 2.2 + 4], look: [x, y, z - R * 0.3] }; }', [at[0], at[1], at[2], R])
        if CLEAN: pg.add_style_tag(content='.bubble, .impact, .toasts { visibility: hidden !important; }')
        time.sleep(1.2); pg.screenshot(path=OUT + name + '_over.png')
        print(name, 'spot', [round(v, 2) if isinstance(v, float) else v for v in spot])
        print('  ', json.dumps(rep))
    print('errors', errs[:6])
    b.close()
