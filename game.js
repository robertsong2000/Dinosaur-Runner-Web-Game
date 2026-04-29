(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const scoreText = document.getElementById("scoreText");
  const highScoreText = document.getElementById("highScoreText");
  const statusText = document.getElementById("statusText");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayHint = document.getElementById("overlayHint");
  const pauseBtn = document.getElementById("pauseBtn");
  const muteBtn = document.getElementById("muteBtn");
  const jumpTouch = document.getElementById("jumpTouch");
  const duckTouch = document.getElementById("duckTouch");

  const W = canvas.width;
  const H = canvas.height;
  const groundY = 236;
  const storage = {
    highScore: "dino-runner-high-score",
    muted: "dino-runner-muted",
  };

  const config = {
    baseSpeed: 320,
    maxSpeed: 900,
    gravity: 2150,
    jumpVelocity: -760,
    scoreRate: 0.025,
    minGap: 285,
    reactionMs: 520,
  };

  const game = {
    status: "ready",
    score: 0,
    highScore: Number(localStorage.getItem(storage.highScore) || 0),
    speed: config.baseSpeed,
    elapsed: 0,
    theme: "day",
    lastTime: 0,
    nextSpawnDistance: 520,
    distanceSinceSpawn: 0,
    groundOffset: 0,
    milestone: 0,
    muted: localStorage.getItem(storage.muted) === "true",
    duckHeld: false,
    debugHitboxes: false,
  };

  const dino = {
    x: 92,
    y: groundY - 58,
    width: 58,
    height: 58,
    velocityY: 0,
    state: "idle",
    runFrame: 0,
    runTimer: 0,
    jumpLock: false,
  };

  let obstacles = [];
  let clouds = [
    { x: 120, y: 54, s: 1.1 },
    { x: 440, y: 74, s: 0.82 },
    { x: 760, y: 44, s: 1 },
  ];
  let hills = [
    { x: 0, y: 190, w: 240, h: 36 },
    { x: 270, y: 198, w: 210, h: 28 },
    { x: 590, y: 187, w: 280, h: 44 },
  ];

  let audioCtx;

  function padded(value) {
    return String(Math.max(0, Math.floor(value))).padStart(5, "0");
  }

  function setHud() {
    scoreText.textContent = padded(game.score);
    highScoreText.textContent = padded(game.highScore);
    muteBtn.textContent = game.muted ? "×" : "♪";
    pauseBtn.textContent = game.status === "paused" ? "▶" : "Ⅱ";
  }

  function setOverlay(title, hint, visible = true) {
    overlayTitle.textContent = title;
    overlayHint.textContent = hint;
    overlay.classList.toggle("is-hidden", !visible);
  }

  function playTone(type) {
    if (game.muted) return;
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const tones = {
      jump: [360, 0.055, "square", 0.035],
      score: [720, 0.09, "triangle", 0.025],
      crash: [90, 0.18, "sawtooth", 0.045],
    };
    const [freq, duration, wave, volume] = tones[type];
    osc.frequency.setValueAtTime(freq, now);
    osc.type = wave;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function resetGame() {
    game.status = "running";
    game.score = 0;
    game.speed = config.baseSpeed;
    game.elapsed = 0;
    game.theme = "day";
    game.nextSpawnDistance = 560;
    game.distanceSinceSpawn = 0;
    game.groundOffset = 0;
    game.milestone = 0;
    game.lastTime = performance.now();
    obstacles = [];
    dino.y = groundY - dino.height;
    dino.velocityY = 0;
    dino.state = "run";
    dino.runFrame = 0;
    dino.runTimer = 0;
    dino.jumpLock = false;
    statusText.textContent = "奔跑中：Space 跳跃，S / ↓ 下蹲，P 暂停";
    setOverlay("", "", false);
    setHud();
  }

  function endGame() {
    game.status = "gameOver";
    dino.state = "dead";
    playTone("crash");
    if (game.score > game.highScore) {
      game.highScore = Math.floor(game.score);
      localStorage.setItem(storage.highScore, String(game.highScore));
    }
    statusText.textContent = "撞到了，按 Space 或点击画面重开";
    setOverlay("Game Over", `本局 ${padded(game.score)} · 最高 ${padded(game.highScore)} · Space 重开`);
    setHud();
  }

  function togglePause() {
    if (game.status === "ready" || game.status === "gameOver") return;
    if (game.status === "paused") {
      game.status = "running";
      game.lastTime = performance.now();
      statusText.textContent = "奔跑中：Space 跳跃，S / ↓ 下蹲，P 暂停";
      setOverlay("", "", false);
    } else {
      game.status = "paused";
      statusText.textContent = "已暂停，按 P 或点击暂停按钮继续";
      setOverlay("Paused", "P / Esc / 暂停按钮继续，Space 不会误重开");
    }
    setHud();
  }

  function toggleMute() {
    game.muted = !game.muted;
    localStorage.setItem(storage.muted, String(game.muted));
    setHud();
  }

  function isGrounded() {
    return dino.y >= groundY - dino.height - 0.5;
  }

  function jump() {
    if (game.status === "ready" || game.status === "gameOver") {
      resetGame();
      return;
    }
    if (game.status !== "running") return;
    if (!isGrounded() || dino.jumpLock) return;
    dino.velocityY = config.jumpVelocity;
    dino.state = "jump";
    dino.jumpLock = true;
    playTone("jump");
  }

  function setDuck(held) {
    game.duckHeld = held;
    duckTouch.classList.toggle("is-active", held);
  }

  function spawnObstacle() {
    const score = game.score;
    const allowBird = score > 750;
    const birdChance = score > 1500 ? 0.38 : 0.2;
    const type = allowBird && Math.random() < birdChance ? "bird" : "cactus";

    if (type === "bird") {
      const heights = score > 1300 ? [116, 146, 184] : [116, 146];
      const y = heights[Math.floor(Math.random() * heights.length)];
      obstacles.push({
        id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
        type: "bird",
        x: W + 30,
        y,
        width: 52,
        height: 34,
        flap: 0,
        passed: false,
      });
      return;
    }

    const variants = [
      { w: 28, h: 54, count: 1 },
      { w: 42, h: 66, count: 1 },
      { w: 58, h: 52, count: 2 },
      { w: 76, h: 62, count: 3 },
    ];
    const pool = score < 300 ? variants.slice(0, 2) : score < 800 ? variants.slice(0, 3) : variants;
    const v = pool[Math.floor(Math.random() * pool.length)];
    obstacles.push({
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
      type: "cactus",
      x: W + 28,
      y: groundY - v.h,
      width: v.w,
      height: v.h,
      count: v.count,
      passed: false,
    });
  }

  function scheduleNextGap(lastObstacleWidth = 38) {
    const safeGap = game.speed * (config.reactionMs / 1000);
    const scoreGap = Math.max(0, 110 - game.score / 18);
    game.nextSpawnDistance = Math.max(config.minGap, safeGap + scoreGap + lastObstacleWidth + Math.random() * 160);
  }

  function getDinoHitbox() {
    const duck = dino.state === "duck";
    if (duck) {
      return { x: dino.x + 8, y: dino.y + 26, width: 47, height: 26 };
    }
    return { x: dino.x + 9, y: dino.y + 5, width: 38, height: 49 };
  }

  function getObstacleHitbox(o) {
    if (o.type === "bird") {
      return { x: o.x + 8, y: o.y + 8, width: o.width - 16, height: o.height - 14 };
    }
    return { x: o.x + 4, y: o.y + 6, width: o.width - 8, height: o.height - 8 };
  }

  function intersects(a, b) {
    return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  }

  function update(dt) {
    if (game.status !== "running") return;

    game.elapsed += dt;
    game.score += game.speed * config.scoreRate * dt;
    game.speed = Math.min(config.maxSpeed, config.baseSpeed + game.score * 0.145);
    game.theme = Math.floor(game.score / 700) % 2 === 0 ? "day" : "night";
    game.groundOffset = (game.groundOffset + game.speed * dt) % 40;
    game.distanceSinceSpawn += game.speed * dt;

    if (game.score - game.milestone >= 100) {
      game.milestone += 100;
      playTone("score");
    }

    if (isGrounded()) {
      dino.jumpLock = false;
      dino.state = game.duckHeld ? "duck" : "run";
    }

    if (!isGrounded()) {
      dino.state = "jump";
    }

    dino.velocityY += config.gravity * dt;
    dino.y += dino.velocityY * dt;
    if (dino.y > groundY - dino.height) {
      dino.y = groundY - dino.height;
      dino.velocityY = 0;
    }

    dino.runTimer += dt * game.speed;
    if (dino.runTimer > 82) {
      dino.runTimer = 0;
      dino.runFrame = 1 - dino.runFrame;
    }

    for (const cloud of clouds) {
      cloud.x -= game.speed * dt * 0.08 * cloud.s;
      if (cloud.x < -80) cloud.x = W + 80 + Math.random() * 160;
    }

    for (const hill of hills) {
      hill.x -= game.speed * dt * 0.16;
      if (hill.x + hill.w < -30) hill.x = W + Math.random() * 140;
    }

    if (game.distanceSinceSpawn >= game.nextSpawnDistance) {
      spawnObstacle();
      const last = obstacles[obstacles.length - 1];
      scheduleNextGap(last.width);
      game.distanceSinceSpawn = 0;
    }

    for (const obstacle of obstacles) {
      obstacle.x -= game.speed * dt;
      if (obstacle.type === "bird") obstacle.flap += dt * 12;
      if (!obstacle.passed && obstacle.x + obstacle.width < dino.x) {
        obstacle.passed = true;
      }
    }
    obstacles = obstacles.filter((obstacle) => obstacle.x + obstacle.width > -40);

    const dinoBox = getDinoHitbox();
    for (const obstacle of obstacles) {
      if (intersects(dinoBox, getObstacleHitbox(obstacle))) {
        endGame();
        break;
      }
    }
    setHud();
  }

  function skyColor() {
    if (game.theme === "night") return ["#111827", "#273449", "#f4d06f"];
    return ["#fbe9bf", "#f6c77a", "#d85736"];
  }

  function drawCloud(x, y, s) {
    ctx.fillStyle = game.theme === "night" ? "rgba(236,242,255,0.25)" : "rgba(255,255,255,0.72)";
    ctx.fillRect(x, y + 10 * s, 36 * s, 10 * s);
    ctx.fillRect(x + 10 * s, y, 18 * s, 20 * s);
    ctx.fillRect(x + 26 * s, y + 5 * s, 22 * s, 15 * s);
  }

  function drawDino() {
    const duck = dino.state === "duck";
    const dead = dino.state === "dead";
    const x = dino.x;
    const y = duck ? dino.y + 17 : dino.y;
    ctx.fillStyle = dead ? "#7f1d1d" : "#2f4f3e";

    if (duck) {
      ctx.fillRect(x + 4, y + 22, 48, 22);
      ctx.fillRect(x + 36, y + 12, 24, 18);
      ctx.fillRect(x + 55, y + 18, 8, 7);
      ctx.fillRect(x, y + 30, 9, 8);
    } else {
      ctx.fillRect(x + 14, y + 17, 31, 35);
      ctx.fillRect(x + 31, y + 2, 25, 23);
      ctx.fillRect(x + 52, y + 9, 7, 6);
      ctx.fillRect(x + 4, y + 28, 16, 8);
      ctx.fillRect(x + 8, y + 35, 9, 7);
    }

    ctx.fillStyle = "#fbf1d7";
    ctx.fillRect(x + 48, y + 9, 4, 4);
    ctx.fillStyle = "#2f4f3e";

    if (dino.state === "jump" || dead) {
      ctx.fillRect(x + 18, y + 49, 9, 10);
      ctx.fillRect(x + 37, y + 49, 9, 10);
    } else if (duck) {
      ctx.fillRect(x + 19, y + 42, 13, 7);
      ctx.fillRect(x + 42, y + 42, 13, 7);
    } else if (dino.runFrame === 0) {
      ctx.fillRect(x + 17, y + 51, 9, 12);
      ctx.fillRect(x + 38, y + 49, 9, 8);
    } else {
      ctx.fillRect(x + 18, y + 49, 9, 8);
      ctx.fillRect(x + 37, y + 51, 9, 12);
    }

    if (game.debugHitboxes) drawBox(getDinoHitbox(), "#0ea5e9");
  }

  function drawCactus(o) {
    ctx.fillStyle = "#166534";
    const stemW = Math.max(12, Math.floor(o.width / (o.count + 1)));
    for (let i = 0; i < o.count; i++) {
      const sx = o.x + i * (stemW + 8) + 4;
      const h = o.height - (i % 2) * 10;
      const sy = groundY - h;
      ctx.fillRect(sx, sy, stemW, h);
      ctx.fillRect(sx - 7, sy + 18, 8, 8);
      ctx.fillRect(sx + stemW - 1, sy + 30, 9, 8);
      ctx.fillRect(sx + 3, sy - 4, stemW - 6, 5);
    }
  }

  function drawBird(o) {
    const wing = Math.sin(o.flap) > 0 ? -8 : 8;
    ctx.fillStyle = "#3f2c5f";
    ctx.fillRect(o.x + 16, o.y + 13, 27, 12);
    ctx.fillRect(o.x + 38, o.y + 9, 11, 9);
    ctx.fillRect(o.x + 6, o.y + 16, 12, 5);
    ctx.fillRect(o.x + 22, o.y + 12 + wing, 22, 7);
    ctx.fillRect(o.x + 47, o.y + 12, 7, 4);
  }

  function drawObstacle(o) {
    if (o.type === "bird") drawBird(o);
    else drawCactus(o);
    if (game.debugHitboxes) drawBox(getObstacleHitbox(o), "#ef4444");
  }

  function drawBox(box, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.strokeRect(box.x, box.y, box.width, box.height);
    ctx.restore();
  }

  function drawBackground() {
    const [top, bottom, orb] = skyColor();
    const gradient = ctx.createLinearGradient(0, 0, 0, H);
    gradient.addColorStop(0, top);
    gradient.addColorStop(1, bottom);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = orb;
    if (game.theme === "night") {
      ctx.beginPath();
      ctx.arc(778, 56, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = top;
      ctx.beginPath();
      ctx.arc(787, 48, 18, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(780, 58, 25, 0, Math.PI * 2);
      ctx.fill();
    }

    clouds.forEach((cloud) => drawCloud(cloud.x, cloud.y, cloud.s));

    ctx.fillStyle = game.theme === "night" ? "rgba(111, 129, 151, 0.42)" : "rgba(185, 133, 69, 0.35)";
    for (const hill of hills) {
      ctx.beginPath();
      ctx.moveTo(hill.x, groundY);
      ctx.quadraticCurveTo(hill.x + hill.w * 0.45, hill.y, hill.x + hill.w, groundY);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawGround() {
    ctx.fillStyle = game.theme === "night" ? "#c7b88f" : "#6f5535";
    ctx.fillRect(0, groundY, W, 4);
    ctx.fillStyle = game.theme === "night" ? "rgba(243, 238, 220, 0.65)" : "rgba(70, 54, 36, 0.48)";
    for (let x = -game.groundOffset; x < W + 40; x += 40) {
      ctx.fillRect(x, groundY + 18 + ((x / 40) % 3) * 8, 16, 3);
      ctx.fillRect(x + 24, groundY + 42, 7, 3);
    }
  }

  function render() {
    drawBackground();
    drawGround();
    obstacles.forEach(drawObstacle);
    drawDino();
  }

  function loop(time) {
    const rawDt = (time - game.lastTime) / 1000 || 0;
    game.lastTime = time;
    const dt = Math.min(rawDt, 0.033);
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  function handleKeyDown(event) {
    const key = event.key.toLowerCase();
    if ([" ", "arrowup", "arrowdown"].includes(key)) event.preventDefault();
    if (key === " " || key === "arrowup" || key === "w") jump();
    if (key === "arrowdown" || key === "s") setDuck(true);
    if (key === "p" || key === "escape") togglePause();
    if (key === "enter" && game.status === "gameOver") resetGame();
    if (key === "h") game.debugHitboxes = !game.debugHitboxes;
  }

  function handleKeyUp(event) {
    const key = event.key.toLowerCase();
    if (key === "arrowdown" || key === "s") setDuck(false);
  }

  function bindHold(button, onStart, onEnd) {
    const start = (event) => {
      event.preventDefault();
      onStart();
    };
    const end = (event) => {
      event.preventDefault();
      onEnd();
    };
    button.addEventListener("pointerdown", start);
    button.addEventListener("pointerup", end);
    button.addEventListener("pointercancel", end);
    button.addEventListener("pointerleave", end);
  }

  canvas.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    jump();
  });
  jumpTouch.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    jump();
  });
  bindHold(duckTouch, () => setDuck(true), () => setDuck(false));
  pauseBtn.addEventListener("click", togglePause);
  muteBtn.addEventListener("click", toggleMute);
  window.addEventListener("keydown", handleKeyDown, { passive: false });
  window.addEventListener("keyup", handleKeyUp);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && game.status === "running") togglePause();
  });

  statusText.textContent = "按 Space / ↑ / 点击画面开始";
  setOverlay("准备开始", "Space / ↑ / 点击跳跃，S / ↓ 按住下蹲");
  setHud();
  render();
  requestAnimationFrame((time) => {
    game.lastTime = time;
    requestAnimationFrame(loop);
  });
})();
