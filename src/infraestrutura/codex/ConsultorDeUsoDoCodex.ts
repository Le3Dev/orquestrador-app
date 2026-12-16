import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";

import type { ResultadoDoUso } from "../claudecode/ConsultorDeUsoDaConta";
import type { SituacaoDoMotor } from "../motores/CatalogoDeMotores";
import { ErroJsonRpc, ERRO_METODO_INEXISTENTE } from "../motores/ProcessoJsonRpc";
import { janelasDoCodex } from "./AdaptadorDeEventosDoCodex";
import { FachadaCodex } from "./FachadaCodex";
import { DependenciasDoCodexNoChat, execucaoDoCodex } from "./MotorDeChatCodex";

/** Se o login for inconclusivo, o próprio app-server pode confirmar a disponibilidade da cota. */
export async function consultarUsoDoCodexInstalado(
  codex: Pick<SituacaoDoMotor, "instalado" | "logado" | "caminho"> | null,
  dependencias: Omit<DependenciasDoCodexNoChat, "executavel">,
  sinal: AbortSignal,
): Promise<ResultadoDoUso> {
  if (!codex?.instalado || codex.logado === false || !codex.caminho) {
    return { tipo: "indisponivel", limitado: false };
  }
  return consultarUsoDoCodex({ ...dependencias, executavel: codex.caminho }, sinal);
}

/** Consulta somente a conta, sem abrir thread ou iniciar turno. */
export async function consultarUsoDoCodex(
  dependencias: DependenciasDoCodexNoChat,
  sinal: AbortSignal,
  limiteMs = 15_000,
): Promise<ResultadoDoUso> {
  const indisponivel = { tipo: "indisponivel", limitado: false } as const;
  if (sinal.aborted) return indisponivel;
  const fachada = new FachadaCodex(
    execucaoDoCodex(dependencias, tmpdir(), { orquestradorId: "cota-codex", sessaoId: randomUUID() }),
    {
      aoNotificar: () => undefined,
      aoPedir: async () => {
        throw new ErroJsonRpc("Consulta de cota", ERRO_METODO_INEXISTENTE, undefined);
      },
    },
    dependencias.registro,
    dependencias.acompanhamento,
  );
  const cancelamento = AbortSignal.any([sinal, AbortSignal.timeout(limiteMs)]);
  const cancelado = new Promise<ResultadoDoUso>((resolver) => {
    cancelamento.addEventListener("abort", () => resolver(indisponivel), { once: true });
  });
  async function ler(): Promise<ResultadoDoUso> {
    await fachada.inicializar();
    const janelas = janelasDoCodex(await fachada.lerLimites());
    return janelas.length > 0 ? { tipo: "janelas", janelas } : indisponivel;
  }
  try {
    return await Promise.race([ler(), cancelado]);
  } catch (erro) {
    return { tipo: "indisponivel", limitado: erro instanceof Error && /\b429\b/.test(erro.message) };
  } finally {
    // Fecha stdin antes de recorrer à árvore. Mesmo se o SO negar o encerramento,
    // não deixa o agendador esperando para sempre pelo evento de saída.
    await Promise.race([
      fachada.encerrarComCalma(),
      new Promise<void>((resolver) => setTimeout(resolver, 3_000).unref()),
    ]);
  }
}
