import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const pasta = __dirname;

/** Corpo de cada regra `{ ... }` do CSS, com o seletor, sem comentários. */
function regras(css: string): { seletor: string; corpo: string }[] {
  const limpo = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...limpo.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ seletor: (m[1] ?? "").trim(), corpo: m[2] ?? "" }));
}

describe("animações durante o movimento do canvas", () => {
  it("regras .canvas-movendo só pausam: `animation: none` reiniciaria a entrada ao soltar", () => {
    const infratoras: string[] = [];
    const pastaDosComponentes = join(pasta, "..", "componentes");
    const arquivos = [
      ...readdirSync(pasta).filter((nome) => nome.endsWith(".css")).map((nome) => join(pasta, nome)),
      ...(readdirSync(pastaDosComponentes, { recursive: true, encoding: "utf8" }) as string[])
        .filter((nome) => nome.endsWith(".css"))
        .map((nome) => join(pastaDosComponentes, nome)),
    ];
    for (const arquivo of arquivos) {
      for (const { seletor, corpo } of regras(readFileSync(arquivo, "utf8"))) {
        const seletores = seletor.split(",").map((s) => s.trim());
        if (seletores.some((s) => s.startsWith(".canvas-movendo")) && /animation\s*:\s*none/.test(corpo)) {
          infratoras.push(`${arquivo}: ${seletor}`);
        }
      }
    }
    expect(infratoras).toEqual([]);
  });

  it("a síntese e as fichas pausam no movimento", () => {
    const css = readFileSync(join(pasta, "animacao-sintese.css"), "utf8");
    expect(css).toMatch(/\.canvas-movendo \.sintese-monta \.resposta-no-terminal[^{]*\{\s*animation-play-state:\s*paused/);
  });
});
