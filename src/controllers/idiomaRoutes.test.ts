import express from "express";
import { afterEach, describe, expect, it } from "vitest";

import { definirIdiomaDoApp, obterIdiomaDoApp } from "../idioma/IdiomaDoApp";
import { criarIdiomaRoutes } from "./idiomaRoutes";

async function comServidor(fn: (base: string) => Promise<void>): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use("/api", criarIdiomaRoutes());
  const servidor = app.listen(0);
  try {
    const porta = (servidor.address() as { port: number }).port;
    await fn(`http://127.0.0.1:${porta}/api/idioma`);
  } finally {
    servidor.close();
  }
}

describe("idiomaRoutes", () => {
  afterEach(() => definirIdiomaDoApp("pt-BR"));

  it("PUT define o idioma e GET o devolve", async () => {
    await comServidor(async (url) => {
      const r = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idioma: "en" }),
      });
      expect(r.status).toBe(200);
      expect(obterIdiomaDoApp()).toBe("en");
      expect(await (await fetch(url)).json()).toEqual({ idioma: "en" });
    });
  });

  it("recusa idioma desconhecido", async () => {
    await comServidor(async (url) => {
      const r = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idioma: "fr" }),
      });
      expect(r.status).toBe(400);
      expect(obterIdiomaDoApp()).toBe("pt-BR");
    });
  });
});
