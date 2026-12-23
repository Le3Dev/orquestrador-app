import { Handle, type NodeProps, NodeResizer, Position, useNodesData } from "@xyflow/react";
import {
  Fragment,
  type KeyboardEvent as EventoDeTecladoDoReact,
  memo,
  type MouseEvent as EventoDeMouseDoReact,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import {
  anexosParaEnvio,
  type AnexoPendente,
  lerAnexo,
  liberarAnexos,
  problemaDoAnexo,
  TEXTO_PADRAO_DOS_ANEXOS,
} from "../../shared/anexos";
import { aplicarEventoDoBtw, type EstadoDaPerguntaDeLado, ouvirBtw, ultimoEventoDoBtw } from "../../shared/api/btw";
import { api, argumentosDoContexto, ErroDaApi, mensagemDeErro } from "../../shared/api/cliente";
import {
  type DadosDaConfiguracao,
  type DadosDoPedidoNaFila,
  type ModoDoTurno,
  type Motor,
  type NomeDaPredefinicao,
  type ResumoDoOrquestrador,
  type SituacaoDoSubagente,
  TAMANHO_MAXIMO_DAS_INSTRUCOES,
} from "../../shared/api/tipos";
import { type ChipDaBarra, chipsParaOMenu } from "../../shared/canvas/barraDoTerminal";
import { useAcoesDoCanvas, useConversaDoCanvas, useSeletorDoCanvas } from "../../shared/canvas/contexto";
import {
  DURACAO_DA_ENTREGA_MS,
  DURACAO_DO_PISCAR_MS,
  entregaRecente,
  houveEntrega,
  prefereMovimentoReduzido,
} from "../../shared/canvas/entrega";
import { ESCALA_DA_LETRA_PADRAO, type EscalaDaLetra, TAMANHO_MINIMO_DO_TERMINAL } from "../../shared/canvas/layout";
import { useArtefato } from "../../shared/canvas/artefatos";
import {
  ALCA_DO_TERMINAL,
  type Ancora,
  CHEGADA_DA_LIGACAO,
  type NoPrevia,
  type NoTerminal as TipoDoNo,
} from "../../shared/canvas/nos";
import { ancoraDeChegadaDoVinculo } from "../../shared/canvas/vinculos";
import { useNota } from "../../shared/canvas/notas";
import { lerPedidoArrastado, temPedidoArrastado } from "../../shared/canvas/pedidoArrastado";
import { trechoDaNotificacao } from "../../shared/canvas/notificacaoDoPedido";
import { registrarPromptDoTerminal } from "../../shared/canvas/promptsDosTerminais";
import { useAcoesDosShellsSeHouver } from "../../shared/canvas/shells";
import { recuoDoTopoDaTelaCheia } from "../../shared/canvas/telaCheia";
import { abrirPreviaSozinha, enderecoCurto, eventoAoVivo } from "../../shared/enderecosLocais";
import {
  ESTADO_INICIAL,
  filaDePedidos,
  pausaDoOrquestrador,
  type SubagenteNaTela,
  type TurnoNaTela,
} from "../../shared/estado/aplicarEvento";
import { avisoDoFimDoTurno, perguntaPendenteDoTurno, useAvisoDoTurno } from "../../shared/hooks/useAvisoDoTurno";
import { usePreferenciasDaTela } from "../../shared/hooks/usePreferenciasDaTela";
import { mesmoConteudo, useReaproveitado } from "../../shared/hooks/useReaproveitado";
import { tamanhoDasInstrucoes } from "../../shared/instrucoes";
import {
  comoModeloClaude,
  ehMotor,
  motorDoOrquestradorDe,
  motorDosSubagentesDe,
  ordemDeReservaDe,
  problemaDoModeloDoMotor,
} from "../../shared/modelos";
import { fecharNavegadorDoAgente } from "../../shared/canvas/ponteDoNavegador";
import { resumoDaConfiguracao } from "../../shared/resumoDaConfiguracao";
import { CamposDaConfiguracao } from "../CamposDaConfiguracao";
import { EtiquetaDeWorktree } from "../EtiquetaDeWorktree";
import {
  IconeAlerta,
  IconeEngrenagem,
  IconeFalha,
  IconeFechar,
  IconeNavegador,
  IconeOrquestrador,
  IconePasta,
  IconeShell,
} from "../Icones";
import { BolinhaDeLigacao } from "./BolinhaDeLigacao";
import { BotaoDeAlteracoes } from "./BotaoDeAlteracoes";
import { BotaoDeArquivos } from "./BotaoDeArquivos";
import { BotaoDeLimparBixinhos } from "./BotaoDeLimparBixinhos";
import type { AcoesDoPlano } from "./CartaoDoPlano";
import { ChipDaFila } from "./ChipDaFila";
import { ChipDaPergunta } from "./ChipDaPergunta";
import { ConfirmacaoDeIntegracaoDoOrquestrador } from "./ConfirmacaoDeIntegracao";
import { ChipDaPausa } from "./ChipDaPausa";
import { ControlesDoNo } from "./ControlesDoNo";
import { FaixaDeServidores } from "./FaixaDeServidores";
import { useEhModoSimples } from "../simples/navegacao";
import { Rotulo } from "./LinhasDaConfiguracao";
import { MenuDeModelo } from "./MenuDeModelo";
import { PerguntaDeLado } from "./PerguntaDeLado";
import { type ControleDoPrompt, PromptDoTerminal, type VistaDoModelo } from "./PromptDoTerminal";
import { TranscricaoDoTerminal } from "./TranscricaoDoTerminal";
import { t } from "../../i18n";

/** Distância do fim (px) em que o terminal ainda acompanha as novidades sozinho. */
const MARGEM_DE_ACOMPANHAMENTO = 120;

/**
 * Onde cada conversa estava rolada, por orquestrador: vive fora do componente
 * porque entrar ou sair da tela cheia (e reabrir a tela) monta a transcrição de
 * novo, e a caixa nova nasceria no topo. `noFim` diz que ela acompanha as novidades.
 */
const posicoesDaRolagem = new Map<string, { topo: number; noFim: boolean }>();
/** A rolagem que o próprio terminal pediu, por caixa: o `scroll` dela não é do usuário. */
const rolagensProprias = new WeakMap<HTMLElement, number>();

/** Leva a caixa à posição guardada (ou ao fim); sem altura (escondida, encolhida a zero), espera. */
function reaplicarRolagem(elemento: HTMLElement, orquestradorId: string): void {
  if (elemento.clientHeight <= 0) {
    return;
  }
  const maximo = Math.max(0, elemento.scrollHeight - elemento.clientHeight);
  const posicao = posicoesDaRolagem.get(orquestradorId);
  const alvo = posicao === undefined || posicao.noFim ? maximo : Math.min(posicao.topo, maximo);
  if (elemento.scrollTop !== alvo) {
    rolagensProprias.set(elemento, alvo);
    elemento.scrollTop = alvo;
  }
}

/** Guarda a rolagem feita pelo usuário; ignora a da caixa sem altura e a pedida pelo terminal. */
function guardarRolagem(elemento: HTMLElement, orquestradorId: string): void {
  const propria = rolagensProprias.get(elemento);
  rolagensProprias.delete(elemento);
  if (elemento.clientHeight <= 0 || (propria !== undefined && Math.abs(elemento.scrollTop - propria) <= 1)) {
    return;
  }
  posicoesDaRolagem.set(orquestradorId, {
    topo: elemento.scrollTop,
    noFim: elemento.scrollHeight - elemento.scrollTop - elemento.clientHeight < MARGEM_DE_ACOMPANHAMENTO,
  });
}

/** Envio, fila, plano aprovado e afins: a conversa volta a acompanhar o fim. */
function acompanharOFim(orquestradorId: string): void {
  posicoesDaRolagem.set(orquestradorId, { topo: posicoesDaRolagem.get(orquestradorId)?.topo ?? 0, noFim: true });
}

/**
 * Eventos que já abriram (ou fecharam) prévias sozinhos, por orquestrador e
 * sequência do evento: guardados na sessão para que recarregar a tela não
 * reabra uma prévia que o usuário fechou, nem refaça um fechamento.
 */
const CHAVE_DAS_PREVIAS_ABERTAS = "previas-abertas-sozinhas";
const previasAbertasSozinhas = new Set<string>(lerPreviasAbertas());

function lerPreviasAbertas(): string[] {
  try {
    const salvo: unknown = JSON.parse(sessionStorage.getItem(CHAVE_DAS_PREVIAS_ABERTAS) ?? "[]");
    return Array.isArray(salvo) ? salvo.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

type AcaoDaPrevia = "abrir" | "fechar";

function chaveDaPrevia(orquestradorId: string, sequencia: number, acao: AcaoDaPrevia): string {
  return acao === "abrir" ? `${orquestradorId}:${sequencia}` : `${orquestradorId}:${acao}:${sequencia}`;
}

function jaAbertoSozinho(orquestradorId: string, sequencia: number, acao: AcaoDaPrevia = "abrir"): boolean {
  return previasAbertasSozinhas.has(chaveDaPrevia(orquestradorId, sequencia, acao));
}

function marcarAbertoSozinho(orquestradorId: string, sequencia: number, acao: AcaoDaPrevia = "abrir"): void {
  previasAbertasSozinhas.add(chaveDaPrevia(orquestradorId, sequencia, acao));
  try {
    sessionStorage.setItem(CHAVE_DAS_PREVIAS_ABERTAS, JSON.stringify([...previasAbertasSozinhas].slice(-200)));
  } catch {
    // Sem armazenamento da sessão: vale só enquanto a página estiver aberta.
  }
}

/**
 * Quanto a fila espera o servidor mandar o próximo pedido, depois de um turno
 * que terminou bem, antes de se dizer pausada.
 */
const ESPERA_DO_PROXIMO_DA_FILA_MS = 5_000;

const SEM_FILA: readonly DadosDoPedidoNaFila[] = [];
const SEM_ITENS_LIGADOS: readonly string[] = [];
const SEM_SUBAGENTES: readonly SubagenteNaTela[] = [];

/** A fila anterior enquanto o conteúdo não muda: o prompt (memorizado) não re-renderiza à toa. */
function reaproveitarFila(
  anterior: readonly DadosDoPedidoNaFila[],
  nova: readonly DadosDoPedidoNaFila[],
): readonly DadosDoPedidoNaFila[] {
  return mesmoConteudo(anterior, nova) ? anterior : nova;
}

/** Como o servidor confere (`TAMANHO_MAXIMO_DO_NOME`). */
const TAMANHO_MAXIMO_DO_NOME = 60;

/** Campo do nome na barra, aberto no clique duplo (como o título do artefato). Enter confirma; Esc desiste. */
function CampoDoNome({ nome, aoConcluir }: { nome: string; aoConcluir: (novo: string | null) => void }) {
  const campo = useRef<HTMLInputElement>(null);
  const desistiu = useRef(false);

  useEffect(() => {
    // Sem rolar: o foco num elemento do canvas faria o navegador deslocá-lo.
    campo.current?.focus({ preventScroll: true });
    campo.current?.select();
  }, []);

  return (
    <input
      ref={campo}
      className="campo-do-titulo-do-artefato nodrag"
      aria-label={t("canvasNos.terminal.nomeAria")}
      defaultValue={nome}
      maxLength={TAMANHO_MAXIMO_DO_NOME}
      onKeyDown={(evento) => {
        if (evento.key === "Enter") {
          evento.currentTarget.blur();
        } else if (evento.key === "Escape") {
          desistiu.current = true;
          evento.currentTarget.blur();
        }
      }}
      onBlur={(evento) => aoConcluir(desistiu.current ? null : evento.currentTarget.value)}
    />
  );
}

/** O que está sendo arrastado sobre o terminal, para o aviso de soltar. */
type Arraste = "anexos" | "pedido";

/**
 * Se a borda do terminal está piscando: o envelope do relatório de um
 * Subagente do pedido atual chegou. Quando um deles passa de executando a
 * concluído (`houveEntrega`), a borda pisca depois de `DURACAO_DA_ENTREGA_MS`
 * (o tempo do envelope pela linha), por `DURACAO_DO_PISCAR_MS`.
 *
 * Não pisca ao abrir ou recarregar com Subagentes já concluídos (a primeira
 * leitura só registra as situações, e o histórico reenviado chega com a hora
 * antiga), com o servidor desconectado nem com o reduzir movimento do sistema.
 * Só roda quando os Subagentes deste terminal mudam: eventos de outros
 * Orquestradores não o acordam.
 */
function usePiscarNaEntrega(subagentes: readonly SubagenteNaTela[], conectado: boolean): boolean {
  const [piscando, setPiscando] = useState(false);
  const situacoes = useRef<ReadonlyMap<string, SituacaoDoSubagente> | null>(null);
  const relogios = useRef(new Set<ReturnType<typeof setTimeout>>());
  const conectadoAgora = useRef(conectado);

  useEffect(() => {
    conectadoAgora.current = conectado;
  }, [conectado]);

  useEffect(() => {
    const anteriores = situacoes.current;
    situacoes.current = new Map(subagentes.map((subagente) => [subagente.id, subagente.situacao]));
    if (anteriores === null || !conectadoAgora.current || prefereMovimentoReduzido()) {
      return;
    }
    const agora = Date.now();
    const entregou = subagentes.some(
      (subagente) =>
        houveEntrega(anteriores.get(subagente.id), subagente.situacao) && entregaRecente(subagente.encerradoEm, agora),
    );
    if (!entregou) {
      return;
    }
    const agendar = (acao: () => void, esperaMs: number): void => {
      const relogio = setTimeout(() => {
        relogios.current.delete(relogio);
        acao();
      }, esperaMs);
      relogios.current.add(relogio);
    };
    agendar(() => {
      // O servidor caiu enquanto o envelope andava: nada no canvas está ao vivo.
      if (!conectadoAgora.current) {
        return;
      }
      setPiscando(true);
      agendar(() => setPiscando(false), DURACAO_DO_PISCAR_MS);
    }, DURACAO_DA_ENTREGA_MS);
  }, [subagentes]);

  useEffect(() => {
    const pendentes = relogios.current;
    return () => {
      for (const relogio of pendentes) {
        clearTimeout(relogio);
      }
      pendentes.clear();
    };
  }, []);

  return piscando;
}

/**
 * Se o próximo pedido da fila está a caminho: há pedidos à espera e o último
 * turno terminou concluído, sem plano pendente, há menos de
 * `ESPERA_DO_PROXIMO_DA_FILA_MS`. Nesse intervalo o servidor ainda fecha o
 * turno e manda o próximo; sem isto, a fila apareceria "pausada", com o
 * *enviar agora*, por um instante. Passado o prazo sem turno novo, a fila
 * volta a ser dada como pausada. Com a hora antiga (abrir o terminal,
 * recarregar a página), já começa pausada.
 *
 * De layout: decide antes de o navegador pintar a fila como pausada.
 */
function useProximoDaFilaACaminho(ultimoTurno: TurnoNaTela | undefined, temFila: boolean): boolean {
  const terminouBem = ultimoTurno?.situacao === "concluido" && ultimoTurno.decisaoDoPlano !== "pendente";
  const encerradoEm = terminouBem && temFila ? ultimoTurno.encerradoEm : null;
  // O fim de turno (`encerradoEm`) cujo próximo pedido está a caminho; nulo fora do prazo.
  const [aCaminhoApos, setACaminhoApos] = useState<string | null>(null);

  useLayoutEffect(() => {
    const restante = encerradoEm === null ? 0 : Date.parse(encerradoEm) + ESPERA_DO_PROXIMO_DA_FILA_MS - Date.now();
    if (restante <= 0) {
      setACaminhoApos(null);
      return undefined;
    }
    setACaminhoApos(encerradoEm);
    const prazo = setTimeout(() => setACaminhoApos(null), restante);
    return () => clearTimeout(prazo);
  }, [encerradoEm]);

  return encerradoEm !== null && aCaminhoApos === encerradoEm;
}

/**
 * Só os campos que o formulário mudou em relação a `antes`. A quantidade de
 * subagentes é um objeto e a escolha dos subagentes prontos pode ser uma
 * lista: compara o conteúdo, não a referência.
 */
function camposAlterados(antes: DadosDaConfiguracao, depois: DadosDaConfiguracao): Partial<DadosDaConfiguracao> {
  const alterados: Partial<DadosDaConfiguracao> = {};
  for (const campo of Object.keys(depois) as (keyof DadosDaConfiguracao)[]) {
    const igual =
      campo === "quantidadeDeSubagentes"
        ? antes.quantidadeDeSubagentes.modo === depois.quantidadeDeSubagentes.modo &&
          antes.quantidadeDeSubagentes.limite === depois.quantidadeDeSubagentes.limite
        : campo === "subagentesProntos"
          ? JSON.stringify(antes.subagentesProntos ?? "todos") === JSON.stringify(depois.subagentesProntos ?? "todos")
          : campo === "ordemDeReserva"
            ? JSON.stringify(ordemDeReservaDe(antes)) === JSON.stringify(ordemDeReservaDe(depois))
            : campo === "motorDoOrquestrador" || campo === "motorDosSubagentes"
              ? motorDoCampo(antes, campo) === motorDoCampo(depois, campo)
              : campo === "navegadorDoAgente"
                ? (antes.navegadorDoAgente ?? false) === (depois.navegadorDoAgente ?? false)
                : antes[campo] === depois[campo];
    if (!igual) {
      Object.assign(alterados, { [campo]: depois[campo] });
    }
  }
  return alterados;
}

/** O motor de um papel, com o padrão (Claude Code) na ausência: a configuração sem o campo e com o padrão são iguais. */
function motorDoCampo(configuracao: DadosDaConfiguracao, campo: "motorDoOrquestrador" | "motorDosSubagentes"): Motor {
  return campo === "motorDoOrquestrador" ? motorDoOrquestradorDe(configuracao) : motorDosSubagentesDe(configuracao);
}

function palavras(texto: string): string[] {
  return texto
    .toLowerCase()
    .split(/\s+/)
    .filter((palavra) => palavra !== "");
}

/**
 * Se as instruções foram apagadas ou mudaram mais da metade: menos da metade
 * das palavras de `antes` continua em `depois` (contando as repetidas).
 * Acrescentar texto ou corrigir uma palavra não conta; instruções que não
 * existiam também não, porque nada antigo fica pesando no histórico.
 */
function instrucoesMudaramMuito(antes: string, depois: string): boolean {
  const deAntes = palavras(antes);
  if (deAntes.length === 0) {
    return false;
  }
  const restantes = new Map<string, number>();
  for (const palavra of palavras(depois)) {
    restantes.set(palavra, (restantes.get(palavra) ?? 0) + 1);
  }
  let mantidas = 0;
  for (const palavra of deAntes) {
    const quantas = restantes.get(palavra) ?? 0;
    if (quantas > 0) {
      mantidas += 1;
      restantes.set(palavra, quantas - 1);
    }
  }
  return mantidas * 2 < deAntes.length;
}

interface PropsDaConfiguracao {
  orquestrador: ResumoDoOrquestrador;
  trabalhando: boolean;
  /**
   * Se a conversa atual já tem pedidos: com as instruções apagadas ou muito
   * mudadas, o rodapé sugere salvar e começar uma conversa nova, porque as
   * antigas continuam no histórico.
   */
  conversaComTurnos?: boolean;
  aoFechar: () => void;
  /** Começa uma conversa nova (o mesmo que "/clear"); lança o erro do servidor, se houver. */
  aoLimparConversa: () => Promise<void>;
  /** O tamanho da letra deste terminal no canvas: muda na hora, sem o Salvar (não é dado do servidor). */
  tamanhoDaLetra?: { valor: EscalaDaLetra; aoMudar: (escala: EscalaDaLetra) => void };
  /** O nome como a barra mostra agora (o do evento chega antes do resumo); sem ele, o do resumo. */
  nome?: string;
}

export function PainelDeConfiguracao({
  orquestrador,
  trabalhando,
  conversaComTurnos = false,
  aoFechar,
  aoLimparConversa,
  tamanhoDaLetra,
  nome: nomeAtual = orquestrador.nome,
}: PropsDaConfiguracao) {
  const acoes = useAcoesDoCanvas();
  const idDoNome = useId();
  const [configuracao, setConfiguracao] = useState(orquestrador.configuracao);
  // A configuração com que o formulário abriu (ou a devolvida pela predefinição):
  // o Salvar manda só o que mudou desde ela, para não desfazer o que outra aba salvou.
  const [configuracaoDeOrigem, setConfiguracaoDeOrigem] = useState(orquestrador.configuracao);
  // O nome tem rota própria: vai só se mudou desde que o painel abriu (ou desde o último renomear).
  const [nome, setNome] = useState(nomeAtual);
  const [nomeDeOrigem, setNomeDeOrigem] = useState(nomeAtual);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const { id: orquestradorId, pastaDeTrabalho } = orquestrador;
  const nomeAparado = nome.trim();
  const nomeVazio = nomeAparado === "";
  const { recarregar } = acoes;
  const salvos = orquestrador.configuracao;

  // O aviso de esforço segue os modelos do formulário: com os salvos, o servidor
  // resolve pelo Orquestrador; com outros ainda não salvos, pela pasta de trabalho.
  const { modeloDoOrquestrador, modeloDosSubagentes } = configuracao;
  const modelosSalvos =
    modeloDoOrquestrador === salvos.modeloDoOrquestrador && modeloDosSubagentes === salvos.modeloDosSubagentes;
  const buscarEsforcoHerdado = useCallback(
    () =>
      modelosSalvos
        ? api.lerEsforcoHerdadoDoOrquestrador(orquestradorId)
        : api.lerEsforcoHerdado(
            // O aviso só vale para o Claude Code: um modelo de outro motor não vai para a consulta.
            comoModeloClaude(modeloDoOrquestrador, "opus"),
            comoModeloClaude(modeloDosSubagentes, "sonnet"),
            pastaDeTrabalho,
          ),
    [modelosSalvos, orquestradorId, modeloDoOrquestrador, modeloDosSubagentes, pastaDeTrabalho],
  );

  /** O modo econômico vale na hora (no servidor); o formulário passa a mostrar a configuração devolvida. */
  const aplicarPredefinicao = useCallback(
    async (predefinicao: NomeDaPredefinicao): Promise<DadosDaConfiguracao> => {
      const resumo = await api.aplicarPredefinicao(orquestradorId, predefinicao);
      setConfiguracaoDeOrigem(resumo.configuracao);
      void recarregar();
      return resumo.configuracao;
    },
    [orquestradorId, recarregar],
  );

  /** Se há o que mandar ao servidor: o nome mudou ou algum campo da configuração. */
  function temAlteracoes(): boolean {
    return nomeAparado !== nomeDeOrigem || Object.keys(camposAlterados(configuracaoDeOrigem, configuracao)).length > 0;
  }

  /**
   * Manda o que mudou: o nome primeiro, pela rota dele (um nome recusado não
   * deixa a configuração salva pela metade), e depois só os campos alterados
   * da configuração. Lança o erro do servidor; o do nome vem com o contexto.
   */
  async function salvarAlteracoes(): Promise<void> {
    if (nomeAparado !== nomeDeOrigem) {
      try {
        await api.renomearOrquestrador(orquestradorId, nomeAparado);
      } catch (falha) {
        throw new Error(t("canvasNos.terminal.renomearFalhou", { erro: mensagemDeErro(falha) }), { cause: falha });
      }
      setNomeDeOrigem(nomeAparado);
    }
    const alteracoes = camposAlterados(configuracaoDeOrigem, configuracao);
    if (Object.keys(alteracoes).length > 0) {
      await api.alterarConfiguracao(orquestradorId, alteracoes);
    }
  }

  /** Manda só o que mudou; sem nada, não chama o servidor e só fecha. Nome em branco não salva. */
  async function salvar(): Promise<void> {
    if (nomeVazio) {
      return;
    }
    if (!temAlteracoes()) {
      aoFechar();
      return;
    }
    setErro(null);
    setSalvando(true);
    try {
      await salvarAlteracoes();
      await acoes.recarregar();
      aoFechar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  async function excluir(): Promise<void> {
    if (!window.confirm(t("canvasNos.terminal.confirmarExcluir", { nome: orquestrador.nome }))) {
      return;
    }
    try {
      await api.removerOrquestrador(orquestrador.id);
      // O navegador do agente some com ele: fecha a vista e apaga os logins e cookies guardados.
      await fecharNavegadorDoAgente(orquestrador.id, true);
      acoes.fecharTerminal(orquestrador.id);
      await acoes.recarregar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }

  async function novaConversa(): Promise<void> {
    if (!window.confirm(t("canvasNos.terminal.confirmarNovaConversa"))) {
      return;
    }
    setErro(null);
    try {
      await aoLimparConversa();
      aoFechar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }

  /**
   * O aviso das instruções muito mudadas: salva o que mudou e segue o fluxo da
   * Nova conversa (confirmação antes de tudo; recusada, nada é salvo).
   */
  async function salvarEComecarConversaNova(): Promise<void> {
    if (nomeVazio || !window.confirm(t("canvasNos.terminal.confirmarSalvarNovaConversa"))) {
      return;
    }
    setErro(null);
    setSalvando(true);
    try {
      await salvarAlteracoes();
      await aoLimparConversa();
      aoFechar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  const passouDoLimite = tamanhoDasInstrucoes(configuracao.instrucoesPersonalizadas) > TAMANHO_MAXIMO_DAS_INSTRUCOES;
  // O id de um modelo fora do Claude Code vazio ou mal formado: o servidor o recusaria.
  const problemaDoModelo = problemaDoModeloDoMotor(configuracao);
  const sugerirConversaNova =
    conversaComTurnos &&
    instrucoesMudaramMuito(configuracaoDeOrigem.instrucoesPersonalizadas, configuracao.instrucoesPersonalizadas);

  // As mesmas linhas e o mesmo rodapé do cartão de criação (NoRascunho).
  return (
    <div className="painel-da-configuracao nodrag">
      <div className="corpo-do-terminal corpo-da-criacao corpo-da-configuracao custom-scrollbar nodrag nowheel">
        <span className="rotulo-tecnico">{t("canvasNos.terminal.configVale")}</span>
        <div className="linhas-da-configuracao mt-2.5">
          <div className="linha-da-criacao">
            <Rotulo
              htmlFor={idDoNome}
              titulo={t("canvasNos.terminal.nome")}
              dica={t("canvasNos.terminal.nomeDica")}
              explicacao={t("canvasNos.terminal.nomeExplicacao", { max: TAMANHO_MAXIMO_DO_NOME })}
            />
            <input
              id={idDoNome}
              className="input campo-escuro"
              value={nome}
              maxLength={TAMANHO_MAXIMO_DO_NOME}
              onChange={(evento) => setNome(evento.target.value)}
              placeholder={t("canvasNos.terminal.nomeExemplo")}
              spellCheck={false}
            />
          </div>
          <CamposDaConfiguracao
            valor={configuracao}
            aoMudar={setConfiguracao}
            buscarEsforcoHerdado={buscarEsforcoHerdado}
            aplicarPredefinicao={aplicarPredefinicao}
            pastaDeTrabalho={pastaDeTrabalho}
            nome={nomeVazio ? nomeDeOrigem : nomeAparado}
            tamanhoDaLetra={tamanhoDaLetra}
          />
          <div className="linha-da-criacao">
            <Rotulo
              titulo={t("canvasNos.terminal.conversa")}
              dica={t("canvasNos.terminal.conversaDica")}
              explicacao={t("canvasNos.terminal.conversaExplicacao")}
            />
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => void novaConversa()}
                disabled={trabalhando}
                title={
                  trabalhando
                    ? t("canvasNos.terminal.cancelarAntesNova")
                    : t("canvasNos.terminal.novaConversaTitle")
                }
              >
                {t("canvasNos.terminal.novaConversa")}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => void excluir()}
                disabled={trabalhando}
                title={trabalhando ? t("canvasNos.terminal.cancelarAntesExcluir") : undefined}
              >
                {t("canvasNos.terminal.excluir")}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="rodape-da-criacao rodape-da-configuracao">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {erro !== null ? (
            <p className="mono texto-longo line-clamp-3 text-[11.5px] text-error" role="alert">
              <IconeFalha className="mr-1.5" />
              {erro}
            </p>
          ) : nomeVazio ? (
            <span className="flex items-center gap-2 text-[12.5px] text-warning">
              <IconeAlerta tamanho={15} className="shrink-0" />
              {t("canvasNos.terminal.nomeObrigatorio")}
            </span>
          ) : passouDoLimite ? (
            <span className="flex items-center gap-2 text-[12.5px] text-warning">
              <IconeAlerta tamanho={15} className="shrink-0" />
              {t("canvasNos.terminal.encurtarInstrucoes")}
            </span>
          ) : problemaDoModelo !== null ? (
            <span className="flex items-center gap-2 text-[12.5px] text-warning">
              <IconeAlerta tamanho={15} className="shrink-0" />
              {problemaDoModelo}
            </span>
          ) : sugerirConversaNova ? (
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span
                className="flex min-w-0 items-center gap-1.5 text-[12px] text-warning"
                title={t("canvasNos.terminal.instrucoesAntigasTitle")}
              >
                <IconeAlerta tamanho={14} className="shrink-0" />
                <span className="truncate">{t("canvasNos.terminal.instrucoesAntigas")}</span>
              </span>
              <button
                type="button"
                className="btn btn-sm btn-outline shrink-0"
                onClick={() => void salvarEComecarConversaNova()}
                disabled={salvando || trabalhando}
                title={
                  trabalhando
                    ? t("canvasNos.terminal.cancelarAntesNova")
                    : t("canvasNos.terminal.salvarENovaTitle")
                }
              >
                {t("canvasNos.terminal.salvarENova")}
              </button>
            </div>
          ) : (
            <span className="truncate text-[12.5px] text-primary" title={resumoDaConfiguracao(configuracao)}>
              {resumoDaConfiguracao(configuracao)}
            </span>
          )}
        </div>
        <button type="button" className="btn btn-ghost shrink-0" onClick={aoFechar}>
          {t("canvasNos.terminal.voltar")}
        </button>
        <button
          type="button"
          className="btn btn-cta shrink-0"
          onClick={() => void salvar()}
          disabled={salvando || passouDoLimite || problemaDoModelo !== null || nomeVazio}
        >
          {salvando ? t("canvasNos.terminal.salvando") : t("canvasNos.terminal.salvar")}
        </button>
      </div>
    </div>
  );
}

/**
 * A configuração com a mesma referência enquanto o conteúdo não muda: a lista
 * de Orquestradores é consultada a cada poucos segundos e chega sempre com
 * objetos novos, o que re-renderizaria a transcrição inteira à toa.
 */
function useConfiguracaoEstavel(atual: DadosDaConfiguracao): DadosDaConfiguracao {
  const {
    modeloDoOrquestrador,
    esforcoDoOrquestrador,
    modeloDosSubagentes,
    esforcoDosSubagentes,
    nivelDePermissao,
    permitirCommitEPush,
    permitirArtefatosOnline,
    instrucoesPersonalizadas,
  } = atual;
  const motorDoOrquestrador = motorDoOrquestradorDe(atual);
  const motorDosSubagentes = motorDosSubagentesDe(atual);
  const navegadorDoAgente = atual.navegadorDoAgente === true;
  // A reserva é uma lista: a chave de texto a mantém estável enquanto o conteúdo não muda.
  const reserva = ordemDeReservaDe(atual).join(",");
  const { modo, limite } = atual.quantidadeDeSubagentes;
  return useMemo<DadosDaConfiguracao>(
    () => ({
      motorDoOrquestrador,
      modeloDoOrquestrador,
      esforcoDoOrquestrador,
      motorDosSubagentes,
      modeloDosSubagentes,
      esforcoDosSubagentes,
      ordemDeReserva: reserva.split(",").filter(ehMotor),
      navegadorDoAgente,
      quantidadeDeSubagentes: { modo, limite },
      nivelDePermissao,
      permitirCommitEPush,
      permitirArtefatosOnline,
      instrucoesPersonalizadas,
    }),
    [
      motorDoOrquestrador,
      modeloDoOrquestrador,
      esforcoDoOrquestrador,
      motorDosSubagentes,
      modeloDosSubagentes,
      esforcoDosSubagentes,
      reserva,
      navegadorDoAgente,
      modo,
      limite,
      nivelDePermissao,
      permitirCommitEPush,
      permitirArtefatosOnline,
      instrucoesPersonalizadas,
    ],
  );
}

/** De onde as linhas podem sair: o meio de cada lado. A de baixo vem primeiro, a padrão. */
const ANCORAS_DO_TERMINAL: readonly { id: Ancora; posicao: Position }[] = [
  { id: "baixo", posicao: Position.Bottom },
  { id: "cima", posicao: Position.Top },
  { id: "direita", posicao: Position.Right },
  { id: "esquerda", posicao: Position.Left },
];

/**
 * As âncoras das linhas: cada linha sai do lado voltado para o bixinho dela
 * (`ladoDoBixinho`). Existem desde a primeira medida: o React Flow só mede as
 * âncoras quando o nó muda de tamanho. Memorizadas: o arraste não as
 * re-renderiza a cada quadro.
 */
const AncorasDoTerminal = memo(function AncorasDoTerminal() {
  return (
    <>
      {ANCORAS_DO_TERMINAL.map(({ id, posicao }) => (
        <Handle key={id} id={id} type="source" position={posicao} className="ancora" isConnectable={false} />
      ))}
      {/* Onde chegam as linhas dos vínculos (a ponta B), uma em cada lado: a saída usa as âncoras de cima. */}
      {ANCORAS_DO_TERMINAL.map(({ id, posicao }) => (
        <Handle
          key={`vinculo-${id}`}
          id={ancoraDeChegadaDoVinculo(id)}
          type="target"
          position={posicao}
          className="ancora"
          isConnectable={false}
        />
      ))}
      {/* Onde chega a linha puxada de uma nota, prévia ou artefato: cobre o terminal
          inteiro e só recebe o mouse durante a ligação (daqui não se puxa nada). */}
      <Handle
        id={CHEGADA_DA_LIGACAO}
        type="target"
        position={Position.Left}
        className="chegada-da-ligacao"
        isConnectableStart={false}
      />
    </>
  );
});

type TipoDoItemLigado = "nota" | "previa" | "artefato";

const ROTULO_DO_ITEM_LIGADO: Readonly<Record<TipoDoItemLigado, string>> = {
  nota: t("canvasNos.terminal.itemNota"),
  previa: t("canvasNos.terminal.itemPrevia"),
  artefato: t("canvasNos.terminal.itemArtefato"),
};

/** O ícone do chip: a folha da nota, o navegador da prévia e o documento do artefato. */
function IconeDoItemLigado({ tipo }: { tipo: TipoDoItemLigado }) {
  if (tipo === "previa") {
    return <IconeNavegador tamanho={11} className="shrink-0" />;
  }
  return (
    <svg width={11} height={11} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      {tipo === "nota" ? (
        <path
          d="M5 4h14v11l-5 5H5zM14 20v-5h5M8 9h8M8 13h5"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

function ChipDoItemLigado({
  tipo,
  titulo,
  dica,
  aoDesligar,
}: {
  tipo: TipoDoItemLigado;
  titulo: string;
  dica: string;
  aoDesligar: () => void;
}) {
  return (
    <span className={`chip chip-item-ligado chip-item-ligado-${tipo}`} title={dica}>
      <IconeDoItemLigado tipo={tipo} />
      <span className="min-w-0 truncate">{titulo}</span>
      <button
        type="button"
        className="desligar-item-ligado nodrag"
        aria-label={t("canvasNos.terminal.desligarItem", { item: ROTULO_DO_ITEM_LIGADO[tipo], titulo })}
        title={t("canvasNos.terminal.desligarTitle")}
        onClick={aoDesligar}
      >
        <IconeFechar tamanho={10} />
      </button>
    </span>
  );
}

function ChipDaNotaLigada({ notaId, aoDesligar }: { notaId: string; aoDesligar: () => void }) {
  const nota = useNota(notaId);
  const titulo = nota?.titulo ?? "nota";
  return (
    <ChipDoItemLigado
      tipo="nota"
      titulo={titulo}
      dica={t("canvasNos.terminal.dicaNota", { titulo })}
      aoDesligar={aoDesligar}
    />
  );
}

function ChipDaPreviaLigada({ itemId, aoDesligar }: { itemId: string; aoDesligar: () => void }) {
  const url = useNodesData<NoPrevia>(itemId)?.data.url ?? "";
  return (
    <ChipDoItemLigado
      tipo="previa"
      titulo={url === "" ? t("canvasNos.terminal.previaSemEndereco") : enderecoCurto(url).replace(/\/$/, "")}
      dica={url === "" ? t("canvasNos.terminal.dicaPreviaVazia") : t("canvasNos.terminal.dicaPrevia", { url })}
      aoDesligar={aoDesligar}
    />
  );
}

function ChipDoArtefatoLigado({ artefatoId, aoDesligar }: { artefatoId: string; aoDesligar: () => void }) {
  const artefato = useArtefato(artefatoId);
  const titulo = artefato?.titulo ?? "artefato";
  return (
    <ChipDoItemLigado
      tipo="artefato"
      titulo={titulo}
      dica={t("canvasNos.terminal.dicaArtefato", { titulo })}
      aoDesligar={aoDesligar}
    />
  );
}

/**
 * Os itens ligados ao terminal (notas, prévias e artefatos), logo acima do
 * prompt: um chip por item, com o × que desliga. É o que vai como contexto no
 * próximo pedido. Memorizados: só mudam quando a lista muda.
 */
const ItensLigados = memo(function ItensLigados({
  ligados,
  aoDesligar,
}: {
  ligados: readonly string[];
  aoDesligar: (itemId: string) => void;
}) {
  if (ligados.length === 0) {
    return null;
  }
  return (
    <div className="itens-ligados nodrag" role="group" aria-label={t("canvasNos.terminal.itensLigadosAria")}>
      <span className="text-muted">{t("canvasNos.terminal.ligados")}</span>
      {ligados.map((itemId) => {
        const desligar = () => aoDesligar(itemId);
        if (itemId.startsWith("nota:")) {
          return <ChipDaNotaLigada key={itemId} notaId={itemId.slice("nota:".length)} aoDesligar={desligar} />;
        }
        if (itemId.startsWith("previa:")) {
          return <ChipDaPreviaLigada key={itemId} itemId={itemId} aoDesligar={desligar} />;
        }
        if (itemId.startsWith("artefato:")) {
          return (
            <ChipDoArtefatoLigado key={itemId} artefatoId={itemId.slice("artefato:".length)} aoDesligar={desligar} />
          );
        }
        return null;
      })}
    </div>
  );
});

/** As alças de redimensionar. Memorizadas: o arraste não as re-renderiza a cada quadro. */
const Redimensionador = memo(function Redimensionador({ visivel }: { visivel: boolean }) {
  return (
    <NodeResizer
      isVisible={visivel}
      minWidth={TAMANHO_MINIMO_DO_TERMINAL.largura}
      minHeight={TAMANHO_MINIMO_DO_TERMINAL.altura}
      lineClassName="redimensionador-linha"
      handleClassName="redimensionador-alca"
    />
  );
});

/**
 * A largura da barra de título (`clientWidth`, com o recuo) e a do grupo dos
 * controles, acompanhadas pelo `ResizeObserver`. As duas ignoram o zoom do
 * canvas (são do layout, não da tela). Sem o observador (jsdom), ficam em
 * zero e nada vai para o "⋯".
 */
function useLargurasDaBarra(
  barra: RefObject<HTMLDivElement | null>,
  controles: RefObject<HTMLDivElement | null>,
  /** Muda quando a barra é montada de novo (a tela cheia): o observador passa para a barra nova. */
  montagem: unknown,
): { barra: number; controles: number } {
  const [larguraDaBarra, setLarguraDaBarra] = useState(0);
  const [larguraDosControles, setLarguraDosControles] = useState(0);

  useEffect(() => {
    const elementoDaBarra = barra.current;
    const elementoDosControles = controles.current;
    if (elementoDaBarra === null || elementoDosControles === null || typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const medir = (): void => {
      setLarguraDaBarra(Math.round(elementoDaBarra.clientWidth));
      setLarguraDosControles(Math.round(elementoDosControles.offsetWidth));
    };
    const observador = new ResizeObserver(medir);
    observador.observe(elementoDaBarra);
    observador.observe(elementoDosControles);
    return () => observador.disconnect();
  }, [barra, controles, montagem]);

  return { barra: larguraDaBarra, controles: larguraDosControles };
}

/** Um chip da barra do terminal: na barra, cortado com reticências; no "⋯", inteiro. */
interface ItemDaBarra {
  id: ChipDaBarra;
  elemento: ReactNode;
}

/**
 * "⋯" na barra do terminal: os chips que não couberam, num menu que desce
 * encostado à direita. Clique fora e Esc fecham.
 */
function MaisDaBarra({ itens }: { itens: readonly ItemDaBarra[] }) {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const idDoMenu = useId();

  // Clique fora fecha.
  useEffect(() => {
    if (!aberto) {
      return;
    }
    const aoPressionar = (evento: MouseEvent) => {
      if (raiz.current !== null && evento.target instanceof Node && !raiz.current.contains(evento.target)) {
        setAberto(false);
      }
    };
    document.addEventListener("mousedown", aoPressionar, true);
    return () => document.removeEventListener("mousedown", aoPressionar, true);
  }, [aberto]);

  const aoTeclar = (evento: EventoDeTecladoDoReact<HTMLDivElement>) => {
    if (evento.key === "Escape") {
      evento.preventDefault();
      evento.stopPropagation();
      setAberto(false);
    }
  };

  return (
    <div ref={raiz} className="ancora-do-mais-da-barra nodrag" onKeyDown={aoTeclar}>
      <button
        type="button"
        className="botao-icone nodrag"
        aria-label={t("canvasNos.terminal.maisBarraAria")}
        aria-haspopup="true"
        aria-expanded={aberto}
        aria-controls={aberto ? idDoMenu : undefined}
        title={t("canvasNos.terminal.maisBarraTitle")}
        onClick={() => setAberto((anterior) => !anterior)}
      >
        ⋯
      </button>
      {aberto && (
        <div id={idDoMenu} role="group" aria-label={t("canvasNos.terminal.maisBarraGrupoAria")} className="menu-da-barra-do-terminal painel-flutuante">
          {itens.map((item) => (
            <div key={item.id} className="item-da-barra-no-menu">
              {item.elemento}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Eventos da tela cheia não sobem até o nó: o React Flow não arrasta nem seleciona por baixo. */
function naoPropagar(evento: SyntheticEvent): void {
  evento.stopPropagation();
}

/**
 * O terminal em tela cheia (a bolinha verde do Mac): um modal no `document.body`
 * (fora do viewport: não escala com o zoom), como a tela cheia do artefato. O
 * fundo escurece a janela inteira, por cima das ilhas do topo, e o painel começa
 * abaixo da faixa de arraste. Esc e um clique no fundo (inclusive no topo
 * escurecido) voltam; o Esc que alguém lá dentro já usou (cancelar o pedido no
 * prompt, fechar um menu, desistir do nome) não.
 */
function TerminalEmTelaCheia({
  nome,
  alvo,
  aoSair,
  children,
}: {
  nome: string;
  alvo: HTMLElement;
  aoSair: () => void;
  children: ReactNode;
}) {
  const [recuoDoTopo] = useState(recuoDoTopoDaTelaCheia);

  // Esc com o foco fora de qualquer campo (no corpo da página) também volta.
  useEffect(() => {
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape" && !evento.defaultPrevented && evento.target === document.body) {
        evento.preventDefault();
        aoSair();
      }
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [aoSair]);

  const aoTeclar = (evento: EventoDeTecladoDoReact<HTMLDivElement>) => {
    evento.stopPropagation();
    if (evento.key === "Escape" && !evento.defaultPrevented && !(evento.target instanceof HTMLInputElement)) {
      evento.preventDefault();
      aoSair();
    }
  };

  const aoPressionarOFundo = (evento: EventoDeMouseDoReact<HTMLDivElement>) => {
    evento.stopPropagation();
    if (evento.target === evento.currentTarget) {
      aoSair();
    }
  };

  return createPortal(
    <div
      data-testid="fundo-do-terminal-em-tela-cheia"
      className="fundo-do-terminal-em-tela-cheia fundo-que-esmaece no-drag nodrag nopan nowheel nokey"
      style={{ paddingTop: recuoDoTopo }}
      onMouseDown={aoPressionarOFundo}
      onClick={naoPropagar}
      onDoubleClick={naoPropagar}
      onPointerDown={naoPropagar}
      onContextMenu={naoPropagar}
      onWheel={naoPropagar}
      onKeyDown={aoTeclar}
      onKeyUp={naoPropagar}
    >
      <div role="dialog" aria-label={t("canvasNos.terminal.telaCheiaAria", { nome })} className="painel-flutuante surgir terminal-em-tela-cheia">
        {children}
      </div>
    </div>,
    alvo,
  );
}

/**
 * Um Orquestrador no canvas: uma janela de terminal que se arrasta pela barra
 * de título e se redimensiona pelas bordas quando selecionada. Os bixinhos dos
 * Subagentes nascem abaixo dela, ligados por linhas.
 *
 * O React Flow re-renderiza o nó a cada quadro do arraste (posição,
 * `dragging`, `selected`). Por isso aqui fica só a moldura; o conteúdo está
 * em `JanelaDoTerminal`, memorizada, que não recebe nada disso.
 */
export function NoTerminal({ id, data, selected }: NodeProps<TipoDoNo>) {
  // Só o resumo deste Orquestrador: a lista nova traz o mesmo objeto quando ele não mudou.
  const orquestrador = useSeletorDoCanvas((canvas) => canvas.orquestradores.get(data.orquestradorId));

  // As âncoras das linhas existem desde a primeira medida, até carregando.
  if (orquestrador === undefined) {
    return (
      <>
        <AncorasDoTerminal />
        <div className="janela-terminal grid place-items-center mono text-muted">{t("canvasNos.terminal.carregando")}</div>
      </>
    );
  }

  const minimizada = data.minimizada === true;
  return (
    <>
      <Redimensionador visivel={selected && !minimizada} />
      <AncorasDoTerminal />
      <BolinhaDeLigacao noId={id} tipoDoNo="terminal" />
      <JanelaDoTerminal
        orquestrador={orquestrador}
        escalaDaLetra={data.escalaDaLetra ?? ESCALA_DA_LETRA_PADRAO}
        minimizada={minimizada}
        ligados={data.ligados ?? SEM_ITENS_LIGADOS}
      />
    </>
  );
}

/**
 * A janela do terminal: barra de título, transcrição e prompt. Só re-renderiza
 * com novidades do canvas, nunca no arraste; e a transcrição e o prompt,
 * memorizados e com props estáveis, só quando o que eles mostram muda. O
 * tamanho da letra (`escalaDaLetra`) vale para tudo abaixo da barra de título.
 *
 * No app desktop do Mac, as bolinhas da barra fecham, minimizam e põem em
 * tela cheia (`BolinhasDoMac`), e o ✕ da direita sai; no Windows e no
 * navegador, elas são só o desenho, e o ✕ fica. Minimizado, o conteúdo fica
 * montado e escondido (o prompt não perde o texto). Em tela cheia, a janela
 * vai para um portal e o conteúdo é montado de novo: a conversa vem do
 * canvas, e o texto do prompt passa pelo `textoInicial`.
 */
const JanelaDoTerminal = memo(function JanelaDoTerminal({
  orquestrador,
  escalaDaLetra,
  minimizada,
  ligados,
}: {
  orquestrador: ResumoDoOrquestrador;
  escalaDaLetra: EscalaDaLetra;
  minimizada: boolean;
  /** Os ids dos nós ligados a este terminal (`DadosDoTerminal.ligados`). */
  ligados: readonly string[];
}) {
  // Modo Simples: sem a cópia isolada (branch), as alterações/commit, o terminal shell e os servidores locais.
  const simples = useEhModoSimples();
  const orquestradorId = orquestrador.id;
  // Cada pedaço do canvas lido à parte: um evento de outra conversa não re-renderiza esta janela.
  const conversa = useConversaDoCanvas(orquestradorId) ?? ESTADO_INICIAL;
  // O que o usuário já pediu nesta conversa: o ↑ do prompt os traz de volta.
  const enviados = useReaproveitado(
    conversa.turnos.map((turno) => turno.texto),
    (anterior, novo) => (mesmoConteudo(anterior, novo) ? anterior : novo),
  );
  const conexao = useSeletorDoCanvas((canvas) => canvas.conexoes.get(orquestradorId));
  const sinal = useSeletorDoCanvas((canvas) => canvas.sinais.get(orquestradorId));
  const conectado = useSeletorDoCanvas((canvas) => canvas.servidor.conectado);
  const acoes = useAcoesDoCanvas();
  // Onde a tela cheia é desenhada (o `document.body`); nulo fora dela.
  const [telaCheiaEm, setTelaCheiaEm] = useState<HTMLElement | null>(null);
  const emTelaCheia = telaCheiaEm !== null;
  // Em tela cheia o conteúdo aparece mesmo com o nó minimizado no canvas.
  const escondido = minimizada && !emTelaCheia;
  // O texto do prompt na hora de entrar ou sair da tela cheia, para o prompt novo nascer com ele.
  const [textoDoPrompt, setTextoDoPrompt] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [configurando, setConfigurando] = useState(false);
  const [editandoNome, setEditandoNome] = useState(false);
  const [nomePendente, setNomePendente] = useState<string | null>(null);
  const [cancelamentoPedido, setCancelamentoPedido] = useState(false);
  // Pausar ou continuar pedido: guarda se estava pausado ao pedir; quando a pausa muda, a espera acaba sozinha.
  const [pausaPedidaQuando, setPausaPedidaQuando] = useState<boolean | null>(null);
  const [anexos, setAnexos] = useState<AnexoPendente[]>([]);
  // Os anexados agora, para liberar as miniaturas ao remover e ao desmontar.
  const anexosAtuais = useRef(anexos);
  anexosAtuais.current = anexos;
  useEffect(() => () => liberarAnexos(anexosAtuais.current), []);
  const [arraste, setArraste] = useState<Arraste | null>(null);
  // Modo do próximo pedido; "planejamento" é o Plan Mode (Shift+Tab no prompt).
  const [modo, setModo] = useState<ModoDoTurno>("execucao");
  const configuracao = useConfiguracaoEstavel(orquestrador.configuracao);
  // /model e /effort: o menu de modelo aberto pelo prompt, e o que foi escolhido nele (salvo ao fechar).
  const [vistaDoModelo, setVistaDoModelo] = useState<VistaDoModelo | null>(null);
  const ajusteDoModelo = useRef<Partial<DadosDaConfiguracao>>({});
  const [ajusteNaTela, setAjusteNaTela] = useState<Partial<DadosDaConfiguracao>>({});
  // /btw: a pergunta de lado desta janela (cartão no canvas, gaveta em tela cheia).
  const [perguntaDeLado, setPerguntaDeLado] = useState<EstadoDaPerguntaDeLado | null>(null);
  const rolagem = useRef<HTMLDivElement>(null);
  const campoDoPrompt = useRef<HTMLTextAreaElement>(null);
  const controleDoPrompt = useRef<ControleDoPrompt>(null);
  // Vazia na montagem, a conversa não tem onde voltar: a posição guardada é esquecida.
  const conversaVazia = useRef(conversa.turnos.length === 0);
  conversaVazia.current = conversa.turnos.length === 0;
  const barra = useRef<HTMLDivElement>(null);
  const controlesDaBarra = useRef<HTMLDivElement>(null);
  // Entrar ou sair da tela cheia monta a barra de novo: as medidas recomeçam nela.
  const larguras = useLargurasDaBarra(barra, controlesDaBarra, telaCheiaEm);

  // O nome do evento chega na hora; o do resumo, na próxima consulta da lista.
  const nome = nomePendente ?? conversa.nome ?? orquestrador.nome;
  const ultimoTurno = conversa.turnos.at(-1);
  const trabalhando = ultimoTurno?.situacao === "em_andamento";
  // Congelado, o turno segue "em_andamento"; na retomada, ele terminou como "pausado".
  const pausa = pausaDoOrquestrador(conversa, orquestrador.pausa);
  const pausado = pausa !== null;
  const cancelando = cancelamentoPedido && (trabalhando || pausado);
  const alternandoPausa = pausaPedidaQuando === pausado;
  const piscando = usePiscarNaEntrega(ultimoTurno?.subagentes ?? SEM_SUBAGENTES, conectado);
  // O Claude perguntou e espera: selo kraft, borda pulsando e, uma vez por pergunta nova, o balanço.
  const perguntaPendente = perguntaPendenteDoTurno(ultimoTurno);
  const { preferencias: preferenciasDaTela } = usePreferenciasDaTela();
  // Uma vez por pedido terminado ao vivo, o som dele (pergunta, término ou erro) e a notificação do
  // computador (o app desktop só mostra com a janela fora de foco), cada um se ligado nas Configurações.
  const aviso = useAvisoDoTurno(avisoDoFimDoTurno(ultimoTurno), preferenciasDaTela, (tipo) => ({
    orquestradorId,
    nome,
    trecho: ultimoTurno === undefined ? "" : trechoDaNotificacao(ultimoTurno, tipo),
  }));

  // A fila vem do resumo do servidor, corrigida pelos eventos (ver `filaDePedidos`).
  const fila = useReaproveitado<readonly DadosDoPedidoNaFila[]>(
    filaDePedidos(conversa, orquestrador.fila ?? SEM_FILA),
    reaproveitarFila,
  );
  const proximoDaFilaACaminho = useProximoDaFilaACaminho(ultimoTurno, fila.length > 0);

  // Entrar ou sair da tela cheia monta a caixa de novo, que nasce no topo: antes de pintar, ela
  // volta ao ponto guardado. Vazia na montagem, a conversa esquece a posição e abre no fim.
  useLayoutEffect(() => {
    if (conversaVazia.current) {
      posicoesDaRolagem.delete(orquestradorId);
    }
  }, [orquestradorId, telaCheiaEm]);

  // A cada novidade (e na montagem): quem está no fim continua colado; quem está no meio, fica.
  useLayoutEffect(() => {
    const elemento = rolagem.current;
    if (elemento !== null) {
      reaplicarRolagem(elemento, orquestradorId);
    }
  }, [conversa.ultimaSequencia, erro, telaCheiaEm, orquestradorId]);

  // Caixa ou conteúdo mudando de tamanho (escondida e reaberta, janela redimensionada, imagem
  // carregada): a rolagem volta ao ponto guardado, em vez de ficar onde o navegador a deixou.
  useLayoutEffect(() => {
    const elemento = rolagem.current;
    if (elemento === null || typeof ResizeObserver === "undefined") {
      return;
    }
    const observador = new ResizeObserver(() => reaplicarRolagem(elemento, orquestradorId));
    observador.observe(elemento);
    if (elemento.firstElementChild !== null) {
      observador.observe(elemento.firstElementChild);
    }
    return () => observador.disconnect();
  }, [orquestradorId, telaCheiaEm]);

  const ultimoTurnoId = ultimoTurno?.id ?? null;
  const ultimoTurnoAgora = useRef(ultimoTurnoId);
  ultimoTurnoAgora.current = ultimoTurnoId;

  // Em tela cheia, a gaveta da pergunta de lado some com o próximo pedido.
  useEffect(() => {
    if (telaCheiaEm !== null && perguntaDeLado !== null && ultimoTurnoId !== perguntaDeLado.turnoAoPerguntar) {
      setPerguntaDeLado(null);
    }
  }, [telaCheiaEm, perguntaDeLado, ultimoTurnoId]);

  // Em tela cheia, já dá para escrever.
  useEffect(() => {
    if (telaCheiaEm !== null) {
      campoDoPrompt.current?.focus({ preventScroll: true });
    }
  }, [telaCheiaEm]);

  // Começo e fim de pedido atualizam a doca e a barra de status na hora.
  const { recarregar, lerItensLigados, lerPreviasAbertas, desligarItem } = acoes;
  const aoDesligarItem = useCallback(
    (itemId: string) => desligarItem?.(orquestradorId, itemId),
    [desligarItem, orquestradorId],
  );
  useEffect(() => {
    void recarregar();
  }, [trabalhando, pausado, recarregar]);

  // As funções abaixo são estáveis (useCallback/useMemo): a transcrição e o
  // prompt são memorizados e só re-renderizam se alguma prop mudar de fato.

  const anexar = useCallback(
    async (arquivos: File[]): Promise<void> => {
      setErro(null);
      // Os já anexados mais os aceitos neste lote: os limites valem para a soma.
      const aceitos: Pick<AnexoPendente, "categoria" | "tamanhoEmBytes">[] = [...anexosAtuais.current];
      for (const arquivo of arquivos) {
        const problema = problemaDoAnexo(arquivo, aceitos);
        if (problema !== null) {
          setErro(problema);
          continue;
        }
        try {
          const anexo = await lerAnexo(arquivo);
          aceitos.push(anexo);
          setAnexos((atuais) => [...atuais, anexo]);
        } catch (falha) {
          setErro(mensagemDeErro(falha));
        }
      }
    },
    [],
  );

  const aoAnexar = useCallback((arquivos: File[]) => void anexar(arquivos), [anexar]);

  const aoRemoverAnexo = useCallback((id: string) => {
    liberarAnexos(anexosAtuais.current.filter((anexo) => anexo.id === id));
    setAnexos((atuais) => atuais.filter((anexo) => anexo.id !== id));
  }, []);

  const aoAlternarModo = useCallback(
    () => setModo((atual) => (atual === "planejamento" ? "execucao" : "planejamento")),
    [],
  );

  const enviar = useCallback(
    async (texto: string): Promise<boolean> => {
      setErro(null);
      try {
        // Só anexos, sem texto: o servidor exige uma mensagem, então vai uma padrão.
        const mensagem = texto.trim() === "" ? TEXTO_PADRAO_DOS_ANEXOS : texto;
        // O base64 só nasce aqui, no envio.
        const paraEnvio = anexos.length === 0 ? [] : await anexosParaEnvio(anexos);
        // Os itens ligados vão lidos na hora do envio; sem nenhum, o pedido é igual ao de antes.
        const itensLigados = lerItensLigados?.(orquestradorId) ?? [];
        // As prévias abertas deste Orquestrador vão junto: o agente sabe quais pode pedir para fechar.
        const previasAbertas = lerPreviasAbertas?.(orquestradorId) ?? [];
        await api.enviarMensagem(orquestradorId, mensagem, paraEnvio, modo, ...argumentosDoContexto(itensLigados, previasAbertas));
        // Os enviados (e os que chegaram durante o envio, que também saem) liberam a miniatura.
        liberarAnexos(anexosAtuais.current);
        setAnexos([]);
        acompanharOFim(orquestradorId);
        setCancelamentoPedido(false);
        return true;
      } catch (falha) {
        setErro(mensagemDeErro(falha));
        return false;
      }
    },
    [orquestradorId, anexos, modo, lerItensLigados, lerPreviasAbertas],
  );

  /**
   * Com um pedido rodando, o Enter põe o texto na fila, com o modo escolhido
   * e os anexos. O pedido aparece na fila pelo evento
   * `pedido_enfileirado`; com a fila cheia, o servidor recusa e o erro aparece
   * no terminal.
   */
  const enfileirar = useCallback(
    async (texto: string): Promise<boolean> => {
      setErro(null);
      try {
        // Só anexos, sem texto: o servidor exige uma mensagem, então vai uma padrão.
        const mensagem = texto.trim() === "" ? TEXTO_PADRAO_DOS_ANEXOS : texto;
        const paraEnvio = anexos.length === 0 ? [] : await anexosParaEnvio(anexos);
        // A fila guarda os itens ligados como estão agora.
        const itensLigados = lerItensLigados?.(orquestradorId) ?? [];
        const previasAbertas = lerPreviasAbertas?.(orquestradorId) ?? [];
        await api.enfileirarPedido(orquestradorId, mensagem, modo, paraEnvio, ...argumentosDoContexto(itensLigados, previasAbertas));
        liberarAnexos(anexosAtuais.current);
        setAnexos([]);
        return true;
      } catch (falha) {
        setErro(mensagemDeErro(falha));
        return false;
      }
    },
    [orquestradorId, anexos, modo, lerItensLigados, lerPreviasAbertas],
  );

  const removerDaFila = useCallback(
    async (pedidoId: string): Promise<void> => {
      setErro(null);
      try {
        await api.removerDaFila(orquestradorId, pedidoId);
      } catch (falha) {
        setErro(mensagemDeErro(falha));
      }
    },
    [orquestradorId],
  );

  const aoRemoverDaFila = useCallback((pedidoId: string) => void removerDaFila(pedidoId), [removerDaFila]);

  /** "Enviar agora" (fila pausada): o pedido sai da fila e vira um turno, como um envio. */
  const enviarDaFila = useCallback(
    async (pedidoId: string): Promise<void> => {
      setErro(null);
      try {
        await api.enviarDaFila(orquestradorId, pedidoId);
        acompanharOFim(orquestradorId);
        setCancelamentoPedido(false);
      } catch (falha) {
        setErro(mensagemDeErro(falha));
      }
    },
    [orquestradorId],
  );

  const aoEnviarDaFila = useCallback((pedidoId: string) => void enviarDaFila(pedidoId), [enviarDaFila]);

  const cancelar = useCallback(async (): Promise<void> => {
    setErro(null);
    setCancelamentoPedido(true);
    try {
      await api.cancelar(orquestradorId);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
      setCancelamentoPedido(false);
    }
  }, [orquestradorId]);

  const aoCancelar = useCallback(() => void cancelar(), [cancelar]);

  /** Pausar (sem perder onde estava) e continuar. A tela muda com os eventos do servidor. */
  const alternarPausa = useCallback(
    async (continuar: boolean): Promise<void> => {
      setErro(null);
      setPausaPedidaQuando(continuar);
      try {
        await (continuar ? api.continuar(orquestradorId) : api.pausar(orquestradorId));
      } catch (falha) {
        setErro(mensagemDeErro(falha));
        setPausaPedidaQuando(null);
      }
    },
    [orquestradorId],
  );

  const aoPausar = useCallback(() => void alternarPausa(false), [alternarPausa]);
  const aoContinuar = useCallback(() => void alternarPausa(true), [alternarPausa]);

  /**
   * Conversa nova: a atual fica arquivada no servidor, que avisa pelo evento
   * `conversa_limpa` (é ele que esvazia a transcrição). Lança o erro do servidor
   * — ex.: 409 durante um pedido. Sem `trabalhando` nas dependências: o prompt
   * e o painel já bloqueiam durante o pedido, e a função segue estável.
   */
  const iniciarConversaNova = useCallback(async (): Promise<void> => {
    await api.limparConversa(orquestradorId);
    acompanharOFim(orquestradorId);
    setCancelamentoPedido(false);
    void recarregar();
  }, [orquestradorId, recarregar]);

  /** "/clear" no prompt: o erro aparece no terminal e o comando fica no campo. */
  const limparConversa = useCallback(async (): Promise<boolean> => {
    setErro(null);
    try {
      await iniciarConversaNova();
      return true;
    } catch (falha) {
      setErro(mensagemDeErro(falha));
      return false;
    }
  }, [iniciarConversaNova]);

  const aprovarPlano = useCallback(async (commitarAoFinal: boolean): Promise<void> => {
    setErro(null);
    try {
      await api.aprovarPlano(orquestradorId, "", commitarAoFinal);
      // A execução começa na hora: sai do Plan Mode e acompanha o turno novo, como num envio.
      setModo("execucao");
      acompanharOFim(orquestradorId);
      setCancelamentoPedido(false);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }, [orquestradorId]);

  const descartarPlano = useCallback(async (): Promise<void> => {
    setErro(null);
    try {
      await api.descartarPlano(orquestradorId);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }, [orquestradorId]);

  // O modo atual sem trocar a identidade da resposta às perguntas: a transcrição
  // é memorizada e não precisa re-renderizar quando o Plan Mode liga ou desliga.
  const modoAtual = useRef(modo);
  useEffect(() => {
    modoAtual.current = modo;
  }, [modo]);

  /**
   * A escolha nas perguntas do Orquestrador vai como um pedido novo, pelo mesmo
   * envio do prompt e no modo atual (sem os anexos do prompt). Lança
   * o erro do servidor (ex.: 409 com um pedido rodando): o cartão o mostra.
   */
  const responderPergunta = useCallback(
    async (texto: string): Promise<void> => {
      setErro(null);
      await api.enviarMensagem(orquestradorId, texto, [], modoAtual.current);
      acompanharOFim(orquestradorId);
      setCancelamentoPedido(false);
    },
    [orquestradorId],
  );

  /** Repete um pedido que falhou por login expirado: o mesmo texto, no modo em que ele foi feito. Não mexe no rascunho. */
  const repetirPedido = useCallback(
    async (texto: string, modo: ModoDoTurno): Promise<void> => {
      setErro(null);
      await api.enviarMensagem(orquestradorId, texto, [], modo);
      acompanharOFim(orquestradorId);
      setCancelamentoPedido(false);
    },
    [orquestradorId],
  );

  /** Um comando de barra do motor: o turno dele chega pelos eventos, como o de um envio. */
  const enviarComando = useCallback(
    async (texto: string): Promise<boolean> => {
      setErro(null);
      try {
        await api.enviarComando(orquestradorId, texto);
        acompanharOFim(orquestradorId);
        setCancelamentoPedido(false);
        return true;
      } catch (falha) {
        const motivo = falha instanceof ErroDaApi && falha.motivo !== undefined ? ` (${falha.motivo})` : "";
        setErro(`${mensagemDeErro(falha)}${motivo}`);
        return false;
      }
    },
    [orquestradorId],
  );

  // A resposta da pergunta de lado chega pelos eventos `btw_*`, fora da conversa.
  useEffect(
    () =>
      ouvirBtw((evento) => {
        if (evento.orquestradorId === orquestradorId) {
          setPerguntaDeLado((atual) => (atual === null ? atual : aplicarEventoDoBtw(atual, evento)));
        }
      }),
    [orquestradorId],
  );

  /** /btw: a nova pergunta substitui a anterior; um evento que chegou antes da resposta do servidor já vale. */
  const perguntarDeLado = useCallback(
    async (pergunta: string): Promise<boolean> => {
      setErro(null);
      try {
        const { btwId } = await api.perguntarDeLado(orquestradorId, pergunta);
        const inicial: EstadoDaPerguntaDeLado = {
          btwId,
          pergunta,
          situacao: "carregando",
          texto: "",
          motivo: null,
          desde: Date.now(),
          turnoAoPerguntar: ultimoTurnoAgora.current,
        };
        setPerguntaDeLado(aplicarEventoDoBtw(inicial, ultimoEventoDoBtw(btwId)));
        return true;
      } catch (falha) {
        setErro(mensagemDeErro(falha));
        return false;
      }
    },
    [orquestradorId],
  );

  const fecharPerguntaDeLado = useCallback(() => {
    setPerguntaDeLado(null);
    campoDoPrompt.current?.focus({ preventScroll: true });
  }, []);

  /** "Levar para a conversa": a pergunta vai como um pedido comum (na fila, com um pedido rodando). */
  async function levarPerguntaParaConversa(pergunta: string): Promise<void> {
    setErro(null);
    try {
      if (trabalhando) {
        await api.enfileirarPedido(orquestradorId, pergunta, modoAtual.current);
      } else {
        await api.enviarMensagem(orquestradorId, pergunta, [], modoAtual.current);
        acompanharOFim(orquestradorId);
        setCancelamentoPedido(false);
      }
      setPerguntaDeLado(null);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }

  /** /model e /effort: abre o menu de modelo junto do prompt. */
  const abrirModelo = useCallback((vista: VistaDoModelo) => setVistaDoModelo(vista), []);

  function escolherNoModelo(ajuste: Partial<DadosDaConfiguracao>): void {
    ajusteDoModelo.current = { ...ajusteDoModelo.current, ...ajuste };
    setAjusteNaTela(ajusteDoModelo.current);
  }

  /** O menu fechou: o que mudou vai ao servidor de uma vez (escolher à mão desliga o Automático, como na ⚙). */
  async function fecharModelo(): Promise<void> {
    const ajuste = ajusteDoModelo.current;
    ajusteDoModelo.current = {};
    setAjusteNaTela({});
    setVistaDoModelo(null);
    const mudou = Object.entries(ajuste).some(
      ([campo, valor]) => configuracao[campo as keyof DadosDaConfiguracao] !== valor,
    );
    if (!mudou) {
      return;
    }
    setErro(null);
    try {
      await api.alterarConfiguracao(orquestradorId, {
        ...ajuste,
        ...(orquestrador.configuracao.modelosAutomaticos === true ? { modelosAutomaticos: false } : {}),
      });
      await recarregar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }

  /** O ajuste vai como um novo pedido de planejamento, escrito no prompt. */
  const ajustarPlano = useCallback((): void => {
    setModo("planejamento");
    campoDoPrompt.current?.focus();
  }, []);

  /** Renomear pelo clique duplo no nome: vale também durante um pedido. Esc ou em branco mantém o nome. */
  async function concluirNome(novo: string | null): Promise<void> {
    setEditandoNome(false);
    const aparado = novo?.trim() ?? "";
    if (aparado === "" || aparado === nome) {
      return;
    }
    setErro(null);
    setNomePendente(aparado);
    try {
      await api.renomearOrquestrador(orquestradorId, aparado);
      await recarregar();
    } catch (falha) {
      setErro(t("canvasNos.terminal.renomearFalhou", { erro: mensagemDeErro(falha) }));
    } finally {
      setNomePendente(null);
    }
  }

  /** Sai da tela cheia; o prompt montado de novo nasce com o texto que estava escrito. */
  const sairDaTelaCheia = useCallback(() => {
    setTextoDoPrompt(campoDoPrompt.current?.value ?? "");
    setTelaCheiaEm(null);
  }, []);

  /** A bolinha verde: a tela cheia é um modal sobre a janela inteira (no `document.body`). */
  function alternarTelaCheia(): void {
    if (emTelaCheia) {
      sairDaTelaCheia();
      return;
    }
    setTextoDoPrompt(campoDoPrompt.current?.value ?? "");
    setTelaCheiaEm(document.body);
  }

  /** A bolinha amarela e o duplo clique na barra minimizada; em tela cheia, sai dela antes de minimizar. */
  function minimizarOuRestaurar(): void {
    if (emTelaCheia) {
      sairDaTelaCheia();
    }
    acoes.minimizarOuRestaurarTerminal(orquestradorId);
  }

  /** "abrir prévia" na faixa dos servidores: a prévia nasce ligada a este terminal. */
  const { abrirPrevia } = acoes;
  const aoAbrirPrevia = useCallback((url: string) => abrirPrevia(orquestradorId, url), [abrirPrevia, orquestradorId]);

  /** O campo "Tamanho da letra" do ⚙: o nó do terminal tem o id do Orquestrador. */
  const { mudarEscalaDaLetra } = acoes;
  const tamanhoDaLetra = useMemo(
    () => ({
      valor: escalaDaLetra,
      aoMudar: (escala: EscalaDaLetra) => mudarEscalaDaLetra(orquestradorId, escala),
    }),
    [escalaDaLetra, mudarEscalaDaLetra, orquestradorId],
  );

  // O agente citou um endereço local na resposta final (mostrar algo ao usuário,
  // login): a prévia abre sozinha, ao lado deste terminal e selecionada. Cada
  // citação abre uma vez só. O que só apareceu na saída de uma ferramenta (log de
  // API, curl) não chega aqui: fica na faixa de servidores, para abrir com um clique.
  const detectado = conversa.ultimoEnderecoDaResposta;
  useEffect(() => {
    if (detectado === null || jaAbertoSozinho(orquestradorId, detectado.sequencia)) {
      return;
    }
    marcarAbertoSozinho(orquestradorId, detectado.sequencia);
    if (abrirPreviaSozinha(detectado, Date.now(), window.location.origin)) {
      abrirPrevia(orquestradorId, detectado.url, { peloAgente: true });
    }
  }, [abrirPrevia, detectado, orquestradorId]);

  // O turno terminou: fecham as prévias que o agente pediu para fechar e, como
  // rede de segurança, as que ele abriu em turnos anteriores e não citou de novo.
  // As que o usuário tocou nunca fecham aqui. Só vale para o fim de turno recente
  // (reler o histórico ao abrir a tela não fecha nada).
  const fimDoTurno = conversa.ultimoFimDeTurno;
  const { fecharPreviasDoAgente } = acoes;
  useEffect(() => {
    if (fimDoTurno === null || jaAbertoSozinho(orquestradorId, fimDoTurno.sequencia, "fechar")) {
      return;
    }
    marcarAbertoSozinho(orquestradorId, fimDoTurno.sequencia, "fechar");
    if (eventoAoVivo(fimDoTurno.em, Date.now())) {
      fecharPreviasDoAgente?.(orquestradorId, {
        enderecos: fimDoTurno.previasParaFechar,
        doTurno: { iniciadoEm: Date.parse(fimDoTurno.iniciadoEm), citados: fimDoTurno.enderecosCitados },
      });
    }
  }, [fecharPreviasDoAgente, fimDoTurno, orquestradorId]);

  // O bloco "Terminal" ligado a este Orquestrador escreve no prompt por aqui (o "enviar ao orquestrador").
  useEffect(
    () =>
      registrarPromptDoTerminal(orquestradorId, {
        acrescentarTexto: (texto) => controleDoPrompt.current?.acrescentarTexto(texto),
      }),
    [orquestradorId],
  );

  /** "Abrir terminal": um shell na pasta (ou worktree) deste Orquestrador, ligado a ele. */
  const acoesDosShells = useAcoesDosShellsSeHouver();

  const acoesDoPlano = useMemo<AcoesDoPlano>(
    () => ({ aoAprovar: aprovarPlano, aoAjustar: ajustarPlano, aoDescartar: descartarPlano }),
    [aprovarPlano, ajustarPlano, descartarPlano],
  );

  // Os chips da barra: à esquerda do espaçador, a pasta e a branch; à direita, o resto.
  // Cortados com reticências (o texto inteiro no `title`); sem espaço nem assim, vão para o "⋯".
  const chipsDaEsquerda: ItemDaBarra[] = [
    {
      id: "pasta",
      elemento: (
        <span className="flex min-w-0 items-center gap-1 mono text-muted" title={orquestrador.pastaDeTrabalho}>
          <IconePasta className="shrink-0" />
          <span className="truncate">{orquestrador.nomeDaPasta}</span>
        </span>
      ),
    },
  ];
  if (orquestrador.worktree !== null && !simples) {
    chipsDaEsquerda.push({
      id: "branch",
      elemento: <EtiquetaDeWorktree worktree={orquestrador.worktree} className="max-w-[9rem]" />,
    });
  }
  const chipsDaDireita: ItemDaBarra[] = [];
  if (pausa !== null) {
    chipsDaDireita.push({ id: "pausa", elemento: <ChipDaPausa desde={pausa.desde} modo={pausa.modo} /> });
  }
  // As instruções (do orquestrador e as gerais) não têm chip na barra: ficam na
  // engrenagem desta janela e em Configurações, aba Padrões.
  if (conectado && conexao === "reconectando") {
    chipsDaDireita.push({
      id: "reconectando",
      elemento: (
        <span className="min-w-0 truncate mono text-error" title={t("canvasNos.terminal.reconectandoTitle")}>
          {t("canvasNos.terminal.reconectando")}
        </span>
      ),
    });
  }
  const noMenu = chipsParaOMenu(
    larguras.barra,
    larguras.controles,
    [...chipsDaEsquerda, ...chipsDaDireita].map((chip) => chip.id),
  );
  const naBarra = (chip: ItemDaBarra): boolean => !noMenu.has(chip.id);
  const foraDaBarra = [...chipsDaEsquerda, ...chipsDaDireita].filter((chip) => noMenu.has(chip.id));

  /** Minimizado, o duplo clique na barra restaura (menos nos botões dela). */
  const aoDuploCliqueNaBarra = (evento: EventoDeMouseDoReact<HTMLDivElement>) => {
    if (!(evento.target instanceof Element && evento.target.closest("button, input") !== null)) {
      minimizarOuRestaurar();
    }
  };

  const controlesDaJanela = {
    objeto: t("canvasNos.terminal.objetoJanela"),
    aoFechar: () => acoes.fecharTerminal(orquestradorId),
    dicaDoFechar: t("canvasNos.terminal.fecharDica"),
    aoMinimizar: minimizarOuRestaurar,
    minimizada,
    aoAmpliar: alternarTelaCheia,
    ampliada: emTelaCheia,
  };

  const janela = (
    <div
      className={`janela-terminal ${trabalhando && !pausado ? "janela-terminal-ativa" : ""} ${pausado ? "janela-terminal-pausada" : ""} ${modo === "planejamento" ? "janela-terminal-planejando" : ""} ${piscando ? "janela-terminal-entrega" : ""} ${perguntaPendente !== null ? "janela-terminal-pergunta" : ""} ${aviso.balancando ? "janela-terminal-balanca" : ""} ${escondido ? "janela-terminal-minimizada" : ""}`}
      onDragOver={(evento) => {
        // Uma linha ou uma nota arrastada vira texto no prompt; arquivos, anexos (imagens e documentos).
        if (temPedidoArrastado(evento.dataTransfer)) {
          evento.preventDefault();
          evento.dataTransfer.dropEffect = "copy";
          setArraste("pedido");
        } else if (evento.dataTransfer.types.includes("Files")) {
          evento.preventDefault();
          setArraste("anexos");
        }
      }}
      onDragLeave={(evento) => {
        if (!evento.currentTarget.contains(evento.relatedTarget as Node | null)) {
          setArraste(null);
        }
      }}
      onDrop={(evento) => {
        setArraste(null);
        if (temPedidoArrastado(evento.dataTransfer)) {
          // Também impede o campo de texto de colar o texto puro do arraste por conta própria.
          evento.preventDefault();
          const pedido = lerPedidoArrastado(evento.dataTransfer);
          if (pedido !== null) {
            // Só escreve no prompt: quem envia é o usuário.
            controleDoPrompt.current?.acrescentarTexto(pedido.texto);
          }
          return;
        }
        if (evento.dataTransfer.files.length > 0) {
          evento.preventDefault();
          void anexar([...evento.dataTransfer.files]);
        }
      }}
    >
      <ConfirmacaoDeIntegracaoDoOrquestrador orquestradorId={orquestradorId} />
      {arraste === "anexos" && (
        <div className="soltar-imagens">{t("canvasNos.terminal.soltarAnexar")}</div>
      )}
      {arraste === "pedido" && (
        <div className="soltar-imagens">{t("canvasNos.terminal.soltarPrompt")}</div>
      )}
      <div
        ref={barra}
        className={`barra-do-terminal ${ALCA_DO_TERMINAL}`}
        onDoubleClick={escondido ? aoDuploCliqueNaBarra : undefined}
      >
        {/* Os mesmos controles dos outros nós: bolinhas no Mac, botões à direita nos demais. */}
        <ControlesDoNo lado="inicio" {...controlesDaJanela} />
        <IconeOrquestrador tamanho={14} className="shrink-0 text-active" />
        {editandoNome ? (
          <CampoDoNome nome={nome} aoConcluir={(novo) => void concluirNome(novo)} />
        ) : (
          // Minimizado, o clique duplo é da barra (restaurar), e não do renomear.
          <strong
            className="truncate font-titulo text-[12.5px] font-semibold"
            title={escondido ? t("canvasNos.terminal.nomeRestaurarTitle", { nome }) : t("canvasNos.terminal.nomeRenomearTitle", { nome })}
            onDoubleClick={escondido ? undefined : () => setEditandoNome(true)}
          >
            {nome}
          </strong>
        )}
        {chipsDaEsquerda.filter(naBarra).map((chip) => (
          <Fragment key={chip.id}>{chip.elemento}</Fragment>
        ))}
        <span className="flex-1" />
        {perguntaPendente !== null && <ChipDaPergunta />}
        <ChipDaFila total={fila.length} />
        {chipsDaDireita.filter(naBarra).map((chip) => (
          <Fragment key={chip.id}>{chip.elemento}</Fragment>
        ))}
        {foraDaBarra.length > 0 && <MaisDaBarra itens={foraDaBarra} />}
        {/* Os controles nunca encolhem nem saem da barra: quem cede espaço são os chips. */}
        <div ref={controlesDaBarra} className="controles-da-barra">
          <BotaoDeLimparBixinhos orquestradorId={orquestradorId} />
          {!simples && <BotaoDeAlteracoes orquestradorId={orquestradorId} />}
          <BotaoDeArquivos orquestradorId={orquestradorId} nomeDoOrquestrador={nome} />
          {acoesDosShells !== null && !simples && (
            <button
              type="button"
              className="botao-icone nodrag"
              title={t("canvasNos.terminal.abrirShellTitle")}
              aria-label={t("canvasNos.terminal.abrirShellAria")}
              onClick={() => acoesDosShells.abrirShell({ orquestradorId })}
            >
              <IconeShell tamanho={16} />
            </button>
          )}
          {/* Com o navegador do agente ligado: abre o bloco dele ao lado do terminal, ou leva até ele se já aberto. */}
          {orquestrador.configuracao.navegadorDoAgente === true && (
            <button
              type="button"
              className="botao-icone nodrag"
              title={t("canvasNos.terminal.abrirNavegadorTitle")}
              aria-label={t("canvasNos.terminal.abrirNavegadorAria")}
              onClick={() => acoes.abrirNavegador?.(orquestradorId)}
            >
              <IconeNavegador tamanho={16} />
            </button>
          )}
          <button
            type="button"
            className="botao-icone nodrag"
            title={t("canvasNos.terminal.configurar")}
            aria-label={t("canvasNos.terminal.configurar")}
            aria-pressed={configurando}
            onClick={() => {
              // Minimizado, o ⚙ restaura o terminal e já abre a configuração.
              if (escondido) {
                minimizarOuRestaurar();
                setConfigurando(true);
              } else {
                setConfigurando((atual) => !atual);
              }
            }}
          >
            <IconeEngrenagem />
          </button>
          <ControlesDoNo lado="fim" {...controlesDaJanela} />
        </div>
      </div>

      {/* Minimizado, fica montado e escondido: o prompt e a rolagem não se perdem. */}
      <div className="conteudo-do-cartao" style={{ zoom: escalaDaLetra }} hidden={escondido}>
        {configurando && (
          <PainelDeConfiguracao
            orquestrador={orquestrador}
            trabalhando={trabalhando}
            conversaComTurnos={conversa.turnos.length > 0}
            aoFechar={() => setConfigurando(false)}
            aoLimparConversa={iniciarConversaNova}
            tamanhoDaLetra={tamanhoDaLetra}
            nome={nome}
          />
        )}

        <div
          ref={rolagem}
          onScroll={() => {
            const elemento = rolagem.current;
            if (elemento !== null) {
              guardarRolagem(elemento, orquestradorId);
            }
          }}
          className="corpo-do-terminal custom-scrollbar nodrag nowheel"
        >
          <TranscricaoDoTerminal
            orquestradorId={orquestradorId}
            nome={nome}
            pastaDeTrabalho={orquestrador.pastaDeTrabalho}
            configuracao={configuracao}
            predefinicao={orquestrador.predefinicaoCorrespondente ?? null}
            turnos={conversa.turnos}
            conversaIniciadaEm={conversa.conversaIniciadaEm}
            avisosDaConversaNova={conversa.avisosDaConversaNova}
            sinal={sinal}
            desconectado={!conectado}
            acoesDoPlano={acoesDoPlano}
            aoResponderPergunta={responderPergunta}
            aoRepetirPedido={repetirPedido}
            pausado={pausado}
          />
          {erro !== null && (
            <p className="mono texto-longo mt-3 text-error">
              <IconeFalha className="mr-1.5" />
              {erro}
            </p>
          )}
        </div>

        {emTelaCheia && perguntaDeLado !== null && (
          <div className="ancora-da-gaveta">
            <PerguntaDeLado
              key={perguntaDeLado.btwId}
              estado={perguntaDeLado}
              forma="gaveta"
              aoFechar={fecharPerguntaDeLado}
              aoTentarDeNovo={() => void perguntarDeLado(perguntaDeLado.pergunta)}
              aoLevarParaConversa={() => void levarPerguntaParaConversa(perguntaDeLado.pergunta)}
            />
          </div>
        )}
        {!simples && (
          <FaixaDeServidores
            orquestradorId={orquestradorId}
            enderecos={conversa.enderecosLocais}
            sequencias={conversa.sequenciasDosEnderecos}
            aoAbrir={aoAbrirPrevia}
          />
        )}
        <ItensLigados ligados={ligados} aoDesligar={aoDesligarItem} />
        <PromptDoTerminal
          pasta={orquestrador.nomeDaPasta}
          desconectado={!conectado}
          trabalhando={trabalhando}
          cancelando={cancelando}
          modo={modo}
          aoAlternarModo={aoAlternarModo}
          campo={campoDoPrompt}
          controle={controleDoPrompt}
          anexos={anexos}
          aoAnexar={aoAnexar}
          aoRemoverAnexo={aoRemoverAnexo}
          aoEnviar={enviar}
          aoEnfileirar={enfileirar}
          fila={fila}
          proximoDaFilaACaminho={proximoDaFilaACaminho}
          aoRemoverDaFila={aoRemoverDaFila}
          aoEnviarDaFila={aoEnviarDaFila}
          aoLimparConversa={limparConversa}
          aoCancelar={aoCancelar}
          pausado={pausado}
          alternandoPausa={alternandoPausa}
          aoPausar={aoPausar}
          aoContinuar={aoContinuar}
          textoInicial={textoDoPrompt}
          chaveDoDitado={`orquestrador:${orquestradorId}`}
          orquestradorId={orquestradorId}
          chaveDosComandos={`${configuracao.motorDoOrquestrador ?? ""}:${conversa.ultimoFimDeTurno?.sequencia ?? 0}`}
          aoEnviarComando={enviarComando}
          aoPerguntarDeLado={perguntarDeLado}
          aoAbrirModelo={abrirModelo}
          enviados={enviados}
        />
        {vistaDoModelo !== null && (
          <MenuDeModelo
            rotulo={t("canvasConfiguracoes.motores.modeloDoOrquestrador")}
            motor={motorDoOrquestradorDe(configuracao)}
            modelo={ajusteNaTela.modeloDoOrquestrador ?? configuracao.modeloDoOrquestrador}
            esforco={ajusteNaTela.esforcoDoOrquestrador ?? configuracao.esforcoDoOrquestrador}
            comUltracode
            abertoPorFora={vistaDoModelo}
            ancora={campoDoPrompt}
            aoFecharPorFora={() => void fecharModelo()}
            aoEscolherModelo={(modelo) => escolherNoModelo({ modeloDoOrquestrador: modelo })}
            aoEscolherEsforco={(esforco) => escolherNoModelo({ esforcoDoOrquestrador: esforco })}
          />
        )}
      </div>
      {(trabalhando || pausado) && conectado && (
        // Pausado, a faixa fica parada e esmaecida: há um pedido pela metade, mas nada roda.
        <div className={`faixa-de-progresso ${pausado ? "faixa-de-progresso-pausada" : ""}`} />
      )}
    </div>
  );

  if (telaCheiaEm === null) {
    if (perguntaDeLado === null || escondido) {
      return janela;
    }
    // No canvas, a pergunta de lado mora fora da janela, ao lado dela, e se move com o nó.
    return (
      <>
        {janela}
        <PerguntaDeLado
          key={perguntaDeLado.btwId}
          estado={perguntaDeLado}
          forma="cartao"
          aoFechar={fecharPerguntaDeLado}
          aoTentarDeNovo={() => void perguntarDeLado(perguntaDeLado.pergunta)}
          aoLevarParaConversa={() => void levarPerguntaParaConversa(perguntaDeLado.pergunta)}
        />
      </>
    );
  }
  // Em tela cheia, o nó fica no canvas só como o lugar para onde a janela volta.
  return (
    <>
      <div className="janela-terminal grid place-items-center mono text-muted">{t("canvasNos.terminal.telaCheiaEsc")}</div>
      <TerminalEmTelaCheia nome={nome} alvo={telaCheiaEm} aoSair={sairDaTelaCheia}>
        {janela}
      </TerminalEmTelaCheia>
    </>
  );
});
