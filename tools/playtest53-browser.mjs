import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode, save, serve} from './qa/rc30-harness.mjs';
import {pickupGeometry} from './qa/touch34.mjs';

const path = process.env.PT53_WEB ?? 'dist';
const label = process.env.PT53_LABEL ?? 'candidate';
const oldPickup = process.env.PT53_OLD_PICKUP === '1';
const output = process.env.PT53_OUT ?? '.test-output/playtest53';
const video = process.env.PT53_VIDEO === '1';
const trace = process.env.PT53_TRACE === '1';
const faults = process.env.PT53_FAULTS === '1';
const geometryOnly = process.env.PT53_GEOMETRY === '1';
const gate = process.env.PT53_GATE === '1';
const counts = Number(process.env.PT53_COUNT ?? (video ? 3 : 16));
const idle = Number(process.env.PT53_IDLE ?? (video ? 0 : 60000));
const now = '2026-12-01T12:00:00Z';
await mkdir(output, {recursive: true});
const host = await serve(path);
const browser = await chromium.launch();
const vite = await createServer({mode: 'release-candidate', server: {middlewareMode: true, hmr: false, watch: null}});
const {createAttempt} = await vite.ssrLoadModule('/src/core/engine.ts');
const {createSave} = await vite.ssrLoadModule('/src/app/model.ts');
const {getPuzzle} = await vite.ssrLoadModule('/src/content/catalog.ts');
const rows = [];
const faultResults = [];
const geometryResults = [];

async function observeFrames(page, marker) {
  await page.evaluate(({marker,trace}) => {
    const p = window.pt53 = {rows: [], intervals: [], longTasks: [], reads: {down: 0, move: 0, moveFrame: 0, up: 0},
      unchangedHoverWrites: 0, saves: [], delay: 0, reject: false, loseReply: false};
    const ghost = document.querySelector('#ghost'), board = document.querySelector('#board');
    const dock = document.querySelector('#pause');
    let active, observed, previousFrame, input;
    const mark=(phase,row=active)=>{if(trace&&row)performance.mark(`pt53:${row.sequence}:${phase}`);};
    let dot;
    if (marker) {
      dot = document.createElement('i');
      Object.assign(dot.style, {position: 'fixed', width: '18px', height: '18px', border: '2px solid #b21e4d',
        background: '#ffffff9c', borderRadius: '50%', pointerEvents: 'none', zIndex: '1000', translate: '-50% -50%'});
      dot.hidden = true;
      document.body.append(dot);
    }
    const probe = (object, name) => {
      const original = object[name];
      object[name] = function (...args) {
        if (input) p.reads[input]++;
        return original.apply(this, args);
      };
    };
    probe(Element.prototype, 'getBoundingClientRect');
    probe(Element.prototype, 'getClientRects');
    probe(window, 'getComputedStyle');
    const schedule = window.requestAnimationFrame;
    window.requestAnimationFrame = function (callback) {
      if (input !== 'move') return schedule(callback);
      return schedule(t => {
        input = 'moveFrame';
        try { callback(t); } finally { input = undefined; }
      });
    };
    for (const type of ['down', 'move', 'up', 'cancel']) document.addEventListener('pointer' + type, event => {
      if (event.pointerType !== 'touch' || !event.isPrimary) return;
      if (type === 'down') {
        if (!event.target.closest('#tray [data-token],#board [data-cell]')) return;
        active = {sequence:p.rows.length+1,down: performance.now(), moves: [], writes: []};
        p.rows.push(active);
        mark('down');
      }
      if (!active) return;
      input = type === 'cancel' ? undefined : type;
      if (type === 'move') active.moves.push({at: performance.now(), x: event.clientX, y: event.clientY});
      if (type === 'up') {active.up=performance.now();mark('up');}
      if (type === 'cancel') active = undefined;
      if (dot) {
        Object.assign(dot.style, {left: event.clientX + 'px', top: event.clientY + 'px'});
        dot.hidden = type === 'up' || type === 'cancel';
      }
    }, true);
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) window.addEventListener(type, () => { input = undefined; });
    new MutationObserver(mutations => {
      if (!active) return;
      const now = performance.now();
      if(active.ack&&!active.committedDom&&ghost.hidden&&!dock.disabled&&board.querySelector('.placed')){
        active.committedDom=now;
        mark('dom');
      }
      for (const change of mutations) {
        if (change.target === ghost && !ghost.hidden) {
          active.pickupDom ??= now;
          if (change.attributeName === 'style') {
            active.movedDom = now;
            const move = active.moves.at(-1);
            if(move)move.dom=now;
          }
          if (ghost.classList.contains('pending-drop')) active.pendingDom ??= now;
        }
        if (change.target instanceof HTMLElement && change.target.classList.contains('cell') &&
            /(?:^| )hover(?: |$)/.test(change.oldValue ?? '') && change.target.classList.contains('hover')) {
          p.unchangedHoverWrites++;
        }
      }
    }).observe(document.querySelector('#shell').parentElement, {
      subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['style', 'hidden', 'class'],
    });
    const transact = window.Capacitor.nativePromise;
    window.Capacitor.nativePromise = async function (plugin, method, options) {
      if (plugin !== 'GameStorage' || method !== 'compareAndSet') return transact.apply(this, arguments);
      const row = active?.up && !active.ack ? active : undefined;
      const sent = performance.now();
      const bytes = options.puts.reduce((n, entry) => n + new TextEncoder().encode(entry.value).length, 0);
      const sample = {sent, bytes};
      p.saves.push(sample);
      if (row) row.writes.push(sample);
      if (p.delay) await new Promise(resolve => setTimeout(resolve, p.delay));
      if (p.reject) throw Error('QA save rejection before commit');
      const result = await transact.call(this, plugin, method, options);
      sample.storageReply = performance.now();
      if (p.loseReply) throw Error('QA transport rejection after commit');
      if (row && result.applied) {row.ack=sample.storageReply;mark('ack',row);}
      return result;
    };
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      new PerformanceObserver(list => p.longTasks.push(...list.getEntries().map(e => [e.startTime, e.duration])))
        .observe({type: 'longtask'});
    }
    function frame(t) {
      if (previousFrame !== undefined) p.intervals.push([t, t - previousFrame]);
      previousFrame = t;
      // Pickup is published synchronously before rAF. Motion is sampled after
      // the frame's callbacks so its RAF-driven transform can be observed.
      if(active&&!ghost.hidden)active.pickupFrame??=performance.now();
      if(active?.committedDom&&!active.rafAfterDom){active.rafAfterDom=performance.now();mark('raf');}
      if(active)setTimeout(() => {
        if(!active)return;
        const observedAt = performance.now();
        if (!ghost.hidden) {
          active.pickupPostFrame ??= observedAt;
          const move = active.moves.at(-1);
          if (move && active.movedDom >= move.at && move !== observed) {
            move.frame = observedAt;
            observed = move;
          }
          if (ghost.classList.contains('pending-drop')) active.pendingFrame ??= observedAt;
        }
        if (active.ack && board.querySelector('.placed') && !dock.disabled && ghost.hidden) {
          active.committedFrame ??= observedAt;
          mark('observed');
          active = undefined;
        }
      },0);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }, {marker,trace});
}

try {
  for (const rate of (geometryOnly ? [] : video ? [1] : [1, 4])) {
    for (const [width, height, puzzleId] of [[390, 844, 'cm-own-01-002'], [320, 480, 'cm-own-02-220']]) {
      const seed = createSave('pt53', now, 'UTC', 'initial');
      seed.attempt = createAttempt(getPuzzle(puzzleId), 'pt53-board');
      const {page, context} = await episode(browser, host.url, seed, {
        width, height, banner: true, protocol: 4, now, realPerformance: true,
        config: {commerce: true, privacy: {ageRestricted: false, consent: false}},
        ...(video ? {video: output} : {}),
      });
      await page.emulateMedia({reducedMotion: 'no-preference'});
      await page.waitForFunction(expected => innerHeight === expected, height - 50);
      const client = await context.newCDPSession(page);
      await client.send('Emulation.setCPUThrottlingRate', {rate});
      const traceEvents = [];
      if (trace) {
        client.on('Tracing.dataCollected', ({value}) => traceEvents.push(...value));
        await client.send('Tracing.start', {categories: 'devtools.timeline,disabled-by-default-devtools.timeline.frame,disabled-by-default-devtools.timeline.stack,blink.user_timing'});
      }
      await observeFrames(page, video);
      const idleStats = rate === 1 && width === 390 && idle ? await page.evaluate(async duration => {
        const started = performance.now();
        await new Promise(resolve => setTimeout(resolve, duration));
        return {started, elapsed: performance.now() - started};
      }, idle) : null;
      const token = page.locator('#tray [data-token]:not([hidden])').first();
      const id = await token.getAttribute('data-token');
      const r = await token.boundingBox();
      assert.ok(r);
      const start = {x: r.x + r.width / 2, y: r.y + r.height / 2};
      const g = await pickupGeometry(page, start, oldPickup);
      const targets = await page.locator('#board button[data-cell]').evaluateAll(nodes => nodes.map(n => {
        const b = n.getBoundingClientRect();
        return {id: n.dataset.cell, x: b.x + b.width / 2, y: b.y + b.height / 2};
      }));
      const target = targets.filter(t => t.y >= g.top + g.size/2 - 1 && t.y <= g.bottom - g.size/2 + 1 &&
        t.x >= g.left + g.size/2 - 1 && t.x <= g.right - g.size/2 + 1).sort((a, b) => a.y - b.y)[0];
      assert.ok(target, puzzleId);
      const aim = {x: start.x + target.x - g.origin.x, y: start.y + (target.y - g.origin.y) / g.gain};
      const touch = (type, point) => client.send('Input.dispatchTouchEvent', {type, touchPoints: point ? [point] : []});
      const nextFrame = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const ghost = () => page.locator('#ghost').evaluate(n => {
        const b = n.getBoundingClientRect();
        return {x: b.x+b.width/2, y: b.y+b.height/2, hidden: n.hidden};
      });
      const coordinates = [];
      for (let i = 0; i < counts; i++) {
        await touch('touchStart', start);
        if (i === 0) {
          await nextFrame();
          const initial = await ghost();
          assert.equal(initial.hidden, false);
          assert.ok(Math.abs(initial.y - g.origin.y) < 1.5, JSON.stringify({label, initial, g}));
          coordinates.push({delta: 0, ...initial});
          for (const delta of [-20, -60, -100, -60, -20]) {
            await touch('touchMove', {x: start.x, y: start.y + delta});
            await nextFrame();
            const point = await ghost();
            assert.ok(Math.abs(point.y - Math.max(g.top+g.size/2, g.origin.y + delta*g.gain)) < 1.5);
            coordinates.push({delta, ...point});
            if (video) await page.waitForTimeout(110);
          }
        }
        for (const t of [.25,.5,.75,1]) await touch('touchMove', {
          x: start.x+(aim.x-start.x)*t, y: start.y+(aim.y-start.y)*t,
        });
        await touch('touchMove', {x: aim.x + 1, y: aim.y});
        await touch('touchMove', aim);
        await touch('touchEnd');
        await page.waitForFunction(({cell, id}) => JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.placements[cell] === id,
          {cell: target.id, id});
        await nextFrame();
        if (video) await page.waitForTimeout(240);
        await page.locator('#undo').tap();
        await page.waitForFunction(cell => JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.placements[cell] === undefined, target.id);
      }
      await touch('touchStart', start);
      await touch('touchCancel');
      assert.deepEqual((await save(page)).attempt.placements, {});
      const measured = await page.evaluate(() => window.pt53);
      if(gate){
        const placed=measured.rows.filter(row=>row.ack);
        assert.equal(placed.length,counts,'Every intended drop receives exactly one committed ACK');
        assert.ok(placed.every(row=>row.committedFrame>=row.ack),'Every ACK produces a committed frame observation');
        assert.equal(measured.reads.move+measured.reads.moveFrame,0,'Movement does not read DOM geometry');
        assert.equal(measured.unchangedHoverWrites,0,'Stable target does not rewrite hover');
      }
      let layoutInMove;
      if (trace) {
        const complete = new Promise(done => client.once('Tracing.tracingComplete', done));
        await client.send('Tracing.end');
        await complete;
        const moves = traceEvents.filter(e => e.name === 'EventDispatch' && e.args?.data?.type === 'pointermove' && e.dur);
        layoutInMove = traceEvents.filter(e => e.name === 'Layout' && moves.some(m => e.tid===m.tid && e.ts>=m.ts && e.ts<m.ts+m.dur)).length;
        await writeFile(`${output}/${label}-${width}-${rate}x.trace.json`, JSON.stringify({traceEvents}));
      }
      rows.push({width,height,puzzleId,rate,g,coordinates,idleStats,layoutInMove,...measured});
      if (faults && rate === 1 && width === 390) {
        const committed = async () => {
          await touch('touchStart',start);
          await touch('touchMove',aim);
          await touch('touchEnd');
          await page.waitForFunction(({cell,id})=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.placements[cell]===id,
            {cell:target.id,id});
          await page.locator('#pause:enabled').waitFor({state:'attached'});
        };
        await page.evaluate(()=>{window.pt53.delay=300;});
        const deferred = committed();
        await page.locator('#ghost.pending-drop:not([hidden])').waitFor();
        assert.equal(await page.locator(`[data-cell="${target.id}"].empty`).count(),1);
        assert.equal(await page.locator(`[data-token="${id}"].lifted`).count(),1);
        assert.deepEqual((await save(page)).attempt.placements,{});
        await deferred;
        await nextFrame();
        assert.equal(await page.locator('#ghost[hidden]').count(),1);
        await page.evaluate(()=>{window.pt53.delay=0;});
        await page.locator('#undo').tap();
        await page.waitForFunction(()=>Object.keys(JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.placements).length===0);
        const pending = await page.evaluate(()=>window.pt53.rows.at(-1));
        faultResults.push({check:'visual pending before CAS; authoritative placement and controls after ACK',
          pendingFrameMs:pending.pendingFrame-pending.up,ackMs:pending.ack-pending.up,
          afterAckMs:pending.committedFrame-pending.ack});

        const base=(await save(page)).attempt;
        await page.evaluate(()=>{window.pt53.loseReply=true;});
        await committed();
        const recovered=(await save(page)).attempt;
        assert.equal(recovered.commandIds.length,base.commandIds.length+1);
        assert.equal(await page.locator('#save-error[hidden]').count(),1);
        await page.evaluate(()=>{window.pt53.loseReply=false;});
        await page.locator('#undo').tap();
        await page.waitForFunction(()=>Object.keys(JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.placements).length===0);
        faultResults.push('lost CAS reply recovered by exact readback; one command');

        await touch('touchStart',start);
        await touch('touchMove',aim);
        await page.locator('#ghost:not([hidden])').waitFor();
        await page.setViewportSize({width:width-1,height:height-50});
        await page.locator('#ghost[hidden]').waitFor({state:'attached'});
        await touch('touchEnd');
        assert.deepEqual((await save(page)).attempt.placements,{});
        await page.setViewportSize({width,height:height-50});
        await nextFrame();
        faultResults.push('resize invalidated the captured geometry with no command');

        await page.evaluate(()=>{window.pt53.reject=true;window.pt53.delay=150;});
        const before=(await save(page)).attempt;
        await touch('touchStart',start);
        await touch('touchMove',aim);
        await touch('touchEnd');
        await page.locator('#save-error:not([hidden])').waitFor();
        assert.deepEqual((await save(page)).attempt,before);
        assert.equal(await page.locator('#ghost[hidden]').count(),1);
        assert.equal(await page.locator('.lifted').count(),0);
        faultResults.push('CAS rejection restored the source and cleared the overlay');
      }
      if (video) {
        const recording = page.video();
        await context.close();
        await recording.saveAs(`${output}/${label}-${width}x${height}.webm`);
        await recording.delete();
      } else await context.close();
      console.log(`${label} · ${width}×${height} · ${rate}× · ${counts} placements`);
    }
  }
  if(geometryOnly)for(const [width,height,puzzleId,insets=0] of [
    [320,480,'cm-own-01-001'],[390,844,'cm-own-01-001'],
    [390,844,'cm-own-02-101'],[320,480,'cm-own-02-220'],[320,480,'cm-own-01-001',44],
  ]){
    const seed=createSave('pt53-geometry',now,'UTC','initial');
    seed.attempt=createAttempt(getPuzzle(puzzleId),'pt53-geometry-board');
    const {page,context}=await episode(browser,host.url,seed,{width,height:height-insets,banner:true,protocol:4,now});
    await page.waitForFunction(expected=>innerHeight===expected,height-insets-50);
    const token=await page.locator('#tray [data-token]:not([hidden])').first().boundingBox();
    assert.ok(token);
    const start={x:token.x+token.width/2,y:token.y+token.height/2};
    const g=await pickupGeometry(page,start);
    const client=await context.newCDPSession(page);
    const touch=(type,p)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]});
    const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const targets=await page.locator('#board button[data-cell]').evaluateAll(nodes=>nodes.map(n=>{
      const r=n.getBoundingClientRect();
      return {id:n.dataset.cell,x:r.x+r.width/2,y:r.y+r.height/2};
    }));
    const reach=targets.filter(t=>t.x>=g.left+g.size/2-1&&t.x<=g.right-g.size/2+1
      &&t.y>=g.top+g.size/2-1&&t.y<=g.bottom-g.size/2+1);
    assert.ok(reach.length);
    const downTravel=[];
    await touch('touchStart',start);
    for(const want of [20,60,100,60,20,0]){
      const delta=Math.min(want,height-insets-51-start.y);
      await touch('touchMove',{x:start.x,y:start.y+delta});
      await frame();
      const y=await page.locator('#ghost').evaluate(n=>{const r=n.getBoundingClientRect();return r.y+r.height/2;});
      assert.ok(Math.abs(y-Math.min(g.bottom-g.size/2,g.origin.y+delta*g.gain))<=1.25);
      downTravel.push({want,delta,y});
    }
    await touch('touchCancel');
    for(const target of reach){
      await touch('touchStart',start);
      await frame();
      const initial=await page.locator('#ghost').evaluate(e=>{
        const r=e.getBoundingClientRect();
        return {center:r.y+r.height/2,gap:document.querySelector('#traybox').getBoundingClientRect().top-r.bottom};
      });
      assert.ok(initial.gap>=3.8&&Math.abs(initial.center-g.origin.y)<=1.25);
      await touch('touchMove',{x:start.x,y:start.y-12});
      await touch('touchMove',{x:start.x+target.x-g.origin.x,y:start.y+(target.y-g.origin.y)/g.gain});
      await frame();
      assert.equal(await page.locator('.cell.hover').getAttribute('data-cell'),target.id);
      await touch('touchCancel');
    }
    assert.deepEqual((await save(page)).attempt.placements,{});
    geometryResults.push({width,height,insets,puzzleId,eligible:targets.length,reachable:reach.length,
      y:g.origin.y,tileSize:g.size,downTravel});
    await context.close();
  }
  await writeFile(`${output}/${label}.json`, JSON.stringify({label,path,chromium:browser.version(),counts,rows,faultResults,geometryResults}, null, 2) + '\n');
} finally {
  await browser.close();
  await host.close();
  await vite.close();
}
