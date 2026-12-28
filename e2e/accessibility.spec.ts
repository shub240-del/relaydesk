import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";

test("public screens fit narrow phones through desktop and pass automated accessibility checks", async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  async function check(label: string) {
    for (const width of [
      320, 360, 390, 640, 768, 940, 1024, 1101, 1280, 1440,
    ]) {
      await page.setViewportSize({ width, height: 844 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        label + " at " + width,
      ).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(
          violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
          label + " at " + width,
        ).toEqual([]);
      }
    }
  }
  await page.goto("/");
  await check("landing");
  await page.goto("/sign-in");
  await check("sign-in");
  await page.goto("/demo");
  await page.getByText("Prepare follow-up").waitFor();
  await check("inbox");
  await page.getByText("Prepare follow-up").click();
  await page.getByText("Approve draft").waitFor();
  await check("review");
  await page.getByText("Approve draft").click();
  await expect(
    page.getByRole("status").filter({ hasText: "Approved" }),
  ).toBeVisible();
  for (const name of ["Agent network", "Safety checks", "Audit history"]) {
    await page.getByRole("navigation").getByRole("button", { name }).click();
    await check(name);
  }
  expect(errors).toEqual([]);
});
