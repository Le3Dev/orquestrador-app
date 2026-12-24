import { describe, expect, it } from "vitest";

import { ehFronteiraDeCompactacao, somarUsoDoCli } from "./MotorClaudeCodeCli";

describe("stream-json do Claude Code: compactação e tokens do CLI", () => {
  it("reconhece o compact_boundary", () => {
    expect(ehFronteiraDeCompactacao({ type: "system", subtype: "compact_boundary" })).toBe(true);
    expect(ehFronteiraDeCompactacao({ type: "system", subtype: "init" })).toBe(false);
    expect(ehFronteiraDeCompactacao(null)).toBe(false);
  });

  it("soma o usage dos eventos result e ignora os outros", () => {
    const uso = { entrada: 0, criacaoDeCache: 0, leituraDeCache: 0, saida: 0 };
    const result = {
      type: "result",
      usage: { input_tokens: 3, cache_creation_input_tokens: 100, cache_read_input_tokens: 2000, output_tokens: 40 },
    };
    somarUsoDoCli(uso, result);
    somarUsoDoCli(uso, result);
    somarUsoDoCli(uso, { type: "assistant", usage: { input_tokens: 999 } });
    expect(uso).toEqual({ entrada: 6, criacaoDeCache: 200, leituraDeCache: 4000, saida: 80 });
  });
});
