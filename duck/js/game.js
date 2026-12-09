// 分级词表：一关一次过河，从短单词到长单词，全部小写
const DUCK_LEVELS = [
    { name: '第 1 关 · 短单词', words: ['cat', 'dog', 'sun', 'hat', 'pen', 'cup', 'box', 'fox'] },
    { name: '第 2 关 · 四字母', words: ['fish', 'bird', 'jump', 'milk', 'tree', 'star', 'frog', 'cake'] },
    { name: '第 3 关 · 长单词', words: ['apple', 'water', 'happy', 'tiger', 'green', 'music', 'smile', 'duck'] }
];

class DuckJumpGame {
    constructor() {
        // 获取窗口大小
        const windowWidth = window.innerWidth;
        const windowHeight = window.innerHeight;

        this.app = new PIXI.Application({
            width: windowWidth,
            height: windowHeight,
            backgroundColor: 0x87CEEB,
            resizeTo: window, // 自动调整大小以适应窗口
        });

        document.getElementById('game-container').appendChild(this.app.view);
        
        // 设置画布样式
        this.app.view.style.position = 'absolute';
        this.app.view.style.left = '0';
        this.app.view.style.top = '0';
        
        // 创建游戏容器，用于实现摄像机效果
        this.gameContainer = new PIXI.Container();
        this.app.stage.addChild(this.gameContainer);
        
        this.gameState = 'START'; // START, PLAYING, END

        // 读取当前关卡（用 sessionStorage 在"下一关/再试一次"之间传递）
        let lv = parseInt(sessionStorage.getItem('duckLevel') || '0', 10);
        if (isNaN(lv) || lv < 0 || lv >= DUCK_LEVELS.length) lv = 0;
        this.levelIndex = lv;
        this.levelName = DUCK_LEVELS[lv].name;
        this.words = DUCK_LEVELS[lv].words.slice();

        // 成绩统计
        this.correctCount = 0;
        this.errorCount = 0;

        this.currentWordIndex = 0;
        this.currentCharIndex = 0; // 当前正在输入的字符位置
        this.currentInput = '';
        this.blocks = [];
        this.characterStates = []; // 存储每个字符的状态和显示对象
        this.isWaitingForReset = false; // 是否正在等待错误字符重置
        this.hasStartedJumping = false; // 添加标记来追踪鸭子是否开始跳跃
        this.cameraTargetX = 0; // 添加相机目标位置
        this.isFirstJump = true; // 添加第一次跳跃标记
        this.gameStartTime = 0;
        
        // 音效系统
        this.sounds = {
            bgm: null,
            jump: null,
            miss: null
        };

        // 创建音频上下文
        this.audioContext = new (window.AudioContext || window.webkitAudioContext)();

        // 监听窗口大小变化
        window.addEventListener('resize', this.onResize.bind(this));

        // 监听消息
        window.addEventListener('message', this.handleMessage.bind(this));


        
        this.loadAssets();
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
        }
        this.setup();
    }

    postMessageToParent(eventName, data) {
        const message = {
            eventName,
            data
        };
        window.parent.postMessage(JSON.stringify(message), '*');
    }


    onResize() {
        // 背景宽度要保持整关的宽度，只更新高度（之前错写成一屏宽，一缩放就塌）
        if (this.background) {
            this.background.width = this.worldWidth || window.innerWidth;
            this.background.height = window.innerHeight;
        }
        // 更新水面位置
        if (this.water) {
            this.water.width = this.worldWidth || window.innerWidth;
            this.water.y = window.innerHeight - 50;
        }
    }

    async loadSound(url) {
        try {
            const response = await fetch(url);
            const arrayBuffer = await response.arrayBuffer();
            const audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer);
            return audioBuffer;
        } catch (error) {
            console.error('Error loading sound:', error);
            return null;
        }
    }

    playSound(audioBuffer, loop = false) {
        if (!audioBuffer || !this.audioContext) return;
        
        const source = this.audioContext.createBufferSource();
        source.buffer = audioBuffer;
        source.loop = loop;
        source.connect(this.audioContext.destination);
        source.start(0);
        return source;
    }

    async loadAssets() {
        // 加载所有需要的资源
        const manifest = {
            bundles: [{
                name: 'game-bundle',
                assets: [
                    {
                        name: 'background',
                        srcs: 'assets/Images/happjumpbg.png'
                    },
                    {
                        name: 'cloud',
                        srcs: 'assets/Images/clound.png'
                    },
                    {
                        name: 'tree',
                        srcs: 'assets/Images/tree.png'
                    },
                    {
                        name: 'panel_bg',
                        srcs: 'assets/Images/panel_bg.png'
                    },
                    {
                        name: 'btn_normal',
                        srcs: 'assets/Images/btn_normal.png'
                    },
                    {
                        name: 'btn_hover',
                        srcs: 'assets/Images/btn_hove.png'
                    },
                    // 加载鸭子空闲状态的序列帧
                    ...[...Array(8)].map((_, i) => ({
                        name: `duck_idle_${(i + 1).toString().padStart(2, '0')}`,
                        srcs: `assets/Images/duck/idle/duck_idle_${(i + 1).toString().padStart(2, '0')}.png`
                    })),
                    // 加载鸭子跳跃状态的序列帧
                    ...[...Array(12)].map((_, i) => ({
                        name: `duck_jump_${(i + 1).toString().padStart(2, '0')}`,
                        srcs: `assets/Images/duck/jump/duck_jump_${(i + 1).toString().padStart(2, '0')}.png`
                    })),
                    {
                        name: 'block1',
                        srcs: 'assets/Images/block_1.png'
                    },
                    {
                        name: 'block2',
                        srcs: 'assets/Images/block_2.png'
                    },
                    {
                        name: 'block3',
                        srcs: 'assets/Images/block_3.png'
                    },
                    {
                        name: 'block4',
                        srcs: 'assets/Images/block_4.png'
                    },
                    {
                        name: 'bridge',
                        srcs: 'assets/Images/bridge.png'
                    },
                    {
                        name: 'water',
                        srcs: 'assets/Images/water.png'
                    },
                    {
                        name: 'start_point',
                        srcs: 'assets/Images/start_point.png'
                    }
                ]
            }]
        };

        // 初始化资源加载器
        await PIXI.Assets.init({ manifest });

        try {
            // 加载资源包
            const bundle = await PIXI.Assets.loadBundle('game-bundle', (progress) => {
                console.log(`Loading progress: ${Math.round(progress * 100)}%`);
            });
            
            // 加载音效
            await this.initSounds();

            if (window.parent && window.parent !== window) {
                // 被平台嵌入：告诉父窗口准备好了，等它发 onBoot
                window.parent.postMessage({ eventName: 'onReady' }, '*');
            } else {
                // 单机直接打开：自己启动
                this.setup();
            }
        } catch (error) {
            console.error('Error loading assets:', error);
        }
    }

    async initSounds() {
        // 初始化音效
        this.sounds.bgm = await this.loadSound('assets/Sounds/bgm.mp3');
        this.sounds.jump = await this.loadSound('assets/Sounds/jump.mp3');
        this.sounds.miss = await this.loadSound('assets/Sounds/miss.mp3');
        
        // 存储BGM的音源节点
        this.bgmSource = null;
    }

    setup() {
        if (this.didSetup) return; // 避免被父窗口消息和单机启动各调一次
        this.didSetup = true;
        this.createBackground();
        //this.createClouds();
        this.createGround();
        
        // 初始化游戏容器位置
        this.gameContainer.x = 0;
        
        this.createStartScreen();
        this.setupKeyboardListeners();
        this.setupDuckAnimations();
    }

    createBackground() {
        // 根据单词数量算出整关有多宽，让背景/水面铺满，后面不会出现空白
        const n = this.words.length;
        this.worldWidth = Math.max(window.innerWidth * 2, 630 + (n - 1) * 400 + 1242);

        // 创建背景
        this.background = new PIXI.TilingSprite(
            PIXI.Assets.get('background'),
            this.worldWidth,
            window.innerHeight
        );
        this.gameContainer.addChild(this.background);

    }

    createClouds() {
        // 添加装饰性的云朵，分布在更大的范围内
        const cloudPositions = [
            { x: 100, y: 80 },
            { x: 300, y: 120 },
            { x: 500, y: 60 },
            { x: 700, y: 100 },
            { x: 900, y: 90 },
            { x: 1200, y: 70 },
            { x: 1500, y: 110 },
            { x: 1800, y: 85 }
        ];

        cloudPositions.forEach(pos => {
            const cloud = new PIXI.Sprite(PIXI.Assets.get('cloud'));
            cloud.width = 100;
            cloud.height = 60;
            cloud.x = pos.x;
            cloud.y = pos.y;
            this.gameContainer.addChild(cloud);
        });
    }

    createGround() {
        // 创建起始陆地
        const startGround = new PIXI.Sprite(PIXI.Assets.get('block3'));
        startGround.width = 542;
        startGround.height = 271;
        startGround.x = 0;
        startGround.y = this.app.screen.height - 200;
        this.gameContainer.addChild(startGround);

        // 创建起始平台装饰
        const startPlatform = new PIXI.Sprite(PIXI.Assets.get('start_point'));
        startPlatform.width = 100;
        startPlatform.height = 100;
        startPlatform.x = 75;
        startPlatform.y = startGround.y - 90;
        this.gameContainer.addChild(startPlatform);

        // 添加树
        const tree = new PIXI.Sprite(PIXI.Assets.get('tree'));
        tree.width = 150;  // 调整树的大小
        tree.height = 200;
        tree.x = 300;      // 将树放在起始陆地的右侧
        tree.y = startGround.y - tree.height ;  // 调整树的位置，让树根部在地面上
        this.gameContainer.addChild(tree);

        // 保存起始陆地的位置信息
        this.startGroundY = startGround.y;

        // 创建终点陆地
        const endGround = new PIXI.Sprite(PIXI.Assets.get('block3'));
        endGround.width = 542;
        endGround.height = 271;
        // 将终点陆地放在最后一个方块之后
        const lastBlockX = 630 + (this.words.length - 1) * 400;
        endGround.x = lastBlockX + 300; // 调整终点陆地位置，更靠近最后一个方块
        endGround.y = this.app.screen.height - 200;
        this.gameContainer.addChild(endGround);

        // 创建终点平台装饰
        const endPlatform = new PIXI.Sprite(PIXI.Assets.get('start_point'));
        endPlatform.width = 100;
        endPlatform.height = 100;
        endPlatform.x = endGround.x + 75;
        endPlatform.y = endGround.y - 90;
        this.gameContainer.addChild(endPlatform);

        // 保存终点陆地的信息
        this.endGround = {
            x: endGround.x + 200,
            y: endGround.y - 130
        };

        // 创建水面
        this.water = new PIXI.TilingSprite(
            PIXI.Assets.get('water'),
            this.worldWidth,
            100
        );
        this.water.y = window.innerHeight - 50;
        this.gameContainer.addChild(this.water);
    }

    createStartScreen() {
        const title = (this.levelName ? this.levelName + '\n' : '') + '按空格开始游戏';
        this.startText = new PIXI.Text(title, {
            fontFamily: 'Arial',
            fontSize: 36,
            fill: 0x000000,
            align: 'center',
            lineHeight: 48
        });
        this.startText.anchor.set(0.5);
        this.startText.x = this.app.screen.width / 2;
        this.startText.y = this.app.screen.height / 2;
        this.app.stage.addChild(this.startText);
    }

    createHud() {
        // 左上角显示：关卡 · 进度 · 打错次数
        this.hudText = new PIXI.Text('', {
            fontFamily: 'Arial',
            fontSize: 22,
            fill: 0x333333
        });
        this.hudText.x = 20;
        this.hudText.y = 20;
        this.app.stage.addChild(this.hudText);
        this.updateHud();
    }

    updateHud() {
        if (!this.hudText) return;
        const name = this.levelName || '打字过河';
        this.hudText.text = `${name}    进度 ${Math.min(this.currentWordIndex + 1, this.words.length)}/${this.words.length}    打错 ${this.errorCount}`;
    }

    setupKeyboardListeners() {
        window.addEventListener('keydown', (e) => {
            if (this.gameState === 'START' && e.code === 'Space') {
                this.startGame();
            } else if (this.gameState === 'PLAYING') {
                if (e.key === 'Backspace') {
                    if (this.currentCharIndex > 0 && !this.isWaitingForReset) {
                        this.currentCharIndex--;
                        this.currentInput = this.currentInput.slice(0, -1);
                        this.updateCharacterDisplay();
                    }
                } else if (e.key.length === 1 && !this.isWaitingForReset) {
                    this.checkCharacter(e.key);
                }
            }
        });
    }

    startGame() {
        this.gameState = 'PLAYING';
        this.app.stage.removeChild(this.startText);
        this.createHud();
        this.gameStartTime = Date.now();
        // 开始播放背景音乐
        if (this.sounds.bgm) {
            // 确保先恢复 AudioContext
            if (this.audioContext.state === 'suspended') {
                this.audioContext.resume();
            }
            this.bgmSource = this.playSound(this.sounds.bgm, true);
        }

        this.createGameElements();
    }

    createGameElements() {
        // 创建木块和单词
        this.words.forEach((word, index) => {
            let blockTexture;
            if (index % 4 === 1) { // house 使用木箱子贴图
                blockTexture = PIXI.Assets.get('block4');
            } else { // 其他使用草地贴图
                blockTexture = PIXI.Assets.get('block2');
            }

            const block = new PIXI.Sprite(blockTexture);
            
            // 调整不同类型方块的大小
            if (index % 4 === 1) {
                block.width = 300;
                block.height = 75;
            } else {
                block.width = 300;
                block.height = 75;
            }

            // 调整方块位置
            block.x = 630 + index * 400;
            // 添加随机上下浮动，范围在-50到50之间
            block.y = this.app.screen.height - 300 + Math.floor(Math.random() * 101) - 50;
            this.gameContainer.addChild(block);

            // 创建字符容器
            const wordContainer = new PIXI.Container();
            wordContainer.x = block.x + block.width / 2;
            wordContainer.y = block.y - 40;
            this.gameContainer.addChild(wordContainer);

            // 为每个字符创建背景和文本
            const characters = word.split('');
            let totalWidth = 0;
            const charObjects = characters.map((char, charIndex) => {
                const charContainer = new PIXI.Container();
                
                // 创建背景
                const background = new PIXI.Graphics();
                background.beginFill(0xFFFFFF, 0.8);
                background.drawRect(0, 0, 30, 40);
                background.endFill();
                charContainer.addChild(background);

                // 创建文本
                const text = new PIXI.Text(char, {
                    fontFamily: 'Arial',
                    fontSize: 32,
                    fill: 0x000000
                });
                text.anchor.set(0.5);
                text.x = 15;
                text.y = 20;
                charContainer.addChild(text);

                // 设置字符容器位置
                charContainer.x = totalWidth;
                totalWidth += 32; // 30px宽度 + 2px间距

                return {
                    container: charContainer,
                    background,
                    text,
                    char
                };
            });

            // 调整整个单词容器的位置使其居中
            wordContainer.x -= totalWidth / 2;
            charObjects.forEach(obj => wordContainer.addChild(obj.container));

            // 保存到状态中
            this.characterStates[index] = {
                word,
                characters: charObjects,
                container: wordContainer,
                completed: false
            };

            this.blocks.push({ 
                block, 
                wordContainer,
                word,
                charObjects
            });

            // 记录最后一个方块的位置
            if (index === this.words.length - 1) {
                this.lastBlockX = block.x + block.width;
            }
        });

        // 设置游戏循环
        this.app.ticker.add(() => {
            this.updateCamera();
        });
    }

    setupDuckAnimations() {
        // 创建空闲动画纹理数组
        this.idleTextures = [...Array(8)].map((_, i) => 
            PIXI.Assets.get(`duck_idle_${(i + 1).toString().padStart(2, '0')}`)
        );

        // 创建跳跃动画纹理数组
        this.jumpTextures = [...Array(12)].map((_, i) => 
            PIXI.Assets.get(`duck_jump_${(i + 1).toString().padStart(2, '0')}`)
        );

        // 创建动画精灵
        this.duck = new PIXI.AnimatedSprite(this.idleTextures);
        this.duck.animationSpeed = 0.2;
        this.duck.width = 100;
        this.duck.height = 138;
        this.duck.x = 200; // 调整鸭子的初始位置
        this.duck.y = this.startGroundY - this.duck.height + 20;
        this.duck.play();

        // 将鸭子添加到游戏容器
        this.gameContainer.addChild(this.duck);
    }

    checkCharacter(inputChar) {
        const currentBlock = this.blocks[this.currentWordIndex];
        if (!currentBlock) return;

        const currentWord = currentBlock.word;
        const charObjects = currentBlock.charObjects;
        
        // 检查当前字符
        if (this.currentCharIndex < currentWord.length) {
            // 不区分大小写：打 a 也能过 A，小孩不用一直按 Shift
            const isCorrect = inputChar.toLowerCase() === currentWord[this.currentCharIndex].toLowerCase();
            const charObj = charObjects[this.currentCharIndex];

            if (isCorrect) {
                // 字符正确
                this.correctCount++;
                charObj.background.clear();
                charObj.background.beginFill(0x00FF00, 0.8);
                charObj.background.drawRect(0, 0, 30, 40);
                charObj.background.endFill();

                this.currentInput += inputChar;
                this.currentCharIndex++;

                // 检查是否完成整个单词
                if (this.currentCharIndex === currentWord.length) {
                    setTimeout(() => {
                        // 隐藏单词
                        currentBlock.wordContainer.visible = false;
                        
                        // 重置状态
                        this.currentCharIndex = 0;
                        this.currentInput = '';
                        this.currentWordIndex++;
                        this.updateHud();

                        // 移动鸭子到当前方块
                        this.moveDuck();
                        
                        // 如果是最后一个方块，让鸭子跳到终点陆地
                        if (this.currentWordIndex >= this.blocks.length) {
                            setTimeout(() => {
                                this.moveToEndGround();
                            }, 1000);
                        }
                    }, 200);
                }
            } else {
                // 字符错误，播放错误音效
                this.errorCount++;
                this.updateHud();
                if (this.sounds.miss) {
                    this.playSound(this.sounds.miss);
                }

                // 字符错误
                charObj.background.clear();
                charObj.background.beginFill(0xFF0000, 0.8);
                charObj.background.drawRect(0, 0, 30, 40);
                charObj.background.endFill();

                // 设置等待状态
                this.isWaitingForReset = true;

                // 500ms后重置
                setTimeout(() => {
                    charObj.background.clear();
                    charObj.background.beginFill(0xFFFFFF, 0.8);
                    charObj.background.drawRect(0, 0, 30, 40);
                    charObj.background.endFill();
                    this.isWaitingForReset = false;
                }, 500);
            }
        }
    }

    updateCharacterDisplay() {
        const currentBlock = this.blocks[this.currentWordIndex];
        if (!currentBlock) return;

        const charObjects = currentBlock.charObjects;
        const currentWord = currentBlock.word;

        // 更新所有字符的显示状态
        charObjects.forEach((charObj, i) => {
            charObj.background.clear();
            if (i < this.currentCharIndex) {
                // 已正确输入的字符显示绿色
                charObj.background.beginFill(0x00FF00, 0.8);
            } else {
                // 未输入的字符显示白色
                charObj.background.beginFill(0xFFFFFF, 0.8);
            }
            charObj.background.drawRect(0, 0, 30, 40);
            charObj.background.endFill();
        });
    }

    moveDuck() {
        const targetX = this.blocks[this.currentWordIndex - 1].block.x + 100;
        const targetY = this.blocks[this.currentWordIndex - 1].block.y - 130;
        
        // 标记鸭子已开始跳跃
        this.hasStartedJumping = true;
        
        // 播放跳跃音效
        if (this.sounds.jump) {
            this.playSound(this.sounds.jump);
        }
        
        // 切换到跳跃动画
        this.duck.textures = this.jumpTextures;
        this.duck.loop = false;
        this.duck.play();
        
        // 创建跳跃动画
        const jump = {
            x: this.duck.x,
            y: this.duck.y,
            targetX: targetX,
            targetY: targetY,
            progress: 0
        };

        const animate = () => {
            jump.progress += 0.015;
            if (jump.progress >= 1) {
                this.duck.x = jump.targetX;
                this.duck.y = jump.targetY;
                // 跳跃结束后切换回空闲动画
                this.duck.textures = this.idleTextures;
                this.duck.loop = true;
                this.duck.play();
                
                // 第一次跳跃完成后更新标记
                if (this.isFirstJump) {
                    this.isFirstJump = false;
                }
                return;
            }

            const t = jump.progress;
            // 抛物线运动
            this.duck.x = jump.x + (jump.targetX - jump.x) * t;
            this.duck.y = jump.y + (jump.targetY - jump.y) * t - Math.sin(t * Math.PI) * 100;

            requestAnimationFrame(animate);
        };

        animate();
    }

    moveToEndGround() {
        // 播放跳跃音效
        if (this.sounds.jump) {
            this.playSound(this.sounds.jump);
        }
        
        // 切换到跳跃动画
        this.duck.textures = this.jumpTextures;
        this.duck.loop = false;
        this.duck.play();
        
        // 创建跳跃动画
        const jump = {
            x: this.duck.x,
            y: this.duck.y,
            targetX: this.endGround.x,
            targetY: this.endGround.y,
            progress: 0
        };

        const animate = () => {
            jump.progress += 0.015; // 稍微加快跳跃速度
            if (jump.progress >= 1) {
                this.duck.x = jump.targetX;
                this.duck.y = jump.targetY;
                // 跳跃结束后切换回空闲动画
                this.duck.textures = this.idleTextures;
                this.duck.loop = true;
                this.duck.play();
                
                // 延迟显示游戏结束
                setTimeout(() => this.endGame(), 500);
                return;
            }

            const t = jump.progress;
            // 抛物线运动
            this.duck.x = jump.x + (jump.targetX - jump.x) * t;
            this.duck.y = jump.y + (jump.targetY - jump.y) * t - Math.sin(t * Math.PI) * 100;

            requestAnimationFrame(animate);
        };

        animate();
    }

    endGame() {
        // 停止背景音乐
        if (this.bgmSource) {
            this.bgmSource.stop();
        }
        
        this.gameState = 'END';
        const gameDuration = (Date.now() - this.gameStartTime) / 1000;
        const totalKeys = this.correctCount + this.errorCount;
        const accuracy = totalKeys ? Math.round(this.correctCount / totalKeys * 100) : 100;
        const speed = Math.round(this.words.length * 60 / gameDuration);
        const gameResult = {
            speed: speed,
            accuracy: accuracy,
            duration: gameDuration,
        };
        window.parent.postMessage({ eventName: 'submitGame', data: gameResult }, '*');

        // 创建结束弹窗容器
        const dialogContainer = new PIXI.Container();
        this.app.stage.addChild(dialogContainer);

        // 创建半透明黑色背景
        const overlay = new PIXI.Graphics();
        overlay.beginFill(0x000000, 0.5);
        overlay.drawRect(0, 0, this.app.screen.width, this.app.screen.height);
        overlay.endFill();
        dialogContainer.addChild(overlay);

        // 创建弹窗背景
        const panel = new PIXI.Sprite(PIXI.Assets.get('panel_bg'));
        panel.width = 600;
        panel.height = 400;
        panel.anchor.set(0.5);
        panel.x = this.app.screen.width / 2;
        panel.y = this.app.screen.height / 2;
        dialogContainer.addChild(panel);

        // 创建标题文本
        const titleText = new PIXI.Text('任务完成', {
            fontFamily: 'Arial',
            fontSize: 48,
            fill: 0xFFFFFF,
            align: 'center',
            fontWeight: 'bold'
        });
        titleText.anchor.set(0.5);
        titleText.x = this.app.screen.width / 2;
        titleText.y = this.app.screen.height / 2 - 100;
        dialogContainer.addChild(titleText);

        // 创建成绩文本：正确率 / 用时 / 打错次数
        const congratsText = new PIXI.Text(
            `正确率 ${accuracy}%\n用时 ${gameDuration.toFixed(1)} 秒 · 打错 ${this.errorCount} 次`,
            {
                fontFamily: 'Arial',
                fontSize: 30,
                fill: 0xFFFFFF,
                align: 'center',
                lineHeight: 42
            }
        );
        congratsText.anchor.set(0.5);
        congratsText.x = this.app.screen.width / 2;
        congratsText.y = this.app.screen.height / 2 - 20;
        dialogContainer.addChild(congratsText);

        // 创建按钮
        const createButton = (text, x, onClick) => {
            const button = new PIXI.Container();
            
            // 按钮背景
            const normalTexture = PIXI.Assets.get('btn_normal');
            const hoverTexture = PIXI.Assets.get('btn_hover');
            const buttonBg = new PIXI.Sprite(normalTexture);
            buttonBg.width = 200;
            buttonBg.height = 70;
            buttonBg.anchor.set(0.5);
            button.addChild(buttonBg);

            // 按钮文本
            const buttonText = new PIXI.Text(text, {
                fontFamily: 'Arial',
                fontSize: 28,
                fill: 0xFFFFFF,
                align: 'center'
            });
            buttonText.anchor.set(0.5);
            button.addChild(buttonText);

            // 设置按钮位置
            button.x = x;
            button.y = this.app.screen.height / 2 + 80;

            // 添加交互
            button.eventMode = 'static';
            button.cursor = 'pointer';

            button.on('pointerover', () => {
                buttonBg.texture = hoverTexture;
            });

            button.on('pointerout', () => {
                buttonBg.texture = normalTexture;
            });

            button.on('pointerdown', onClick);

            dialogContainer.addChild(button);
        };

        // 左边：再玩一次本关
        createButton('再试一次', this.app.screen.width / 2 - 150, () => {
            sessionStorage.setItem('duckLevel', String(this.levelIndex));
            window.location.reload();
        });

        // 右边：还有下一关就进下一关，最后一关则从头再来
        const isLastLevel = this.levelIndex >= DUCK_LEVELS.length - 1;
        createButton(isLastLevel ? '再玩一次' : '下一关', this.app.screen.width / 2 + 150, () => {
            sessionStorage.setItem('duckLevel', String(isLastLevel ? 0 : this.levelIndex + 1));
            window.location.reload();
        });
    }

    updateCamera() {
        if (this.gameState !== 'PLAYING' || !this.hasStartedJumping) return;

        // 计算鸭子在屏幕上的实际位置
        const duckScreenX = this.duck.x + this.gameContainer.x;
        const oneThirdScreen = this.app.screen.width / 3;

        // 只有当鸭子位置超过屏幕1/3时才移动相机
        if (duckScreenX > oneThirdScreen) {
            // 计算目标摄像机位置
            let targetX;
            
            // 计算最后一个方块是否接近屏幕
            const lastBlockScreenX = this.lastBlockX + this.gameContainer.x;
            const isNearEnd = lastBlockScreenX <= this.app.screen.width + 100; // 100是缓冲距离

            if (isNearEnd) {
                // 如果接近终点，固定容器位置让鸭子可以移动到屏幕右侧
                targetX = -(this.lastBlockX - this.app.screen.width + 300);
            } else {
                // 将鸭子位置保持在屏幕1/3处
                targetX = -this.duck.x + oneThirdScreen;
            }

            // 更新相机目标位置
            this.cameraTargetX = targetX;
            
            // 根据是否是第一次跳跃使用不同的缓动系数
            const lerp = this.isFirstJump ? 0.05 : 0.1;
            
            // 使用缓动效果平滑移动摄像机
            this.gameContainer.x += (this.cameraTargetX - this.gameContainer.x) * lerp;

            // 更新背景和水面的平铺位置，创建无限滚动效果
            this.background.tilePosition.x = -this.gameContainer.x * 0.5; // 背景移动速度是摄像机的一半，产生视差效果
            this.water.tilePosition.x = -this.gameContainer.x; // 水面跟随摄像机完全移动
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
          // 设置body样式以防止滚动条
          document.body.style.margin = '0';
          document.body.style.padding = '0';
          document.body.style.overflow = 'hidden';

          new DuckJumpGame();
        });