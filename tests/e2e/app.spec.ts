import { expect, test, type Locator } from "@playwright/test";

type ClientPoint = {
  clientX: number;
  clientY: number;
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

test("renders controls and canvas", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("button", { name: "多角形" })).toBeVisible();
  await expect(page.getByRole("button", { name: "円" })).toBeVisible();
  await expect(page.getByRole("button", { name: "ひらがな" })).toBeVisible();
  await expect(page.getByRole("button", { name: "小1・小2漢字" })).toBeVisible();
  await expect(page.getByRole("button", { name: "数字記憶" })).toBeVisible();
  await expect(page.getByRole("button", { name: "全画面" })).toBeVisible();
  await expect(page.getByLabel("左手の形")).toBeVisible();
  await expect(page.getByLabel("右手の形")).toBeVisible();
  await expect(page.getByRole("button", { name: "頂点編集" })).toBeVisible();
  await expect(page.getByRole("button", { name: "開始点編集" })).toBeVisible();
  await expect(page.getByLabel("左手の速度")).toBeVisible();
  await expect(page.getByLabel("右手の速度")).toBeVisible();
  await expect(page.getByLabel("逆回転までの周回数")).toBeVisible();
  await expect(page.getByLabel("左右の位相ずれ軌跡")).toBeVisible();
  await expect(page.getByText("左ズレ")).toBeVisible();
  await expect(page.getByText("右ズレ")).toBeVisible();
});

test("shows digit memory prompts, accepts input, and judges results", async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0.12;
  });
  await page.goto("/");

  await page.getByRole("button", { name: "数字記憶" }).click();
  await expect(page.getByLabel("状態").getByText("数字記憶")).toBeVisible();
  await expect(page.getByLabel("数字記憶操作")).toContainText("表示中");
  await expect(page.getByRole("button", { name: "判定" })).toBeDisabled();
  await page.waitForTimeout(2_100);
  await expect(page.getByLabel("数字記憶操作")).toContainText("入力");

  const canvas = page.getByLabel("左右の位相ずれ軌跡");
  await canvas.dispatchEvent("pointerdown", {
    bubbles: true,
    cancelable: true,
    clientX: 220,
    clientY: 300,
    pointerId: 401,
    pointerType: "touch",
  });
  await canvas.dispatchEvent("pointermove", {
    bubbles: true,
    cancelable: true,
    clientX: 220,
    clientY: 420,
    pointerId: 401,
    pointerType: "touch",
  });
  await canvas.dispatchEvent("pointerup", {
    bubbles: true,
    cancelable: true,
    clientX: 220,
    clientY: 420,
    pointerId: 401,
    pointerType: "touch",
  });

  await page.getByRole("button", { name: "判定" }).click();
  await expect(page.getByLabel("数字記憶操作")).toContainText("結果");
  await page.getByRole("button", { name: "左を消去" }).click();
  await expect(page.getByLabel("数字記憶操作")).toContainText("入力");
  await page.getByRole("button", { name: "次の文字" }).click();
  await expect(page.getByLabel("数字記憶操作")).toContainText("表示中");
});

test("judges two digit input in digit memory mode", async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0.7;
  });
  await page.goto("/");

  await page.getByRole("button", { name: "数字記憶" }).click();
  await page.waitForTimeout(2_100);
  await expect(page.getByLabel("数字記憶操作")).toContainText("入力");

  const canvas = page.getByLabel("左右の位相ずれ軌跡");
  await drawStroke(canvas, 501, [
    { clientX: 155, clientY: 285 },
    { clientX: 230, clientY: 285 },
    { clientX: 185, clientY: 430 },
  ]);
  await drawStroke(canvas, 502, [
    { clientX: 275, clientY: 285 },
    { clientX: 350, clientY: 285 },
    { clientX: 305, clientY: 430 },
  ]);
  await drawStroke(canvas, 503, [
    { clientX: 765, clientY: 285 },
    { clientX: 840, clientY: 285 },
    { clientX: 795, clientY: 430 },
  ]);
  await drawStroke(canvas, 504, [
    { clientX: 885, clientY: 285 },
    { clientX: 960, clientY: 285 },
    { clientX: 915, clientY: 430 },
  ]);

  await page.getByRole("button", { name: "判定" }).click();
  await expect(page.getByLabel("数字記憶操作")).toContainText("結果");
  await expect(page.getByLabel("状態")).toContainText("左77 / 右77");
});

test("switches between polygon and circle settings", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "円" }).click();
  await expect(page.getByText("円 45度")).toBeVisible();

  await page.getByLabel("左手の形").selectOption("polygon-6");
  await page.getByLabel("右手の形").selectOption("polygon-6");
  await expect(page.getByLabel("状態").getByText("6角形")).toBeVisible();
});

test("allows different shapes per hand", async ({ page }) => {
  await page.goto("/");

  await page.getByLabel("左手の形").selectOption("circle");
  await page.getByLabel("右手の形").selectOption("polygon-5");

  await expect(page.getByLabel("状態").getByText("左円 / 右5角形")).toBeVisible();
  await expect(page.getByLabel("左手の形")).toHaveValue("circle");
  await expect(page.getByLabel("右手の形")).toHaveValue("polygon-5");
});

test("changes direction and independent hand speed", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "順" }).first().click();
  await page.getByLabel("右手の速度").selectOption("0.75");

  await expect(page.getByText("左逆 1x / 右順 1.5x")).toBeVisible();
});

test("uses five laps as the default auto-reverse interval and lets it be changed", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByLabel("逆回転までの周回数")).toHaveValue("5");
  await page.getByLabel("逆回転までの周回数").selectOption("2");
  await expect(page.getByLabel("逆回転までの周回数")).toHaveValue("2");
});

test("shows separate random hiragana characters and refreshes them", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "ひらがな" }).click();
  await expect(page.getByLabel("状態").getByText("ひらがな")).toBeVisible();
  await expect(page.getByLabel("練習文字")).toBeVisible();
  await expect(page.getByLabel("練習文字").locator("span")).toHaveText("文字");
  await expect(page.getByRole("button", { name: /次の文字/ })).toBeVisible();
  await expect(page.getByText("左0% / 右0%")).toBeVisible();

  const before = await page.getByLabel("練習文字").innerText();
  await page.getByRole("button", { name: /次の文字/ }).click();
  await expect.poll(async () => page.getByLabel("練習文字").innerText()).not.toBe(before);
});

test("shows separate random grade 1 and 2 kanji characters and refreshes them", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "小1・小2漢字" }).click();
  await expect(page.getByLabel("状態").getByText("小1・小2漢字")).toBeVisible();
  await expect(page.getByLabel("練習文字")).toBeVisible();
  await expect(page.getByLabel("練習文字").locator("span")).toHaveText("文字");
  await expect(page.getByRole("button", { name: /次の文字/ })).toBeVisible();
  await expect(page.getByText("左0% / 右0%")).toBeVisible();

  const before = await page.getByLabel("練習文字").innerText();
  await page.getByRole("button", { name: /次の文字/ }).click();
  await expect.poll(async () => page.getByLabel("練習文字").innerText()).not.toBe(before);
});

test("advances grade 1 and 2 kanji when the user traces the first stroke", async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  await page.goto("/");

  await page.getByRole("button", { name: "小1・小2漢字" }).click();
  await page.waitForTimeout(500);
  await expect(page.getByLabel("練習文字")).toContainText("一 / 右");
  await expect(page.getByText("左0% / 右0%")).toBeVisible();

  const start = await page.getByLabel("左右の位相ずれ軌跡").evaluate((canvas) => {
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

  const canvas = page.getByLabel("左右の位相ずれ軌跡");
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

  await expect
    .poll(async () => page.getByLabel("状態").innerText())
    .not.toContain("左0% / 右0%");
});

test("advances hiragana only when the user traces the stroke", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "ひらがな" }).click();
  await page.waitForTimeout(500);
  await expect(page.getByText("左0% / 右0%")).toBeVisible();
  const startPoints = await page.getByLabel("左右の位相ずれ軌跡").evaluate((canvas) => {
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

  const canvas = page.getByLabel("左右の位相ずれ軌跡");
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

  await expect.poll(async () => page.getByLabel("状態").innerText()).toContain("左");
  await expect
    .poll(async () => page.getByLabel("状態").innerText())
    .not.toContain("左0% / 右0%");
  await page.getByRole("button", { name: "リセット" }).click();
  await expect(page.getByText("左0% / 右0%")).toBeVisible();
});

test("keeps a hiragana pointer assigned to the side where it started", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "ひらがな" }).click();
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

  await expect.poll(async () => page.getByLabel("状態").innerText()).not.toContain("左ズレ\n--");
  await expect.poll(async () => page.getByLabel("状態").innerText()).toContain("右ズレ\n--");
  await canvas.dispatchEvent("pointerup", {
    bubbles: true,
    buttons: 0,
    clientX: points.acrossCenter.x,
    clientY: points.acrossCenter.y,
    pointerId: 801,
    pointerType: "mouse",
  });
});

test("keeps touch hiragana pointers active after leaving the canvas boundary", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "ひらがな" }).click();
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

  await expect.poll(async () => page.getByLabel("状態").innerText()).not.toContain("左0% / 右0%");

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

  await expect(page.getByText("進行中")).toBeVisible();
});

test("allows moving start points to be dragged before tracing", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "円" }).click();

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
  await expect(page.getByLabel("状態").getByText("円 90度")).toBeVisible();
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

  await expect(page.getByText("進行中")).toBeVisible();
});

test("returns edited start points to the beginning after leaving start edit mode", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "円" }).click();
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

  await expect(page.getByLabel("状態").getByText("停止中")).toBeVisible();
  await expect(page.getByLabel("状態").getByText("1", { exact: true })).toBeVisible();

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

  await expect(page.getByText("進行中")).toBeVisible();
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

  await expect(page.getByText("進行中")).toBeVisible();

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

  await expect(page.getByText("停止中")).toBeVisible();
});
