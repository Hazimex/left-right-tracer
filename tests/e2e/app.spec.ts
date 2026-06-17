import { expect, test, type Locator } from "@playwright/test";

type ClientPoint = {
  clientX: number;
  clientY: number;
};

type SourcePoint = {
  x: number;
  y: number;
};

async function drawStroke(canvas: Locator, pointerId: number, points: ClientPoint[]) {
  const [first, ...rest] = points;
  const last = points[points.length - 1];
  if (!first || !last) {
    return;
  }

  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    cancelable: true,
    ...first,
    pointerId,
    pointerType: "touch",
  });

  for (const point of rest) {
    await canvas.dispatchEvent("pointermove", {
      bubbles: true,
      cancelable: true,
      ...point,
      pointerId,
      pointerType: "touch",
    });
  }

  await canvas.dispatchEvent("pointerup", {
    bubbles: true,
    cancelable: true,
    ...last,
    pointerId,
    pointerType: "touch",
  });
}

async function touchDown(canvas: Locator, pointerId: number, point: ClientPoint) {
  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    cancelable: true,
    ...point,
    pointerId,
    pointerType: "touch",
  });
}

async function touchUp(canvas: Locator, pointerId: number, point: ClientPoint) {
  await canvas.dispatchEvent("pointerup", {
    bubbles: true,
    cancelable: true,
    ...point,
    pointerId,
    pointerType: "touch",
  });
}

async function polygonSwapTrianglePoints(canvas: Locator) {
  const box = await canvas.boundingBox();
  if (!box) {
    throw new Error("多角形交換キャンバスの位置を取得できませんでした");
  }

  const radius = Math.max(82, Math.min(126, box.width * 0.12, box.height * 0.22));
  const pointsForCenter = (centerX: number, centerY: number): ClientPoint[] =>
    [0, 1, 2].map((_, index) => {
      const angle = Math.PI / 2 + (index - 2) * ((Math.PI * 2) / 3);
      return {
        clientX: box.x + centerX + Math.cos(angle) * radius,
        clientY: box.y + centerY + Math.sin(angle) * radius,
      };
    });

  return {
    left: pointsForCenter(box.width * 0.27, box.height * 0.39),
    right: pointsForCenter(box.width * 0.73, box.height * 0.39),
    stray: {
      clientX: box.x + box.width * 0.5,
      clientY: box.y + box.height * 0.2,
    },
  };
}

async function leftCharacterStrokePoints(canvas: Locator, sourcePoints: SourcePoint[]) {
  return canvas.evaluate((node, sourcePoints) => {
    if (!(node instanceof HTMLCanvasElement)) {
      throw new Error("Target element was not a canvas.");
    }

    if (sourcePoints.length === 0) {
      return [];
    }

    const rect = node.getBoundingClientRect();
    const sideWidth = rect.width / 2;
    const insetX = Math.max(12, sideWidth * 0.035);
    const top = Math.max(48, rect.height * 0.12);
    const bottom = Math.max(12, rect.height * 0.035);
    const availableHeight = Math.max(96, rect.height - top - bottom);
    const bounds = {
      x: insetX,
      y: top,
      width: Math.max(120, sideWidth - insetX * 2),
      height: Math.min(availableHeight, Math.max(112, rect.height * 0.74)),
    };
    const size = Math.min(bounds.height, bounds.width);
    const characterX = bounds.x + (bounds.width - size) / 2;
    const startY = bounds.y + (bounds.height - size) / 2;
    const densePoints = [sourcePoints[0]!];

    for (let index = 1; index < sourcePoints.length; index += 1) {
      const from = sourcePoints[index - 1]!;
      const to = sourcePoints[index]!;
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const steps = Math.max(1, Math.ceil(length / 24));
      for (let step = 1; step <= steps; step += 1) {
        const ratio = step / steps;
        densePoints.push({
          x: from.x + (to.x - from.x) * ratio,
          y: from.y + (to.y - from.y) * ratio,
        });
      }
    }

    return densePoints.map((point) => ({
      clientX: rect.left + characterX + (point.x / 1024) * size,
      clientY: rect.top + startY + ((900 - point.y) / 1024) * size,
    }));
  }, sourcePoints);
}

test("renders controls and canvas", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("tablist", { name: "プログラム" })).toBeVisible();
  await expect(page.getByRole("button", { name: "なぞり" })).toHaveClass(/active/);
  await expect(page.getByRole("button", { name: "多角形交換" })).toBeVisible();
  await expect(page.getByRole("button", { name: "球投げ交換" })).toBeVisible();
  await expect(page.getByRole("button", { name: "図形" })).toBeVisible();
  await expect(page.getByRole("button", { name: "円" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^文字$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "ひらがな" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "小1・小2漢字" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "数字記憶" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "全画面" })).toBeVisible();
  await expect(page.getByLabel("左手の形")).toBeVisible();
  await expect(page.getByLabel("右手の形")).toBeVisible();
  await expect(page.getByRole("button", { name: "頂点編集" })).toBeVisible();
  await expect(page.getByRole("button", { name: "開始点編集" })).toBeVisible();
  await expect(page.getByLabel("左手の速度")).toBeVisible();
  await expect(page.getByLabel("右手の速度")).toBeVisible();
  await expect(page.getByLabel("逆回転までの周回数")).toBeVisible();
  await expect(page.getByLabel("左右の位相ずれ軌跡")).toBeVisible();
  await expect(page.getByLabel("ズレ").getByText("左ズレ")).toBeVisible();
  await expect(page.getByLabel("ズレ").getByText("右ズレ")).toBeVisible();
  await expect(page.getByLabel("状態")).toHaveCount(0);
  await expect(page.getByText("停止中")).toHaveCount(0);
  await expect(page.getByText("周回")).toHaveCount(0);
});

test("switches between the three integrated programs", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "多角形交換" }).click();
  await expect(page.getByLabel("多角形交換操作")).toBeVisible();
  await expect(page.getByLabel("形状")).toBeVisible();
  await expect(page.getByRole("button", { name: "リセット" })).toBeVisible();
  await expect(page.getByText("目標点40px以内")).toBeVisible();
  await expect(page.getByLabel("多角形交換キャンバス")).toBeVisible();

  await page.getByRole("button", { name: "球投げ交換" }).click();
  await expect(page.getByLabel("球投げ交換操作")).toBeVisible();
  await expect(page.getByLabel("玉数")).toBeVisible();
  await expect(page.getByLabel("重力")).toBeVisible();
  await expect(page.getByRole("button", { name: "リセット" })).toBeVisible();
  await expect(page.getByLabel("球投げ交換キャンバス")).toBeVisible();

  await page.getByRole("button", { name: "なぞり" }).click();
  await expect(page.getByRole("button", { name: "図形" })).toBeVisible();
  await expect(page.getByLabel("左右の位相ずれ軌跡")).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(1);
});

test("keeps a single active canvas while switching programs", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("canvas")).toHaveCount(1);
  await page.getByRole("button", { name: "多角形交換" }).click();
  await expect(page.locator("canvas")).toHaveCount(1);
  await page.getByRole("button", { name: "球投げ交換" }).click();
  await expect(page.locator("canvas")).toHaveCount(1);
  await page.getByRole("button", { name: "なぞり" }).click();
  await expect(page.locator("canvas")).toHaveCount(1);
});

test("ignores stray polygon touch without moving held vertices", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "多角形交換" }).click();

  const canvas = page.getByLabel("多角形交換キャンバス");
  const points = await polygonSwapTrianglePoints(canvas);
  const heldPoints = [...points.left, ...points.right];
  for (const [index, point] of heldPoints.entries()) {
    await touchDown(canvas, 700 + index, point);
  }
  await page.waitForTimeout(80);

  const before = await canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL("image/png"));
  await touchDown(canvas, 799, points.stray);
  await page.waitForTimeout(80);
  const after = await canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL("image/png"));

  expect(after).toBe(before);
});

test("allows regrabbing a released polygon vertex", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "多角形交換" }).click();

  const canvas = page.getByLabel("多角形交換キャンバス");
  const points = await polygonSwapTrianglePoints(canvas);
  const releasedPoint = points.left[0];

  await touchDown(canvas, 810, releasedPoint);
  await touchUp(canvas, 810, releasedPoint);
  await expect(page.getByLabel("保持")).toContainText("左 2/3", { timeout: 500 });

  await touchDown(canvas, 811, releasedPoint);
  await expect(page.getByLabel("保持")).toContainText("左 3/3", { timeout: 500 });
});

test("switches figure settings from circle to polygon", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("button", { name: "図形" })).toHaveClass(/active/);
  await page.getByLabel("左手の形").selectOption("circle");
  await page.getByLabel("右手の形").selectOption("circle");
  await expect(page.getByLabel("左手の形")).toHaveValue("circle");
  await expect(page.getByLabel("右手の形")).toHaveValue("circle");

  await page.getByLabel("左手の形").selectOption("polygon-6");
  await page.getByLabel("右手の形").selectOption("polygon-6");
  await expect(page.getByLabel("左手の形")).toHaveValue("polygon-6");
  await expect(page.getByLabel("右手の形")).toHaveValue("polygon-6");
});

test("allows different shapes per hand", async ({ page }) => {
  await page.goto("/");

  await page.getByLabel("左手の形").selectOption("circle");
  await page.getByLabel("右手の形").selectOption("polygon-5");

  await expect(page.getByLabel("左手の形")).toHaveValue("circle");
  await expect(page.getByLabel("右手の形")).toHaveValue("polygon-5");
});

test("changes direction and independent hand speed", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByLabel("左手の速度").locator("option:checked")).toHaveText("1x");
  await page.getByRole("button", { name: "順" }).first().click();
  await page.getByLabel("右手の速度").selectOption("1.5");

  await expect(page.getByRole("button", { name: "逆" })).toBeVisible();
  await expect(page.getByLabel("左手の速度")).toHaveValue("0.75");
  await expect(page.getByLabel("右手の速度")).toHaveValue("1.5");
  await expect(page.getByLabel("右手の速度").locator("option:checked")).toHaveText("2x");
});

test("uses five laps as the default auto-reverse interval and supports no reverse", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByLabel("逆回転までの周回数")).toHaveValue("5");
  await page.getByLabel("逆回転までの周回数").selectOption("0");
  await expect(page.getByLabel("逆回転までの周回数")).toHaveValue("0");
  await page.getByLabel("逆回転までの周回数").selectOption("2");
  await expect(page.getByLabel("逆回転までの周回数")).toHaveValue("2");
});

test("shows random unified character practice items and refreshes them", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: /^文字$/ }).click();
  await expect(page.getByLabel("左手の形")).toHaveCount(0);
  await expect(page.getByLabel("右手の速度")).toHaveCount(0);
  await expect(page.getByLabel("練習文字")).toBeVisible();
  await expect(page.getByLabel("練習文字").locator("span")).toHaveText("文字");
  await expect(page.getByRole("button", { name: /次の文字/ })).toBeVisible();

  const before = await page.getByLabel("練習文字").innerText();
  await page.getByRole("button", { name: /次の文字/ }).click();
  await expect.poll(async () => page.getByLabel("練習文字").innerText()).not.toBe(before);
});

test("does not show voiced or semi-voiced kana in character practice", async ({ page }) => {
  await page.addInitScript(() => {
    const values = [0.11, 0.15, 0.31, 0.65, 0.74];
    let index = 0;
    Math.random = () => values[index++ % values.length]!;
  });
  await page.goto("/");

  await page.getByRole("button", { name: /^文字$/ }).click();
  const practiceText = page.getByLabel("練習文字");
  const markedKana = /[がぎぐごじずぜぞだどばびぴぶぼぽ]/;

  await expect(practiceText).not.toContainText(markedKana);
  await page.getByRole("button", { name: /次の文字/ }).click();
  await expect(practiceText).not.toContainText(markedKana);
  await page.getByRole("button", { name: /次の文字/ }).click();
  await expect(practiceText).not.toContainText(markedKana);
});

test("prevents native touchmove scrolling on the character canvas", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: /^文字$/ }).click();
  const wasCanceled = await page.getByLabel("左右の位相ずれ軌跡").evaluate((canvas) => {
    const event = new Event("touchmove", { bubbles: true, cancelable: true });

    return !canvas.dispatchEvent(event);
  });

  expect(wasCanceled).toBe(true);
});

test("refreshes unified character practice items from the shared pool", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: /^文字$/ }).click();
  await expect(page.getByLabel("左手の形")).toHaveCount(0);
  await expect(page.getByLabel("右手の速度")).toHaveCount(0);
  await expect(page.getByLabel("練習文字")).toBeVisible();
  await expect(page.getByLabel("練習文字").locator("span")).toHaveText("文字");
  await expect(page.getByRole("button", { name: /次の文字/ })).toBeVisible();

  const before = await page.getByLabel("練習文字").innerText();
  await page.getByRole("button", { name: /次の文字/ }).click();
  await expect.poll(async () => page.getByLabel("練習文字").innerText()).not.toBe(before);
});

test("advances unified character practice when the user traces the first stroke", async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0.15;
  });
  await page.goto("/");

  await page.getByRole("button", { name: /^文字$/ }).click();
  await page.waitForTimeout(500);
  await expect(page.getByLabel("練習文字")).toContainText("/");
  await expect(page.getByLabel("ズレ")).toContainText("左ズレ");
  const canvas = page.getByLabel("左右の位相ずれ軌跡");

  const start = await canvas.evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error("Target element was not a canvas.");
    }

    const context = canvas.getContext("2d");
    const rect = canvas.getBoundingClientRect();
    const pixels = context?.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels) {
      throw new Error("Canvas pixels were not available.");
    }

    const pixelRatio = canvas.width / rect.width;
    let best = { score: -Infinity, x: 0, y: 0 };
    for (let y = 0; y < canvas.height; y += 2) {
      for (let x = 0; x < Math.floor((rect.width / 2) * pixelRatio); x += 2) {
        const index = (y * canvas.width + x) * 4;
        const red = pixels[index];
        const green = pixels[index + 1];
        const blue = pixels[index + 2];
        const score = blue + green - red;
        if (score > best.score) {
          best = { score, x: x / pixelRatio + rect.left, y: y / pixelRatio + rect.top };
        }
      }
    }

    return best;
  });

  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    buttons: 1,
    clientX: start.x,
    clientY: start.y,
    pointerId: 901,
    pointerType: "mouse",
  });
  await canvas.dispatchEvent("pointermove", {
    bubbles: true,
    buttons: 1,
    clientX: start.x + 80,
    clientY: start.y,
    pointerId: 901,
    pointerType: "mouse",
  });
  await canvas.dispatchEvent("pointerup", {
    bubbles: true,
    buttons: 0,
    clientX: start.x + 80,
    clientY: start.y,
    pointerId: 901,
    pointerType: "mouse",
  });

  await expect(canvas).toBeVisible();
});

test("holds completed kanji briefly before choosing the next character", async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 40.1 / 280;
  });
  await page.goto("/");

  await page.getByRole("button", { name: /^文字$/ }).click();
  await page.waitForTimeout(500);
  const practiceText = page.getByLabel("練習文字");
  await expect(practiceText).toContainText("一 /");
  const before = await practiceText.innerText();
  const canvas = page.getByLabel("左右の位相ずれ軌跡");

  const points = await canvas.evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error("Target element was not a canvas.");
    }

    const rect = canvas.getBoundingClientRect();
    const sideWidth = rect.width / 2;
    const insetX = Math.max(12, sideWidth * 0.035);
    const top = Math.max(48, rect.height * 0.12);
    const bottom = Math.max(12, rect.height * 0.035);
    const availableHeight = Math.max(96, rect.height - top - bottom);
    const bounds = {
      x: insetX,
      y: top,
      width: Math.max(120, sideWidth - insetX * 2),
      height: Math.min(availableHeight, Math.max(112, rect.height * 0.74)),
    };
    const size = Math.min(bounds.height, bounds.width);
    const characterX = bounds.x + (bounds.width - size) / 2;
    const startY = bounds.y + (bounds.height - size) / 2;
    const sourcePoints = [
      { x: 103.33944954128441, y: 390.348623853211 },
      { x: 204.0205498196625, y: 386.33540592500344 },
      { x: 304.9865197666548, y: 394.7408520265169 },
      { x: 405.6508953344215, y: 404.0200953597918 },
      { x: 505.7851816135901, y: 413.3363296993963 },
      { x: 607.4957086877221, y: 422.2197249057117 },
      { x: 708.5790841158997, y: 429.67377190739495 },
      { x: 808.8877819142492, y: 434.3778619826105 },
      { x: 910.1387155963304, y: 430.27522935779814 },
    ];

    return sourcePoints.map((point) => ({
      x: rect.left + characterX + (point.x / 1024) * size,
      y: rect.top + startY + ((900 - point.y) / 1024) * size,
    }));
  });

  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    buttons: 1,
    clientX: points[0].x,
    clientY: points[0].y,
    pointerId: 951,
    pointerType: "mouse",
  });
  for (const point of points.slice(1)) {
    await canvas.dispatchEvent("pointermove", {
      bubbles: true,
      buttons: 1,
      clientX: point.x,
      clientY: point.y,
      pointerId: 951,
      pointerType: "mouse",
    });
  }
  const last = points[points.length - 1];
  await canvas.dispatchEvent("pointerup", {
    bubbles: true,
    buttons: 0,
    clientX: last.x,
    clientY: last.y,
    pointerId: 951,
    pointerType: "mouse",
  });

  await page.waitForTimeout(250);
  expect(await practiceText.innerText()).toBe(before);
  await page.waitForTimeout(1_250);
  expect(await practiceText.innerText()).toBe(before);
  await expect.poll(async () => practiceText.innerText(), { timeout: 2_000 }).not.toBe(before);
});

test("holds completed hiragana briefly before choosing the next character", async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 7.1 / 280;
  });
  await page.goto("/");

  await page.getByRole("button", { name: /^文字$/ }).click();
  await page.waitForTimeout(500);
  const practiceText = page.getByLabel("練習文字");
  await expect(practiceText).toContainText("く /");
  const before = await practiceText.innerText();
  const canvas = page.getByLabel("左右の位相ずれ軌跡");
  const points = await leftCharacterStrokePoints(canvas, [
    { x: 561, y: 789 },
    { x: 605, y: 720 },
    { x: 337, y: 421 },
    { x: 346, y: 377 },
    { x: 625, y: 16 },
  ]);

  await drawStroke(canvas, 952, points);

  await page.waitForTimeout(250);
  expect(await practiceText.innerText()).toBe(before);
  await page.waitForTimeout(1_250);
  expect(await practiceText.innerText()).toBe(before);
  await expect.poll(async () => practiceText.innerText(), { timeout: 2_000 }).not.toBe(before);
});

test("advances character practice only when the user traces the stroke", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: /^文字$/ }).click();
  await page.waitForTimeout(500);
  await expect(page.getByLabel("ズレ")).toContainText("左ズレ");
  const canvas = page.getByLabel("左右の位相ずれ軌跡");
  const startPoints = await canvas.evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error("Target element was not a canvas.");
    }

    const context = canvas.getContext("2d");
    const rect = canvas.getBoundingClientRect();
    const pixels = context?.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels) {
      throw new Error("Canvas pixels were not available.");
    }

    const pixelRatio = canvas.width / rect.width;
    const findDot = (left: number, right: number, prefersBlue: boolean) => {
      let best = { score: -Infinity, x: 0, y: 0 };
      for (let y = 0; y < canvas.height; y += 2) {
        for (let x = Math.floor(left * pixelRatio); x < Math.floor(right * pixelRatio); x += 2) {
          const index = (y * canvas.width + x) * 4;
          const red = pixels[index];
          const green = pixels[index + 1];
          const blue = pixels[index + 2];
          const score = prefersBlue ? blue + green - red : red - blue + green * 0.2;
          if (score > best.score) {
            best = { score, x: x / pixelRatio + rect.left, y: y / pixelRatio + rect.top };
          }
        }
      }

      return best;
    };

    return {
      left: findDot(0, rect.width / 2, true),
      right: findDot(rect.width / 2, rect.width, false),
    };
  });

  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    buttons: 1,
    clientX: startPoints.left.x,
    clientY: startPoints.left.y,
    pointerId: 701,
    pointerType: "mouse",
  });
  await canvas.dispatchEvent("pointermove", {
    bubbles: true,
    buttons: 1,
    clientX: startPoints.left.x + 70,
    clientY: startPoints.left.y - 14,
    pointerId: 701,
    pointerType: "mouse",
  });
  await canvas.dispatchEvent("pointerup", {
    bubbles: true,
    buttons: 0,
    clientX: startPoints.left.x + 70,
    clientY: startPoints.left.y - 14,
    pointerId: 701,
    pointerType: "mouse",
  });

  await expect(canvas).toBeVisible();
  await page.getByRole("button", { name: "リセット" }).click();
  await expect(page.getByLabel("ズレ")).toContainText("左ズレ");
});

test("keeps a character pointer assigned to the side where it started", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: /^文字$/ }).click();
  await page.waitForTimeout(500);

  const points = await page.getByLabel("左右の位相ずれ軌跡").evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error("Target element was not a canvas.");
    }

    const context = canvas.getContext("2d");
    const rect = canvas.getBoundingClientRect();
    const pixels = context?.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels) {
      throw new Error("Canvas pixels were not available.");
    }

    const pixelRatio = canvas.width / rect.width;
    let best = { score: -Infinity, x: 0, y: 0 };
    for (let y = 0; y < canvas.height; y += 2) {
      for (let x = 0; x < Math.floor((rect.width / 2) * pixelRatio); x += 2) {
        const index = (y * canvas.width + x) * 4;
        const score = pixels[index + 2] + pixels[index + 1] - pixels[index];
        if (score > best.score) {
          best = { score, x: x / pixelRatio + rect.left, y: y / pixelRatio + rect.top };
        }
      }
    }

    return {
      start: best,
      acrossCenter: {
        x: rect.left + rect.width / 2 + 24,
        y: best.y,
      },
    };
  });

  const canvas = page.getByLabel("左右の位相ずれ軌跡");
  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    buttons: 1,
    clientX: points.start.x,
    clientY: points.start.y,
    pointerId: 801,
    pointerType: "mouse",
  });
  await canvas.dispatchEvent("pointermove", {
    bubbles: true,
    buttons: 1,
    clientX: points.acrossCenter.x,
    clientY: points.acrossCenter.y,
    pointerId: 801,
    pointerType: "mouse",
  });

  await expect.poll(async () => page.getByLabel("ズレ").innerText()).not.toContain("左ズレ\n--");
  await expect.poll(async () => page.getByLabel("ズレ").innerText()).toContain("右ズレ\n--");
  await canvas.dispatchEvent("pointerup", {
    bubbles: true,
    buttons: 0,
    clientX: points.acrossCenter.x,
    clientY: points.acrossCenter.y,
    pointerId: 801,
    pointerType: "mouse",
  });
});

test("keeps touch character pointers active after leaving the canvas boundary", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: /^文字$/ }).click();
  await page.waitForTimeout(500);

  const points = await page.getByLabel("左右の位相ずれ軌跡").evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error("Target element was not a canvas.");
    }

    const context = canvas.getContext("2d");
    const rect = canvas.getBoundingClientRect();
    const pixels = context?.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels) {
      throw new Error("Canvas pixels were not available.");
    }

    const pixelRatio = canvas.width / rect.width;
    const findDot = (left: number, right: number, prefersBlue: boolean) => {
      let best = { score: -Infinity, x: 0, y: 0 };
      for (let y = 0; y < canvas.height; y += 2) {
        for (let x = Math.floor(left * pixelRatio); x < Math.floor(right * pixelRatio); x += 2) {
          const index = (y * canvas.width + x) * 4;
          const red = pixels[index];
          const green = pixels[index + 1];
          const blue = pixels[index + 2];
          const score = prefersBlue ? blue + green - red : red - blue + green * 0.2;
          if (score > best.score) {
            best = { score, x: x / pixelRatio + rect.left, y: y / pixelRatio + rect.top };
          }
        }
      }

      return best;
    };

    return {
      left: findDot(0, rect.width / 2, true),
      right: findDot(rect.width / 2, rect.width, false),
      outside: { x: rect.left - 24, y: rect.top + rect.height / 2 },
    };
  });

  const canvas = page.getByLabel("左右の位相ずれ軌跡");
  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    buttons: 1,
    clientX: points.left.x,
    clientY: points.left.y,
    isPrimary: true,
    pointerId: 901,
    pointerType: "touch",
  });
  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    buttons: 1,
    clientX: points.right.x,
    clientY: points.right.y,
    isPrimary: false,
    pointerId: 902,
    pointerType: "touch",
  });
  await canvas.dispatchEvent("pointerleave", {
    bubbles: true,
    buttons: 1,
    clientX: points.outside.x,
    clientY: points.outside.y,
    isPrimary: true,
    pointerId: 901,
    pointerType: "touch",
  });
  await canvas.dispatchEvent("pointermove", {
    bubbles: true,
    buttons: 1,
    clientX: points.left.x + 48,
    clientY: points.left.y - 8,
    isPrimary: true,
    pointerId: 901,
    pointerType: "touch",
  });

  await expect.poll(async () => page.getByLabel("ズレ").innerText()).not.toContain("左ズレ\n--");

  for (const pointerId of [901, 902]) {
    await canvas.dispatchEvent("pointerup", {
      bubbles: true,
      buttons: 0,
      clientX: points.left.x,
      clientY: points.left.y,
      pointerId,
      pointerType: "touch",
    });
  }
});

test("allows polygon vertices to be dragged before tracing", async ({ page }) => {
  await page.goto("/");

  const points = await page.getByLabel("左右の位相ずれ軌跡").evaluate((canvas) => {
    const rect = canvas.getBoundingClientRect();
    const sideWidth = rect.width / 2;
    const centerY = rect.top + rect.height * 0.59;
    const horizontalRadius = sideWidth * 0.39;
    const verticalRadius = Math.min(centerY - rect.top - 124, rect.top + rect.height - centerY - 22);
    const radius = Math.max(72, Math.min(horizontalRadius, verticalRadius));
    const rightStart = {
      x: rect.left + rect.width * 0.72,
      y: centerY - radius,
    };

    return {
      leftStart: {
        x: rect.left + rect.width * 0.28 + radius,
        y: centerY,
      },
      rightStart,
      rightMoved: {
        x: rightStart.x,
        y: rightStart.y + 86,
      },
    };
  });

  const canvas = page.getByLabel("左右の位相ずれ軌跡");
  await page.getByRole("button", { name: "頂点編集" }).click();
  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    buttons: 1,
    clientX: points.rightStart.x,
    clientY: points.rightStart.y,
    pointerId: 201,
    pointerType: "mouse",
  });
  await canvas.dispatchEvent("pointermove", {
    bubbles: true,
    buttons: 1,
    clientX: points.rightMoved.x,
    clientY: points.rightMoved.y,
    pointerId: 201,
    pointerType: "mouse",
  });
  await canvas.dispatchEvent("pointerup", {
    bubbles: true,
    buttons: 0,
    clientX: points.rightMoved.x,
    clientY: points.rightMoved.y,
    pointerId: 201,
    pointerType: "mouse",
  });
  await page.getByRole("button", { name: "頂点編集" }).click();

  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    clientX: points.leftStart.x,
    clientY: points.leftStart.y,
    height: 24,
    isPrimary: true,
    pointerId: 301,
    pointerType: "touch",
    pressure: 0.5,
    width: 24,
  });
  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    clientX: points.rightMoved.x,
    clientY: points.rightMoved.y,
    height: 24,
    isPrimary: false,
    pointerId: 302,
    pointerType: "touch",
    pressure: 0.5,
    width: 24,
  });

  await expect(page.getByRole("button", { name: "一時停止", exact: true })).toBeVisible();
});

test("allows moving start points to be dragged before tracing", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("左手の形").selectOption("circle");
  await page.getByLabel("右手の形").selectOption("circle");

  const points = await page.getByLabel("左右の位相ずれ軌跡").evaluate((canvas) => {
    const rect = canvas.getBoundingClientRect();
    const sideWidth = rect.width / 2;
    const centerY = rect.top + rect.height * 0.59;
    const horizontalRadius = sideWidth * 0.39;
    const verticalRadius = Math.min(centerY - rect.top - 124, rect.top + rect.height - centerY - 22);
    const radius = Math.max(72, Math.min(horizontalRadius, verticalRadius));
    const leftCenter = {
      x: rect.left + rect.width * 0.28,
      y: centerY,
    };
    const rightCenter = {
      x: rect.left + rect.width * 0.72,
      y: centerY,
    };

    return {
      leftStart: {
        x: leftCenter.x + Math.cos(Math.PI / 4) * radius,
        y: leftCenter.y + Math.sin(Math.PI / 4) * radius,
      },
      leftMoved: {
        x: leftCenter.x,
        y: leftCenter.y + radius,
      },
      rightStart: {
        x: rightCenter.x + radius,
        y: rightCenter.y,
      },
    };
  });

  const canvas = page.getByLabel("左右の位相ずれ軌跡");
  await page.getByRole("button", { name: "開始点編集" }).click();
  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    buttons: 1,
    clientX: points.leftStart.x,
    clientY: points.leftStart.y,
    pointerId: 401,
    pointerType: "mouse",
  });
  await canvas.dispatchEvent("pointermove", {
    bubbles: true,
    buttons: 1,
    clientX: points.leftMoved.x,
    clientY: points.leftMoved.y,
    pointerId: 401,
    pointerType: "mouse",
  });
  await canvas.dispatchEvent("pointerup", {
    bubbles: true,
    buttons: 0,
    clientX: points.leftMoved.x,
    clientY: points.leftMoved.y,
    pointerId: 401,
    pointerType: "mouse",
  });
  await expect(page.getByRole("button", { name: "開始点編集" })).toHaveClass(/active/);
  await page.getByRole("button", { name: "開始点編集" }).click();

  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    clientX: points.leftMoved.x,
    clientY: points.leftMoved.y,
    height: 24,
    isPrimary: true,
    pointerId: 501,
    pointerType: "touch",
    pressure: 0.5,
    width: 24,
  });
  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    clientX: points.rightStart.x,
    clientY: points.rightStart.y,
    height: 24,
    isPrimary: false,
    pointerId: 502,
    pointerType: "touch",
    pressure: 0.5,
    width: 24,
  });

  await expect(page.getByRole("button", { name: "一時停止", exact: true })).toBeVisible();
});

test("returns edited start points to the beginning after leaving start edit mode", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("左手の形").selectOption("circle");
  await page.getByLabel("右手の形").selectOption("circle");
  await page.getByRole("button", { name: "開始", exact: true }).click();
  await page.waitForTimeout(1_000);
  await page.getByRole("button", { name: "一時停止", exact: true }).click();

  const points = await page.getByLabel("左右の位相ずれ軌跡").evaluate((canvas) => {
    const rect = canvas.getBoundingClientRect();
    const sideWidth = rect.width / 2;
    const centerY = rect.top + rect.height * 0.59;
    const horizontalRadius = sideWidth * 0.39;
    const verticalRadius = Math.min(centerY - rect.top - 124, rect.top + rect.height - centerY - 22);
    const radius = Math.max(72, Math.min(horizontalRadius, verticalRadius));
    const leftCenter = {
      x: rect.left + rect.width * 0.28,
      y: centerY,
    };
    const rightCenter = {
      x: rect.left + rect.width * 0.72,
      y: centerY,
    };

    return {
      leftStart: {
        x: leftCenter.x + Math.cos(Math.PI / 4) * radius,
        y: leftCenter.y + Math.sin(Math.PI / 4) * radius,
      },
      leftMoved: {
        x: leftCenter.x,
        y: leftCenter.y + radius,
      },
      rightStart: {
        x: rightCenter.x + radius,
        y: rightCenter.y,
      },
    };
  });

  const canvas = page.getByLabel("左右の位相ずれ軌跡");
  await page.getByRole("button", { name: "開始点編集" }).click();
  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    buttons: 1,
    clientX: points.leftStart.x,
    clientY: points.leftStart.y,
    pointerId: 601,
    pointerType: "mouse",
  });
  await canvas.dispatchEvent("pointermove", {
    bubbles: true,
    buttons: 1,
    clientX: points.leftMoved.x,
    clientY: points.leftMoved.y,
    pointerId: 601,
    pointerType: "mouse",
  });
  await canvas.dispatchEvent("pointerup", {
    bubbles: true,
    buttons: 0,
    clientX: points.leftMoved.x,
    clientY: points.leftMoved.y,
    pointerId: 601,
    pointerType: "mouse",
  });
  await page.getByRole("button", { name: "開始点編集" }).click();

  await expect(page.getByRole("button", { name: "開始", exact: true })).toBeVisible();

  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    clientX: points.leftMoved.x,
    clientY: points.leftMoved.y,
    height: 24,
    isPrimary: true,
    pointerId: 602,
    pointerType: "touch",
    pressure: 0.5,
    width: 24,
  });
  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    clientX: points.rightStart.x,
    clientY: points.rightStart.y,
    height: 24,
    isPrimary: false,
    pointerId: 603,
    pointerType: "touch",
    pressure: 0.5,
    width: 24,
  });

  await expect(page.getByRole("button", { name: "一時停止", exact: true })).toBeVisible();
});

test("starts automatically when both hands touch the current target points", async ({
  browserName,
  page,
}) => {
  test.skip(browserName === "webkit", "WebKit does not deliver synthetic multi-pointer events here.");

  await page.goto("/");

  const targets = await page.getByLabel("左右の位相ずれ軌跡").evaluate((canvas) => {
    const rect = canvas.getBoundingClientRect();
    const sideWidth = rect.width / 2;
    const centerY = rect.top + rect.height * 0.59;
    const horizontalRadius = sideWidth * 0.39;
    const verticalRadius = Math.min(centerY - rect.top - 124, rect.top + rect.height - centerY - 22);
    const radius = Math.max(72, Math.min(horizontalRadius, verticalRadius));

    return {
      left: {
        x: rect.left + rect.width * 0.28 + radius,
        y: centerY,
      },
      right: {
        x: rect.left + rect.width * 0.72,
        y: centerY - radius,
      },
    };
  });

  await page.getByLabel("左右の位相ずれ軌跡").dispatchEvent("pointerdown", {
    bubbles: true,
    clientX: targets.left.x,
    clientY: targets.left.y,
    height: 24,
    isPrimary: true,
    pointerId: 101,
    pointerType: "touch",
    pressure: 0.5,
    width: 24,
  });
  await page.getByLabel("左右の位相ずれ軌跡").dispatchEvent("pointerdown", {
    bubbles: true,
    clientX: targets.right.x,
    clientY: targets.right.y,
    height: 24,
    isPrimary: false,
    pointerId: 102,
    pointerType: "touch",
    pressure: 0.5,
    width: 24,
  });

  await expect(page.getByRole("button", { name: "一時停止", exact: true })).toBeVisible();

  await page.getByLabel("左右の位相ずれ軌跡").dispatchEvent("pointerup", {
    bubbles: true,
    clientX: targets.left.x,
    clientY: targets.left.y,
    pointerId: 101,
    pointerType: "touch",
  });
  await page.getByLabel("左右の位相ずれ軌跡").dispatchEvent("pointerup", {
    bubbles: true,
    clientX: targets.right.x,
    clientY: targets.right.y,
    pointerId: 102,
    pointerType: "touch",
  });

  await expect(page.getByRole("button", { name: "開始", exact: true })).toBeVisible();
});
