"""Headless smoke test: load, start, fly, crash, change season; screenshots + console errors."""
import sys, time, json
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8790/index.html'
OUT = '/home/claude/cg2/tools/shots/'
W, H = int(sys.argv[2]) if len(sys.argv) > 2 else 960, int(sys.argv[3]) if len(sys.argv) > 3 else 540
scenario = sys.argv[4] if len(sys.argv) > 4 else 'all'

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=[
        '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
        '--autoplay-policy=no-user-gesture-required'])
    pg = b.new_page(viewport={'width': W, 'height': H})
    logs = []
    pg.on('console', lambda m: logs.append(f'[{m.type}] {m.text}') if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: logs.append(f'[pageerror] {e}'))
    pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
    pg.goto(URL, wait_until='load')

    def shot(name):
        pg.screenshot(path=OUT + name + '.png')
        print('shot', name, flush=True)

    def stat(label=''):
        s = pg.evaluate('''() => { const g = window.game; if (!g) return null; const fm = g.plane.fm, t = fm.telemetry;
          return { state: g.state, fm: fm.state, spd: +t.airspeed.toFixed(1), agl: +t.agl.toFixed(1), y: +fm.pos.y.toFixed(1),
                   chunks: g.terrain.loadedCount, trees: g.trees.count, calls: g.renderer.info.render.calls,
                   tris: g.renderer.info.render.triangles, fps: +g.fps.toFixed(1), debris: g.debris.count, season: g.seasons.current.name,
                   scale: g.pipeline.scale, reason: fm.crashReason || null } }''')
        print(label, json.dumps(s), flush=True)
        return s

    for i in range(60):
        time.sleep(1)
        s = stat('load')
        if s and s['state'] == 'ready':
            break
    shot('01_start')
    pg.click('#hGo')
    time.sleep(3)
    stat('fly')
    shot('02_flying')
    if scenario in ('x29', 'chute', 'types'):
        pg.keyboard.press('Tab'); time.sleep(1)   # instruments on (also unlocks the X-29)

    if scenario in ('all', 'fly'):
        pg.keyboard.down('KeyD'); time.sleep(1.2); pg.keyboard.up('KeyD')
        pg.keyboard.down('KeyS'); time.sleep(1.0); pg.keyboard.up('KeyS')
        time.sleep(1)
        stat('bank')
        shot('03_bank')
        pg.keyboard.press('KeyF'); time.sleep(1.5); shot('04_forces'); pg.keyboard.press('KeyF')
        pg.keyboard.press('KeyP'); time.sleep(1); shot('05_perf'); stat('perf')

    if scenario in ('all', 'crash'):
        # dive into the ground
        pg.evaluate('''() => { const g = window.game, fm = g.plane.fm; fm.assist = false;
            const ground = Math.max(g.terrain.groundHeight(fm.pos.x, fm.pos.z), g.water.heightAt(fm.pos.x, fm.pos.z));
            fm.pos.y = ground + 40;
            const pitchDown = new fm.quat.constructor().setFromAxisAngle({x:1,y:0,z:0,isVector3:true}, -0.9);
            fm.quat.multiply(pitchDown); fm.angVel.set(0,0,0);
            fm.vel.set(0, 0, -62).applyQuaternion(fm.quat); }''')
        for i in range(12):
            time.sleep(0.5)
            s = stat('crash')
            if s['fm'] == 'crashed':
                break
        time.sleep(0.6); shot('06_explosion')
        time.sleep(3); shot('07_wreck'); stat('wreck')
        pg.keyboard.press('KeyR'); time.sleep(2); stat('respawn')

    if scenario in ('all', 'seasons'):
        for n, name in enumerate(['08_summer', '09_fall', '10_winter']):
            pg.evaluate(f'() => {{ window.game.seasons.time = {(n + 1) * 75 + 20}; }}')
            time.sleep(4); stat(name); shot(name)

    if scenario in ('x29',):
        pg.keyboard.press('Digit6'); time.sleep(7); stat('x29'); shot('30_x29_normal')
        pg.keyboard.press('KeyK'); time.sleep(2); shot('31_x29_lab')
        pg.evaluate('() => { const g = window.game; g.plane.fm.setCgShift(-0.9); g.plane.fm.analyze(); }'); time.sleep(1.5); shot('32_lab_cg_fwd')
        pg.evaluate('() => { const g = window.game; g.plane.fm.setCgShift(0); g.plane.fm.analyze(); }')
        pg.keyboard.press('KeyK')
        pg.keyboard.down('KeyS'); time.sleep(1.2); pg.keyboard.up('KeyS'); time.sleep(0.5); shot('33_x29_pull'); stat('pull')
        pg.keyboard.press('KeyL'); pg.keyboard.press('KeyL'); time.sleep(2.5); shot('34_x29_direct'); stat('direct')
        pg.keyboard.press('KeyL'); time.sleep(3); stat('recovered'); shot('35_x29_recover')

    if scenario in ('ux',):
        pg.keyboard.press('Escape'); time.sleep(0.6); shot('50_menu')
        print('paused', pg.evaluate('() => window.game.state'))
        pg.click('#menu [data-go=settings]'); time.sleep(0.4); shot('51_settings')
        pg.click('#menu .seg[data-key=quality] [data-v=low]'); time.sleep(0.3)
        print('quality', pg.evaluate('() => ({ max: window.game.pipeline.maxScale, shadows: window.game.renderer.shadowMap.enabled, stored: localStorage.getItem("flying-airplane.settings.v1") })'))
        pg.click('#menu .seg[data-key=quality] [data-v=medium]')
        pg.click('#menu section[data-view=settings] [data-back]'); time.sleep(0.3)
        pg.click('#menu [data-go=aircraft]'); time.sleep(0.4); shot('52_aircraft')
        pg.click('#menu section[data-view=aircraft] [data-back]'); time.sleep(0.2)
        pg.click('#menu [data-go=controls]'); time.sleep(0.3); shot('53_controls')
        pg.keyboard.press('Escape'); time.sleep(0.5)
        print('resumed', pg.evaluate('() => [window.game.state, document.body.className]'))
        pg.keyboard.press('Digit6'); time.sleep(0.6); shot('54_locked_hint')
        pg.keyboard.press('Tab'); time.sleep(0.55); shot('55_reveal_mid')
        time.sleep(2.2); shot('56_reveal_end')
        print('discovered', pg.evaluate('() => [window.game.settings.get("discovered"), document.body.className]'))
        time.sleep(3); shot('57_pro')
        pg.keyboard.press('Tab'); time.sleep(0.8)
        pg.keyboard.down('KeyS'); time.sleep(4); pg.keyboard.up('KeyS'); shot('58_simple_pull')

    if scenario in ('newtypes',):
        pg.keyboard.press('Tab'); time.sleep(1)
        for name in ['wright', 'hangglider', 'camel', 'flanker', 'gossamer', 'u2', 'ekranoplan']:
            pg.evaluate(f'() => window.game.selectType("{name}")'); time.sleep(4.5)
            stat(name); shot(f'70_{name}')
        pg.keyboard.press('Tab'); time.sleep(0.5)

    if scenario in ('chute',):
        pg.keyboard.press('Digit6'); time.sleep(6); stat('x29_start')
        pg.keyboard.press('KeyL'); pg.keyboard.press('KeyL'); pg.keyboard.down('KeyW'); time.sleep(1.0); pg.keyboard.up('KeyW'); time.sleep(3); stat('direct'); shot('40_departed')
        pg.keyboard.press('KeyL'); time.sleep(0.6); shot('41_recovery_mode')
        for i in range(40):
            v = pg.evaluate('() => window.game.plane.fm.telemetry.airspeed')
            if v < 92: break
            time.sleep(0.25)
        pg.keyboard.press('KeyG'); time.sleep(1.5); shot('42_chute'); stat('chute')
        print('fcs', pg.evaluate('() => { const f = window.game.plane.fm.fcs, c = window.game.plane.fm.chute; return { rec: f.recovering, rock: f.rocking, chute: c.state, load: Math.round(c.load) }; }'))
        for i in range(60):
            r = pg.evaluate('() => { const f = window.game.plane.fm.fcs; return f.recovering; }')
            if not r: break
            time.sleep(0.5)
        time.sleep(1); shot('43_recovered'); stat('recovered')
        print('after', pg.evaluate('() => { const f = window.game.plane.fm, t = f.telemetry; return { rec: f.fcs.recovering, chute: f.chute.state, aoa: t.aoa * 57.3, bank: t.bank * 57.3, agl: t.agl }; }'))

    if scenario in ('types',):
        for i, name in enumerate(['trainer', 'glider', 'aerobatic', 'jet', 'seaplane', 'x29']):
            pg.keyboard.press(f'Digit{i+1}'); time.sleep(4 if name != 'jet' else 3)
            stat(name); shot(f'20_{i+1}_{name}')
        pg.keyboard.press('Digit4'); pg.keyboard.down('ShiftLeft'); time.sleep(3); pg.keyboard.up('ShiftLeft'); stat('jet_ab'); shot('25_jet_ab')
        pg.keyboard.press('Digit3'); pg.keyboard.press('KeyX'); pg.keyboard.down('KeyD'); time.sleep(1.5); pg.keyboard.up('KeyD'); time.sleep(1); shot('26_extra_smoke'); stat('extra')
        pg.keyboard.press('Digit5'); time.sleep(1); pg.keyboard.down('ShiftLeft'); time.sleep(6); pg.keyboard.up('ShiftLeft'); stat('seaplane_run'); shot('27_seaplane_run')
        pg.keyboard.press('Digit2'); time.sleep(1); pg.keyboard.press('KeyC'); time.sleep(3); shot('28_glider_far'); stat('glider2')
        print('anchors', pg.evaluate('() => (window.game.cloudAnchors||[]).length'), 'vario', pg.evaluate('() => window.game.teRate'))

    if scenario in ('soak',):
        import random
        keys = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'KeyZ']
        for i in range(60):
            k = random.choice(keys); pg.keyboard.down(k); time.sleep(random.uniform(0.2, 0.9)); pg.keyboard.up(k)
            if i % 10 == 0: stat('soak')
        pg.keyboard.press('KeyC'); pg.keyboard.press('KeyC')
        time.sleep(1); shot('17_cockpit')
        pg.keyboard.press('KeyC'); pg.keyboard.press('KeyC')
        # ground crash: find a dry spot and dive into it
        pg.evaluate('''() => { const g = window.game; g.respawn(); const fm = g.plane.fm; fm.assist = false;
            let x = fm.pos.x, z = fm.pos.z;
            for (let d = 0; d < 3000; d += 50) { const xx = x + d, h = g.terrain.groundHeight(xx, z); if (h > 20 && h < 120) { x = xx; break; } }
            fm.pos.set(x, g.terrain.groundHeight(x, z) + 35, z);
            const q = new fm.quat.constructor().setFromAxisAngle({x:1,y:0,z:0,isVector3:true}, -0.7);
            fm.quat.multiply(q); fm.angVel.set(0,0,0); fm.vel.set(0, 0, -70).applyQuaternion(fm.quat); }''')
        for i in range(10):
            time.sleep(0.4)
            if stat('dive')['fm'] == 'crashed': break
        time.sleep(0.7); shot('18_ground_boom'); time.sleep(4); shot('19_ground_wreck'); stat('wreck')

    if scenario in ('all', 'cams'):
        pg.keyboard.press('KeyC'); time.sleep(2); shot('13_far')
        pg.keyboard.press('KeyC'); time.sleep(2); shot('14_cockpit')
        pg.keyboard.press('KeyC'); time.sleep(3); shot('15_cinematic')
        pg.keyboard.press('KeyC')
        pg.evaluate('() => { window.game.seasons.time = 245; }'); time.sleep(4); shot('16_winter')

    if scenario in ('all', 'trees'):
        r = pg.evaluate('''() => { const g = window.game, fm = g.plane.fm; let target = null;
            let h = 0;
            g.terrain.forEachTreeNear(fm.pos.x, fm.pos.z, 1500, (t) => {
              if (target || t.y < 6 || t.type !== 0) return;
              const hh = Math.atan2(-(t.x - fm.pos.x), -(t.z - fm.pos.z));
              let ok = true;
              for (let d = 5; d <= 80; d += 5) {
                const x = t.x + Math.sin(hh) * d, z = t.z + Math.cos(hh) * d;
                if (g.terrain.groundHeight(x, z) > t.y + 1.5) ok = false;
                let blocker = false;
                g.terrain.forEachTreeNear(x, z, 6, (o) => { if (o !== t) blocker = true; });
                if (blocker) ok = false;
              }
              if (ok) { target = t; h = hh; }
            });
            if (!target) return 'no tree';
            fm.quat.setFromAxisAngle({x:0,y:1,z:0,isVector3:true}, h); fm.angVel.set(0,0,0);
            const fwd = {x: -Math.sin(h), z: -Math.cos(h)};
            const right = {x: Math.cos(h), z: -Math.sin(h)};
            fm.pos.set(target.x - fwd.x*60 + right.x*5.0, target.y + target.h*0.55, target.z - fwd.z*60 + right.z*5.0);
            fm.vel.set(fwd.x*45, 0, fwd.z*45);
            return JSON.stringify({x: target.x, z: target.z, h: target.h}); }''')
        print('tree target', r)
        time.sleep(2.5); shot('11_tree'); stat('tree')
        print('broken trees', pg.evaluate('() => window.game.world.brokenTrees'), 'parts', pg.evaluate('() => JSON.stringify(Object.fromEntries(Object.entries(window.game.plane.fm.parts).map(([k,p]) => [k, p.attached ? Math.round(p.health) : "lost"])))'))
        time.sleep(3); shot('12_after_tree'); stat('after')

    print('\n'.join(logs[:40]))
    b.close()
