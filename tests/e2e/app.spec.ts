import { expect, test } from "@playwright/test";

test("renders controls and canvas", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("button", { name: "多角形" })).toBeVisible();
  await expect(page.getByRole("button", { name: "円" })).toBeVisible();
  await expect(page.getByLabel("多角形の頂点数")).toBeVisible();
  await expect(page.getByLabel("円の位相差")).toBeVisible();
  await expect(page.getByRole("button", { name: "頂点編集" })).toBeVisible();
  await expect(page.getByRole("button", { name: "開始点編集" })).toBeVisible();
  await expect(page.getByLabel("左手の速度")).toBeVisible();
  await expect(page.getByLabel("右手の速度")).toBeVisible();
  await expect(page.getByLabel("左右の位相ずれ軌跡")).toBeVisible();
  await expect(page.getByText("左ズレ")).toBeVisible();
  await expect(page.getByText("右ズレ")).toBeVisible();
});

test("switches between polygon and circle settings", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "円" }).click();
  await expect(page.getByLabel("円の位相差")).toBeEnabled();
  await page.getByLabel("円の位相差").selectOption("15");
  await expect(page.getByText("円 15度")).toBeVisible();

  await page.getByRole("button", { name: "多角形" }).click();
  await page.getByLabel("多角形の頂点数").selectOption("6");
  await expect(page.getByLabel("状態").getByText("6角形")).toBeVisible();
});

test("changes direction and independent hand speed", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "順" }).first().click();
  await page.getByLabel("右手の速度").selectOption("1.5");

  await expect(page.getByText("左逆 1.0x / 右順 1.5x")).toBeVisible();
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
