"use strict";

import { describe, expect, it, vi } from "vitest";

const { criarRecuperador, esperarServidor } = require("./esperaDoServidor");

// Relógio falso: cada pausa avança o tempo.
function relogio() {
  let t = 0;
  return { agora: () => t, dormir: async (ms) => { t += ms; } };
}

const base = () => ({ desistiu: () => false, emAndamento: () => true, ...relogio() });

describe("esperarServidor", () => {
  it("segue esperando além de 60 s enquanto o processo está vivo e resolve quando responde", async () => {
    const r = base();
    const consultar = vi.fn(async () => (r.agora() >= 90_000 ? { ok: true } : { ok: false, problema: "ECONNREFUSED" }));
    await expect(esperarServidor({ ...r, consultar })).resolves.toBeUndefined();
    expect(r.agora()).toBeGreaterThanOrEqual(90_000);
  });

  it("avisa uma vez que está demorando", async () => {
    const r = base();
    const aoDemorar = vi.fn();
    await esperarServidor({ ...r, aoDemorar, consultar: async () => ({ ok: r.agora() >= 60_000 }) });
    expect(aoDemorar).toHaveBeenCalledOnce();
  });

  it("não avisa quando o servidor sobe rápido", async () => {
    const r = base();
    const aoDemorar = vi.fn();
    await esperarServidor({ ...r, aoDemorar, consultar: async () => ({ ok: r.agora() >= 2_000 }) });
    expect(aoDemorar).not.toHaveBeenCalled();
  });

  it("desiste no teto se o servidor nunca responde", async () => {
    const r = base();
    await expect(
      esperarServidor({ ...r, tetoMs: 180_000, consultar: async () => ({ ok: false, problema: "tempo esgotado" }) }),
    ).rejects.toThrow(/180 s.*tempo esgotado/);
    expect(r.agora()).toBeGreaterThanOrEqual(180_000);
  });

  it("desiste na hora se o processo morreu", async () => {
    const r = base();
    await expect(
      esperarServidor({ ...r, emAndamento: () => false, consultar: async () => ({ ok: false, problema: "ECONNREFUSED" }) }),
    ).rejects.toThrow(/encerrado/);
    expect(r.agora()).toBe(0);
  });

  it("desiste quando o app parou de religar o servidor", async () => {
    const r = base();
    const consultar = vi.fn(async () => ({ ok: true }));
    await expect(esperarServidor({ ...r, desistiu: () => true, consultar })).rejects.toThrow(/caiu várias vezes/);
    expect(consultar).not.toHaveBeenCalled();
  });
});

describe("criarRecuperador", () => {
  it("consulta até o servidor responder e chama aoResponder uma vez", async () => {
    let tentativas = 0;
    const aoResponder = vi.fn();
    const recuperador = criarRecuperador({
      consultar: async () => ({ ok: ++tentativas >= 3 }),
      aoResponder,
      dormir: async () => {},
    });
    recuperador.iniciar();
    recuperador.iniciar(); // idempotente
    await vi.waitFor(() => expect(aoResponder).toHaveBeenCalledOnce());
    expect(tentativas).toBe(3);
    expect(recuperador.ativo()).toBe(false);
  });

  it("parar interrompe o laço sem chamar aoResponder", async () => {
    const aoResponder = vi.fn();
    let recuperador;
    recuperador = criarRecuperador({
      consultar: async () => ({ ok: false }),
      aoResponder,
      dormir: async () => recuperador.parar(),
    });
    recuperador.iniciar();
    await new Promise((r) => setTimeout(r, 10));
    expect(aoResponder).not.toHaveBeenCalled();
    expect(recuperador.ativo()).toBe(false);
  });
});
