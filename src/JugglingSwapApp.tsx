// @ts-nocheck
import { useEffect, useRef } from "react";

export function JugglingSwapApp() {
  const shellRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ballCountSelectRef = useRef<HTMLSelectElement | null>(null);
  const gravitySelectRef = useRef<HTMLSelectElement | null>(null);
  const statusTextRef = useRef<HTMLElement | null>(null);
  const scoreTextRef = useRef<HTMLElement | null>(null);
  const selectedFingerTextRef = useRef<HTMLElement | null>(null);
  const nextTextRef = useRef<HTMLElement | null>(null);
  const resetButtonRef = useRef<HTMLButtonElement | null>(null);
  const fullscreenButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const ballCountSelect = ballCountSelectRef.current;
    const gravitySelect = gravitySelectRef.current;
    const statusText = statusTextRef.current;
    const scoreText = scoreTextRef.current;
    const selectedFingerText = selectedFingerTextRef.current;
    const nextText = nextTextRef.current;
    const resetButton = resetButtonRef.current;
    const fullscreenButton = fullscreenButtonRef.current;

    if (
      !canvas ||
      !context ||
      !ballCountSelect ||
      !gravitySelect ||
      !statusText ||
      !scoreText ||
      !selectedFingerText ||
      !nextText ||
      !resetButton ||
      !fullscreenButton
    ) {
      return;
    }

    const fingerIdsBySide = {
      left: ["L1", "L2", "L3"],
      right: ["R1", "R2", "R3"],
    };
    const allFingerIds = [...fingerIdsBySide.left, ...fingerIdsBySide.right];
    const keyFingerMap = {
      1: "L1",
      2: "L2",
      3: "L3",
      4: "R1",
      5: "R2",
      6: "R3",
    };
    const fingerColors = {
      L1: "#1f7d88",
      L2: "#3fa1a8",
      L3: "#67bdb9",
      R1: "#a43b2f",
      R2: "#c56148",
      R3: "#d98a6f",
    };
    const sideColors = {
      left: "#258896",
      right: "#b44735",
    };
    const ballFillColors = [
      "#f0b84f",
      "#7fbf7b",
      "#8f8bd7",
      "#d77fa1",
      "#70a8d8",
      "#c99ad7",
      "#d6c85f",
      "#78c8b3",
      "#d99a64",
      "#8aa6d9",
    ];
    const ballLabels = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
    const ballRadius = 24;
    const catchRadius = 46;
    const floorPadding = 58;
    const airDamping = 0.998;
    const wallBounce = 0.42;
    const centerWallBounce = 0.55;
    const maxThrowSpeed = 720;
    const throwVelocityScale = 0.66;
    const resultResetDelay = 1000;

    let gravity = 95;
    let maxFallSpeed = 260;
    let pixelRatio = 1;
    let width = 1;
    let height = 1;
    let floorY = 1;
    let currentBallCount = 2;
    let selectedFingerId = "L1";
    let mousePointerId = null;
    let lastTime = performance.now();
    let gameState = "playing";
    let message = "玉を掴んで、反対側の指へ渡す";
    let score = 0;
    let resultTimeoutId = null;
    let animationFrameId = null;
    let isDisposed = false;
    let activePointers = new Map();
    let fingers = {};
    let balls = [];

    function clamp(value, min, max) {
      return Math.min(max, Math.max(min, value));
    }

    function distance(a, b) {
      return Math.hypot(a.x - b.x, a.y - b.y);
    }

    function sideLabel(side) {
      return side === "left" ? "左" : "右";
    }

    function oppositeSide(side) {
      return side === "left" ? "right" : "left";
    }

    function sideForFinger(fingerId) {
      return fingerId.startsWith("L") ? "left" : "right";
    }

    function initialBallRatios(count) {
      if (count <= 1) {
        return [0.5];
      }

      const inset = count >= 8 ? 0.1 : count >= 6 ? 0.14 : count === 5 ? 0.18 : count === 4 ? 0.22 : count === 3 ? 0.28 : 0.34;
      const span = 1 - inset * 2;

      return Array.from({ length: count }, (_, index) => inset + (span * index) / (count - 1));
    }

    function resizeCanvas() {
      const rect = canvas.getBoundingClientRect();
      pixelRatio = window.devicePixelRatio || 1;
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.floor(width * pixelRatio);
      canvas.height = Math.floor(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      floorY = height - floorPadding;
    }

    function makeFinger(id, x, y) {
      return {
        id,
        x,
        y,
        lastX: x,
        lastY: y,
        lastTime: performance.now(),
        vx: 0,
        vy: 0,
        active: false,
        hold: null,
      };
    }

    function makeBall(index, x, y, initialRequiredSide) {
      return {
        id: `ball-${index}`,
        label: ballLabels[index],
        x,
        y,
        startX: x,
        startY: y,
        vx: 0,
        vy: 0,
        heldBy: null,
        lastTouchedSide: null,
        initialRequiredSide,
        requiredSide: initialRequiredSide,
        awaitingInitialMovementSide: initialRequiredSide === null,
        hasReachedRequiredSide: false,
        resting: true,
        color: ballFillColors[index],
      };
    }

    function applyGravitySettings() {
      const selectedOption = gravitySelect.selectedOptions[0];
      gravity = Number(gravitySelect.value) || 95;
      maxFallSpeed = Number(selectedOption?.dataset.maxFallSpeed) || 260;
    }

    function resetGame() {
      if (resultTimeoutId !== null) {
        window.clearTimeout(resultTimeoutId);
        resultTimeoutId = null;
      }

      applyGravitySettings();
      currentBallCount = Number(ballCountSelect.value);
      const startY = Math.max(118, height * 0.35);
      const xRatios = initialBallRatios(currentBallCount);
      balls = xRatios.map((ratio, index) => {
        const initialRequiredSide = Math.abs(ratio - 0.5) < 0.001 ? null : ratio < 0.5 ? "left" : "right";

        return makeBall(index, width * ratio, startY, initialRequiredSide);
      });

      fingers = {};
      for (const fingerId of allFingerIds) {
        const side = sideForFinger(fingerId);
        const index = fingerIdsBySide[side].indexOf(fingerId);
        const x = side === "left" ? width * 0.18 + index * 42 : width * 0.82 - index * 42;
        fingers[fingerId] = makeFinger(fingerId, x, floorY - 86);
      }

      activePointers = new Map();
      mousePointerId = null;
      selectedFingerId = fingers[selectedFingerId] ? selectedFingerId : "L1";
      gameState = "playing";
      score = 0;
      message = "玉を掴んで、反対側の指へ渡す";
      lastTime = performance.now();
      updateStatus();
    }

    function pointerPoint(event) {
      const rect = canvas.getBoundingClientRect();

      return {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
    }

    function activePointersHasFinger(fingerId) {
      for (const active of activePointers.values()) {
        if (active.fingerId === fingerId) {
          return true;
        }
      }
      return false;
    }

    function assignTouchFinger(point) {
      const side = point.x < width / 2 ? "left" : "right";
      const candidates = fingerIdsBySide[side]
        .filter((id) => !activePointersHasFinger(id))
        .map((id) => ({ id, distance: distance(fingers[id], point) }))
        .sort((a, b) => a.distance - b.distance);

      return candidates[0]?.id ?? fingerIdsBySide[side][0];
    }

    function ballById(ballId) {
      return balls.find((ball) => ball.id === ballId) ?? null;
    }

    function heldBallForFinger(finger) {
      return finger.hold ? ballById(finger.hold) : null;
    }

    function fail(nextMessage) {
      if (gameState !== "playing") {
        return;
      }
      gameState = "failed";
      message = nextMessage;
      releaseAllBalls();
      updateStatus();
      scheduleReset();
    }

    function releaseAllBalls() {
      for (const finger of Object.values(fingers)) {
        finger.hold = null;
      }
      for (const ball of balls) {
        ball.heldBy = null;
      }
    }

    function attachBall(finger, ball) {
      if (!finger || !ball || finger.hold || ball.heldBy || gameState !== "playing") {
        return;
      }

      const side = sideForFinger(finger.id);
      const activeRequiredSide = ball.requiredSide;
      const waitsForMovementSide = ball.awaitingInitialMovementSide && activeRequiredSide === null;
      if (activeRequiredSide !== null && activeRequiredSide !== side) {
        const targetLabel = sideLabel(activeRequiredSide);
        fail(`${ball.label}は次に${targetLabel}で触る必要があります`);
        return;
      }

      if (activeRequiredSide === side) {
        score += 1;
      }

      const nextSide = oppositeSide(side);
      ball.heldBy = finger.id;
      if (waitsForMovementSide) {
        ball.requiredSide = null;
      } else {
        ball.lastTouchedSide = side;
        ball.requiredSide = nextSide;
      }
      ball.hasReachedRequiredSide = false;
      ball.resting = false;
      ball.x = finger.x;
      ball.y = finger.y;
      ball.vx = 0;
      ball.vy = 0;
      finger.hold = ball.id;
      message = waitsForMovementSide
        ? `${ball.label}: 移動した側で受ける`
        : `${ball.label}: 次は${sideLabel(nextSide)}`;
      updateStatus();
    }

    function detachBall(finger) {
      const ball = heldBallForFinger(finger);
      if (!ball) {
        finger.hold = null;
        return;
      }

      const rawVx = finger.vx * throwVelocityScale;
      const rawVy = finger.vy * throwVelocityScale;
      const speed = Math.hypot(rawVx, rawVy);
      const scale = speed > maxThrowSpeed ? maxThrowSpeed / speed : 1;
      ball.heldBy = null;
      ball.resting = false;
      ball.vx = rawVx * scale;
      ball.vy = rawVy * scale;
      finger.hold = null;
    }

    function moveFinger(fingerId, point) {
      const finger = fingers[fingerId];
      if (!finger || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
        return;
      }

      const now = performance.now();
      const dt = Math.max(0.001, (now - finger.lastTime) / 1000);
      const nextX = clamp(point.x, 10, width - 10);
      const nextY = clamp(point.y, 10, floorY - ballRadius - 10);
      finger.vx = (nextX - finger.lastX) / dt;
      finger.vy = (nextY - finger.lastY) / dt;
      finger.lastX = nextX;
      finger.lastY = nextY;
      finger.lastTime = now;
      finger.x = nextX;
      finger.y = nextY;
      finger.active = true;

      const ball = heldBallForFinger(finger);
      if (ball) {
        ball.x = finger.x;
        ball.y = finger.y;
        ball.vx = 0;
        ball.vy = 0;
      }
    }

    function tryCatchBalls() {
      if (gameState !== "playing") {
        return;
      }

      const candidates = [];
      for (const finger of Object.values(fingers)) {
        if (!finger.active || finger.hold) {
          continue;
        }
        for (const ball of balls) {
          if (ball.heldBy) {
            continue;
          }
          const d = distance(finger, ball);
          if (d <= catchRadius) {
            candidates.push({ finger, ball, distance: d });
          }
        }
      }

      candidates.sort((a, b) => a.distance - b.distance);
      const usedFingers = new Set();
      const usedBalls = new Set();
      for (const candidate of candidates) {
        if (usedFingers.has(candidate.finger.id) || usedBalls.has(candidate.ball.id)) {
          continue;
        }
        attachBall(candidate.finger, candidate.ball);
        usedFingers.add(candidate.finger.id);
        usedBalls.add(candidate.ball.id);
      }
    }

    function movementSideForBall(ball) {
      const centerX = width / 2;
      if (ball.x <= centerX - ballRadius) {
        return "left";
      }
      if (ball.x >= centerX + ballRadius) {
        return "right";
      }

      return null;
    }

    function assignInitialMovementSide(ball) {
      if (!ball.awaitingInitialMovementSide) {
        return;
      }

      const movementSide = movementSideForBall(ball);
      if (movementSide === null) {
        return;
      }

      ball.awaitingInitialMovementSide = false;
      ball.hasReachedRequiredSide = true;
      ball.requiredSide = movementSide;
      message = `${ball.label}: ${sideLabel(movementSide)}側で受ける`;
    }

    function updateBalls(dt) {
      for (const ball of balls) {
        if (ball.heldBy) {
          const finger = fingers[ball.heldBy];
          ball.x = finger.x;
          ball.y = finger.y;
          assignInitialMovementSide(ball);
          continue;
        }

        if (ball.resting) {
          ball.x = ball.startX;
          ball.y = ball.startY;
          ball.vx = 0;
          ball.vy = 0;
          continue;
        }

        ball.vy += gravity * dt;
        ball.vx *= airDamping;
        ball.vy *= airDamping;
        ball.vy = Math.min(ball.vy, maxFallSpeed);
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        assignInitialMovementSide(ball);

        if (ball.x < ballRadius) {
          ball.x = ballRadius;
          ball.vx = Math.abs(ball.vx) * wallBounce;
        }
        if (ball.x > width - ballRadius) {
          ball.x = width - ballRadius;
          ball.vx = -Math.abs(ball.vx) * wallBounce;
        }
        const centerX = width / 2;
        const centerWallSide = ball.requiredSide;
        if (centerWallSide === "left" && ball.x <= centerX - ballRadius) {
          ball.hasReachedRequiredSide = true;
        }
        if (centerWallSide === "right" && ball.x >= centerX + ballRadius) {
          ball.hasReachedRequiredSide = true;
        }
        if (ball.hasReachedRequiredSide && centerWallSide === "left" && ball.x > centerX - ballRadius) {
          ball.x = centerX - ballRadius;
          ball.vx = -Math.abs(ball.vx) * centerWallBounce;
        }
        if (ball.hasReachedRequiredSide && centerWallSide === "right" && ball.x < centerX + ballRadius) {
          ball.x = centerX + ballRadius;
          ball.vx = Math.abs(ball.vx) * centerWallBounce;
        }
        if (ball.y < ballRadius) {
          ball.y = ballRadius;
          ball.vy = Math.abs(ball.vy) * 0.24;
        }
        if (ball.y + ballRadius >= floorY) {
          fail(`${ball.label}が床に落ちました`);
          return;
        }
      }
    }

    function scheduleReset() {
      if (resultTimeoutId !== null) {
        return;
      }
      resultTimeoutId = window.setTimeout(() => {
        resultTimeoutId = null;
        resetGame();
      }, resultResetDelay);
    }

    function nextSummary() {
      const leftCount = balls.filter((ball) => ball.requiredSide === "left").length;
      const rightCount = balls.filter((ball) => ball.requiredSide === "right").length;
      const freeCount = balls.length - leftCount - rightCount;
      const freeText = freeCount > 0 ? ` / 自由 ${freeCount}` : "";

      return `左 ${leftCount} / 右 ${rightCount}${freeText}`;
    }

    function updateStatus() {
      statusText.textContent = gameState === "playing" ? message : "失敗";
      scoreText.textContent = String(score);
      selectedFingerText.textContent = selectedFingerId;
      nextText.textContent = nextSummary();
    }

    function drawSideBands() {
      context.save();
      context.fillStyle = "rgba(37, 136, 150, 0.06)";
      context.fillRect(0, 0, width / 2, height);
      context.fillStyle = "rgba(180, 71, 53, 0.06)";
      context.fillRect(width / 2, 0, width / 2, height);
      context.strokeStyle = "rgba(39, 37, 34, 0.16)";
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(width / 2, 0);
      context.lineTo(width / 2, height);
      context.stroke();
      context.strokeStyle = "rgba(39, 37, 34, 0.16)";
      context.lineWidth = 8;
      context.setLineDash([12, 12]);
      context.beginPath();
      context.moveTo(width / 2, 68);
      context.lineTo(width / 2, floorY);
      context.stroke();
      context.setLineDash([]);
      context.restore();
    }

    function drawFloor() {
      context.save();
      context.strokeStyle = "rgba(39, 37, 34, 0.3)";
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(0, floorY);
      context.lineTo(width, floorY);
      context.stroke();
      context.fillStyle = "rgba(39, 37, 34, 0.56)";
      context.font = "700 12px system-ui";
      context.fillText("床", 22, floorY - 10);
      context.restore();
    }

    function drawBall(ball) {
      const requiredColor =
        ball.requiredSide === null ? "rgba(39, 37, 34, 0.46)" : sideColors[ball.requiredSide];

      context.save();
      if (!ball.resting && !ball.heldBy) {
        context.strokeStyle = "rgba(39, 37, 34, 0.14)";
        context.lineWidth = 1;
        context.setLineDash([4, 8]);
        context.beginPath();
        context.moveTo(ball.x, ball.y + ballRadius + 4);
        context.lineTo(ball.x + ball.vx * 0.12, ball.y + ball.vy * 0.12 + ballRadius + 4);
        context.stroke();
        context.setLineDash([]);
      }

      context.fillStyle = ball.color;
      context.strokeStyle = requiredColor;
      context.lineWidth = ball.heldBy ? 5 : 3;
      context.beginPath();
      context.arc(ball.x, ball.y, ballRadius, 0, Math.PI * 2);
      context.fill();
      context.stroke();

      context.fillStyle = "#272522";
      context.font = "900 16px system-ui";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(ball.label, ball.x, ball.y);

      if (ball.heldBy) {
        const finger = fingers[ball.heldBy];
        context.strokeStyle = fingerColors[finger.id];
        context.lineWidth = 2;
        context.globalAlpha = 0.45;
        context.beginPath();
        context.moveTo(finger.x, finger.y);
        context.lineTo(ball.x, ball.y);
        context.stroke();
      }
      context.restore();
    }

    function drawFinger(finger) {
      if (!finger.active) {
        return;
      }

      const selected = finger.id === selectedFingerId;
      context.save();
      context.fillStyle = fingerColors[finger.id];
      context.strokeStyle = selected ? "#181714" : "#ffffff";
      context.lineWidth = selected ? 4 : 2;
      context.beginPath();
      context.arc(finger.x, finger.y, selected ? 18 : 15, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      context.fillStyle = "#ffffff";
      context.font = "800 11px system-ui";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(finger.id, finger.x, finger.y);
      context.restore();
    }

    function drawResultOverlay() {
      if (gameState === "playing") {
        return;
      }

      context.save();
      context.fillStyle = "rgba(247, 243, 234, 0.78)";
      context.fillRect(0, 0, width, height);
      context.fillStyle = "#a13c32";
      context.font = `800 ${Math.max(30, Math.min(52, width * 0.045))}px system-ui`;
      context.textAlign = "center";
      context.fillText("失敗", width / 2, height * 0.44);
      context.fillStyle = "rgba(39, 37, 34, 0.72)";
      context.font = "700 16px system-ui";
      context.fillText(message, width / 2, height * 0.44 + 38);
      context.restore();
    }

    function draw() {
      context.clearRect(0, 0, width, height);
      context.fillStyle = "#f7f3ea";
      context.fillRect(0, 0, width, height);
      drawSideBands();
      drawFloor();

      for (const ball of balls) {
        drawBall(ball);
      }
      for (const finger of Object.values(fingers)) {
        drawFinger(finger);
      }
      drawResultOverlay();
    }

    function tick(now) {
      if (isDisposed) {
        return;
      }
      const dt = clamp((now - lastTime) / 1000, 0.001, 0.033);
      lastTime = now;

      if (gameState === "playing") {
        updateBalls(dt);
        tryCatchBalls();
        updateStatus();
      }
      draw();
      animationFrameId = requestAnimationFrame(tick);
    }

    function preventNativeTouch(event) {
      if (event.cancelable) {
        event.preventDefault();
      }
    }

    function handlePointerDown(event) {
      event.preventDefault();
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic pointer events may not be capturable.
      }
      const point = pointerPoint(event);
      const fingerId = event.pointerType === "mouse" ? selectedFingerId : assignTouchFinger(point);
      const finger = fingers[fingerId];
      if (finger) {
        finger.lastX = point.x;
        finger.lastY = point.y;
        finger.lastTime = performance.now();
        finger.vx = 0;
        finger.vy = 0;
      }
      mousePointerId = event.pointerType === "mouse" ? event.pointerId : mousePointerId;
      activePointers.set(event.pointerId, { fingerId, pointerType: event.pointerType });
      moveFinger(fingerId, point);
      tryCatchBalls();
    }

    function handlePointerMove(event) {
      const active = activePointers.get(event.pointerId);
      if (!active) {
        return;
      }
      event.preventDefault();
      moveFinger(active.fingerId, pointerPoint(event));
      tryCatchBalls();
    }

    function endPointer(event) {
      const active = activePointers.get(event.pointerId);
      if (active) {
        const finger = fingers[active.fingerId];
        if (finger) {
          detachBall(finger);
          finger.active = false;
        }
      }
      activePointers.delete(event.pointerId);
      if (mousePointerId === event.pointerId) {
        mousePointerId = null;
      }
    }

    function handleKeyDown(event) {
      const nextFingerId = keyFingerMap[event.key];
      if (nextFingerId && fingers[nextFingerId]) {
        selectedFingerId = nextFingerId;
        updateStatus();
      }
      if (event.key === "r" || event.key === "R") {
        resetGame();
      }
    }

    function handleGravityChange() {
      applyGravitySettings();
      message = `重力: ${gravitySelect.selectedOptions[0]?.textContent ?? "月面"}`;
      updateStatus();
    }

    async function handleFullscreenClick() {
      const root = shellRef.current ?? document.documentElement;
      const fullscreenDocument = document;
      try {
        if (document.fullscreenElement || fullscreenDocument.webkitFullscreenElement) {
          const exitFullscreen = document.exitFullscreen ?? fullscreenDocument.webkitExitFullscreen;
          if (!exitFullscreen) {
            throw new Error("Fullscreen exit is not available.");
          }
          await exitFullscreen.call(document);
        } else {
          const requestFullscreen = root.requestFullscreen ?? root.webkitRequestFullscreen;
          if (!requestFullscreen) {
            throw new Error("Fullscreen request is not available.");
          }
          await requestFullscreen.call(root);
        }
      } catch {
        message = "このブラウザでは全画面に切り替えられません";
        updateStatus();
      }
    }

    function updateFullscreenButton() {
      fullscreenButton.textContent = document.fullscreenElement || document.webkitFullscreenElement ? "解除" : "全画面";
    }

    function handleResize() {
      resizeCanvas();
      resetGame();
    }

    const touchEventOptions = { passive: false };
    canvas.addEventListener("touchstart", preventNativeTouch, touchEventOptions);
    canvas.addEventListener("touchmove", preventNativeTouch, touchEventOptions);
    canvas.addEventListener("touchcancel", preventNativeTouch, touchEventOptions);
    for (const eventName of ["gesturestart", "gesturechange", "gestureend"]) {
      canvas.addEventListener(eventName, preventNativeTouch, touchEventOptions);
    }
    canvas.addEventListener("pointerdown", handlePointerDown);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);
    window.addEventListener("keydown", handleKeyDown);
    ballCountSelect.addEventListener("change", resetGame);
    gravitySelect.addEventListener("change", handleGravityChange);
    resetButton.addEventListener("click", resetGame);
    fullscreenButton.addEventListener("click", handleFullscreenClick);
    document.addEventListener("fullscreenchange", updateFullscreenButton);
    document.addEventListener("webkitfullscreenchange", updateFullscreenButton);
    window.addEventListener("resize", handleResize);

    resizeCanvas();
    resetGame();
    updateFullscreenButton();
    animationFrameId = requestAnimationFrame(tick);

    return () => {
      isDisposed = true;
      if (animationFrameId !== null) {
        window.cancelAnimationFrame(animationFrameId);
      }
      if (resultTimeoutId !== null) {
        window.clearTimeout(resultTimeoutId);
      }
      canvas.removeEventListener("touchstart", preventNativeTouch);
      canvas.removeEventListener("touchmove", preventNativeTouch);
      canvas.removeEventListener("touchcancel", preventNativeTouch);
      for (const eventName of ["gesturestart", "gesturechange", "gestureend"]) {
        canvas.removeEventListener(eventName, preventNativeTouch);
      }
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", endPointer);
      canvas.removeEventListener("pointercancel", endPointer);
      window.removeEventListener("keydown", handleKeyDown);
      ballCountSelect.removeEventListener("change", resetGame);
      gravitySelect.removeEventListener("change", handleGravityChange);
      resetButton.removeEventListener("click", resetGame);
      fullscreenButton.removeEventListener("click", handleFullscreenClick);
      document.removeEventListener("fullscreenchange", updateFullscreenButton);
      document.removeEventListener("webkitfullscreenchange", updateFullscreenButton);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  return (
    <main className="app-shell swap-shell" ref={shellRef}>
      <section className="toolbar swap-toolbar" aria-label="球投げ交換操作">
        <div className="control-group">
          <span>玉数</span>
          <select ref={ballCountSelectRef} aria-label="玉数" defaultValue="2">
            <option value="1">1個</option>
            <option value="2">2個</option>
            <option value="3">3個</option>
            <option value="4">4個</option>
            <option value="5">5個</option>
            <option value="6">6個</option>
            <option value="7">7個</option>
            <option value="8">8個</option>
            <option value="9">9個</option>
            <option value="10">10個</option>
          </select>
        </div>
        <div className="control-group">
          <span>重力</span>
          <select ref={gravitySelectRef} aria-label="重力" defaultValue="95">
            <option value="35" data-max-fall-speed="120">ごく弱い</option>
            <option value="60" data-max-fall-speed="180">かなり弱い</option>
            <option value="95" data-max-fall-speed="260">月面</option>
            <option value="170" data-max-fall-speed="360">弱め</option>
            <option value="480" data-max-fall-speed="740">地球寄り</option>
          </select>
        </div>
        <div className="control-group" aria-label="状態">
          <span>状態</span>
          <strong ref={statusTextRef}>準備中</strong>
        </div>
        <div className="control-group" aria-label="成功">
          <span>成功</span>
          <strong ref={scoreTextRef}>0</strong>
        </div>
        <div className="control-group">
          <span>選択指</span>
          <strong ref={selectedFingerTextRef}>L1</strong>
        </div>
        <div className="control-group" aria-label="次">
          <span>次</span>
          <strong ref={nextTextRef}>自由</strong>
        </div>
        <button className="swap-action-button" ref={resetButtonRef} type="button">
          リセット
        </button>
        <button className="swap-action-button" ref={fullscreenButtonRef} type="button">
          全画面
        </button>
        <div className="swap-hint">
          iPad: 玉に触れて掴み、指を動かして離すと投げます。右で触った玉は次に左、左で触った玉は次に右で触ります。
          PC: 1-3でL1-L3、4-6でR1-R3を選びます。
        </div>
      </section>
      <canvas ref={canvasRef} aria-label="球投げ交換キャンバス" className="trace-canvas" />
    </main>
  );
}
