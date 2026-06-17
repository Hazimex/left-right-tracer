// @ts-nocheck
import { useEffect, useRef } from "react";

export function PolygonSwapApp() {
  const shellRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const shapeSelectRef = useRef<HTMLSelectElement | null>(null);
  const statusTextRef = useRef<HTMLElement | null>(null);
  const selectedFingerTextRef = useRef<HTMLElement | null>(null);
  const holdTextRef = useRef<HTMLElement | null>(null);
  const resetButtonRef = useRef<HTMLButtonElement | null>(null);
  const fullscreenButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const shapeSelect = shapeSelectRef.current;
    const statusText = statusTextRef.current;
    const selectedFingerText = selectedFingerTextRef.current;
    const holdText = holdTextRef.current;
    const resetButton = resetButtonRef.current;
    const fullscreenButton = fullscreenButtonRef.current;

    if (!canvas || !context || !shapeSelect || !statusText || !selectedFingerText || !holdText || !resetButton || !fullscreenButton) {
      return;
    }

    const allVertexIds = ["A", "B", "C", "D", "E"];
    const leftFingerIds = ["L1", "L2", "L3", "L4", "L5"];
    const rightFingerIds = ["R1", "R2", "R3", "R4", "R5"];
    const keyFingerMap = {
      1: "L1",
      2: "L2",
      3: "L3",
      4: "L4",
      5: "L5",
      6: "R1",
      7: "R2",
      8: "R3",
      9: "R4",
      0: "R5",
    };
    const fingerColors = {
      L1: "#1f7d88",
      L2: "#3fa1a8",
      L3: "#67bdb9",
      L4: "#8fd3c9",
      L5: "#b1e1d4",
      R1: "#a43b2f",
      R2: "#c56148",
      R3: "#d98a6f",
      R4: "#e6aa8d",
      R5: "#efc5a9",
    };
    const polygonColors = {
      left: "#2f9aa3",
      right: "#bc4a37",
    };
    const snapRadius = 44;
    const fallingSnapRadius = 62;
    const vertexRadius = 15;
    const targetTolerance = 40;
    const floorPadding = 58;
    const floorSafetyGap = 10;
    const floorContactTolerance = 4;
    const gravity = 120;
    const maxVelocity = 150;
    const maxThrowVelocity = 180;
    const throwVelocityStaleMs = 180;
    const grabIntentWindowMs = 240;
    const grabMoveIntentMs = 140;
    const grabMoveThreshold = 2.5;
    const airDamping = 0.992;
    const edgeStiffness = 0.003;
    const constraintIterations = 2;
    const resultResetDelay = 1000;

    let currentSides = Number(shapeSelect.value) || 3;
    let pixelRatio = 1;
    let width = 1;
    let height = 1;
    let floorY = 1;
    let selectedFingerId = "L1";
    let mousePointerId = null;
    let lastTime = performance.now();
    let gameState = "playing";
    let message = "3角形の目標点に合わせて、左右の図形を交換";
    let resultTimeoutId = null;
    let animationFrameId = null;
    let isDisposed = false;
    let activePointers = new Map();
    let fingers = {};
    let polygons = [];
    let goals = {};

    function clamp(value, min, max) {
      return Math.min(max, Math.max(min, value));
    }

    function distance(a, b) {
      return Math.hypot(a.x - b.x, a.y - b.y);
    }

    function vertexIds() {
      return allVertexIds.slice(0, currentSides);
    }

    function fingerIdsForSide(side) {
      return (side === "left" ? leftFingerIds : rightFingerIds).slice(0, currentSides);
    }

    function activeFingerIds() {
      return [...fingerIdsForSide("left"), ...fingerIdsForSide("right")];
    }

    function shapeName() {
      return `${currentSides}角形`;
    }

    function maxFingerY() {
      return floorY - vertexRadius - floorSafetyGap;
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
      layoutGoals();
    }

    function polygonRadius() {
      return Math.max(82, Math.min(126, width * 0.12, height * 0.22));
    }

    function polygonLayoutPoints(centerX, centerY, radius = polygonRadius()) {
      const ids = vertexIds();
      return ids.map((_, index) => {
        const angle = Math.PI / 2 + (index - (ids.length - 1)) * ((Math.PI * 2) / ids.length);
        return {
          x: centerX + Math.cos(angle) * radius,
          y: centerY + Math.sin(angle) * radius,
        };
      });
    }

    function makeGoal(x, y, goalWidth, goalHeight, radius) {
      return {
        x,
        y,
        width: goalWidth,
        height: goalHeight,
        targetPoints: polygonLayoutPoints(x, y, radius),
      };
    }

    function layoutGoals() {
      const radius = polygonRadius();
      const size = radius * 2;
      goals = {
        left: makeGoal(width * 0.27, height * 0.43, size + 120, size + 120, radius),
        right: makeGoal(width * 0.73, height * 0.43, size + 120, size + 120, radius),
      };
    }

    function makeVertex(x, y) {
      return { x, y, previousX: x, previousY: y, vx: 0, vy: 0, heldBy: null };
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
        active: true,
        hold: null,
        grabIntentUntil: 0,
        lastGrabMoveTime: 0,
      };
    }

    function createPolygon(id, centerX, centerY) {
      const ids = vertexIds();
      const vertices = {};
      const points = polygonLayoutPoints(centerX, centerY);
      ids.forEach((vertexId, index) => {
        vertices[vertexId] = makeVertex(points[index].x, points[index].y);
      });
      return {
        id,
        vertices,
        edges: ids.map((vertexId, index) => {
          const nextVertexId = ids[(index + 1) % ids.length];
          return { a: vertexId, b: nextVertexId, length: distance(vertices[vertexId], vertices[nextVertexId]) };
        }),
      };
    }

    function resetGame() {
      if (resultTimeoutId !== null) {
        window.clearTimeout(resultTimeoutId);
        resultTimeoutId = null;
      }
      layoutGoals();
      const leftCenter = { x: width * 0.27, y: height * 0.39 };
      const rightCenter = { x: width * 0.73, y: height * 0.39 };
      polygons = [createPolygon("left", leftCenter.x, leftCenter.y), createPolygon("right", rightCenter.x, rightCenter.y)];

      const ids = vertexIds();
      const leftVertices = polygons[0].vertices;
      const rightVertices = polygons[1].vertices;
      fingers = {};
      for (let index = 0; index < ids.length; index += 1) {
        const leftFingerId = leftFingerIds[index];
        const rightFingerId = rightFingerIds[index];
        fingers[leftFingerId] = makeFinger(leftFingerId, leftVertices[ids[index]].x, leftVertices[ids[index]].y);
        fingers[rightFingerId] = makeFinger(rightFingerId, rightVertices[ids[index]].x, rightVertices[ids[index]].y);
      }
      for (let index = 0; index < ids.length; index += 1) {
        attachHold(fingers[leftFingerIds[index]], "left", ids[index]);
        attachHold(fingers[rightFingerIds[index]], "right", ids[index]);
      }

      activePointers = new Map();
      mousePointerId = null;
      if (!fingers[selectedFingerId]) {
        selectedFingerId = "L1";
      }
      gameState = "playing";
      message = `${shapeName()}の目標点に合わせて、左右の図形を交換`;
      lastTime = performance.now();
      updateStatus();
    }

    function polygonById(id) {
      return polygons.find((polygon) => polygon.id === id);
    }

    function vertexForHold(hold) {
      return polygonById(hold.polygonId)?.vertices[hold.vertexId] ?? null;
    }

    function heldCount(polygon) {
      if (!polygon) {
        return 0;
      }
      return vertexIds().filter((id) => polygon.vertices[id].heldBy !== null).length;
    }

    function attachHold(finger, polygonId, vertexId) {
      const polygon = polygonById(polygonId);
      const vertex = polygon?.vertices[vertexId];
      if (!finger || !polygon || !vertex || vertex.heldBy !== null) {
        if (finger) {
          finger.hold = null;
        }
        return;
      }
      detachHold(finger);
      finger.hold = { polygonId, vertexId };
      vertex.heldBy = finger.id;
      vertex.x = finger.x;
      vertex.y = finger.y;
      vertex.previousX = finger.x;
      vertex.previousY = finger.y;
      vertex.vx = 0;
      vertex.vy = 0;
    }

    function detachHold(finger) {
      if (!finger?.hold) {
        return;
      }
      const vertex = vertexForHold(finger.hold);
      if (vertex?.heldBy === finger.id) {
        const throwIsFresh = performance.now() - finger.lastTime <= throwVelocityStaleMs;
        const throwVx = throwIsFresh ? finger.vx : 0;
        const throwVy = throwIsFresh ? finger.vy : 0;
        const speed = Math.hypot(throwVx, throwVy);
        const scale = speed > maxThrowVelocity ? maxThrowVelocity / speed : 1;
        vertex.heldBy = null;
        vertex.previousX = vertex.x;
        vertex.previousY = vertex.y;
        vertex.vx = throwVx * scale;
        vertex.vy = throwVy * scale;
      }
      finger.hold = null;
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
      const candidates = activeFingerIds()
        .filter((id) => !activePointersHasFinger(id))
        .map((id) => {
          const finger = fingers[id];
          const fingerDistance = Math.hypot(finger.x - point.x, finger.y - point.y);
          if (finger.hold) {
            return fingerDistance <= snapRadius ? { id, distance: fingerDistance } : null;
          }

          let nearestOpenVertexDistance = Infinity;
          for (const polygon of polygons) {
            for (const vertexId of vertexIds()) {
              const vertex = polygon.vertices[vertexId];
              if (vertex.heldBy !== null) {
                continue;
              }
              nearestOpenVertexDistance = Math.min(nearestOpenVertexDistance, distance(point, vertex));
            }
          }
          return nearestOpenVertexDistance <= fallingSnapRadius ? { id, distance: fingerDistance } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.distance - b.distance);
      return candidates[0]?.id ?? null;
    }

    function markGrabIntent(finger, now = performance.now()) {
      finger.grabIntentUntil = now + grabIntentWindowMs;
      finger.lastGrabMoveTime = now;
    }

    function fingerCanGrab(finger) {
      const now = performance.now();
      return now <= finger.grabIntentUntil || (finger.lastGrabMoveTime > 0 && now - finger.lastGrabMoveTime <= grabMoveIntentMs);
    }

    function moveFinger(fingerId, point) {
      const finger = fingers[fingerId];
      if (!finger || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
        return;
      }
      const now = performance.now();
      const dt = Math.max(0.001, (now - finger.lastTime) / 1000);
      const nextX = clamp(point.x, 10, width - 10);
      const nextY = clamp(point.y, 10, maxFingerY());
      const movedDistance = Math.hypot(nextX - finger.lastX, nextY - finger.lastY);
      if (movedDistance >= grabMoveThreshold) {
        finger.lastGrabMoveTime = now;
      }
      finger.vx = (nextX - finger.lastX) / dt;
      finger.vy = (nextY - finger.lastY) / dt;
      finger.lastX = nextX;
      finger.lastY = nextY;
      finger.lastTime = now;
      finger.x = nextX;
      finger.y = nextY;
      finger.active = true;
      if (finger.hold) {
        const vertex = vertexForHold(finger.hold);
        if (vertex) {
          vertex.x = finger.x;
          vertex.y = finger.y;
          vertex.previousX = finger.x;
          vertex.previousY = finger.y;
          vertex.vx = 0;
          vertex.vy = 0;
        }
      }
    }

    function updateHolds() {
      for (const finger of Object.values(fingers)) {
        if (!finger.active) {
          detachHold(finger);
        }
      }

      const candidates = [];
      for (const finger of Object.values(fingers)) {
        if (!finger.active || finger.hold || !fingerCanGrab(finger)) {
          continue;
        }
        for (const polygon of polygons) {
          const radius = heldCount(polygon) < currentSides ? fallingSnapRadius : snapRadius;
          for (const vertexId of vertexIds()) {
            const vertex = polygon.vertices[vertexId];
            if (vertex.heldBy !== null) {
              continue;
            }
            const d = distance(finger, vertex);
            if (d <= radius) {
              candidates.push({ finger, polygonId: polygon.id, vertexId, distance: d });
            }
          }
        }
      }

      const usedFingers = new Set();
      const usedVertices = new Set();
      candidates.sort((a, b) => a.distance - b.distance);
      for (const candidate of candidates) {
        const key = `${candidate.polygonId}:${candidate.vertexId}`;
        if (usedFingers.has(candidate.finger.id) || usedVertices.has(key)) {
          continue;
        }
        attachHold(candidate.finger, candidate.polygonId, candidate.vertexId);
        usedFingers.add(candidate.finger.id);
        usedVertices.add(key);
      }
    }

    function integrateVertices(dt) {
      for (const polygon of polygons) {
        for (const vertex of Object.values(polygon.vertices)) {
          vertex.previousX = vertex.x;
          vertex.previousY = vertex.y;
          if (vertex.heldBy !== null) {
            const finger = fingers[vertex.heldBy];
            vertex.x = finger.x;
            vertex.y = finger.y;
            vertex.vx = 0;
            vertex.vy = 0;
            continue;
          }
          vertex.vy += gravity * dt;
          vertex.vx *= airDamping;
          vertex.vy *= airDamping;
          const speed = Math.hypot(vertex.vx, vertex.vy);
          if (speed > maxVelocity) {
            vertex.vx = (vertex.vx / speed) * maxVelocity;
            vertex.vy = (vertex.vy / speed) * maxVelocity;
          }
          vertex.x = clamp(vertex.x + vertex.vx * dt, 8, width - 8);
          vertex.y += vertex.vy * dt;
        }
      }
    }

    function solveEdges() {
      for (let iteration = 0; iteration < constraintIterations; iteration += 1) {
        for (const polygon of polygons) {
          if (currentSides - heldCount(polygon) <= 1) {
            continue;
          }
          for (const edge of polygon.edges) {
            const a = polygon.vertices[edge.a];
            const b = polygon.vertices[edge.b];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const currentLength = Math.max(0.001, Math.hypot(dx, dy));
            const difference = currentLength - edge.length;
            const nx = dx / currentLength;
            const ny = dy / currentLength;
            const aWeight = a.heldBy === null ? 1 : 0;
            const bWeight = b.heldBy === null ? 1 : 0;
            const totalWeight = aWeight + bWeight;
            if (totalWeight === 0) {
              continue;
            }
            const correction = difference * edgeStiffness;
            if (aWeight > 0) {
              a.x += nx * correction * (aWeight / totalWeight);
              a.y += ny * correction * (aWeight / totalWeight);
            }
            if (bWeight > 0) {
              b.x -= nx * correction * (bWeight / totalWeight);
              b.y -= ny * correction * (bWeight / totalWeight);
            }
          }
        }
      }
    }

    function updateVelocitiesAfterConstraints(dt) {
      for (const polygon of polygons) {
        for (const vertex of Object.values(polygon.vertices)) {
          if (vertex.heldBy !== null) {
            vertex.vx = 0;
            vertex.vy = 0;
            continue;
          }
          vertex.vx = (vertex.x - vertex.previousX) / Math.max(dt, 0.001);
          vertex.vy = (vertex.y - vertex.previousY) / Math.max(dt, 0.001);
          const speed = Math.hypot(vertex.vx, vertex.vy);
          if (speed > maxVelocity) {
            vertex.vx = (vertex.vx / speed) * maxVelocity;
            vertex.vy = (vertex.vy / speed) * maxVelocity;
          }
        }
      }
    }

    function updatePolygons(dt) {
      integrateVertices(dt);
      solveEdges();
      updateVelocitiesAfterConstraints(dt);
    }

    function targetPointsMatch(vertices, targets, targetIndex = 0, usedVertexIndexes = new Set()) {
      if (targetIndex >= targets.length) {
        return true;
      }
      const target = targets[targetIndex];
      for (let index = 0; index < vertices.length; index += 1) {
        if (usedVertexIndexes.has(index) || distance(vertices[index], target) > targetTolerance) {
          continue;
        }
        usedVertexIndexes.add(index);
        if (targetPointsMatch(vertices, targets, targetIndex + 1, usedVertexIndexes)) {
          return true;
        }
        usedVertexIndexes.delete(index);
      }
      return false;
    }

    function isPolygonOnTargetPoints(polygon, goal) {
      if (!polygon || !goal?.targetPoints) {
        return false;
      }
      const vertices = Object.values(polygon.vertices);
      return vertices.length === currentSides && goal.targetPoints.length === currentSides && targetPointsMatch(vertices, goal.targetPoints);
    }

    function polygonTouchesFloor() {
      const floorLimit = floorY - vertexRadius + floorContactTolerance;
      return polygons.some((polygon) => Object.values(polygon.vertices).some((point) => point.y >= floorLimit));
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

    function checkGameState() {
      if (gameState !== "playing") {
        return;
      }
      const leftPolygon = polygonById("left");
      const rightPolygon = polygonById("right");
      if (polygonTouchesFloor()) {
        gameState = "failed";
        message = "床に触れました";
        updateStatus();
        scheduleReset();
        return;
      }
      if (isPolygonOnTargetPoints(leftPolygon, goals.right) && isPolygonOnTargetPoints(rightPolygon, goals.left)) {
        gameState = "success";
        message = "交換成功";
        updateStatus();
        scheduleReset();
      }
    }

    function updateStatus() {
      const left = polygonById("left");
      const right = polygonById("right");
      statusText.textContent = gameState === "playing" ? message : gameState === "success" ? "成功" : "失敗";
      selectedFingerText.textContent = selectedFingerId;
      holdText.textContent = `左 ${heldCount(left)}/${currentSides} 右 ${heldCount(right)}/${currentSides}`;
    }

    function drawRoundedRect(x, y, w, h, radius) {
      context.beginPath();
      context.roundRect(x, y, w, h, radius);
      context.stroke();
    }

    function drawGoal(goal, label, color) {
      context.save();
      context.strokeStyle = color;
      context.fillStyle = color;
      context.globalAlpha = 0.22;
      context.lineWidth = 2;
      context.setLineDash([8, 7]);
      drawRoundedRect(goal.x - goal.width / 2, goal.y - goal.height / 2, goal.width, goal.height, 10);
      context.setLineDash([]);
      const targets = goal.targetPoints ?? [];
      if (targets.length > 0) {
        context.globalAlpha = 0.16;
        context.beginPath();
        context.moveTo(targets[0].x, targets[0].y);
        for (let index = 1; index < targets.length; index += 1) {
          context.lineTo(targets[index].x, targets[index].y);
        }
        context.closePath();
        context.fill();
        context.globalAlpha = 0.5;
        context.lineWidth = 3;
        context.stroke();
        for (const target of targets) {
          context.globalAlpha = 0.16;
          context.beginPath();
          context.arc(target.x, target.y, targetTolerance, 0, Math.PI * 2);
          context.fill();
          context.globalAlpha = 0.72;
          context.lineWidth = 2;
          context.beginPath();
          context.arc(target.x, target.y, 10, 0, Math.PI * 2);
          context.fillStyle = "#ffffff";
          context.fill();
          context.strokeStyle = color;
          context.stroke();
          context.fillStyle = color;
        }
      }
      context.globalAlpha = 0.9;
      context.font = "700 14px system-ui";
      context.textAlign = "center";
      context.fillText(label, goal.x, goal.y - goal.height / 2 - 12);
      context.restore();
    }

    function drawPolygon(polygon) {
      const color = polygonColors[polygon.id];
      const ids = vertexIds();
      const vertices = polygon.vertices;
      context.save();
      context.fillStyle = `${color}24`;
      context.strokeStyle = color;
      context.lineWidth = 4;
      context.lineJoin = "round";
      context.globalAlpha = gameState === "failed" ? 0.72 : 0.96;
      context.beginPath();
      context.moveTo(vertices[ids[0]].x, vertices[ids[0]].y);
      for (let index = 1; index < ids.length; index += 1) {
        context.lineTo(vertices[ids[index]].x, vertices[ids[index]].y);
      }
      context.closePath();
      context.fill();
      context.stroke();

      for (const vertexId of ids) {
        const vertex = vertices[vertexId];
        const held = vertex.heldBy !== null;
        context.fillStyle = held ? "#ffffff" : "#f7f3ea";
        context.strokeStyle = color;
        context.lineWidth = 3;
        context.beginPath();
        context.arc(vertex.x, vertex.y, vertexRadius, 0, Math.PI * 2);
        context.fill();
        context.stroke();
        context.fillStyle = color;
        context.font = "800 12px system-ui";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(vertexId, vertex.x, vertex.y);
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

      if (finger.hold) {
        const vertex = vertexForHold(finger.hold);
        if (vertex) {
          context.strokeStyle = fingerColors[finger.id];
          context.lineWidth = 2;
          context.globalAlpha = 0.45;
          context.beginPath();
          context.moveTo(finger.x, finger.y);
          context.lineTo(vertex.x, vertex.y);
          context.stroke();
        }
      }
      context.restore();
    }

    function draw() {
      context.clearRect(0, 0, width, height);
      context.fillStyle = "#f7f3ea";
      context.fillRect(0, 0, width, height);

      drawGoal(goals.left, `右${shapeName()}の目標点`, polygonColors.right);
      drawGoal(goals.right, `左${shapeName()}の目標点`, polygonColors.left);

      context.strokeStyle = "rgba(39, 37, 34, 0.28)";
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(0, floorY);
      context.lineTo(width, floorY);
      context.stroke();
      context.fillStyle = "rgba(39, 37, 34, 0.56)";
      context.font = "700 12px system-ui";
      context.fillText("床", 22, floorY - 10);

      for (const polygon of polygons) {
        drawPolygon(polygon);
      }
      for (const finger of Object.values(fingers)) {
        drawFinger(finger);
      }

      if (gameState !== "playing") {
        context.save();
        context.fillStyle = "rgba(247, 243, 234, 0.78)";
        context.fillRect(0, 0, width, height);
        context.fillStyle = gameState === "success" ? "#2f7568" : "#a13c32";
        context.font = `800 ${Math.max(30, Math.min(52, width * 0.045))}px system-ui`;
        context.textAlign = "center";
        context.fillText(gameState === "success" ? "交換成功" : "失敗", width / 2, height * 0.44);
        context.fillStyle = "rgba(39, 37, 34, 0.72)";
        context.font = "700 16px system-ui";
        context.fillText(message, width / 2, height * 0.44 + 38);
        context.restore();
      }
    }

    function tick(now) {
      if (isDisposed) {
        return;
      }
      const dt = clamp((now - lastTime) / 1000, 0.001, 0.033);
      lastTime = now;
      if (gameState === "playing") {
        updateHolds();
        updatePolygons(dt);
        updateHolds();
        checkGameState();
        updateStatus();
      }
      draw();
      animationFrameId = requestAnimationFrame(tick);
    }

    function handlePointerDown(event) {
      event.preventDefault();
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Some synthetic pointer events do not have an active pointer to capture.
      }
      const point = pointerPoint(event);
      const fingerId = event.pointerType === "mouse" ? selectedFingerId : assignTouchFinger(point);
      if (fingerId === null) {
        return;
      }
      const finger = fingers[fingerId];
      if (finger) {
        finger.lastX = clamp(point.x, 10, width - 10);
        finger.lastY = clamp(point.y, 10, maxFingerY());
        finger.lastTime = performance.now();
        finger.vx = 0;
        finger.vy = 0;
        markGrabIntent(finger, finger.lastTime);
      }
      mousePointerId = event.pointerType === "mouse" ? event.pointerId : mousePointerId;
      activePointers.set(event.pointerId, { fingerId, pointerType: event.pointerType });
      moveFinger(fingerId, point);
      updateHolds();
    }

    function handlePointerMove(event) {
      const active = activePointers.get(event.pointerId);
      if (!active) {
        return;
      }
      event.preventDefault();
      moveFinger(active.fingerId, pointerPoint(event));
    }

    function endPointer(event) {
      const active = activePointers.get(event.pointerId);
      if (active) {
        const finger = fingers[active.fingerId];
        if (finger) {
          finger.active = false;
          detachHold(finger);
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

    function handleShapeChange() {
      currentSides = Number(shapeSelect.value);
      selectedFingerId = "L1";
      resetGame();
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

    function handleResize() {
      resizeCanvas();
      resetGame();
    }

    function preventNativeTouch(event) {
      if (event.cancelable) {
        event.preventDefault();
      }
    }

    function updateFullscreenButton() {
      fullscreenButton.textContent = document.fullscreenElement || document.webkitFullscreenElement ? "解除" : "全画面";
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
    shapeSelect.addEventListener("change", handleShapeChange);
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
      shapeSelect.removeEventListener("change", handleShapeChange);
      resetButton.removeEventListener("click", resetGame);
      fullscreenButton.removeEventListener("click", handleFullscreenClick);
      document.removeEventListener("fullscreenchange", updateFullscreenButton);
      document.removeEventListener("webkitfullscreenchange", updateFullscreenButton);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  return (
    <main className="app-shell swap-shell" ref={shellRef}>
      <section className="toolbar swap-toolbar" aria-label="多角形交換操作">
        <div className="control-group">
          <span>形状</span>
          <select ref={shapeSelectRef} aria-label="形状" defaultValue="3">
            <option value="3">3角形</option>
            <option value="4">4角形</option>
            <option value="5">5角形</option>
          </select>
        </div>
        <div className="control-group" aria-label="状態">
          <span>状態</span>
          <strong ref={statusTextRef}>準備中</strong>
        </div>
        <div className="control-group">
          <span>選択指</span>
          <strong ref={selectedFingerTextRef}>L1</strong>
        </div>
        <div className="control-group" aria-label="保持">
          <span>保持</span>
          <strong ref={holdTextRef}>左 3/3 右 3/3</strong>
        </div>
        <button className="swap-action-button" ref={resetButtonRef} type="button">
          リセット
        </button>
        <button className="swap-action-button" ref={fullscreenButtonRef} type="button">
          全画面
        </button>
        <div className="swap-hint">
          成功: 交換先の目標点40px以内に全頂点を合わせます。iPad: 頂点にタッチした指だけが掴みます。PC: 1-5で L1-L5、6-0で R1-R5 を選びます。
        </div>
      </section>
      <canvas ref={canvasRef} aria-label="多角形交換キャンバス" className="trace-canvas" />
    </main>
  );
}
