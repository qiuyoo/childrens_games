// 3D 小鸭子：用 three.js 现场搭模型（卡通光照 + 描边），动作全部由代码驱动。
// 渲染到一张透明画布上，游戏把这张画布当成 PIXI 贴图贴出来。
(function () {
    // 弹簧：动作带惯性和回弹，比直接插值更有弹性
    class Spring {
        constructor(v, k, c) { this.v = v; this.t = v; this.vel = 0; this.k = k; this.c = c; }
        step(dt) {
            const a = this.k * (this.t - this.v) - this.c * this.vel;
            this.vel += a * dt;
            this.v += this.vel * dt;
            return this.v;
        }
    }

    const YELLOW = 0xFFD43B, ORANGE = 0xFF8A1F, PINK = 0xFF9EAA, INK = 0x2B1D0E;
    const BASE_YAW = -0.38; // 朝右，稍微转向镜头，露出侧脸和正脸

    class Duck3D {
        constructor(px, colors) {
            const T = window.THREE;
            this.colors = Object.assign({ body: YELLOW, bill: ORANGE, billLow: 0xF2761A }, colors || {});
            this.T = T;
            px = px || 360;
            this.canvas = document.createElement('canvas');
            this.canvas.width = this.canvas.height = px;
            this.renderer = new T.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
            this.renderer.setPixelRatio(1);
            this.renderer.setSize(px, px, false);
            this.renderer.setClearColor(0x000000, 0);

            this.scene = new T.Scene();
            this.camera = new T.PerspectiveCamera(28, 1, 0.1, 100);
            this.camera.position.set(2.0, 2.5, 10.2);
            this.camera.lookAt(0.05, 1.35, 0);

            this.scene.add(new T.HemisphereLight(0xFFFFFF, 0xB8A070, 1.3));
            const key = new T.DirectionalLight(0xFFFFFF, 2.6);
            key.position.set(-3, 6, 5);
            this.scene.add(key);
            const rim = new T.DirectionalLight(0xFFF2C0, 1.2); // 背后的轮廓光
            rim.position.set(4, 3, -5);
            this.scene.add(rim);

            // 三档色阶 = 卡通明暗
            const grad = new T.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, T.RedFormat);
            grad.minFilter = grad.magFilter = T.NearestFilter;
            grad.needsUpdate = true;
            this.gradient = grad;
            this.outlineMat = new T.MeshBasicMaterial({ color: INK, side: T.BackSide });

            this.build();

            // 脚底在画布上的位置，游戏用它当锚点
            this.camera.updateMatrixWorld();
            const foot = new T.Vector3(0.12, 0, 0).project(this.camera);
            this.anchorX = (foot.x + 1) / 2;
            this.anchorY = 1 - (foot.y + 1) / 2;

            // 动作状态
            this.sq = new Spring(1, 260, 11);         // 上下压扁/拉长
            this.lean = new Spring(0, 120, 13);       // 身体前倾
            this.headPitch = new Spring(0, 320, 15);  // 点头
            this.headYaw = new Spring(0, 160, 7);     // 转头（阻尼小，摇头会晃几下）
            this.wingRest = new Spring(0.08, 200, 14);
            this.mode = 'idle';
            this.t = 0;
            this.jp = 0;
            this.nextBlink = 1.5;
            this.blinkT = -1;
            this.nextLook = 2.5;
            this.celebT = 0;
            this.render();
        }

        mat(color) {
            return new this.T.MeshToonMaterial({ color, gradientMap: this.gradient });
        }

        // 一个部件 = 卡通材质的网格 + 稍大一圈的反面黑色网格（描边）
        part(geo, color, outline) {
            const T = this.T;
            const g = new T.Group();
            g.add(new T.Mesh(geo, this.mat(color)));
            if (outline !== 0) {
                geo.computeBoundingSphere();
                const o = new T.Mesh(geo, this.outlineMat);
                o.scale.setScalar(1 + (outline || 0.045) / geo.boundingSphere.radius);
                g.add(o);
            }
            return g;
        }

        build() {
            const T = this.T;
            const sphere = (r, w, h) => new T.SphereGeometry(r, w || 40, h || 30);

            this.root = new T.Group();
            this.root.rotation.y = BASE_YAW;
            this.scene.add(this.root);

            // 压扁以脚底为支点
            this.squash = new T.Group();
            this.root.add(this.squash);

            // 前倾以肚子为支点
            this.tilt = new T.Group();
            this.tilt.position.y = 0.9;
            this.squash.add(this.tilt);

            const C = this.colors;

            // 身体：横着的船形，前胸圆、后面收尖往上翘（小黄鸭玩具的轮廓）
            const body = this.part(sphere(1), C.body);
            body.scale.set(1.3, 0.78, 0.92);
            body.position.set(-0.15, 0.02, 0);
            this.tilt.add(body);
            const chest = this.part(sphere(0.72), C.body); // 前胸鼓起来
            chest.position.set(0.5, 0.12, 0);
            this.tilt.add(chest);

            // 尾巴：高高翘起的大扁尖
            const tail = this.part(new T.ConeGeometry(0.42, 0.95, 28), C.body);
            tail.scale.set(1, 1, 0.55);
            tail.position.set(-1.38, 0.55, 0);
            tail.rotation.z = 0.72;
            this.tilt.add(tail);

            // 翅膀：贴着身体往后收，翅尖翘起；支点在肩膀，拍动时绕支点转
            this.wings = [1, -1].map(s => {
                const pivot = new T.Group();
                pivot.position.set(0.15, 0.3, s * 0.8);
                const wing = this.part(sphere(0.5, 28, 20), C.body, 0.035);
                wing.scale.set(1.35, 0.5, 0.2);
                wing.position.set(-0.5, -0.05, 0);
                wing.rotation.z = -0.22;
                pivot.add(wing);
                this.tilt.add(pivot);
                return { pivot, s };
            });

            // 头：大圆头，直接坐在前胸上（不要脖子）
            this.head = new T.Group();
            this.head.position.set(0.55, 1.08, 0);
            this.tilt.add(this.head);
            this.head.add(this.part(sphere(0.64), C.body));

            // 眼睛 + 高光 + 腮红
            this.eyes = [1, -1].map(s => {
                const eye = new T.Group();
                eye.position.set(0.3, 0.2, s * 0.5); // 贴在头的表面上
                eye.lookAt(new T.Vector3(1.2, 0.45, s * 1.6));
                const ball = new T.Mesh(sphere(0.13, 24, 18), new T.MeshBasicMaterial({ color: 0x1A1A1A }));
                ball.scale.set(1, 1.25, 0.55);
                const hl = new T.Mesh(sphere(0.045, 12, 10), new T.MeshBasicMaterial({ color: 0xFFFFFF }));
                hl.position.set(-0.04, 0.07, 0.045);
                hl.visible = s > 0; // 远侧眼睛的高光会从头的边缘露出来，不画
                eye.add(ball, hl);
                this.head.add(eye);

                const cheek = new T.Mesh(sphere(0.11, 20, 14), this.mat(PINK));
                cheek.scale.set(1, 0.6, 0.35);
                cheek.position.set(0.3, -0.16, s * 0.54);
                cheek.lookAt(new T.Vector3(1.2, -0.4, s * 1.8));
                this.head.add(cheek);
                return eye;
            });

            // 鸭嘴：又大又宽又扁的圆头嘴，左右比头还宽一点——一眼认出是鸭子的关键
            const beakUp = this.part(sphere(0.3, 40, 24), C.bill, 0.04);
            beakUp.scale.set(2.0, 0.42, 1.75);
            beakUp.position.set(0.82, -0.12, 0);
            beakUp.rotation.z = 0.12; // 嘴尖微微上翘，像在笑
            this.head.add(beakUp);
            this.beakLow = new T.Group();
            this.beakLow.position.set(0.42, -0.22, 0);
            const low = this.part(sphere(0.28, 36, 20), C.billLow, 0.04);
            low.scale.set(1.8, 0.32, 1.5);
            low.position.set(0.36, -0.01, 0);
            this.beakLow.add(low);
            this.head.add(this.beakLow);

            // 腿和蹼脚（不跟着前倾，跳起来会缩上去）
            this.legs = new T.Group();
            this.squash.add(this.legs);
            [1, -1].forEach(s => {
                const leg = new T.Mesh(new T.CylinderGeometry(0.065, 0.065, 0.32, 12), this.mat(C.bill));
                leg.position.set(0.05, 0.2, s * 0.3);
                // 三角形的扁平蹼：尖朝后、宽边朝前
                const web = this.part(new T.ConeGeometry(0.34, 0.07, 3), C.bill, 0.03);
                web.rotation.y = -Math.PI / 2;
                web.scale.set(1, 1, 1.25);
                web.position.set(0.22, 0.04, s * 0.32);
                this.legs.add(leg, web);
            });
        }

        // ---------- 游戏调用的动作 ----------
        nod() { this.headPitch.vel -= 7; }
        shake() { this.headYaw.vel += 16; this.wingRest.vel -= 3; }
        jumpStart() {
            this.mode = 'jump';
            this.jp = 0;
            this.sq.v = 0.78;           // 先蹲一下
            this.sq.t = 1.12;           // 再拉长蹿出去
        }
        setJumpProgress(p) {
            this.jp = p;
            this.lean.t = p < 0.55 ? -0.32 : 0.18; // 上升时前冲，快落地时往后仰准备落地
            if (p > 0.7) this.sq.t = 1;
        }
        land() {
            this.mode = 'idle';
            this.sq.v = 0.7;
            this.sq.vel = 0;
            this.sq.t = 1;
            this.lean.t = 0;
            this.lean.vel += 2;
        }
        celebrate() {
            this.mode = 'celebrate';
            this.celebT = 0;
        }

        // ---------- 每帧 ----------
        update(dt) {
            dt = Math.min(dt, 0.05);
            this.t += dt;
            const t = this.t;

            // 偶尔左右看看
            if (this.mode === 'idle' && t > this.nextLook) {
                this.headYaw.t = -0.55 + Math.random() * 0.75;
                this.nextLook = t + 1.5 + Math.random() * 2.5;
            }

            const sq = this.sq.step(dt);
            const breath = this.mode === 'idle' ? Math.sin(t * 2.6) * 0.025 : 0;
            const sy = sq + breath;
            const sxz = 1 / Math.sqrt(Math.max(0.5, sq)); // 压扁时变胖，体积不变
            this.squash.scale.set(sxz, sy, sxz);

            this.tilt.rotation.z = this.lean.step(dt);
            this.head.rotation.z = this.headPitch.step(dt) + (this.mode === 'idle' ? Math.sin(t * 1.3) * 0.05 : 0);
            this.head.rotation.y = this.headYaw.step(dt);

            // 眨眼
            if (t > this.nextBlink) {
                this.blinkT = 0;
                this.nextBlink = t + 2 + Math.random() * 2.5;
            }
            let eyeY = 1;
            if (this.blinkT >= 0) {
                this.blinkT += dt;
                const b = this.blinkT;
                eyeY = b < 0.07 ? 1 - b / 0.07 : b < 0.14 ? (b - 0.07) / 0.07 : 1;
                if (b > 0.14) this.blinkT = -1;
            }
            if (this.mode === 'celebrate') eyeY = 0.35; // 笑眯眯
            this.eyes.forEach(e => e.scale.set(1, Math.max(0.12, eyeY), 1));

            // 翅膀
            let wingA = this.wingRest.step(dt) + Math.sin(t * 2.6) * 0.03;
            if (this.mode === 'jump') wingA = 0.45 + Math.abs(Math.sin(t * 26)) * 0.75;
            if (this.mode === 'celebrate') wingA = 0.7 + Math.abs(Math.sin(t * 18)) * 0.6;
            this.wings.forEach(({ pivot, s }) => { pivot.rotation.x = -s * wingA; });

            // 跳起来时腿缩上去
            this.legs.position.y = this.mode === 'jump' ? Math.sin(Math.PI * this.jp) * 0.14 : 0;

            // 通关：转一圈、张嘴叫
            let yaw = BASE_YAW + Math.sin(t * 0.7) * 0.12;
            let mouth = 0;
            if (this.mode === 'celebrate') {
                this.celebT += dt;
                const c = Math.min(1, this.celebT / 0.9);
                yaw = BASE_YAW - Math.PI * 2 * (1 - Math.pow(1 - c, 3));
                mouth = 0.45 * Math.abs(Math.sin(this.celebT * 9));
                if (this.celebT > 1.6) { this.mode = 'idle'; this.headYaw.t = -0.4; }
            }
            this.root.rotation.y = yaw;
            this.beakLow.rotation.z = -mouth;

            this.render();
        }

        render() {
            this.renderer.render(this.scene, this.camera);
        }
    }

    window.Duck3D = Duck3D;
})();
