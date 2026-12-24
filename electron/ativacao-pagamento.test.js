import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";

const textos = readFileSync(new URL("./textos.js", import.meta.url), "utf8");
const html = readFileSync(new URL("./ativacao.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const pendente = { ok: false, motivo: "pagamento-pendente" };

afterEach(() => vi.useRealTimers());

async function abrir(pagamentoPendente = true) {
  vi.useFakeTimers();
  const licenca = {
    status: () => ({ pagamentoPendente, email: "privado@exemplo.com" }),
    links: () => ({ assinar: true, portal: true }),
    bloqueio: () => "privado",
    revalidar: vi.fn().mockResolvedValue(pendente),
    ativar: vi.fn().mockResolvedValue(pendente),
    sair: vi.fn().mockResolvedValue({ ok: true }),
    abrirLink: vi.fn(),
  };
  function elemento() {
    return {
      dataset: {}, classList: { add() {} }, focus() {}, setAttribute() {},
      addEventListener(evento, fn) { this[evento] = fn; },
    };
  }
  const ids = {};
  for (const [tag, id] of html.matchAll(/<[^>]* id="([^"]+)"[^>]*>/g)) {
    ids[id] = { ...elemento(), hidden: tag.includes(" hidden") };
  }
  const window = { ...elemento(), electron: { licenca } };
  const contexto = createContext({
    window,
    document: { documentElement: {}, getElementById: (id) => ids[id], querySelectorAll: () => [] },
    URLSearchParams, location: { search: "" }, setTimeout, clearTimeout,
  });
  runInContext(textos, contexto);
  await runInContext(script, contexto);
  return { ids, licenca, window };
}

it("mostra apenas a pendência, permite o portal e para ao confirmar", async () => {
  const { ids, licenca } = await abrir();
  expect(ids.pagamento.hidden).toBe(false);
  expect(ids.entrada.hidden && ids.assinar.hidden && ids.chamadaAssinar.hidden).toBe(true);
  expect(ids.msg.textContent).not.toContain("privado");
  expect(ids.portal.hidden).toBe(false);
  expect(licenca.abrirLink).not.toHaveBeenCalled();
  ids.portal.click({ preventDefault() {} });
  expect(licenca.abrirLink).toHaveBeenCalledWith("portal");
  licenca.revalidar.mockResolvedValue({ ok: true });
  await vi.advanceTimersByTimeAsync(5000);
  expect(ids.msg.textContent).toContain("Abrindo");
  expect(vi.getTimerCount()).toBe(0);
});

it("limita as verificações automáticas e mantém a manual", async () => {
  const { ids, licenca } = await abrir();
  for (const [i, segundos] of [5, 15, 30, 60].entries()) {
    await vi.advanceTimersByTimeAsync(segundos * 1000 - 1);
    expect(licenca.revalidar).toHaveBeenCalledTimes(i);
    await vi.advanceTimersByTimeAsync(1);
  }
  expect(licenca.revalidar).toHaveBeenCalledTimes(4);
  expect(vi.getTimerCount()).toBe(0);
  await ids.verificar.click();
  expect(licenca.revalidar).toHaveBeenCalledTimes(5);
  expect(vi.getTimerCount()).toBe(0);
});

it("tolera falhas de conexão e encerra na recusa definitiva", async () => {
  const { ids, licenca } = await abrir();
  licenca.revalidar.mockRejectedValueOnce(new Error("privado"))
    .mockResolvedValueOnce({ motivo: "offline" })
    .mockResolvedValueOnce({ motivo: "assinatura-inativa" });
  await ids.verificar.click();
  expect(ids.msg.textContent).toContain("Sem conexão");
  await vi.advanceTimersByTimeAsync(5000);
  expect(ids.verificar.disabled).toBe(false);
  await ids.verificar.click();
  expect(ids.pagamento.hidden).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it("ignora cliques simultâneos e respostas após sair", async () => {
  const { ids, licenca } = await abrir();
  let resolver;
  licenca.revalidar.mockReturnValue(new Promise((resolve) => { resolver = resolve; }));
  const consulta = ids.verificar.click();
  await ids.verificar.click();
  await vi.advanceTimersByTimeAsync(60000);
  expect(licenca.revalidar).toHaveBeenCalledTimes(1);
  await ids.sair.click();
  resolver(pendente);
  await consulta;
  expect(ids.entrada.hidden).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it("cancela o temporizador ao fechar", async () => {
  const { window } = await abrir();
  window.unload();
  expect(vi.getTimerCount()).toBe(0);
});

it("preserva os campos sem agendar consultas quando não há sessão", async () => {
  const { ids, licenca } = await abrir(false);
  ids.codigo.value = "ORQ-AAAA-BBBB-CCCC";
  ids.painelCliente.submit({ preventDefault() {} });
  await vi.advanceTimersByTimeAsync(0);
  expect(ids.msg.textContent).toContain("clique novamente");
  expect(ids.emailCliente.value).toBe("privado@exemplo.com");
  expect(ids.codigo.value).toBe("ORQ-AAAA-BBBB-CCCC");
  expect(ids.ativar.disabled).toBe(false);
  expect(licenca.revalidar).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
