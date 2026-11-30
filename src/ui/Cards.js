/**
 * Event-triggered knowledge cards: each fires once per session, the first time the thing
 * it explains actually happens to you. Chinese text, English terms in parentheses; the English
 * edition of each card is in i18n/cards.en.js under the same id.
 */
import { pick, onLang } from '../i18n/index.js';
import { CARDS_EN } from '../i18n/cards.en.js';

export const CARDS = {
  law_NORMAL: {
    tag: '飞控', title: '正常法则 NORMAL law',
    body: '杆量 = 指令：前后杆是<b>过载 (load factor, Nz)</b>，左右杆是<b>滚转角速度 (roll rate)</b>。松杆保持航迹和坡度。内环是<b>非线性动态逆 (NDI)</b>：每 1/120 秒对气动模型数值求导，算出能产生目标角加速度的舵面位置——和机械臂的<b>计算力矩控制 (computed torque)</b> 同一思路。',
  },
  law_SAS: {
    tag: '飞控', title: '增稳 SAS (stability augmentation)',
    body: '杆直接控制舵面，计算机只叠加<b>角速度阻尼</b>。阻尼能压住振荡，但<b>治不了静不稳定</b>：不稳定的飞机仍会发散，只是慢一点。按 V 翻到右下角的「飞控」页：品红十字（你的杆）和绿点（舵面）不再重合，差值就是阻尼器。',
  },
  law_DIRECT: {
    tag: '飞控', title: '直接法则 DIRECT law',
    body: '没有计算机，杆 = 舵面。你感受到的就是机体本身的气动特性。空客在多重故障后会降级到这一档 (<b>control law degradation</b>)。',
  },
  x29: {
    tag: '机型', title: 'X-29：只有电脑能飞的飞机',
    body: '<b>前掠翼 (forward-swept wing)</b> + <b>全动鸭翼 (canard)</b>。重心在<b>中性点 (neutral point)</b> 后约 0.8 m（≈ −35% MAC），开环<b>倍幅时间 (time to double)</b> 约 0.4 s——NASA 测得的人类可控极限约 1/3 s。按 V 翻到右下角的「飞控」页：你不动杆，鸭翼也在不停地动。按 <b>K</b> 打开稳定性实验室，按 <b>L</b> 切到 SAS / DIRECT 试试。',
  },
  fsw: {
    tag: '气动', title: '前掠翼为什么先从翼根失速',
    body: '后掠翼的展向流把边界层推向翼尖，翼尖先失速、副翼失效；<b>前掠翼正好相反</b>，翼根先失速，外段副翼在大迎角仍有效。代价是<b>气动弹性发散 (aeroelastic divergence)</b>——X-29 用复合材料铺层裁剪 (aeroelastic tailoring) 才解决。',
  },
  stall: {
    tag: '气动', title: '失速 Stall',
    body: '迎角超过<b>临界迎角 (critical AoA)</b>，气流分离，升力骤降、阻力剧增。PFD 左侧迎角条上的红线就是失速迎角。改出：<b>推杆减小迎角</b>，而不是拉杆。',
  },
  alphaLimit: {
    tag: '保护', title: '迎角保护 α-limit',
    body: '飞控把迎角卡在琥珀线以下，你再拉也不会失速——这叫<b>无忧操纵 (carefree handling)</b>。它限制的是 α̇ = q − γ̇：航迹可以继续转，迎角不再增加。此时拉不出更大过载，瓶颈是速度。',
  },
  gLimit: {
    tag: '保护', title: '过载保护 G-limit',
    body: '杆量对应的是过载指令，飞控不会让 Nz 超过结构极限。右侧 G 表上的青色三角 = 指令过载，彩色条 = 实际过载。',
  },
  bank: {
    tag: '保护', title: '坡度保护 Bank protection',
    body: '超过 67° 飞控不再继续滚；松杆后自动回到 33°（<b>螺旋稳定性 spiral stability</b> 被人为加了进来）。',
  },
  backside: {
    tag: '性能', title: '阻力曲线背面 Back side of the power curve',
    body: '你比<b>最小阻力速度 Vmd</b>（速度带上的琥珀三角）还慢：越慢诱导阻力越大，需要更多推力才能维持。这里拉杆只会更慢更掉高度——<b>先加油门</b>。',
  },
  ps: {
    tag: '性能', title: '剩余功率 Specific excess power Ps',
    body: 'Ps = (T − D)·V / W，单位 m/s：你获得<b>能量高度 (energy height, h + V²/2g)</b> 的速率。正值能加速或爬升，负值在消耗能量。Boyd 的<b>能量机动理论 (E-M theory)</b> 就建立在它上面。',
  },
  thermal: {
    tag: '气象', title: '热气流 Thermal',
    body: '你在上升气流里。盘旋留在核心就能爬升；中心通常在<b>积云 (cumulus)</b> 下方，边缘是下沉环。听<b>总能量变高表 (TE vario)</b>：哔声越密，上升越强。',
  },
  transonic: {
    tag: '气动', title: '跨音速 Transonic',
    body: '局部气流超音速，出现<b>激波 (shock wave)</b>：<b>波阻 (wave drag)</b> 按 (M − M_crit)⁴ 急增，<b>气动中心 (aerodynamic center)</b> 从 25% 弦长后移向 50%，飞机变得更稳定——看按 K 打开实验室，静稳定裕度在变大。',
  },
  groundEffect: {
    tag: '气动', title: '地面效应 Ground effect',
    body: '离地小于半个翼展时，翼尖涡被地面压扁，<b>诱导阻力下降、升力增加</b>——所以拉平时飞机会“飘”。',
  },
  spool: {
    tag: '发动机', title: '发动机迟滞 Spool lag',
    body: '涡扇转速是一阶滞后：推油门后约 1.5 s 推力才跟上。低速时要<b>提前</b>加油门。',
  },
  departure: {
    tag: '稳定性', title: '失控 Departure',
    body: '不稳定机体在没有闭环控制时，扰动按 e^(λt) 指数增长。这就是右半平面极点 (RHP pole)。<b>X-29：1 秒后舵面已经压不住</b>。按 <b>L</b> 回到 NORMAL，计算机会进入<b>改出模式</b>；速度 &lt; 380 km/h 时按 <b>G</b> 放反尾旋伞 (spin chute)。预计掉高约 1 km。',
  },
  recovery: {
    tag: '飞控', title: '改出模式 Departure recovery',
    body: '包线外 (|α| 很大、侧滑、翻滚) 时，“杆 = 过载”这种小迎角法则失去意义——α=120° 时“拉杆要更多 G”方向是反的。计算机换目标：<b>先杀角速度</b>，再让<b>机头对准相对气流</b> (α→0, β→0)，最后改平。舵面打满后，NDI 不再相信线性 B 矩阵，而是沿每个轴扫描真实气动模型找最大力矩——<b>带约束的控制分配 (constrained control allocation)</b>：失速的鸭翼多偏反而力矩变小 (control reversal)。',
  },
  deepStall: {
    tag: '气动', title: '深失速 Deep stall',
    body: '某个大迎角下俯仰力矩恰好为零、且舵面全偏也翻不过去——一个<b>稳定的错误平衡点</b>。F-16 就有这个问题，飞行员要用 <b>MPO (manual pitch override)</b> 手动“摇杆”：<b>顺着</b>俯仰运动打满舵，每摆一次振幅变大——<b>共振泵能</b>，和荡秋千一样。现在计算机在替你摇。',
  },
  chute: {
    tag: '试飞', title: '反尾旋伞 Spin chute',
    body: 'X-29 2 号机做大迎角试飞时尾部装了伞。伞在重心后很远处产生阻力，像箭羽一样把机头<b>拉向来流</b>——它不依赖机翼是否失速，所以在所有舵面都失效时仍然有效。代价：吊带有<b>载荷上限</b>，½ρV²·CdS 超了就撕 (≈380 km/h)。改出后计算机自动抛伞；手动再按 <b>G</b>。',
  },
  adverseYaw: {
    tag: '气动', title: '逆偏航 Adverse yaw',
    body: '压坡度时，下偏副翼那侧升力大、<b>诱导阻力</b>也大，机头先往反方向偏。长翼展的滑翔机最明显。用 Q/E 方向舵协调，或让 NORMAL 自动协调。',
  },
  reveal: {
    tag: '揭开', title: '其实，这是一个飞行动力学仿真',
    body: '你刚才飞的每一秒，都是每秒 240 次积分出来的：每块翼面单独算升力和阻力，6 自由度刚体，随高度变化的空气密度，会失速、会散架。左下是<b>发动机</b>（品红 = 你推的杆，绿 = 发动机真正到的转速），右下是<b>多功能显示器</b>，按 V 换页：飞行包线、结构载荷、飞控舵面。试试 <b>F</b> 看受力箭头、<b>K</b> 开稳定性实验室、<b>L</b> 关掉飞控。<b>X-29 已解锁</b>（按 6）。',
  },
  structure: {
    tag: '结构', title: '限制载荷与极限载荷 Limit & ultimate load',
    body: '每架飞机都有一张 <b>V-n 图</b>（机动包线）：低速时失速先限制你，高速时结构限制你。超过<b>限制载荷</b> (limit load) 金属屈服，<b>永久变形</b>——机翼弯了就弹不回来，飞机会一直往一边偏。超过 <b>1.5 倍</b>（极限载荷 ultimate，安全系数来自适航规章）就断。<b>滚转中拉杆</b>最危险：上扬的那侧机翼多扛载荷，所以飞控在滚转时自动降低 G 限制。',
  },
  flutter: {
    tag: '结构', title: '颤振 Flutter',
    body: '超过<b>永不超越速度 V_NE</b>，气动力和结构弹性开始互相喂能量：翼面扭一下 → 升力变 → 扭得更多。几秒内振幅指数增长，尾翼往往先掉。真实飞机的 V_NE 主要就是由颤振试飞定的——试飞员一点点加速，同时监测振动的阻尼，阻尼接近 0 就停。',
  },
  fatigue: {
    tag: '结构', title: '疲劳 Fatigue · Miner 法则',
    body: '低于限制载荷也会坏，只是慢。每个载荷循环消耗 1/N 的寿命（<b>S-N 曲线</b>：载荷越大 N 越小，大致是幂律）。累计 <b>D = Σ nᵢ/Nᵢ</b> 到 1 就出裂纹，强度开始下降（<b>Palmgren–Miner 线性累积</b>）。真实的循环用<b>雨流计数</b> (rainflow counting) 从载荷历史里数出来。这里时间被压缩了：一分钟限制载荷 ≈ 一辈子。',
  },
  damaged: {
    tag: '飞控', title: '残损飞行：飞控知道多少？',
    body: '同一个损伤，四种计算机：<b>上帝视角</b>（直接读仿真器，现实中不存在）；<b>A 名义模型</b>（还按完好的飞机算 → 留下稳态误差）；<b>B 自适应</b>（RLS 在线估计模型残差和舵效变化，先偏一下再收敛）；<b>C INDI</b>（不预测力矩，直接用陀螺测出的角加速度做增量修正——对损伤天生不敏感）。在实验室里打掉一块翼面，换着试。',
  },
  aeroelastic: {
    tag: '结构', title: '气动弹性 Aeroelasticity',
    body: '机翼不是刚体：升力作用在<b>弹性轴</b>之前 → 把前缘往上扭 → 迎角更大 → 升力更大。动压到 q_D 时扭转刚度被抵消：<b>发散</b>。副翼的升力作用在弹性轴之后 → 把机翼往反方向扭，高速时抵消副翼本身：<b>副翼反效</b>（压右杆往左滚）。弯曲和扭转经由滞后的气动力交换能量：<b>颤振</b>。电传飞控还会用陀螺“看到”机翼振动并去纠正它——<b>气动伺服弹性</b>，所以每架电传飞机的陀螺信号上都有<b>结构陷波滤波器</b>。',
  },
  ridge: {
    tag: '气象', title: '山脊上升气流 Ridge lift',
    body: '风撞上迎风坡，被迫抬升：<b>w ≈ V·∇h</b>（风速点乘地形坡度）。贴着山脊的迎风面飞，滑翔机可以一直不掉高度，这叫<b>山脊滑翔 (ridge soaring)</b>。背风面正相反：下沉气流加乱流，别从背风面低空接近山脊。',
  },
  wave: {
    tag: '气象', title: '山地波 Mountain wave (lee wave)',
    body: '稳定的气流翻过山脉后像弹簧一样上下振荡，在下风方向排成一串<b>驻波</b>，波长 <b>λ = 2πU/N</b>（U 风速，N 是大气的<b>浮力频率 Brunt–Väisälä frequency</b>）。波的上升区平滑、有力，而且远高于山顶——滑翔机的高度世界纪录（Perlan 2，约 2.3 万米）就是这样飞出来的。看到山后那条扁平、横在风里一动不动的<b>波状云带</b>了吗？它就停在波峰上（真实世界里它常被磨成光滑的透镜形，叫<b>荚状云 lenticular cloud</b>）：飞它的上风一侧。风越大波越强，秋冬最好。',
  },
  degrade: {
    tag: '飞控', title: '降级 Degraded law',
    body: '计算机发现自己不该再全权负责——飞出了它被设计来工作的包线，或者两个传感器对不上——就<b>降一级</b>：保护取消，杆更直接地连到舵面，并且明确告诉你。Airbus 的 Normal → Alternate → Direct 就是这个阶梯。背后的原则：<b>宁可少帮忙，也不要帮倒忙</b>。只信一个传感器的系统做不到这一点，它会一直相信坏掉的那个。',
  },
  pio: {
    tag: '飞控', title: '驾驶员诱发振荡 PIO',
    body: '从你动杆到飞机开始响应之间有<b>延迟</b>时，你看到的永远是"过去"：修正打出去，飞机还没动，于是你加量；等它动了又过头，你再反打。人和飞机组成的闭环<b>相位裕度</b>被延迟吃光，越修越晃。舵机<b>限速</b>更糟——一旦饱和，等效延迟突然变大。YF-22（1992）和 Gripen 原型机（1989、1993）都因此摔过。解药常常是反直觉的：<b>松手</b>。',
  },
  cobra: {
    tag: '飞控', title: '眼镜蛇机动 Pugachev\'s Cobra',
    body: '迎角限制器本来不让你超过失速迎角。把它<b>超控</b>掉、猛拉杆，机头在一秒内抬过 90°，整架飞机像一块板子迎风竖起来，速度骤降；再推杆，机头落回来。它能成立靠两件事：<b>大迎角下平尾仍有低头力矩</b>（否则就是深失速，回不来），以及进入时速度不太高（否则过载先把结构拉坏）。1989 年巴黎航展，Su-27 第一次公开飞出来。',
  },
  propeller: {
    tag: '发动机', title: '左偏倾向 Left-turning tendencies',
    body: '螺旋桨飞机大油门、低速时会自己往左走，几件事叠在一起：<b>反扭矩 (torque)</b>——发动机顺时针拧桨，桨就反过来拧飞机，左滚；<b>P 因子 (P-factor)</b>——机头抬着时下行的桨叶迎角更大，拉力中心偏到右边，左偏航；<b>螺旋滑流 (spiraling slipstream)</b>——打着转的滑流从左侧撞上垂尾。飞机出厂就是“歪”的（垂尾偏一点、带固定配平片），只在巡航功率和巡航速度下刚好抵消：起飞爬升要蹬右舵，收油门俯冲反而往右偏。滑流还把尾翼吹得更有力：低速大油门时舵比空速表看起来更灵。NORMAL 法则下是计算机在替你蹬舵；按 <b>L</b> 切到 DIRECT 自己试。',
  },
  dynStall: {
    tag: '气动', title: '动态失速 Dynamic stall',
    body: '迎角变得快，气流来不及分离：机翼冲过静态失速迎角还在涨升力，然后<b>突然</b>掉下来；迎角减回去时气流又来不及贴回来，升力比静态曲线低——画出来是一圈<b>迟滞回线 (hysteresis loop)</b>。所以猛拉杆的瞬时过载比稳态算出来的高，结构可能先吃不消。这里每块翼面带一个<b>分离度</b>状态，用几个“弦长通过时间” (c/V) 去追它的静态值（<b>Goman–Khrabrov</b> 模型）。直升机桨叶、风力机叶片和眼镜蛇机动都绕不开它。',
  },
  turbulence: {
    tag: '气象', title: '湍流 Turbulence',
    body: '空气不是平滑的。这里的阵风是一个随风漂移的<b>冻结湍流场</b>，强度和尺度按 <b>Dryden</b> 模型：离地越近涡越小越碎，高空是长周期的起伏；山脊背风面、转子区和热气流边缘更强。每块翼面在自己的位置取阵风，所以左右翼不一样会滚，机尾晚一步碰到会点头。一个向上的阵风 w 带来的过载约为 <b>Δn ≈ ρ·V·C_Lα·w / (2·W/S)</b>：飞得越快越颠，<b>翼载 (wing loading)</b> 越小越颠。所以颠簸里要减到<b>机动速度 V_A</b> 以下。',
  },
  hinge: {
    tag: '操纵', title: '舵面变重 Hinge moments',
    body: '没有助力的飞机，舵面靠你的胳膊扳。气流压在舵面上的<b>铰链力矩 (hinge moment)</b> 跟动压 ½ρV² 成正比：速度翻倍，同样的舵偏要四倍的力。超过某个速度你就扳不满了——可用舵偏按 1/q 往下掉，滚转率不升反降。二战的零式在高速下副翼重得几乎压不动，对手就靠俯冲加速甩掉它。解法一路演变：<b>配平片</b>和气动补偿 → <b>液压助力</b> → 不可逆的全液压操纵 → <b>电传</b>。配平片不靠力气：长时间顶着的杆量会被它慢慢接过去。',
  },
  rotor: {
    tag: '气象', title: '转子 Rotor',
    body: '第一个波峰的正下方、山脊高度以下，气流卷成一个滚筒：强烈乱流。真实飞行里，这里撕坏过飞机。爬到山脊高度以上，进入波的层流区就平稳了。',
  },
  densityAlt: {
    tag: '性能', title: '密度高度 Density altitude',
    body: '这里地面海拔 {alt} m，空气密度只有海平面的 {pct}%。升力和推力都正比于 ρ：同样的表速 (IAS)，真空速 (TAS) 更高；起飞滑跑更长，爬升更慢，螺旋桨和活塞发动机都没劲。高原机场夏天要减载，就是这个原因。换一架活塞飞机在这里试试爬升率。',
  },
  lab: {
    tag: '稳定性', title: '静稳定裕度与根轨迹',
    body: '<b>静稳定裕度 (static margin)</b> = 中性点到重心的距离。&gt;0 像碗里的球，&lt;0 像山顶的球。拖动重心滑块，看<b>短周期 (short-period)</b> 的两个极点：一对共轭复根 → 合并到实轴 → 一个越过虚轴进入右半平面。这就是 A 矩阵的特征值。',
  },
  crater: {
    tag: '撞击', title: '撞击坑 Impact craters',
    body: '坑有多大，按行星科学的<b>π 群标度律 (π-group scaling)</b>算：由撞击物的质量、<b>垂直于地面的速度分量</b>、地面的密度和强度决定。沙和雪挖得多，硬岩石几乎挖不动。但飞机不是陨石：薄铝皮撞在硬土上只会自己揉成一团，只有<b>发动机</b>这种又密又硬的东西才扎得进去——真实事故现场常见的正是“发动机埋在土里，机身摊在地面”。斜着撞，法向速度小，坑浅而长，残骸顺着航向甩成一条带；事故调查员就是从坑形和残骸分布<b>反推</b>撞击的角度和速度。标度律是给每秒几公里的撞击量出来的，用在飞机上是外推，不是实测。',
  },
  slide: {
    tag: '撞击', title: '雪崩和落石 Avalanches',
    body: '雪坡在 30°–45° 之间最危险：再陡雪挂不住，再缓滑不动。一个滑雪的人就够把雪板压垮；之后释放的是<b>雪坡自己的势能</b>，比撞击带来的大好几个数量级。这里把雪板切成小块，每块按 <b>Voellmy 摩擦模型</b>沿地形下滑：减速度 = μ·g·cosθ + g·v²/(ξ·h)。干摩擦项决定它停在哪（坡度的正切小于 μ 才停得住），速度平方项决定它能多快——每小时一百公里上下。喊一嗓子几乎引发不了雪崩：声压比需要的应力小得多。陡岩坡上被撞松的落石是同一个道理：干活的是重力。',
  },
  splash: {
    tag: '撞击', title: '入水 Water entry',
    body: '高速下水和地面一样硬：动压是 ½ρv²，而水的密度是空气的 800 倍。入水先砸出一个<b>空腔 (cavity)</b>，四周甩起一圈水冠；空腔合拢时，中心再喷出一股水柱（Worthington 射流）。之后水面上的圆环不是匀速散开的：深水重力波是<b>色散 (dispersive)</b> 的，ω² = g·k，波长越长跑得越快，所以长波在前、短波在后，环越走越稀。这里用的是点扰动的 Cauchy–Poisson 解：t 时刻、距离 r 处的波数是 k = g·t²/(4r²)。空腔越大，主波长越长，环跑得越快。',
  },
};

const URGENT = new Set(['reveal', 'departure', 'recovery', 'deepStall', 'chute', 'structure', 'flutter', 'rotor']);

export class Cards {
  constructor(container) {
    this.el = container;
    this.seen = new Set();
    this.queue = [];
    this.showing = null;
    this.el.addEventListener('click', () => this.dismiss());
    onLang(() => { if (this.showing) this.draw(); });
  }

  trigger(id, vars = {}) {
    if (this.seen.has(id) || !CARDS[id]) return;
    this.seen.add(id);
    if (URGENT.has(id)) {
      // what is happening right now beats background reading: jump the queue, replace the card
      this.queue.unshift({ id, vars });
      if (this.showing && !URGENT.has(this.showing.id)) { this.queue.splice(1, 0, this.showing); this.showing = null; this.next(); return; }
    } else this.queue.push({ id, vars });
    if (!this.showing) this.next();
  }

  next() {
    const item = this.queue.shift();
    if (!item) { this.showing = null; this.el.classList.remove('on'); return; }
    this.showing = item;
    this.draw();
    this.el.classList.add('on');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.dismiss(), 14000);
  }

  /** Paint the card that is showing, in the current language. */
  draw() {
    const item = this.showing, c = pick(CARDS[item.id], CARDS_EN[item.id]);
    this.el.innerHTML = `<div class="tag">${c.tag}${pick(' · 知识卡', '')}</div><h3>${c.title}</h3><p>${c.body.replace(/\{(\w+)\}/g, (_, k) => item.vars?.[k] ?? '')}</p><small>click to dismiss · 点击关闭</small>`;
  }

  dismiss() {
    this.el.classList.remove('on');
    clearTimeout(this.timer);
    setTimeout(() => this.next(), 350);
  }
}
