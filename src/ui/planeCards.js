/** Toy-layer aircraft cards, shared by the start screen and the pause menu. */
export const BLURB = {
  trainer: '那架小红飞机。稳稳当当，怎么飞都不生气。',
  glider: '没有发动机。跟着积云找上升气流，能飞一下午。',
  aerobatic: '翻跟头专家。一秒转一圈，脾气有点急。',
  jet: '三角翼小喷气机。很快，落地要早点减速。',
  seaplane: '从湖面出发。加油门，滑出水面就飞起来了。',
  x29: '前掠翼实验机。离开电脑一秒钟都飞不住。',
  wright: '1903 年第一架飞机。天生不稳定——莱特兄弟就是它的飞控。',
  hangglider: '没有任何舵面。挪动身体操纵：你的重心就是驾驶杆。',
  camel: '一战双翼机。整个发动机都在转，右转机头会往下掉。',
  flanker: '推力矢量战斗机。关掉飞控满杆一拉：眼镜蛇。',
  gossamer: '人力飞机。按住 Shift 蹬踏板，贴着水面最省力。',
  u2: '两万米高空。失速速度和音速限制挤成一条缝。',
  ekranoplan: '260 吨的地效飞行器，离水面只有 4 米。',
};

const STATS = [['speed', '速度'], ['agility', '灵巧'], ['stability', '稳当'], ['glide', '滑翔']];

export function lockedReason(type, settings) {
  return type.id === 'x29' && !settings.get('discovered') ? '打开一次仪表 (Tab) 解锁' : null;
}

export function renderPlaneCards(container, types, selectedId, settings, onSelect) {
  const dots = (n) => '<i class="on"></i>'.repeat(n) + '<i></i>'.repeat(5 - n);
  container.innerHTML = types.map((t, i) => {
    const locked = lockedReason(t, settings);
    return `
    <button class="toycard${t.id === selectedId ? ' sel' : ''}${locked ? ' locked' : ''}" data-id="${t.id}" ${locked ? 'aria-disabled="true"' : ''}>
      ${i < 10 ? `<span class="num">${(i + 1) % 10}</span>` : ''}
      <b>${locked ? '???' : t.name}</b>
      <span class="blurb">${locked ?? BLURB[t.id] ?? t.tagline}</span>
      ${locked ? '' : `<span class="stats">${STATS.map(([k, label]) => `<span>${label}</span><em>${dots(t.stats[k])}</em>`).join('')}</span>`}
    </button>`;
  }).join('');
  container.querySelectorAll('.toycard').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (b.classList.contains('locked')) { b.classList.remove('nope'); void b.offsetWidth; b.classList.add('nope'); return; }
    onSelect(b.dataset.id);
  }));
}

export function markSelected(container, id) {
  container.querySelectorAll('.toycard').forEach((b) => {
    b.classList.toggle('sel', b.dataset.id === id);
    if (b.dataset.id === id) b.scrollIntoView?.({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  });
}
