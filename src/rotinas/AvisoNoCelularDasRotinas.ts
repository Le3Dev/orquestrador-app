import type { CanalDoCelular } from "../telegram/CanalDoCelular";
import { EventoDeRotina, PublicadorDeRotinas } from "./EventoDeRotina";
import { DadosDaExecucao, SituacaoDaExecucao } from "./ExecucaoDaRotina";
import { RepositorioDeRotinas } from "./RepositorioDeRotinas";

/** As execuções que terminaram de um jeito que a pessoa quer saber (o cancelamento foi ela mesma quem pediu). */
export const SITUACOES_AVISADAS: readonly SituacaoDaExecucao[] = ["concluida", "falhou", "recusada"];

/** Mais que isso no celular é ruído: o resto fica na pasta. */
export const ARQUIVOS_MAXIMOS_NO_AVISO = 10;
const TAMANHO_MAXIMO_DO_RESUMO = 600;
/** Lembra as últimas execuções avisadas: o mesmo fim publicado duas vezes não avisa duas vezes. */
const EXECUCOES_LEMBRADAS = 200;

export interface DependenciasDoAvisoNoCelular {
  /** O publicador de verdade (o canal das telas): todos os eventos seguem para ele, sempre. */
  publicador: PublicadorDeRotinas;
  repositorioDeRotinas: Pick<RepositorioDeRotinas, "buscar">;
  /**
   * Os arquivos que os orquestradores da execução gravaram desde o começo dela
   * (caminhos absolutos). Sem isso, o aviso vai só com o texto.
   */
  arquivosNovos?: ((orquestradorIds: readonly string[], desde: Date) => Promise<readonly string[]>) | undefined;
}

function resumir(texto: string, limite: number): string {
  const limpo = texto.replace(/\s+/g, " ").trim();
  return limpo.length > limite ? `${limpo.slice(0, limite - 1)}…` : limpo;
}

/** O texto do aviso, em linguagem simples: "Automação 'X' terminou: …". */
export function textoDoAviso(execucao: DadosDaExecucao): string {
  const nome = `Automação '${execucao.rotinaNome}'`;
  switch (execucao.situacao) {
    case "concluida": {
      const resposta = [...execucao.resultados].reverse().find((resultado) => resultado.resposta !== null)?.resposta ?? null;
      return resposta === null ? `${nome} terminou.` : `${nome} terminou: ${resumir(resposta, TAMANHO_MAXIMO_DO_RESUMO)}`;
    }
    case "falhou":
      return `${nome} não deu certo: ${resumir(execucao.motivo ?? "o motivo não foi informado.", TAMANHO_MAXIMO_DO_RESUMO)}`;
    case "recusada":
      return `${nome} foi recusada${execucao.motivo === null ? "." : `: ${resumir(execucao.motivo, TAMANHO_MAXIMO_DO_RESUMO)}`}`;
    default:
      return `${nome} terminou (${execucao.situacao}).`;
  }
}

/**
 * "Me avisar no Telegram": decora o publicador das Rotinas e, quando uma
 * execução de uma rotina com `avisarNoTelegram` termina (concluída, falhou,
 * recusada), manda pelo `CanalDoCelular` um resumo curto e os arquivos novos.
 *
 * O aviso corre por trás: nunca atrasa nem derruba a execução. Sem o canal
 * conectado, só registra. O canal é ligado depois (`definirCanal`), porque o
 * Telegram é montado depois das Rotinas.
 */
export class AvisoNoCelularDasRotinas implements PublicadorDeRotinas {
  private canal: CanalDoCelular | null = null;
  private readonly avisadas: string[] = [];
  private pendentes: Promise<void> = Promise.resolve();

  constructor(private readonly dependencias: DependenciasDoAvisoNoCelular) {}

  definirCanal(canal: CanalDoCelular | null): void {
    this.canal = canal;
  }

  publicar(evento: EventoDeRotina): void {
    this.dependencias.publicador.publicar(evento);
    if (evento.tipo !== "execucao_encerrada" || !SITUACOES_AVISADAS.includes(evento.situacao)) {
      return;
    }
    const execucao = evento.execucao;
    if (this.avisadas.includes(execucao.id)) {
      return;
    }
    const rotina = this.dependencias.repositorioDeRotinas.buscar(execucao.rotinaId);
    if (rotina === null || !rotina.avisarNoTelegram) {
      return;
    }
    this.avisadas.push(execucao.id);
    if (this.avisadas.length > EXECUCOES_LEMBRADAS) {
      this.avisadas.shift();
    }
    this.pendentes = this.pendentes.then(() => this.avisar(execucao));
  }

  /** Resolve quando os avisos em curso terminam (testes e encerramento). */
  aguardarAvisos(): Promise<void> {
    return this.pendentes;
  }

  private async avisar(execucao: DadosDaExecucao): Promise<void> {
    const canal = this.canal;
    if (canal === null || !canal.estaConectado()) {
      console.warn(`[rotinas] A automação "${execucao.rotinaNome}" pediu aviso no celular, mas o Telegram não está conectado.`);
      return;
    }
    try {
      await canal.enviarAoCelular(textoDoAviso(execucao));
    } catch (erro) {
      console.warn(`[rotinas] Não foi possível avisar no ${canal.nome} o fim da automação "${execucao.rotinaNome}":`, detalheDe(erro));
      return;
    }
    if (execucao.situacao !== "concluida") {
      return;
    }
    for (const caminho of await this.arquivosDa(execucao)) {
      try {
        await canal.enviarAoCelular("", caminho);
      } catch (erro) {
        console.warn(`[rotinas] Não foi possível mandar ao ${canal.nome} o arquivo "${caminho}":`, detalheDe(erro));
      }
    }
  }

  private async arquivosDa(execucao: DadosDaExecucao): Promise<readonly string[]> {
    const { arquivosNovos } = this.dependencias;
    const orquestradores = [
      ...new Set(execucao.etapas.flatMap((etapa) => (etapa.tipo === "pedido" ? [etapa.orquestradorId] : []))),
    ];
    if (arquivosNovos === undefined || orquestradores.length === 0) {
      return [];
    }
    try {
      return (await arquivosNovos(orquestradores, new Date(execucao.iniciadaEm))).slice(0, ARQUIVOS_MAXIMOS_NO_AVISO);
    } catch (erro) {
      console.warn("[rotinas] Não foi possível procurar os arquivos gerados pela automação:", detalheDe(erro));
      return [];
    }
  }
}

function detalheDe(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}
