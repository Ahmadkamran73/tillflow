import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Fails on any WCAG A or AA violation axe can see, whatever its impact. */
export async function scan(page: Page, label: string) {
  // A dialog scanned while it fades in reports contrast it does not have.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")),
    count: v.nodes.length,
  }));
  // Soft: one run reports every screen's problems, not only the first screen's.
  expect.soft(summary, `${label}: ${JSON.stringify(summary, null, 2)}`).toEqual([]);
}

export async function go(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}
