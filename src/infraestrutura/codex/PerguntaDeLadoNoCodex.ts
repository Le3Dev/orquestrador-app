import { MODELO_PADRAO_DO_CLI } from "../../orquestracao/ModeloDoMotor";
import {
  ExecutorDePerguntaDeLado,
  PedidoDaPerguntaDeLado,
  ResultadoDaPerguntaDeLado,
} from "../../orquestracao/PerguntaDeLado";
import { INSTRUCAO_DA_PERGUNTA_DE_LADO } from "../claudecode/PerguntaDeLadoNoClaudeCode";
import { DetectorDeEnderecosLocais } from "../motores/DetectorDeEnderecosLocais";
import { texto } from "../motores/LeituraDeJson";
import { AdaptadorDeEventosDoCodex } from "./AdaptadorDeEventosDoCodex";
import { configuracaoDaThread, POLITICA_DE_APROVACAO_DO_CODEX } from "./ArgumentosDoCodex";
import { negarTudo } from "./ChamadaCurtaDoCodex";
import { FachadaCodex, SkillDoCodex } from "./FachadaCodex";
import { DependenciasDoCodexNoChat, execucaoDoCodex, motivoDaFalhaDoCodex, motivoDoTurnoQueFalhou } from "./MotorDeChatCodex";

/** Quanto a leitura das skills do Codex pode levar. */
export const TEMPO_LIMITE_DA_LISTA_DE_SKILLS_MS = 20_000;

/** Dono dos processos que só listam as skills, no registro de processos. */
export const DONO_DA_LISTA_DE_SKILLS_DO_CODEX = "comandos-do-codex";

/** Quanto esperar o Codex reagir ao `turn/interrupt` antes de derrubar o processo. */
const ESPERA_DA_INTERRUPCAO_MS = 2_000;

function resolver(): { promessa: Promise<void>; resolver: () => void } {
  let resolverDaPromessa: () => void = () => undefined;
  const promessa = new Promise<void>((aoResolver) => {
    resolverDaPromessa = aoResolver;
  });
  return { promessa, resolver: resolverDaPromessa };
}

/**
 * Abre um `codex app-server` só para o `skills/list` em `cwd` e o fecha. O
 * catálogo dos comandos guarda o resultado (não abre um processo por consulta).
 */
export async function listarSkillsDoCodex(
  dependencias: DependenciasDoCodexNoChat,
  cwd: string,
  tempoLimiteMs = TEMPO_LIMITE_DA_LISTA_DE_SKILLS_MS,
): Promise<SkillDoCodex[]> {
  const fachada = new FachadaCodex(
    execucaoDoCodex(dependencias, cwd, { orquestradorId: DONO_DA_LISTA_DE_SKILLS_DO_CODEX, sessaoId: "skills" }),
    { aoNotificar: () => undefined, aoPedir: async (metodo) => negarTudo(metodo) },
    dependencias.registro ?? null,
  );
  const limite = setTimeout(() => fachada.derrubar(), tempoLimiteMs);
  limite.unref();
  try {
    await fachada.inicializar();
    return await fachada.listarSkills(cwd);
  } finally {
    clearTimeout(limite);
    await fachada.encerrarComCalma();
  }
}

/**
 * `/btw` no Codex: `thread/fork` efêmero da thread do Orquestrador (em
 * memória, fora da lista e do disco) e um turno com a pergunta, em sandbox
 * `read-only` e com toda aprovação negada. A thread principal não muda.
 */
export class PerguntaDeLadoNoCodex implements ExecutorDePerguntaDeLado {
  constructor(private readonly dependencias: DependenciasDoCodexNoChat) {}

  async perguntar(
    pedido: PedidoDaPerguntaDeLado,
    aoParcial: (acumulado: string) => void,
    sinal: AbortSignal,
  ): Promise<ResultadoDaPerguntaDeLado> {
    if (sinal.aborted) {
      return { sucesso: false, motivo: "A pergunta de lado foi encerrada." };
    }
    const adaptador = new AdaptadorDeEventosDoCodex({ detector: new DetectorDeEnderecosLocais() });
    const fim = resolver();
    let forkId: string | null = null;
    let turnoId: string | null = null;
    let acumulado = "";
    const fachada = new FachadaCodex(
      execucaoDoCodex(this.dependencias, pedido.pastaDoProjeto, { orquestradorId: pedido.orquestradorId, sessaoId: pedido.btwId }),
      {
        aoNotificar: (metodo, parametros) => {
          const daThread = texto(parametros, "threadId");
          if (forkId === null || (daThread !== "" && daThread !== forkId)) {
            return;
          }
          if (metodo === "item/agentMessage/delta") {
            acumulado += texto(parametros, "delta");
            aoParcial(acumulado);
          }
          adaptador.traduzir(metodo, parametros);
          if (metodo === "turn/completed" || adaptador.faltaDeLogin) {
            fim.resolver();
          }
        },
        aoPedir: async (metodo) => negarTudo(metodo),
      },
      this.dependencias.registro ?? null,
    );
    void fachada.saida.then(() => fim.resolver());

    let temporizadorDaInterrupcao: NodeJS.Timeout | undefined;
    const parar = (): void => {
      if (forkId !== null && turnoId !== null && !fachada.terminou) {
        fachada.interromper(forkId, turnoId).catch(() => fachada.derrubar());
        temporizadorDaInterrupcao = setTimeout(() => fachada.derrubar(), ESPERA_DA_INTERRUPCAO_MS);
        temporizadorDaInterrupcao.unref();
      } else {
        fachada.derrubar();
      }
      fim.resolver();
    };
    sinal.addEventListener("abort", parar, { once: true });

    try {
      await fachada.inicializar();
      const modelo = pedido.configuracao.modeloDoOrquestrador;
      const doModelo = modelo === MODELO_PADRAO_DO_CLI ? {} : { model: modelo };
      const pergunta = pedido.pergunta;
      const copia = await fachada.bifurcarThread(pedido.sessaoId, {
        cwd: pedido.pastaDoProjeto,
        approvalPolicy: POLITICA_DE_APROVACAO_DO_CODEX,
        sandbox: "read-only",
        developerInstructions: INSTRUCAO_DA_PERGUNTA_DE_LADO,
        config: configuracaoDaThread(null, pedido.configuracao.esforcoDoOrquestradorNo("codex")),
        ...doModelo,
      });
      forkId = copia.threadId;
      turnoId = await fachada.iniciarTurno(copia.threadId, {
        texto: pergunta,
        caminhosDeImagens: [],
        cwd: pedido.pastaDoProjeto,
        approvalPolicy: POLITICA_DE_APROVACAO_DO_CODEX,
        sandboxPolicy: { type: "readOnly" },
        ...doModelo,
      });
      if (sinal.aborted) {
        parar();
      }
      await fim.promessa;
      if (sinal.aborted) {
        return { sucesso: false, motivo: "A pergunta de lado demorou demais e foi encerrada." };
      }
      const desfecho = adaptador.fimDoTurno;
      if (desfecho?.status === "completed" && !adaptador.faltaDeLogin) {
        return { sucesso: true, texto: adaptador.respostaFinal || acumulado };
      }
      return { sucesso: false, motivo: motivoDoTurnoQueFalhou(adaptador, desfecho?.erro ?? adaptador.ultimoErro, fachada.erroPadrao) };
    } catch (erro) {
      if (sinal.aborted) {
        return { sucesso: false, motivo: "A pergunta de lado demorou demais e foi encerrada." };
      }
      return { sucesso: false, motivo: motivoDaFalhaDoCodex(erro, fachada.erroPadrao) };
    } finally {
      if (temporizadorDaInterrupcao !== undefined) {
        clearTimeout(temporizadorDaInterrupcao);
      }
      sinal.removeEventListener("abort", parar);
      await fachada.encerrarComCalma();
    }
  }
}
