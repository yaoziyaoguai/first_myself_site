import { existsSync, readFileSync, statSync } from "node:fs";
import { expect, it } from "vitest";

it("defines the source values and Tailwind mappings used by reader controls", () => {
  const css = readFileSync("app/theme.css", "utf8");
  const theme = css.match(/@theme inline\s*\{([^}]+)\}/)?.[1];
  const root = css.match(/:root\s*\{([^}]+)\}/)?.[1];
  for (const color of ["destructive", "destructive-foreground", "success", "warning"]) {
    expect(root).toContain(`--${color}:`);
    expect(theme).toContain(`--color-${color}: var(--${color})`);
  }
  expect(root).toContain("--radius:");
  for (const size of ["sm", "md", "lg"]) {
    expect(theme).toMatch(new RegExp(`--radius-${size}:.*var\\(--radius\\)`));
  }
  expect(root).toContain("--ease-spring: linear(");
  expect(root).toContain("--spotlight-border:");
  expect(css).toContain("@property --radar-angle");
  expect(css).toContain("@property --spot-opacity");
});

it("uses progressive reduced-motion rules and ships all dual-theme optical plates", () => {
  const globalsCss = readFileSync("app/globals.css", "utf8");
  expect(globalsCss).toContain("@view-transition");
  expect(globalsCss).toContain("optical-aperture-reveal");
  expect(globalsCss).toContain('html[data-theme-transition="aperture"] *');
  expect(globalsCss).not.toMatch(/\*\s*,\s*\*::before\s*,\s*\*::after\s*\{[^}]*0\.01ms\s*!important/);

  const plates = [
    "hero-obsidian",
    "hero-titanium",
    "domain-lineage-dark",
    "domain-lineage-light",
    "domain-eval-dark",
    "domain-eval-light",
    "domain-harness-dark",
    "domain-harness-light",
  ];
  for (const name of plates) {
    for (const ext of ["avif", "webp"]) {
      const file = `public/visuals/${name}.${ext}`;
      expect(existsSync(file)).toBe(true);
      expect(statSync(file).size).toBeGreaterThan(1024);
    }
  }
});
