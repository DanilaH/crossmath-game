(() => {
  const probe = window.latencyProbe = {
    down: [], up: [], visible: {}, steps: [], next: null, count: 0, index: -1
  };
  const marker = document.createElement('i');
  marker.style.cssText = 'position:fixed;z-index:9999;left:12px;top:6px;display:flex;pointer-events:none';
  const colors = ['#ff00ff', '#00ffff', '#ffff00', '#00ff00', '#ff0000'];
  const bars = colors.map(() => {
    const node = document.createElement('i');
    node.style.cssText = 'display:block;width:12px;height:12px;background:#000';
    marker.append(node);
    return node;
  });
  document.body.append(marker);
  const ghost = document.getElementById('ghost');
  const next = document.getElementById('next');
  const result = document.getElementById('result');
  const now = () => performance.timeOrigin + performance.now();
  const stamp = i => {
    if (probe.visible[i]) return;
    probe.visible[i] = now();
    bars[i].style.background = colors[i];
  };
  const point = selector => {
    const node = document.querySelector(selector);
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    return node.contains(document.elementFromPoint(x, y)) && !node.disabled ? [x,y] : null;
  };
  window.latencyPoint = point;
  document.addEventListener('pointerdown', e => {
    probe.down.push([e.timeStamp + performance.timeOrigin, now(), e.pointerType, e.isTrusted]);
  }, true);
  document.addEventListener('pointerup', e => {
    probe.up.push([e.timeStamp + performance.timeOrigin, now()]);
  }, true);
  window.latencyArm = (index, cellId) => {
    probe.index = index;
    const cell = document.querySelector('#board [data-cell="' + cellId + '"]');
    const placed = () => {
      if (cell.classList.contains('placed') && cell.firstElementChild.textContent) stamp(2 * index + 1);
    };
    new MutationObserver(placed).observe(cell, {attributes:true,childList:true,subtree:true});
  };
  new MutationObserver(() => {
    if (!ghost.hidden && probe.index >= 0) stamp(2 * probe.index);
  }).observe(ghost, {attributes:true,attributeFilter:['hidden']});
  const watchNext = () => {
    if (!result.hidden && result.dataset.stage && point('#next')) {
      stamp(4);
      probe.next = now();
      probe.nextStage = result.dataset.stage;
      return;
    }
    requestAnimationFrame(watchNext);
  };
  requestAnimationFrame(watchNext);
  return {dpr:devicePixelRatio,width:innerWidth,height:innerHeight,level:document.querySelector('#level').textContent};
})()
