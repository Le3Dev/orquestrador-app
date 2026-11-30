import { describe, expect, it } from "vitest";

import { ESFORCOS_DE_RACIOCINIO } from "../../orquestracao/EsforcoDeRaciocinio";
import { configuracaoDaThread, nivelDeEsforcoDoCodex } from "./ArgumentosDoCodex";

describe("o esforço no Codex", () => {
  it("cada nível do app vira um nível do Codex; acima de xhigh, roda em xhigh", () => {
    expect(Object.fromEntries(ESFORCOS_DE_RACIOCINIO.map((esforco) => [esforco, nivelDeEsforcoDoCodex(esforco)]))).toEqual({
      padrao: null,
      baixo: "low",
      medio: "medium",
      alto: "high",
      extra_alto: "xhigh",
      maximo: "xhigh",
      ultracode: "xhigh",
    });
  });

  it("vai no config da thread junto do servidor MCP; no padrão, não vai", () => {
    expect(configuracaoDaThread(null)).toEqual({});
    expect(configuracaoDaThread(null, "padrao")).toEqual({});
    expect(configuracaoDaThread(null, "medio")).toEqual({ model_reasoning_effort: "medium" });
    expect(configuracaoDaThread({ url: "http://127.0.0.1:1/mcp" }, "alto")).toMatchObject({
      model_reasoning_effort: "high",
      mcp_servers: { orquestrador: { url: "http://127.0.0.1:1/mcp" } },
    });
  });
});
