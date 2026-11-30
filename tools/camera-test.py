"""Watch the Director's camera: is the aircraft (or the wreck) in the picture, how fast does the camera pan, how often does it cut.

    python3 -m http.server 8790 --directory dist &
    python3 tools/camera-test.py fly:jet:420 fly:flanker:900 fly:trainer:170 crash:jet:soil:60:420 ...
    fly:<aircraft>:<km/h>[:seconds]            the cinematic view in flight (hands off, then a turn)
    crash:<aircraft>:<ground>:<angle°>:<km/h>  a crash, and what the camera does with it
Writes tools/shots/camera/<name>_NN.png.
"""
import sys, time, json, os
from playwright.sync_api import sync_playwright
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots', 'camera', '')
os.makedirs(OUT, exist_ok=True)
PORT = os.environ.get('PORT', '8790')

SAMPLER = '''() => { const g = window.game; window._cam = { n: 0, on: 0, cuts: 0, maxPan: 0, pans: [], shots: {}, lost: {}, blocked: 0, lastDir: null, lastT: 0, lastShot: null, fovMin: 999, fovMax: 0 };
  const v = g.camera.position.clone(), d = v.clone(), p = v.clone();
  const tick = () => { const S = window._cam; if (S.stop) return; requestAnimationFrame(tick);
    if (g.state !== 'playing') return;
    const rig = g.rig, D = rig.director, crashed = g.plane.crashed;
    const shot = crashed ? D.crashShot : (rig.mode === 3 ? D.flightShot : 'chase');
    g.plane.focus(p); v.copy(p).project(g.camera);
    g.camera.getWorldDirection(d);
    const inFront = d.dot(p.clone().sub(g.camera.position)) > 0;
    const seen = inFront && Math.abs(v.x) < 0.92 && Math.abs(v.y) < 0.92; S.n++; if (seen) S.on++; else S.lost[shot] = (S.lost[shot] || 0) + 1;
    if (!D.clear(g.camera.position, p)) S.blocked++;
    S.shots[shot] = (S.shots[shot] || 0) + 1;
    const cut = shot !== S.lastShot || (D.out.cut && (crashed || rig.mode === 3));
    if (cut) S.cuts++;
    else if (S.lastDir && g.time > S.lastT) { const w = Math.acos(Math.min(1, d.dot(S.lastDir))) / (g.time - S.lastT) * 57.3; S.pans.push(w); if (w > S.maxPan) S.maxPan = w; }
    S.lastDir = d.clone(); S.lastT = g.time; S.lastShot = shot;
    S.fovMin = Math.min(S.fovMin, g.camera.fov); S.fovMax = Math.max(S.fovMax, g.camera.fov);
  }; tick(); }'''
REPORT = '''() => { const S = window._cam; S.stop = true; const p = S.pans.sort((a, b) => a - b);
  return { frames: S.n, inFrame: +(S.on / S.n * 100).toFixed(1), hidden: +(S.blocked / S.n * 100).toFixed(1), cuts: S.cuts, panP95: +(p[Math.floor(p.length * 0.95)] || 0).toFixed(0), panMax: +S.maxPan.toFixed(0), fov: [+S.fovMin.toFixed(0), +S.fovMax.toFixed(0)], shots: S.shots, lost: S.lost }; }'''
FIND = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'impact-shots.py')).read().split("FIND = '''")[1].split("'''")[0]
PLACE = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'impact-shots.py')).read().split("PLACE = '''")[1].split("'''")[0]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 1100, 'height': 620}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'http://localhost:{PORT}/index.html?lang=en')
    for i in range(90):
        time.sleep(1)
        if pg.evaluate('() => window.game && window.game.state') == 'ready': break
    pg.evaluate('() => { const g = window.game; g.settings.set("quality", "low"); g.settings.set("cards", false); g.settings.set("turbulence", false); g.impacts.clear(); }')
    pg.click('#hGo'); time.sleep(1)
    def sim(dt, cap=120):
        t0 = pg.evaluate('() => window.game.time'); w0 = time.time()
        while pg.evaluate('() => window.game.time') - t0 < dt and time.time() - w0 < cap: time.sleep(0.2)
    for spec in sys.argv[1:]:
        f = spec.split(':'); name = '_'.join(f[:3])
        pg.evaluate(f'() => {{ const g = window.game; g.respawn(); g.selectType("{f[1]}"); g.seasons.time = 75 + 12; g.seasons.update(0.01); }}')
        time.sleep(0.6)
        if f[0] == 'fly':
            V = float(f[2]) / 3.6; T = float(f[3]) if len(f) > 3 else 36
            pg.evaluate('''([V]) => { const g = window.game, fm = g.plane.fm; const P = fm.pos.clone(); P.y = Math.max(P.y, g.world.groundHeight(P.x, P.z) + 420);
              g.plane.reset(P, 0.6, V); fm.controls.throttle = 0.75; g.rig.mode = 3; g.rig.director.endFlight(); g.snapCamera(); }''', [V])
            pg.evaluate(SAMPLER)
            shots = 0; kinds = []
            for k in range(int(T / 3)):
                sim(3)
                if k == 5: pg.evaluate('() => { window.game.input.touch.override = true; window.game.input.touch.active = true; window.game.input.touch.roll = 0.5; window.game.input.touch.pitch = 0.25; }')
                if k == 9: pg.evaluate('() => { const t = window.game.input.touch; t.roll = 0; t.pitch = 0; t.override = false; t.active = false; }')
                if k % 2 == 0 and shots < 6: pg.screenshot(path=f'{OUT}{name}_{shots:02d}.png'); kinds.append(pg.evaluate('() => window.game.rig.director.flightShot')); shots += 1
            pg.evaluate('() => { const t = window.game.input.touch; t.roll = 0; t.pitch = 0; t.override = false; t.active = false; }')
            print(name, json.dumps(pg.evaluate(REPORT)), 'speed now', pg.evaluate('() => Math.round(window.game.plane.fm.vel.length() * 3.6)'), 'crashed', pg.evaluate('() => window.game.plane.crashed'), 'pictures', kinds)
        else:
            ground, ang, kmh = f[2], float(f[3]), float(f[4])
            season = int(f[5]) if len(f) > 5 else 1
            s0, s1 = (float(v) for v in f[6].split('-')) if len(f) > 6 else (0, 12)
            pg.evaluate(f'() => {{ const g = window.game; g.seasons.time = 75 * {season} + 12; g.seasons.update(0.01); g.rig.mode = 0; }}')
            spot = pg.evaluate(FIND, ['soil' if ground == 'air' else ground, s0, s1])
            if not spot: print(name, 'no such ground'); continue
            pg.evaluate('([x, z]) => { const g = window.game; g.teleport(x, z + 60, 0); g.state = "paused"; }', spot[:2])
            t0 = time.time()
            while time.time() - t0 < 25:
                time.sleep(1.5)
                if pg.evaluate('() => window.game.terrain.inFlight') == 0 and time.time() - t0 > 4: break
            if ground == 'air':
                pg.evaluate('''([V]) => { const g = window.game, fm = g.plane.fm; const P = fm.pos.clone(); P.y = g.world.groundHeight(P.x, P.z) + 380; g.plane.reset(P, 0.3, V); g.snapCamera(); g.state = "playing"; }''', [kmh / 3.6])
                sim(1.0)
                pg.evaluate('() => { const fm = window.game.plane.fm; fm.crash(fm.pos, "structural failure"); }')
            else:
                pg.evaluate(PLACE, [spot[0], spot[1], ang, kmh / 3.6, 0.6])
                pg.evaluate('() => { window.game.state = "playing"; }')
                sim(0.55)
            pg.evaluate(SAMPLER)
            seq = []
            for k, dt in enumerate([0.35, 0.8, 1.6, 2.5, 4, 6, 7, 8]):
                sim(dt); pg.screenshot(path=f'{OUT}{name}_{k:02d}.png')
                seq.append(pg.evaluate('() => window.game.rig.director.crashShot'))
            print(name, json.dumps(pg.evaluate(REPORT)), 'sequence', seq)
    print('errors', errs[:6])
    b.close()
