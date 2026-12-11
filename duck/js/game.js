// 打字过河：帮小鸭子打出单词，一路跳过小河
const FONT = '"Arial Rounded MT Bold", "Nunito", "PingFang SC", "Microsoft YaHei", Arial, sans-serif';
const WORDS_PER_GAME = 8;

// 分级词库：每次从库里随机抽 8 个词，全部小写
const DUCK_LEVELS = [
    { name: '第 1 关 · 短单词', short: '短单词', pool: ['cat', 'dog', 'sun', 'hat', 'pen', 'cup', 'box', 'fox', 'pig', 'bus', 'egg', 'red', 'bed', 'map', 'car', 'bee', 'cow', 'ant', 'owl', 'toy'] },
    { name: '第 2 关 · 四字母', short: '四字母', pool: ['fish', 'bird', 'jump', 'milk', 'tree', 'star', 'frog', 'cake', 'book', 'moon', 'rain', 'ball', 'kite', 'lion', 'bear', 'rice', 'door', 'blue', 'sing', 'swim', 'duck'] },
    { name: '第 3 关 · 长单词', short: '长单词', pool: ['apple', 'water', 'happy', 'tiger', 'green', 'music', 'smile', 'bread', 'horse', 'mouse', 'house', 'lemon', 'zebra', 'pizza', 'train', 'candy', 'robot', 'plant', 'sunny', 'cloud'] }
];

const PRAISE = ['好！', '很棒！', '真厉害！', '太强了！', '无敌了！'];
const TILE_W = 40, TILE_H = 50, TILE_GAP = 6;
const TILE_COLORS = {
    //        底色      边框      字
    idle:    [0xFFFFFF, 0xCFD8DC, 0x37474F],
    current: [0xFFF4C2, 0xFFB300, 0x37474F],
    done:    [0x66D17A, 0x3FA34D, 0xFFFFFF],
    wrong:   [0xFF7070, 0xD84343, 0xFFFFFF]
};

const Ease = {
    linear: t => t,
    outQuad: t => 1 - (1 - t) * (1 - t),
    outCubic: t => 1 - Math.pow(1 - t, 3),
    outBack: t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
    outElastic: t => (t === 0 || t === 1) ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI) / 3) + 1
};

function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}
function rand(a, b) { return a + Math.random() * (b - a); }
function storeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function storeSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 隐私模式下忽略 */ } }
function textStyle(size, fill, extra) {
    return Object.assign({ fontFamily: FONT, fontSize: size, fontWeight: 'bold', fill }, extra || {});
}
// 画五角星
function drawStar(g, cx, cy, outer, inner) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
        const r = i % 2 ? inner : outer;
        const a = -Math.PI / 2 + i * Math.PI / 5;
        pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    g.drawPolygon(pts);
}
function bestStars(lv) { return parseInt(storeGet('duckStars_' + lv) || '0', 10) || 0; }

class DuckJumpGame {
    constructor() {
        this.app = new PIXI.Application({
            backgroundColor: 0x87CEEB,
            resizeTo: window,
            antialias: true,
            resolution: Math.min(window.devicePixelRatio || 1, 2),
            autoDensity: true
        });
        document.getElementById('game-container').appendChild(this.app.view);
        this.app.view.style.position = 'absolute';
        this.app.view.style.left = '0';
        this.app.view.style.top = '0';

        // 世界（随摄像机移动）和界面层（固定在屏幕上）
        this.gameContainer = new PIXI.Container();
        this.app.stage.addChild(this.gameContainer);
        this.uiLayer = new PIXI.Container();
        this.app.stage.addChild(this.uiLayer);

        this.gameState = 'START'; // START, PLAYING, END

        // 读取当前关卡（用 sessionStorage 在"下一关/再试一次"之间传递）
        let lv = parseInt(sessionStorage.getItem('duckLevel') || '0', 10);
        if (isNaN(lv) || lv < 0 || lv >= DUCK_LEVELS.length) lv = 0;
        this.levelIndex = lv;
        this.customWords = false;
        this.applyLevel();

        // 成绩统计
        this.correctCount = 0;
        this.errorCount = 0;
        this.combo = 0;
        this.bestCombo = 0;

        this.currentWordIndex = 0;
        this.currentCharIndex = 0;
        this.currentInput = '';
        this.blocks = [];
        this.isWaitingForReset = false;
        this.hasStartedJumping = false;
        this.cameraTargetX = 0;
        this.isFirstJump = true;
        this.gameStartTime = 0;

        // 动画系统
        this.tweens = [];
        this.particles = [];
        this.overlays = [];
        this.elapsed = 0;
        this.jumpQueue = [];
        this.isJumping = false;
        this.standingBlock = null;

        // 音效系统：所有声音都走 master，静音只要把它调成 0
        this.sounds = { bgm: null, jump: null, miss: null };
        this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        this.muted = storeGet('duckMuted') === '1';
        this.master = this.audioContext.createGain();
        this.master.gain.value = this.muted ? 0 : 1;
        this.master.connect(this.audioContext.destination);

        window.addEventListener('resize', this.onResize.bind(this));
        window.addEventListener('message', this.handleMessage.bind(this));
        window.addEventListener('pointerdown', () => this.resumeAudio());

        this.loadAssets();
    }

    applyLevel() {
        const L = DUCK_LEVELS[this.levelIndex];
        this.levelName = L.name;
        this.words = shuffle(L.pool.slice()).slice(0, WORDS_PER_GAME);
    }

    handleMessage(event) {
        // 被平台嵌入时，父窗口会发 onBoot 带上本次要练的内容
        let payload;
        try {
            payload = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        } catch (e) {
            return;
        }
        if (!payload || payload.eventName !== 'onBoot') return;

        const data = payload.data || {};
        if (data.text && data.text[0]) {
            this.words = data.text[0].trim().split(/\s+/);
            this.levelName = '';
            this.customWords = true;
        }
        this.setup();
    }

    postMessageToParent(eventName, data) {
        window.parent.postMessage(JSON.stringify({ eventName, data }), '*');
    }

    onResize() {
        // 背景宽度要保持整关的宽度，只更新高度
        if (this.background) {
            this.background.width = this.worldWidth || window.innerWidth;
            this.background.height = window.innerHeight;
        }
        if (this.water) {
            this.water.width = this.worldWidth || window.innerWidth;
            this.water.y = window.innerHeight - 50;
        }
        this.layoutUI();
    }

    // ---------- 声音 ----------
    async loadSound(url) {
        try {
            const response = await fetch(url);
            const arrayBuffer = await response.arrayBuffer();
            return await this.audioContext.decodeAudioData(arrayBuffer);
        } catch (error) {
            console.error('Error loading sound:', error);
            return null;
        }
    }

    resumeAudio() {
        if (this.audioContext.state === 'suspended') this.audioContext.resume();
    }

    playSound(audioBuffer, loop = false, volume = 1) {
        if (!audioBuffer || !this.audioContext) return null;
        const source = this.audioContext.createBufferSource();
        source.buffer = audioBuffer;
        source.loop = loop;
        const gain = this.audioContext.createGain();
        gain.gain.value = volume;
        source.connect(gain);
        gain.connect(this.master);
        source.start(0);
        return source;
    }

    // 用振荡器合成的短音，不需要额外音频文件
    tone(freq, dur = 0.12, type = 'sine', vol = 0.15, delay = 0) {
        const ctx = this.audioContext;
        if (!ctx) return;
        const t0 = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain);
        gain.connect(this.master);
        osc.start(t0);
        osc.stop(t0 + dur + 0.05);
    }

    toggleMute() {
        this.muted = !this.muted;
        this.master.gain.value = this.muted ? 0 : 1;
        storeSet('duckMuted', this.muted ? '1' : '0');
        if (this.muteIcon) this.muteIcon.text = this.muted ? '🔇' : '🔊';
    }

    // ---------- 资源 ----------
    async loadAssets() {
        const pad = i => (i + 1).toString().padStart(2, '0');
        const manifest = {
            bundles: [{
                name: 'game-bundle',
                assets: [
                    { name: 'background', srcs: 'assets/Images/happjumpbg.png' },
                    { name: 'tree', srcs: 'assets/Images/tree.png' },
                    { name: 'btn_normal', srcs: 'assets/Images/btn_normal.png' },
                    { name: 'btn_hover', srcs: 'assets/Images/btn_hove.png' },
                    ...[...Array(8)].map((_, i) => ({ name: `duck_idle_${pad(i)}`, srcs: `assets/Images/duck/idle/duck_idle_${pad(i)}.png` })),
                    ...[...Array(12)].map((_, i) => ({ name: `duck_jump_${pad(i)}`, srcs: `assets/Images/duck/jump/duck_jump_${pad(i)}.png` })),
                    { name: 'block2', srcs: 'assets/Images/block_2.png' },
                    { name: 'block3', srcs: 'assets/Images/block_3.png' },
                    { name: 'block4', srcs: 'assets/Images/block_4.png' },
                    { name: 'water', srcs: 'assets/Images/water.png' },
                    { name: 'start_point', srcs: 'assets/Images/start_point.png' }
                ]
            }]
        };

        await PIXI.Assets.init({ manifest });

        try {
            await PIXI.Assets.loadBundle('game-bundle');
            this.sounds.bgm = await this.loadSound('assets/Sounds/bgm.mp3');
            this.sounds.jump = await this.loadSound('assets/Sounds/jump.mp3');
            this.sounds.miss = await this.loadSound('assets/Sounds/miss.mp3');

            if (window.parent && window.parent !== window) {
                // 被平台嵌入：告诉父窗口准备好了，等它发 onBoot
                window.parent.postMessage({ eventName: 'onReady' }, '*');
            } else {
                this.setup();
            }
        } catch (error) {
            console.error('Error loading assets:', error);
        }
    }

    setup() {
        if (this.didSetup) return; // 避免被父窗口消息和单机启动各调一次
        this.didSetup = true;

        this.createBackground();
        this.createGround();
        this.blockLayer = new PIXI.Container();
        this.gameContainer.addChild(this.blockLayer);
        this.setupDuckAnimations();
        this.fxLayer = new PIXI.Container(); // 火花、飘字放在最上面
        this.gameContainer.addChild(this.fxLayer);
        this.gameContainer.x = 0;

        this.createMuteButton();
        this.createStartScreen();
        this.setupKeyboardListeners();
        this.app.ticker.add(() => this.update());
        this.layoutUI();
    }

    // ---------- 场景 ----------
    createBackground() {
        // 根据单词数量算出整关有多宽，让背景/水面铺满
        const n = this.words.length;
        this.worldWidth = Math.max(window.innerWidth * 2, 630 + (n - 1) * 400 + 1242);
        this.background = new PIXI.TilingSprite(PIXI.Assets.get('background'), this.worldWidth, window.innerHeight);
        this.gameContainer.addChild(this.background);
    }

    createGround() {
        const startGround = new PIXI.Sprite(PIXI.Assets.get('block3'));
        startGround.width = 542;
        startGround.height = 271;
        startGround.x = 0;
        startGround.y = this.app.screen.height - 200;
        this.gameContainer.addChild(startGround);

        const startPlatform = new PIXI.Sprite(PIXI.Assets.get('start_point'));
        startPlatform.width = 100;
        startPlatform.height = 100;
        startPlatform.x = 75;
        startPlatform.y = startGround.y - 90;
        this.gameContainer.addChild(startPlatform);

        const tree = new PIXI.Sprite(PIXI.Assets.get('tree'));
        tree.width = 150;
        tree.height = 200;
        tree.x = 300;
        tree.y = startGround.y - tree.height;
        this.gameContainer.addChild(tree);

        this.startGroundY = startGround.y;

        // 终点陆地放在最后一个方块之后
        const endGround = new PIXI.Sprite(PIXI.Assets.get('block3'));
        endGround.width = 542;
        endGround.height = 271;
        const lastBlockX = 630 + (this.words.length - 1) * 400;
        endGround.x = lastBlockX + 300;
        endGround.y = this.app.screen.height - 200;
        this.gameContainer.addChild(endGround);

        const endPlatform = new PIXI.Sprite(PIXI.Assets.get('start_point'));
        endPlatform.width = 100;
        endPlatform.height = 100;
        endPlatform.x = endGround.x + 75;
        endPlatform.y = endGround.y - 90;
        this.gameContainer.addChild(endPlatform);

        // 鸭子在终点站的位置（脚底中心）
        this.endSpot = { x: endGround.x + 250, y: endGround.y + 8 };

        this.water = new PIXI.TilingSprite(PIXI.Assets.get('water'), this.worldWidth, 100);
        this.water.y = window.innerHeight - 50;
        this.gameContainer.addChild(this.water);
    }

    setupDuckAnimations() {
        const pad = i => (i + 1).toString().padStart(2, '0');
        this.idleTextures = [...Array(8)].map((_, i) => PIXI.Assets.get(`duck_idle_${pad(i)}`));
        this.jumpTextures = [...Array(12)].map((_, i) => PIXI.Assets.get(`duck_jump_${pad(i)}`));

        // 脚下的影子：鸭子跳得越高，影子越小越淡
        this.duckShadow = new PIXI.Graphics();
        this.duckShadow.beginFill(0x000000, 0.25).drawEllipse(0, 0, 44, 11).endFill();
        this.gameContainer.addChild(this.duckShadow);
        this.duckFloorY = this.startGroundY + 20;

        // 优先用 three.js 实时渲染的 3D 鸭子；不支持 WebGL 或没加载到时退回序列帧
        this.duck3d = null;
        if (window.THREE && window.Duck3D) {
            try {
                this.duck3d = new Duck3D(360);
            } catch (e) {
                console.warn('3D duck unavailable, using sprite frames', e);
                this.duck3d = null;
            }
        }

        if (this.duck3d) {
            this.duckTex = PIXI.Texture.from(this.duck3d.canvas);
            this.duck = new PIXI.Sprite(this.duckTex);
            this.duck.anchor.set(this.duck3d.anchorX, this.duck3d.anchorY);
            this.duck.width = 250;
            this.duck.height = 250;
        } else {
            this.duck = new PIXI.AnimatedSprite(this.idleTextures);
            this.duck.anchor.set(0.5, 1); // 以脚底中心为基准，方便压扁回弹
            this.duck.animationSpeed = 0.2;
            this.duck.width = 100;
            this.duck.height = 138;
            this.duck.play();
        }
        this.duckBase = { x: this.duck.scale.x, y: this.duck.scale.y };
        this.duck.x = 250;
        this.duck.y = this.startGroundY + 20;
        this.gameContainer.addChild(this.duck);
    }

    // 切换鸭子动作：3D 鸭子交给 Duck3D，序列帧鸭子换贴图
    duckPlay(name) {
        if (this.duck3d) {
            if (name === 'jump') this.duck3d.jumpStart();
            else this.duck3d.land();
            return;
        }
        const duck = this.duck;
        if (name === 'jump') {
            duck.textures = this.jumpTextures;
            duck.animationSpeed = 0.28;
            duck.loop = false;
            duck.gotoAndPlay(0);
        } else {
            duck.textures = this.idleTextures;
            duck.animationSpeed = 0.2;
            duck.loop = true;
            duck.play();
        }
    }

    // ---------- 界面通用 ----------
    drawPanel(g, w, h) {
        g.clear();
        g.lineStyle(0);
        g.beginFill(0x000000, 0.18).drawRoundedRect(-w / 2, -h / 2 + 10, w, h, 30).endFill();
        g.lineStyle(6, 0xFFC94D);
        g.beginFill(0xFFFDF5).drawRoundedRect(-w / 2, -h / 2, w, h, 30).endFill();
    }

    makeOverlay(dimAlpha) {
        const root = new PIXI.Container();
        const dim = new PIXI.Graphics();
        const content = new PIXI.Container();
        root.addChild(dim, content);
        dim.eventMode = 'static'; // 挡住下面的点击
        this.uiLayer.addChild(root);
        const ov = { root, dim, content, alpha: dimAlpha, w: 600, h: 460 };
        this.overlays.push(ov);
        this.layoutUI();
        return ov;
    }

    removeOverlay(ov) {
        this.overlays = this.overlays.filter(o => o !== ov);
        ov.root.destroy({ children: true });
    }

    layoutUI() {
        const w = this.app.screen.width, h = this.app.screen.height;
        this.overlays.forEach(ov => {
            ov.dim.clear();
            ov.dim.beginFill(0x000000, ov.alpha).drawRect(0, 0, w, h).endFill();
            ov.content.x = w / 2;
            ov.content.y = h / 2;
            ov.content.scale.set(Math.min(1, (w - 20) / ov.w, (h - 20) / ov.h));
        });
        if (this.muteBtn) {
            this.muteBtn.x = w - 44;
            this.muteBtn.y = 44;
        }
        if (this.keyHint) this.keyHint.x = w / 2;
    }

    createMuteButton() {
        const btn = new PIXI.Container();
        const g = new PIXI.Graphics();
        g.beginFill(0x000000, 0.12).drawCircle(0, 3, 26).endFill();
        g.beginFill(0xFFFFFF, 0.92).drawCircle(0, 0, 26).endFill();
        this.muteIcon = new PIXI.Text(this.muted ? '🔇' : '🔊', { fontSize: 26 });
        this.muteIcon.anchor.set(0.5);
        btn.addChild(g, this.muteIcon);
        btn.eventMode = 'static';
        btn.cursor = 'pointer';
        btn.on('pointerdown', () => this.toggleMute());
        this.muteBtn = btn;
        this.uiLayer.addChild(btn);
    }

    // ---------- 开始界面 ----------
    createStartScreen() {
        const ov = this.makeOverlay(0.25);
        const c = ov.content;
        const custom = this.customWords;
        const W = 560, H = custom ? 300 : 440;
        ov.w = W + 40; ov.h = H + 40;

        const panel = new PIXI.Graphics();
        this.drawPanel(panel, W, H);
        c.addChild(panel);

        const title = new PIXI.Text('打字过河', textStyle(64, 0xFF8A00, {
            stroke: 0xFFFFFF, strokeThickness: 8,
            dropShadow: true, dropShadowColor: 0xC56A00, dropShadowDistance: 4, dropShadowBlur: 0, dropShadowAngle: Math.PI / 2
        }));
        title.anchor.set(0.5);
        title.y = -H / 2 + 72;
        c.addChild(title);

        const sub = new PIXI.Text('帮小鸭子打出单词，一路跳过小河！', textStyle(22, 0x5A6B7D, { fontWeight: 'normal' }));
        sub.anchor.set(0.5);
        sub.y = -H / 2 + 138;
        c.addChild(sub);

        this.levelCards = [];
        if (!custom) {
            DUCK_LEVELS.forEach((L, i) => {
                const card = new PIXI.Container();
                const g = new PIXI.Graphics();
                const num = new PIXI.Text(String(i + 1), textStyle(44, 0x37474F));
                num.anchor.set(0.5);
                num.y = -24;
                const name = new PIXI.Text(L.short, textStyle(20, 0x607D8B));
                name.anchor.set(0.5);
                name.y = 14;
                const stars = new PIXI.Graphics();
                card.addChild(g, num, name, stars);
                card.x = (i - 1) * 168;
                card.y = 30;
                card.eventMode = 'static';
                card.cursor = 'pointer';
                card.on('pointerover', () => this.selectLevel(i));
                card.on('pointerdown', () => { this.selectLevel(i); this.startGame(); });
                c.addChild(card);
                this.levelCards.push({ card, g, stars, i });
            });
            this.refreshLevelCards();
        }

        this.startHint = new PIXI.Text(custom ? '按 空格 开始' : '← → 选关      空格 开始', textStyle(26, 0x2E7D32));
        this.startHint.anchor.set(0.5);
        this.startHint.y = H / 2 - 46;
        c.addChild(this.startHint);

        this.startOverlay = ov;
    }

    refreshLevelCards() {
        (this.levelCards || []).forEach(({ card, g, stars, i }) => {
            const sel = i === this.levelIndex;
            g.clear();
            g.lineStyle(0);
            g.beginFill(0x000000, 0.12).drawRoundedRect(-75, -56, 150, 124, 22).endFill();
            g.lineStyle(sel ? 5 : 3, sel ? 0xFF8A00 : 0xDDE3EA);
            g.beginFill(sel ? 0xFFF1D6 : 0xFFFFFF).drawRoundedRect(-75, -62, 150, 124, 22).endFill();
            const best = bestStars(i);
            stars.clear();
            for (let k = 0; k < 3; k++) {
                stars.beginFill(k < best ? 0xFFC107 : 0xD5DBE1);
                drawStar(stars, (k - 1) * 28, 42, 12, 5.5);
                stars.endFill();
            }
            card.scale.set(sel ? 1.06 : 1);
        });
    }

    selectLevel(i) {
        if (this.gameState !== 'START' || this.customWords) return;
        i = (i + DUCK_LEVELS.length) % DUCK_LEVELS.length;
        if (i === this.levelIndex) return;
        this.levelIndex = i;
        this.applyLevel();
        sessionStorage.setItem('duckLevel', String(i));
        this.tone(660, 0.08, 'triangle', 0.08);
        this.refreshLevelCards();
    }

    // ---------- 游戏中界面 ----------
    createHud() {
        const hud = new PIXI.Container();
        const W = 380;
        const g = new PIXI.Graphics();
        g.beginFill(0x000000, 0.12).drawRoundedRect(16, 20, W, 78, 20).endFill();
        g.beginFill(0xFFFFFF, 0.93).drawRoundedRect(16, 16, W, 78, 20).endFill();
        hud.addChild(g);

        this.hudLevel = new PIXI.Text(this.levelName || '打字过河', textStyle(20, 0x37474F));
        this.hudLevel.x = 34;
        this.hudLevel.y = 26;
        this.hudErr = new PIXI.Text('', textStyle(18, 0xE57373));
        this.hudErr.y = 28;
        this.hudW = W;

        const barBg = new PIXI.Graphics();
        barBg.beginFill(0xE3E8EE).drawRoundedRect(34, 62, 260, 16, 8).endFill();
        this.hudBar = new PIXI.Graphics();
        this.hudBarShown = 0;
        this.hudBarTarget = 0;
        this.hudProg = new PIXI.Text('', textStyle(18, 0x607D8B));
        this.hudProg.x = 306;
        this.hudProg.y = 58;

        hud.addChild(this.hudLevel, this.hudErr, barBg, this.hudBar, this.hudProg);
        this.uiLayer.addChildAt(hud, 0);
        this.hud = hud;
        this.updateHud();
    }

    updateHud() {
        if (!this.hud) return;
        const n = this.words.length;
        const done = Math.min(this.currentWordIndex, n);
        this.hudProg.text = `${done}/${n}`;
        this.hudBarTarget = n ? done / n : 0;
        this.hudErr.text = `打错 ${this.errorCount}`;
        this.hudErr.x = 16 + this.hudW - 18 - this.hudErr.width;
    }

    drawHudBar() {
        if (!this.hudBar) return;
        this.hudBarShown += (this.hudBarTarget - this.hudBarShown) * 0.12;
        const w = 260 * this.hudBarShown;
        this.hudBar.clear();
        if (w > 1) this.hudBar.beginFill(0x66D17A).drawRoundedRect(34, 62, Math.max(16, w), 16, 8).endFill();
    }

    createKeyHint() {
        const c = new PIXI.Container();
        const label = new PIXI.Text('下一个键', textStyle(16, 0x37474F, { stroke: 0xFFFFFF, strokeThickness: 4 }));
        label.anchor.set(0.5, 0);
        label.y = 14;
        const cap = new PIXI.Container();
        cap.y = 82;
        const g = new PIXI.Graphics();
        const letter = new PIXI.Text('', textStyle(46, 0x37474F));
        letter.anchor.set(0.5);
        letter.y = -4;
        cap.addChild(g, letter);
        c.addChild(label, cap);
        this.uiLayer.addChildAt(c, 0);
        this.keyHint = c;
        this.keyCap = { cap, g, letter, baseY: cap.y };
        this.drawKeyCap(false);
        this.layoutUI();
    }

    drawKeyCap(wrong) {
        const { g, letter } = this.keyCap;
        g.clear();
        g.lineStyle(0);
        g.beginFill(wrong ? 0xB23A3A : 0x9AA5B1).drawRoundedRect(-38, -34, 76, 76, 16).endFill();
        g.lineStyle(3, wrong ? 0xD84343 : 0xCFD8DC);
        g.beginFill(wrong ? 0xFF7070 : 0xFFFFFF).drawRoundedRect(-38, -40, 76, 72, 16).endFill();
        letter.style.fill = wrong ? 0xFFFFFF : 0x37474F;
    }

    updateKeyHint() {
        if (!this.keyHint) return;
        const b = this.blocks[this.currentWordIndex];
        if (!b || this.gameState !== 'PLAYING') {
            this.keyHint.visible = false;
            return;
        }
        this.keyHint.visible = true;
        this.keyCap.letter.text = b.word[this.currentCharIndex] || '';
    }

    pressKeyCap() {
        const k = this.keyCap;
        if (!k) return;
        this.tween(160, p => { k.cap.y = k.baseY + 6 * (1 - p); }, null, Ease.outQuad);
    }

    // ---------- 键盘 ----------
    setupKeyboardListeners() {
        window.addEventListener('keydown', (e) => {
            this.resumeAudio();
            if (this.gameState === 'START') {
                if (e.code === 'Space' || e.key === 'Enter') {
                    e.preventDefault();
                    this.startGame();
                } else if (e.key === 'ArrowLeft') {
                    this.selectLevel(this.levelIndex - 1);
                } else if (e.key === 'ArrowRight') {
                    this.selectLevel(this.levelIndex + 1);
                } else if (/^[1-9]$/.test(e.key) && +e.key <= DUCK_LEVELS.length) {
                    this.selectLevel(+e.key - 1);
                }
            } else if (this.gameState === 'PLAYING') {
                if (e.key === 'Backspace') {
                    e.preventDefault();
                    if (this.currentCharIndex > 0 && !this.isWaitingForReset) {
                        this.currentCharIndex--;
                        this.currentInput = this.currentInput.slice(0, -1);
                        this.refreshWordTiles(this.blocks[this.currentWordIndex], true);
                        this.updateKeyHint();
                    }
                } else if (e.key === ' ') {
                    e.preventDefault(); // 单词里没有空格，按空格不算错
                } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !this.isWaitingForReset) {
                    this.checkCharacter(e.key);
                }
            } else if (this.gameState === 'END' && this.endActions) {
                if (e.key === 'Enter' || e.code === 'Space') {
                    e.preventDefault();
                    this.endActions.next();
                }
            }
        });
    }

    // ---------- 开局 ----------
    startGame() {
        if (this.gameState !== 'START') return;
        this.gameState = 'PLAYING';
        this.resumeAudio();
        if (this.startOverlay) {
            this.removeOverlay(this.startOverlay);
            this.startOverlay = null;
            this.startHint = null;
            this.levelCards = [];
        }
        this.createHud();
        this.createKeyHint();
        this.gameStartTime = Date.now();
        if (this.sounds.bgm) this.bgmSource = this.playSound(this.sounds.bgm, true, 0.5);

        this.createGameElements();
        this.setActiveWord(true);
        this.updateHud();
        this.updateKeyHint();
    }

    makeTile(char) {
        const container = new PIXI.Container();
        const bg = new PIXI.Graphics();
        const text = new PIXI.Text(char, textStyle(32, 0x37474F));
        text.anchor.set(0.5);
        text.y = -2;
        container.addChild(bg, text);
        return { container, bg, text, char, state: '', busy: false, baseX: 0 };
    }

    drawTile(tile, state) {
        if (tile.state === state) return;
        tile.state = state;
        const [fill, border, ink] = TILE_COLORS[state];
        const g = tile.bg;
        g.clear();
        g.lineStyle(0);
        g.beginFill(0x000000, 0.18).drawRoundedRect(-TILE_W / 2, -TILE_H / 2 + 4, TILE_W, TILE_H, 11).endFill();
        g.lineStyle(state === 'current' ? 4 : 2, border);
        g.beginFill(fill).drawRoundedRect(-TILE_W / 2, -TILE_H / 2, TILE_W, TILE_H, 11).endFill();
        tile.text.style.fill = ink;
    }

    refreshWordTiles(b, isCurrent) {
        if (!b) return;
        b.tiles.forEach((tile, i) => {
            let st = 'idle';
            if (isCurrent) st = i < this.currentCharIndex ? 'done' : (i === this.currentCharIndex ? 'current' : 'idle');
            this.drawTile(tile, st);
            if (st !== 'current' && !tile.busy) tile.container.scale.set(1);
        });
    }

    createGameElements() {
        this.words.forEach((word, index) => {
            const block = new PIXI.Sprite(PIXI.Assets.get(index % 4 === 1 ? 'block4' : 'block2'));
            block.width = 300;
            block.height = 75;
            block.x = 630 + index * 400;
            const baseY = this.app.screen.height - 300 + Math.floor(Math.random() * 101) - 50;
            block.y = baseY;
            this.blockLayer.addChild(block);

            const wordContainer = new PIXI.Container();
            wordContainer.x = block.x + block.width / 2;
            this.blockLayer.addChild(wordContainer);

            const totalW = word.length * TILE_W + (word.length - 1) * TILE_GAP;
            const tiles = word.split('').map((char, i) => {
                const tile = this.makeTile(char);
                tile.baseX = -totalW / 2 + i * (TILE_W + TILE_GAP) + TILE_W / 2;
                tile.container.x = tile.baseX;
                this.drawTile(tile, 'idle');
                wordContainer.addChild(tile.container);
                return tile;
            });

            this.blocks.push({ block, wordContainer, word, tiles, baseY, phase: Math.random() * Math.PI * 2, dip: 0, done: false });

            if (index === this.words.length - 1) this.lastBlockX = block.x + block.width;
        });
    }

    // 当前单词放大、其他单词变淡
    setActiveWord(instant) {
        this.blocks.forEach((b, i) => {
            if (b.done) return;
            const active = i === this.currentWordIndex;
            const toS = active ? 1.12 : 0.88, toA = active ? 1 : 0.55;
            const wc = b.wordContainer;
            if (instant) {
                wc.scale.set(toS);
                wc.alpha = toA;
            } else {
                const fromS = wc.scale.x, fromA = wc.alpha;
                this.tween(260, p => {
                    wc.scale.set(fromS + (toS - fromS) * p);
                    wc.alpha = fromA + (toA - fromA) * p;
                }, null, Ease.outBack);
            }
            this.refreshWordTiles(b, active);
        });
    }

    // ---------- 打字判定 ----------
    checkCharacter(inputChar) {
        const b = this.blocks[this.currentWordIndex];
        if (!b) return;
        const word = b.word;
        if (this.currentCharIndex >= word.length) return;
        const tile = b.tiles[this.currentCharIndex];

        // 不区分大小写：打 a 也能过 A，小孩不用一直按 Shift
        if (inputChar.toLowerCase() === word[this.currentCharIndex].toLowerCase()) {
            this.correctCount++;
            this.drawTile(tile, 'done');
            this.popTile(tile, 1.35);
            this.tone(620 + this.currentCharIndex * 90, 0.09, 'triangle', 0.1);
            const p = this.fxLayer.toLocal(tile.container.getGlobalPosition());
            this.burst(this.fxLayer, p.x, p.y, { count: 7, colors: [0xFFE066, 0xFFFFFF, 0x9BE7A8], speed: [1.5, 4], life: [350, 600], size: [2, 4], gravity: 0.08 });
            this.pressKeyCap();
            if (this.duck3d) this.duck3d.nod();

            this.currentInput += inputChar;
            this.currentCharIndex++;
            if (this.currentCharIndex === word.length) {
                this.completeWord();
            } else {
                this.drawTile(b.tiles[this.currentCharIndex], 'current');
                this.updateKeyHint();
            }
        } else {
            this.errorCount++;
            this.combo = 0;
            this.updateHud();
            if (this.sounds.miss) this.playSound(this.sounds.miss);

            this.drawTile(tile, 'wrong');
            this.shakeTile(tile);
            if (this.duck3d) this.duck3d.shake();
            if (this.keyCap) this.drawKeyCap(true);
            this.isWaitingForReset = true;
            // 用 setTimeout：就算画面卡顿，输入也会按时解锁
            setTimeout(() => {
                if (tile.state === 'wrong') this.drawTile(tile, 'current');
                if (this.keyCap) this.drawKeyCap(false);
                this.isWaitingForReset = false;
            }, 450);
        }
    }

    popTile(tile, peak) {
        tile.busy = true;
        this.tween(280, p => {
            tile.container.scale.set(1 + (peak - 1) * Math.sin(p * Math.PI));
        }, () => { tile.busy = false; tile.container.scale.set(1); }, Ease.outQuad);
    }

    shakeTile(tile) {
        tile.busy = true;
        tile.container.scale.set(1);
        this.tween(320, p => {
            tile.container.x = tile.baseX + Math.sin(p * Math.PI * 6) * 7 * (1 - p);
        }, () => { tile.busy = false; tile.container.x = tile.baseX; }, Ease.linear);
    }

    completeWord() {
        const b = this.blocks[this.currentWordIndex];
        this.combo++;
        this.bestCombo = Math.max(this.bestCombo, this.combo);
        this.tone(784, 0.12, 'sine', 0.14);
        this.tone(1047, 0.2, 'sine', 0.14, 0.09);

        this.currentWordIndex++;
        this.currentCharIndex = 0;
        this.currentInput = '';
        b.done = true;
        this.updateHud();
        this.setActiveWord(false);
        this.updateKeyHint();

        // 单词一个个跳一下，然后往上飘走
        b.tiles.forEach((tile, i) => this.wait(i * 50, () => this.popTile(tile, 1.25)));
        this.wait(200 + b.tiles.length * 50, () => {
            const wc = b.wordContainer;
            const s0 = wc.scale.x;
            this.tween(380, p => {
                wc.alpha = 1 - p;
                wc.pivot.y = p * 40;
                wc.scale.set(s0 * (1 + p * 0.2));
            }, () => { wc.visible = false; }, Ease.outQuad);
        });

        const cx = b.block.x + 150, cy = b.block.y - 42;
        this.burst(this.fxLayer, cx, cy, { count: 22, colors: [0xFFD54F, 0xFF8A65, 0x81C784, 0x64B5F6], speed: [2, 7], life: [600, 1000], size: [5, 9], shape: 'star', gravity: 0.12 });
        const praise = PRAISE[Math.min(this.combo - 1, PRAISE.length - 1)];
        this.floatText(this.combo >= 2 ? `${praise} 连对 ${this.combo}` : praise, cx, cy - 70);

        const isLast = this.currentWordIndex >= this.blocks.length;
        this.wait(180, () => {
            this.jumpQueue.push({ block: b });
            if (isLast) this.jumpQueue.push({ end: true });
            this.runJumpQueue();
        });
    }

    floatText(str, x, y) {
        const t = new PIXI.Text(str, textStyle(34, 0xFF8A00, { stroke: 0xFFFFFF, strokeThickness: 7 }));
        t.anchor.set(0.5);
        t.x = x;
        t.y = y;
        t.scale.set(0.3);
        this.fxLayer.addChild(t);
        this.tween(1000, p => {
            t.y = y - 60 * p;
            t.scale.set(p < 0.25 ? 0.3 + Ease.outBack(p / 0.25) * 0.7 : 1);
            t.alpha = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
        }, () => t.destroy(), Ease.linear);
    }

    // ---------- 鸭子跳 ----------
    // 打得快时把跳跃排队，一次只跳一段
    runJumpQueue() {
        if (this.isJumping || !this.jumpQueue.length) return;
        const target = this.jumpQueue.shift();
        if (target.end) {
            this.jumpTo(() => this.endSpot, () => this.onReachEnd());
        } else {
            const b = target.block;
            this.jumpTo(() => ({ x: b.block.x + 150, y: b.block.y + 8 }), () => {
                this.standingBlock = b;
                this.tween(600, p => { b.dip = 12 * (1 - p); }, () => { b.dip = 0; }, Ease.outElastic);
                if (this.isFirstJump) this.isFirstJump = false;
                this.runJumpQueue();
            });
        }
    }

    jumpTo(getTarget, done) {
        this.isJumping = true;
        this.hasStartedJumping = true;
        this.standingBlock = null;
        if (this.sounds.jump) this.playSound(this.sounds.jump);

        const duck = this.duck;
        this.duckPlay('jump');

        const sx = duck.x, sy = duck.y;
        this.tween(780, p => {
            const tg = getTarget();
            const h = 110 + Math.max(0, sy - tg.y) * 0.4;
            duck.x = sx + (tg.x - sx) * p;
            duck.y = sy + (tg.y - sy) * p - Math.sin(p * Math.PI) * h;
            this.duckFloorY = sy + (tg.y - sy) * p; // 影子沿直线走
            if (this.duck3d) this.duck3d.setJumpProgress(p);
        }, () => {
            const tg = getTarget();
            duck.x = tg.x;
            duck.y = tg.y;
            this.duckFloorY = tg.y;
            this.duckPlay('idle');
            this.isJumping = false;
            this.landSquash();
            this.burst(this.fxLayer, duck.x, duck.y - 4, { count: 10, colors: [0xFFFFFF, 0xEDE6D6], speed: [1, 3], life: [350, 600], size: [4, 8], gravity: 0.03, angle: -Math.PI / 2, spread: Math.PI });
            done && done();
        }, Ease.linear);
    }

    landSquash() {
        if (this.duck3d) return; // 3D 鸭子自己用弹簧压扁回弹
        const duck = this.duck, base = this.duckBase;
        this.tween(420, p => {
            duck.scale.x = base.x * (1.18 - 0.18 * p);
            duck.scale.y = base.y * (0.8 + 0.2 * p);
        }, () => { duck.scale.set(base.x, base.y); }, Ease.outElastic);
    }

    onReachEnd() {
        if (this.bgmSource) {
            try { this.bgmSource.stop(); } catch (e) { /* 已停 */ }
        }
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.28, 'triangle', 0.14, i * 0.12));
        this.burst(this.fxLayer, this.duck.x, this.duck.y - 80, { count: 40, colors: [0xFFD54F, 0xFF8A65, 0x81C784, 0x64B5F6, 0xBA68C8], speed: [3, 9], life: [800, 1300], size: [5, 10], shape: 'star', gravity: 0.15 });
        // 鸭子开心地原地蹦两下（3D 鸭子还会转一圈、张嘴叫）
        if (this.duck3d) this.duck3d.celebrate();
        const duck = this.duck, y0 = duck.y;
        this.tween(700, p => { duck.y = y0 - Math.abs(Math.sin(p * Math.PI * 2)) * 40; }, () => { duck.y = y0; }, Ease.linear);
        this.wait(900, () => this.endGame());
    }

    // ---------- 结算 ----------
    endGame() {
        if (this.gameState === 'END') return;
        this.gameState = 'END';
        this.updateKeyHint();

        const gameDuration = (Date.now() - this.gameStartTime) / 1000;
        const totalKeys = this.correctCount + this.errorCount;
        const accuracy = totalKeys ? Math.round(this.correctCount / totalKeys * 100) : 100;
        const speed = Math.round(this.words.length * 60 / gameDuration);
        window.parent.postMessage({ eventName: 'submitGame', data: { speed, accuracy, duration: gameDuration } }, '*');

        const stars = accuracy >= 95 ? 3 : accuracy >= 80 ? 2 : 1;
        let newRecord = false;
        if (!this.customWords) {
            const prev = bestStars(this.levelIndex);
            if (stars > prev) {
                storeSet('duckStars_' + this.levelIndex, String(stars));
                newRecord = prev > 0;
            }
        }

        const ov = this.makeOverlay(0.45);
        const c = ov.content;
        const W = 580, H = 460;
        ov.w = W + 40; ov.h = H + 40;
        this.layoutUI();

        const panel = new PIXI.Graphics();
        this.drawPanel(panel, W, H);
        c.addChild(panel);

        // 弹窗弹出来
        c.alpha = 0;
        const s = c.scale.x;
        this.tween(380, p => { c.alpha = Math.min(1, p * 2); c.scale.set(s * (0.6 + 0.4 * p)); }, () => this.layoutUI(), Ease.outBack);

        const title = new PIXI.Text('过河成功！', textStyle(52, 0xFF8A00, {
            stroke: 0xFFFFFF, strokeThickness: 8,
            dropShadow: true, dropShadowColor: 0xC56A00, dropShadowDistance: 4, dropShadowBlur: 0, dropShadowAngle: Math.PI / 2
        }));
        title.anchor.set(0.5);
        title.y = -H / 2 + 62;
        c.addChild(title);

        // 三颗星，按顺序点亮
        for (let k = 0; k < 3; k++) {
            const x = (k - 1) * 96, y = -H / 2 + 158;
            const base = new PIXI.Graphics();
            base.beginFill(0xE3E8EE);
            drawStar(base, x, y, 42, 19);
            base.endFill();
            c.addChild(base);
            if (k < stars) {
                const star = new PIXI.Graphics();
                star.lineStyle(4, 0xE6A100);
                star.beginFill(0xFFC93C);
                drawStar(star, 0, 0, 42, 19);
                star.endFill();
                star.x = x;
                star.y = y;
                star.scale.set(0);
                c.addChild(star);
                this.wait(400 + k * 260, () => {
                    this.tone(880 + k * 220, 0.18, 'triangle', 0.13);
                    this.tween(380, p => star.scale.set(p), null, Ease.outBack);
                });
            }
        }

        if (newRecord) {
            const badge = new PIXI.Text('新纪录！', textStyle(26, 0xFFFFFF, { stroke: 0xE53935, strokeThickness: 6 }));
            badge.anchor.set(0.5);
            badge.x = W / 2 - 78;
            badge.y = -H / 2 + 40;
            badge.rotation = 0.22;
            badge.scale.set(0);
            c.addChild(badge);
            this.wait(400 + stars * 260, () => this.tween(400, p => badge.scale.set(p), null, Ease.outBack));
        }

        // 成绩：正确率 / 用时 / 打错
        [['正确率', `${accuracy}%`], ['用时', `${gameDuration.toFixed(1)} 秒`], ['打错', `${this.errorCount} 次`]].forEach(([label, value], i) => {
            const x = (i - 1) * 170;
            const v = new PIXI.Text(value, textStyle(34, 0x37474F));
            v.anchor.set(0.5);
            v.x = x;
            v.y = 20;
            const l = new PIXI.Text(label, textStyle(18, 0x90A4AE, { fontWeight: 'normal' }));
            l.anchor.set(0.5);
            l.x = x;
            l.y = 58;
            c.addChild(v, l);
        });

        const createButton = (text, x, onClick) => {
            const button = new PIXI.Container();
            const normalTexture = PIXI.Assets.get('btn_normal');
            const hoverTexture = PIXI.Assets.get('btn_hover');
            const bg = new PIXI.Sprite(normalTexture);
            bg.width = 200;
            bg.height = 70;
            bg.anchor.set(0.5);
            const label = new PIXI.Text(text, textStyle(28, 0xFFFFFF));
            label.anchor.set(0.5);
            button.addChild(bg, label);
            button.x = x;
            button.y = H / 2 - 92;
            button.eventMode = 'static';
            button.cursor = 'pointer';
            button.on('pointerover', () => { bg.texture = hoverTexture; button.scale.set(1.05); });
            button.on('pointerout', () => { bg.texture = normalTexture; button.scale.set(1); });
            button.on('pointerdown', onClick);
            c.addChild(button);
        };

        const retry = () => {
            sessionStorage.setItem('duckLevel', String(this.levelIndex));
            window.location.reload();
        };
        const isLastLevel = this.levelIndex >= DUCK_LEVELS.length - 1;
        const next = () => {
            sessionStorage.setItem('duckLevel', String(isLastLevel ? 0 : this.levelIndex + 1));
            window.location.reload();
        };

        let hint;
        if (this.customWords) {
            createButton('再玩一次', 0, retry);
            this.endActions = { next: retry };
            hint = '回车 = 再玩一次';
        } else {
            createButton('再试一次', -120, retry);
            createButton(isLastLevel ? '从头再来' : '下一关', 120, next);
            this.endActions = { next };
            hint = isLastLevel ? '回车 = 从头再来' : '回车 = 下一关';
        }
        const hintText = new PIXI.Text(hint, textStyle(16, 0x90A4AE, { fontWeight: 'normal' }));
        hintText.anchor.set(0.5);
        hintText.y = H / 2 - 34;
        c.addChild(hintText);

        // 屏幕上方撒彩带
        const w = this.app.screen.width;
        for (let k = 0; k < 4; k++) {
            this.wait(k * 180, () => this.burst(this.uiLayer, rand(w * 0.15, w * 0.85), -10, {
                count: 30, colors: [0xFFD54F, 0xFF8A65, 0x81C784, 0x64B5F6, 0xBA68C8, 0xF06292],
                speed: [2, 6], life: [1800, 2600], size: [5, 8], shape: 'rect', gravity: 0.08,
                angle: Math.PI / 2, spread: Math.PI * 0.8
            }));
        }
    }

    // ---------- 动画工具 ----------
    tween(ms, update, done, ease = Ease.outQuad) {
        const tw = { t: 0, ms, update, done, ease };
        this.tweens.push(tw);
        return tw;
    }

    wait(ms, fn) {
        return this.tween(ms, () => {}, fn, Ease.linear);
    }

    stepTweens(dt) {
        const list = this.tweens;
        this.tweens = [];
        const keep = [];
        list.forEach(tw => {
            tw.t += dt;
            const p = Math.min(1, tw.t / tw.ms);
            tw.update(tw.ease(p), p);
            if (p >= 1) {
                if (tw.done) tw.done();
            } else {
                keep.push(tw);
            }
        });
        // done 里新加的 tween 已经进了 this.tweens，接在后面
        this.tweens = keep.concat(this.tweens);
    }

    burst(layer, x, y, o) {
        const count = o.count || 10;
        const spread = o.spread !== undefined ? o.spread : Math.PI * 2;
        const angle = o.angle !== undefined ? o.angle : -Math.PI / 2;
        for (let i = 0; i < count; i++) {
            const g = new PIXI.Graphics();
            const color = o.colors[Math.floor(Math.random() * o.colors.length)];
            const r = rand(o.size[0], o.size[1]);
            g.beginFill(color);
            if (o.shape === 'star') drawStar(g, 0, 0, r, r * 0.45);
            else if (o.shape === 'rect') g.drawRect(-r, -r / 2, r * 2, r);
            else g.drawCircle(0, 0, r);
            g.endFill();
            g.x = x;
            g.y = y;
            const a = angle + (Math.random() - 0.5) * spread;
            const sp = rand(o.speed[0], o.speed[1]);
            const life = rand(o.life[0], o.life[1]);
            layer.addChild(g);
            this.particles.push({ g, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, gravity: o.gravity || 0, life, max: life, spin: rand(-0.2, 0.2) });
        }
    }

    stepParticles(dt) {
        const k = dt / 16.67;
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.vy += p.gravity * k;
            p.vx *= 0.99;
            p.g.x += p.vx * k;
            p.g.y += p.vy * k;
            p.g.rotation += p.spin * k;
            p.life -= dt;
            p.g.alpha = Math.min(1, p.life / (p.max * 0.4));
            if (p.life <= 0) {
                p.g.destroy();
                this.particles.splice(i, 1);
            }
        }
    }

    // ---------- 每帧 ----------
    update() {
        const dt = Math.min(this.app.ticker.deltaMS, 50);
        this.elapsed += dt;
        const s = this.elapsed / 1000;

        this.stepTweens(dt);
        this.stepParticles(dt);

        // 水面一直流动
        if (this.water) this.water.tilePosition.x -= dt * 0.03;

        // 方块轻轻浮动，单词跟着方块
        this.blocks.forEach(b => {
            b.block.y = b.baseY + Math.sin(s * 1.6 + b.phase) * 4 + b.dip;
            b.wordContainer.y = b.block.y - 42;
        });
        if (this.standingBlock && !this.isJumping) {
            this.duck.y = this.standingBlock.block.y + 8;
            this.duckFloorY = this.duck.y;
        }

        // 影子跟着鸭子
        if (this.duckShadow && this.duck) {
            const air = Math.max(0, this.duckFloorY - this.duck.y);
            const k = Math.max(0.35, 1 - air / 220);
            this.duckShadow.x = this.duck.x + 4;
            this.duckShadow.y = this.duckFloorY - 2;
            this.duckShadow.scale.set(k);
            this.duckShadow.alpha = k;
        }

        // 3D 鸭子每帧重画，再把画布更新到贴图上
        if (this.duck3d) {
            this.duck3d.update(dt / 1000);
            this.duckTex.baseTexture.update();
        }

        // 当前要打的字母一呼一吸
        if (this.gameState === 'PLAYING') {
            const cur = this.blocks[this.currentWordIndex];
            const tile = cur && cur.tiles[this.currentCharIndex];
            if (tile && tile.state === 'current' && !tile.busy) tile.container.scale.set(1 + Math.sin(s * 8) * 0.07);
        }

        if (this.startHint) this.startHint.alpha = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(s * 4));
        this.drawHudBar();
        this.updateCamera();
    }

    updateCamera() {
        if (this.gameState !== 'PLAYING' || !this.hasStartedJumping) return;

        const duckScreenX = this.duck.x - 50 + this.gameContainer.x;
        const oneThirdScreen = this.app.screen.width / 3;

        // 只有当鸭子位置超过屏幕1/3时才移动相机
        if (duckScreenX > oneThirdScreen) {
            const lastBlockScreenX = this.lastBlockX + this.gameContainer.x;
            const isNearEnd = lastBlockScreenX <= this.app.screen.width + 100;
            const targetX = isNearEnd
                ? -(this.lastBlockX - this.app.screen.width + 300)
                : -(this.duck.x - 50) + oneThirdScreen;

            this.cameraTargetX = targetX;
            const lerp = this.isFirstJump ? 0.05 : 0.1;
            this.gameContainer.x += (this.cameraTargetX - this.gameContainer.x) * lerp;
            this.background.tilePosition.x = -this.gameContainer.x * 0.5; // 视差
        }
    }
}

// 启动游戏
window.addEventListener('load', function () {
    const container = document.getElementById('game-container');
    if (container) {
        container.setAttribute('tabindex', '0');
        container.style.outline = 'none';
        container.focus();
    }
    document.body.style.margin = '0';
    document.body.style.padding = '0';
    document.body.style.overflow = 'hidden';

    window.duckGame = new DuckJumpGame();
});
