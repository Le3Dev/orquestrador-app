import { useEffect, useSyncExternalStore } from "react";
import type { AparenciaDaEscuta, IdiomaDaEscuta, PrioridadeDoMotor } from "./preferenciasDaEscuta";
import { type EstadoDaEscuta, sessaoDaEscuta, type SessaoDaEscuta } from "./sessaoDaEscuta";

/**
 * Em que pé está a escuta do áudio do computador no modo invisível.
 */
export type SituacaoDaEscuta =
  | "indisponivel" // fora do desktop ou fora do Windows
  | "desligada" // modo invisível desligado
  | "aguardando-aviso" // primeira vez: espera o usuário confirmar o aviso
  | "iniciando" // pedindo a captura do áudio
  | "baixando-modelo" // Whisper ainda não está no cache
  | "escutando"
  | "pausada"
  | "erro"; // a captura falhou ou terminou; retomar tenta de novo

/** O que a tela informa à escuta, sempre com os valores mais recentes. */
export interface OpcoesDaEscuta {
  modoInvisivelAtivo: boolean;
  escutaManualLigada: boolean; // o usuário ligou a escuta pelo botão 🎧, fora do modo invisível
  escutaDisponivel: boolean;
  chatLivre: boolean;
  autorizacaoAtiva: boolean;
  enviar: (texto: string) => Promise<void>;
  preencherComposer: (texto: string) => void;
  /** Opcional: uma pergunta deve sair em instantes (a tela adianta o print do modo invisível). */
  anteciparEnvio?: () => void;
}

/** Um trecho final transcrito, para a conversa. Tempos em ms de relógio (Date.now). */
export interface TrechoNaTela {
  readonly id: string;
  readonly texto: string;
  readonly inicioMs: number;
  readonly fimMs: number;
}

/** O que a tela recebe da escuta para desenhar o indicador e o aviso. */
export interface EscutaNaTela {
  situacao: SituacaoDaEscuta;
  progressoDoDownload: number | null; // 0–100 enquanto baixa; null fora disso
  linhas: readonly string[]; // últimas linhas da transcrição (até 6)
  linhaProvisoria: string | null; // o que está sendo dito agora, ainda provisório
  trechos: readonly TrechoNaTela[]; // trechos finais transcritos, em ordem (até 200, os mais antigos saem)
  limparTrechos: () => void; // a tela chama no /clear
  automatico: boolean;
  alternarAutomatico: () => void;
  pausar: () => void;
  retomar: () => void;
  erro: string | null;
  descartarErro: () => void;
  precisaDoAviso: boolean; // situacao === "aguardando-aviso"
  confirmarAviso: () => void;
  recusarAviso: () => void; // não escuta nesta entrada no modo invisível
  ultimaPergunta: string | null; // última pergunta enviada ou posta no composer
  legenda: EstadoDaEscuta["legenda"]; // enunciados fechados (até 200; cada um, uma fala completa entre pausas) e o enunciado em andamento (id, confirmado e parcial)
  motor: EstadoDaEscuta["motor"]; // o motor de transcrição em uso; null antes de preparar
  download: EstadoDaEscuta["download"]; // o modelo baixando; null fora disso
  ultimaPerguntaEnviada: EstadoDaEscuta["ultimaPerguntaEnviada"]; // a última enviada ou posta no composer, com o instante
  preferenciasDaTela: EstadoDaEscuta["preferenciasDaTela"];
  mudarIdioma: (idioma: IdiomaDaEscuta) => void;
  mudarPrioridadeDoMotor: (prioridade: PrioridadeDoMotor) => void;
  mudarAparencia: (aparencia: Partial<AparenciaDaEscuta>) => void; // fora dos limites, vai para a borda
}

/**
 * Liga a tela à sessão da escuta. A sessão vive fora do React (singleton do
 * módulo), então remontar o chat rápido não derruba a captura nem a janela de
 * transcrição.
 */
export function useEscuta(
  opcoes: OpcoesDaEscuta,
  sessao: SessaoDaEscuta = sessaoDaEscuta,
): EscutaNaTela {
  const estado = useSyncExternalStore(sessao.assinar, sessao.instantaneo);

  const {
    modoInvisivelAtivo,
    escutaManualLigada,
    escutaDisponivel,
    chatLivre,
    autorizacaoAtiva,
    enviar,
    preencherComposer,
    anteciparEnvio,
  } = opcoes;

  // Repassa as opções a cada mudança: a sessão sempre usa as mais recentes.
  useEffect(() => {
    sessao.atualizarOpcoes({
      modoInvisivelAtivo,
      escutaManualLigada,
      escutaDisponivel,
      chatLivre,
      autorizacaoAtiva,
      enviar,
      preencherComposer,
      ...(anteciparEnvio === undefined ? {} : { anteciparEnvio }),
    });
  }, [
    sessao,
    modoInvisivelAtivo,
    escutaManualLigada,
    escutaDisponivel,
    chatLivre,
    autorizacaoAtiva,
    enviar,
    preencherComposer,
    anteciparEnvio,
  ]);

  return {
    situacao: estado.situacao,
    progressoDoDownload: estado.progressoDoDownload,
    linhas: estado.linhas,
    linhaProvisoria: estado.linhaProvisoria,
    trechos: estado.trechos,
    limparTrechos: sessao.limparTrechos,
    automatico: estado.automatico,
    alternarAutomatico: sessao.alternarAutomatico,
    pausar: sessao.pausar,
    retomar: sessao.retomar,
    erro: estado.erro,
    descartarErro: sessao.descartarErro,
    precisaDoAviso: estado.situacao === "aguardando-aviso",
    confirmarAviso: sessao.confirmarAviso,
    recusarAviso: sessao.recusarAviso,
    ultimaPergunta: estado.ultimaPergunta,
    legenda: estado.legenda,
    motor: estado.motor,
    download: estado.download,
    ultimaPerguntaEnviada: estado.ultimaPerguntaEnviada,
    preferenciasDaTela: estado.preferenciasDaTela,
    mudarIdioma: sessao.mudarIdioma,
    mudarPrioridadeDoMotor: sessao.mudarPrioridadeDoMotor,
    mudarAparencia: sessao.mudarAparencia,
  };
}
