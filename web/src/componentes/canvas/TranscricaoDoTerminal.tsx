import { type CSSProperties, memo, type ReactNode, useEffect, useState } from "react";

/** Pedidos cuja síntese já se montou animada nesta sessão: remontar o componente não repete a entrada. */
const sintesesJaAnimadas = new Set<string>();

import { pedirTelaDasContasDoClaude } from "../../shared/abrirContasDoClaude";
import { ehAnexoDeImagem } from "../../shared/anexos";
import { api, mensagemDeErro } from "../../shared/api/cliente";
import type { DadosDaConfiguracao, ModoDoTurno, NomeDaPredefinicao, SinalDeVida } from "../../shared/api/tipos";
import { nomeDoBixinho } from "../../shared/canvas/bixinhos";
import {
  type AvisosDaConversaNova,
  CAUSAS_LEGIVEIS,
  type LinhaDoLog,
  type RecuperacaoNaTela,
  SEM_AVISOS_DA_CONVERSA_NOVA,
  textoDaTrocaDeConta,
  textoDaTrocaDeMotor,
  type TipoDeLinhaDoLog,
  type TrocaDeContaNaTela,
  type TrocaDeMotorNaTela,
  type TurnoNaTela,
} from "../../shared/estado/aplicarEvento";
import { faseDoTurno } from "../../shared/estado/faseDoTurno";
import { definirLogTecnico, useLogTecnico } from "../../shared/estado/logTecnico";
import { type EstadoDeVida, estadoDeVida } from "../../shared/estado/sinalDeVida";
import { useAutorrecuperacao } from "../../shared/hooks/useAutorrecuperacao";
import "../../theme/recuperacao-do-turno.css";
import "../../theme/motores.css";
import "../../theme/animacao-sintese.css";
import { MOTOR_PADRAO } from "../../shared/modelos";
import { useMotoresDoCatalogo, useRotuloDoMotor } from "../../shared/catalogoDosMotores";
import {
  descreverConfiguracao,
  formatarDuracao,
  formatarHora,
  formatarMomento,
  formatarTokens,
  idCurto,
} from "../../shared/formatacao";
import { useRelogio } from "../../shared/hooks/useRelogio";
import { AvisoDeLoginExpirado } from "../AvisoDeLoginExpirado";
import { ChipDeAnexo } from "../ChipDeAnexo";
import { IconeAlerta, IconeCoracao, IconeOrquestrador, IconePausar } from "../Icones";
import { CartaoDePergunta } from "../chat/CartaoDePergunta";
import { TextoFormatado } from "../TextoFormatado";
import { type AcoesDoPlano, CartaoDoPlano } from "./CartaoDoPlano";
import { CartaoDasPermissoesDoMac } from "./CartaoDasPermissoesDoMac";
import { CartaoDePermissao } from "./CartaoDePermissao";
import { CustoDoTurno, UsoForaDoClaude } from "./CustoDoTurno";
import { FichasDaSintese } from "./FichasDaSintese";
import { CartaoDeSintese, FioDeRaciocinio } from "./FioDeRaciocinio";
import { IconeConcluido, IconeErro, IconeFala, IconeNascimento, IconeSistema } from "./iconesDoTerminal";
import { ProgressoDasTarefas } from "./ProgressoDasTarefas";
import "../../theme/comandos-de-barra.css";
import { t } from "../../i18n";

const SIMBOLOS: Readonly<Record<TipoDeLinhaDoLog, ReactNode>> = {
  sistema: <IconeSistema />,
  spawn: <IconeNascimento />,
  ferramenta: "·",
  texto: <IconeFala />,
  fim: <IconeConcluido />,
  erro: <IconeErro />,
};

const QUADROS_DO_GIRADOR = "⠋\n⠙\n⠹\n⠸\n⠼\n⠴\n⠦\n⠧\n⠇\n⠏";

/**
 * O "spinner" dos terminais. Só existe enquanto há trabalho em andamento. Os
 * quadros trocam por animação CSS (`.girador-do-terminal`, 90 ms cada), e não
 * por timer: nada re-renderiza, e o giro pausa com o canvas em movimento.
 */
function Girador() {
  return (
    <span className="text-active girador-do-terminal" aria-hidden="true">
      <span className="girador-do-terminal-quadros">{QUADROS_DO_GIRADOR}</span>
    </span>
  );
}

/**
 * Memorizada: as linhas do log não mudam depois de criadas, só chegam novas.
 * `papel` é o do Subagente da linha: um subagente pronto aparece pelo nome
 * dele, como o bixinho no canvas; os outros, pelo nome do bicho.
 */
const LinhaDoTerminal = memo(function LinhaDoTerminal({ linha, papel }: { linha: LinhaDoLog; papel: string | null }) {
  const doOrquestrador = linha.origem === "orquestrador";
  const origem = doOrquestrador ? "orquestrador" : `${nomeDoBixinho(linha.origem, papel)}#${idCurto(linha.origem)}`;
  return (
    <div className={`linha-do-terminal linha-${linha.tipo}`}>
      <span className="text-muted">{formatarHora(linha.em)}</span>
      <span className="linha-simbolo">{SIMBOLOS[linha.tipo]}</span>
      <span
        className={doOrquestrador ? "linha-origem-orquestrador" : "linha-origem-bixinho"}
        title={doOrquestrador ? undefined : origem}
      >
        {origem}
      </span>
      <span className="linha-texto" title={linha.texto}>
        {linha.texto}
      </span>
    </div>
  );
});

/**
 * O motor do turno pode ter travado (pelo diagnóstico do servidor ou só pelo
 * tempo de silêncio). Com a autorrecuperação ligada, o app retoma sozinho; desligada,
 * ou quando o servidor não vê os processos (`semRetomada`), vale a orientação
 * de cancelar e reenviar. A preferência só é lida aqui, com o aviso na tela.
 */
function AvisoDeSuspeita({ aviso, semRetomada = false }: { aviso: string; semRetomada?: boolean }) {
  const autorrecuperacao = useAutorrecuperacao();
  const orientacao = autorrecuperacao && !semRetomada
    ? t("canvasNos.transcricao.retomaSozinho")
    : t("canvasNos.transcricao.cancelarReenviar");
  return <>{`${aviso} ${orientacao}`}</>;
}

/**
 * O texto do sinal de vida: o diagnóstico do servidor, quando há, ou o tempo de
 * silêncio. `motor` é o nome curto de quem executa o turno ("Claude", "Codex" ou o nome de um agente ACP).
 */
function TextoDoSinal({ vida, motor }: { vida: EstadoDeVida; motor: string }) {
  if (vida.diagnostico?.situacao === "trabalhando") {
    // Calado, mas trabalhando (um comando longo): sem tom de alarme.
    return <>{vida.diagnostico.resumo}</>;
  }
  if (vida.diagnostico?.situacao === "suspeito") {
    return (
      <AvisoDeSuspeita
        aviso={t("canvasNos.transcricao.semNoticiasDiagnostico", { motor, tempo: formatarDuracao(vida.ultimoSinalHaMs), resumo: vida.diagnostico.resumo })}
        semRetomada={vida.diagnostico.semRetomadaAutomatica === true}
      />
    );
  }
  if (vida.preocupante) {
    // Sem diagnóstico do servidor: só o tempo de silêncio, com a mesma orientação.
    return <AvisoDeSuspeita aviso={t("canvasNos.transcricao.semNoticias", { motor, tempo: formatarDuracao(vida.ultimoSinalHaMs) })} />;
  }
  return (
    <>
      {vida.tokensPensando === null
        ? t("canvasNos.transcricao.ultimoSinal", { tempo: formatarDuracao(vida.ultimoSinalHaMs) })
        : t("canvasNos.transcricao.ultimoSinalPensando", { tokens: formatarTokens(vida.tokensPensando), tempo: formatarDuracao(vida.ultimoSinalHaMs) })}
    </>
  );
}

/**
 * O que mostra que o turno está vivo: a fase, o tempo total, o último sinal
 * do motor (com os tokens de raciocínio, quando ele está pensando) e, se o
 * silêncio passar do normal, o aviso de que pode ter travado. Com o
 * diagnóstico do servidor, a mensagem explica o silêncio. O aviso cita o
 * motor do turno quando ele não é o Claude Code ("sem notícias do Codex…").
 */
function SinalDoTurno({ turno, sinal }: { turno: TurnoNaTela; sinal: SinalDeVida | undefined }) {
  const agora = useRelogio(true);
  const vida = estadoDeVida(turno, sinal, agora);
  // Os turnos gravados antes dos outros motores não trazem o motor: rodaram no Claude Code.
  const motor = useRotuloDoMotor(turno.motor ?? MOTOR_PADRAO, true);
  const icone = vida.preocupante ? <IconeAlerta tamanho={12} className="inline-block align-[-1px]" /> : <IconeCoracao className="inline-block align-[-1px]" />;

  return (
    <>
      <div className="linha-do-terminal">
        <span />
        <Girador />
        <span className="col-span-2 text-active">
          {faseDoTurno(turno).descricao} <span className="text-muted">· {formatarDuracao(vida.duracaoMs)}</span>
        </span>
      </div>
      <div className={`linha-do-terminal ${vida.preocupante ? "linha-erro" : "linha-sistema"}`}>
        <span />
        {/* A chave muda a cada sinal: o coração pulsa de novo cada vez que o motor dá notícia.
            A cópia por cima é o laranja do começo, que se apaga (`opacity`, no compositor). */}
        <span key={sinal?.em ?? turno.ultimaAtividadeEm} className="linha-simbolo batimento">
          {icone}
          <span className="batimento-cor" aria-hidden="true">
            {icone}
          </span>
        </span>
        <span className="linha-texto col-span-2">
          <TextoDoSinal vida={vida} motor={motor} />
        </span>
      </div>
    </>
  );
}

/**
 * No lugar do sinal de vida enquanto o Orquestrador está pausado (o turno congelado):
 * o silêncio é esperado, então nada de fase correndo nem de aviso de travamento.
 */
function LinhaDaPausa() {
  return (
    <div className="linha-do-terminal linha-sistema">
      <span />
      <span className="linha-simbolo text-warning">
        <IconePausar />
      </span>
      <span className="linha-texto col-span-2 text-warning">
        {t("canvasNos.transcricao.pausado")}
      </span>
    </div>
  );
}

/** Ex.: "02:05". */
function formatarContagem(milissegundos: number): string {
  const segundos = Math.max(0, Math.ceil(milissegundos / 1000));
  return `${String(Math.floor(segundos / 60)).padStart(2, "0")}:${String(segundos % 60).padStart(2, "0")}`;
}

/**
 * O app vai retomar sozinho o pedido que travou ou falhou: a contagem até lá
 * e o botão para cancelar (o mesmo cancelamento do esc).
 */
function CartaoDeRetomada({
  orquestradorId,
  recuperacao,
  desconectado,
}: {
  orquestradorId: string;
  recuperacao: RecuperacaoNaTela;
  desconectado: boolean;
}) {
  const agora = useRelogio(true);
  const [cancelando, setCancelando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const restanteMs = recuperacao.retomaEm === null ? 0 : Date.parse(recuperacao.retomaEm) - agora.getTime();
  const tentativa = t("canvasNos.transcricao.tentativa", { tentativa: recuperacao.tentativa, de: recuperacao.de });

  const cancelar = async () => {
    setErro(null);
    setCancelando(true);
    try {
      await api.cancelar(orquestradorId);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
      setCancelando(false);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="cartao-de-retomada" role="status" aria-label={t("canvasNos.transcricao.retomadaAria")}>
        <span className="cartao-de-retomada-texto">
          {restanteMs > 0 ? (
            <>
              {t("canvasNos.transcricao.retomandoEm")} <span className="cartao-de-retomada-contagem">{formatarContagem(restanteMs)}</span>
            </>
          ) : (
            t("canvasNos.transcricao.retomandoAgora")
          )}{" "}
          {tentativa} · {recuperacao.resumo}
        </span>
        <button
          type="button"
          className="btn btn-sm btn-outline"
          onClick={() => void cancelar()}
          disabled={cancelando || desconectado}
          title={t("canvasNos.transcricao.naoRetomarTitle", { causa: CAUSAS_LEGIVEIS[recuperacao.causa] })}
        >
          {cancelando ? t("canvasNos.transcricao.cancelando") : t("canvasNos.transcricao.cancelarRetomada")}
        </button>
      </div>
      {erro !== null && <p className="hint-error">{erro}</p>}
    </div>
  );
}

/**
 * O pedido passou para outro motor porque o limite de uso (ou a sobrecarga) do principal o impediu de seguir:
 * quem assumiu e por quê. Ex.: "Trocou para Codex: limite do Claude atingido (libera às 14:30)".
 */
function AvisoDeTrocaDeMotor({ troca }: { troca: TrocaDeMotorNaTela }) {
  // Os nomes vêm do catálogo: o de um agente cadastrado pode chegar depois do evento.
  useMotoresDoCatalogo();
  return (
    <div className="aviso-de-troca-de-motor" role="status" aria-label={t("canvasNos.transcricao.trocaMotorAria")}>
      <IconeAlerta tamanho={13} />
      <span className="min-w-0 texto-longo">{textoDaTrocaDeMotor(troca)}</span>
    </div>
  );
}

/**
 * O pedido passou de uma conta do Claude para a outra (ou voltou para a principal). Com o limite batido, o atalho
 * abre as contas: dá para conferir o login da secundária ou conectar outra.
 */
function AvisoDeTrocaDeConta({ troca }: { troca: TrocaDeContaNaTela }) {
  return (
    <div className="aviso-de-troca-de-motor" role="status" aria-label={t("canvasNos.transcricao.trocaContaAria")}>
      <IconeAlerta tamanho={13} />
      <span className="min-w-0 texto-longo">{textoDaTrocaDeConta(troca)}</span>
      {troca.causa === "limite_de_uso" && (
        <button type="button" className="btn btn-sm btn-ghost shrink-0" onClick={pedirTelaDasContasDoClaude}>
          {t("canvasNos.transcricao.contasClaude")}
        </button>
      )}
    </div>
  );
}

/** O app esgotou as tentativas: o diagnóstico e o que o usuário pode fazer. */
function CartaoDeDesistencia({ recuperacao }: { recuperacao: RecuperacaoNaTela }) {
  return (
    <div className="cartao-de-desistencia" role="group" aria-label={t("canvasNos.transcricao.retomadaFalhouAria")}>
      <span className="cartao-de-desistencia-titulo">
        <IconeAlerta tamanho={12} />
        {t("canvasNos.transcricao.desistiu", { causa: CAUSAS_LEGIVEIS[recuperacao.causa], tentativa: recuperacao.tentativa, de: recuperacao.de })}
      </span>
      <p className="cartao-de-desistencia-diagnostico">{recuperacao.resumo}</p>
      <p className="cartao-de-desistencia-orientacao">
        {t("canvasNos.transcricao.desistiuOrientacao")}
      </p>
    </div>
  );
}

/**
 * Se o pedido que falhou por login expirado pode ser repetido daqui, e por que não. Só o último pedido, sem
 * anexos (a nova tentativa vai só com o texto) e sem efeitos já feitos: nenhuma ferramenta, Subagente ou retomada
 * automática antes da falha. Com qualquer um deles, repetir poderia refazer o que já aconteceu.
 */
function repeticaoDoPedido(
  turno: TurnoNaTela,
  ultimo: boolean,
  aoRepetirPedido: ((texto: string, modo: ModoDoTurno) => Promise<void>) | undefined,
): { aoTentarDeNovo: (() => Promise<void>) | null; semRepetirPorque: string | null } {
  const fezAcoes =
    (turno.retomada ?? null) !== null ||
    turno.subagentes.length > 0 ||
    turno.ferramentasDiretas.length > 0 ||
    turno.log.some((linha) => linha.tipo === "ferramenta");
  const semRepetirPorque = !ultimo
    ? t("canvasNos.loginExpirado.semRepetirDepois")
    : turno.anexos.length > 0
      ? t("canvasNos.loginExpirado.semRepetirAnexos")
      : fezAcoes
        ? t("canvasNos.loginExpirado.semRepetirAcoes")
        : null;
  if (semRepetirPorque !== null || aoRepetirPedido === undefined) {
    return { aoTentarDeNovo: null, semRepetirPorque };
  }
  return { aoTentarDeNovo: () => aoRepetirPedido(turno.texto, turno.modo), semRepetirPorque: null };
}

interface PropsDoTurno {
  turno: TurnoNaTela;
  orquestradorId: string;
  nomeDoOrquestrador: string;
  configuracao: DadosDaConfiguracao;
  ultimo: boolean;
  sinal: SinalDeVida | undefined;
  desconectado: boolean;
  /** Algum pedido da conversa está rodando: as perguntas não podem ser respondidas agora. */
  trabalhando: boolean;
  /** Este pedido está em andamento, mas congelado pela pausa: sem sinal de vida. */
  pausado: boolean;
  acoesDoPlano: AcoesDoPlano;
  aoResponderPergunta: (texto: string) => Promise<void>;
  /** Repete um pedido que falhou (mesmo texto e modo); ausente, a tela não oferece repetir. */
  aoRepetirPedido?: (texto: string, modo: ModoDoTurno) => Promise<void>;
  /** Mostra o log linha a linha (formato antigo) no lugar do fio de raciocínio. */
  logTecnico: boolean;
}

/**
 * Um pedido com seu log e sua resposta. Memorizado: um evento só troca o
 * objeto do turno a que pertence, então os pedidos antigos não re-renderizam
 * (nem re-analisam o Markdown da resposta) a cada novidade do atual.
 */
const Turno = memo(function Turno({
  turno,
  orquestradorId,
  nomeDoOrquestrador,
  configuracao,
  ultimo,
  sinal,
  desconectado,
  trabalhando,
  pausado,
  acoesDoPlano,
  aoResponderPergunta,
  aoRepetirPedido,
  logTecnico,
}: PropsDoTurno) {
  const emAndamento = turno.situacao === "em_andamento";
  // A síntese só se monta animada se o pedido terminou com este terminal aberto: o histórico carregado não anima.
  const [viuEmAndamento, setViuEmAndamento] = useState(emAndamento);
  if (emAndamento && !viuEmAndamento) {
    setViuEmAndamento(true);
  }
  // Cada síntese anima uma vez só: remontar o turno (outro nível de detalhe, rolagem) não repete a entrada.
  const [animaSintese] = useState(() => !sintesesJaAnimadas.has(turno.id));
  const montaSintese = viuEmAndamento && animaSintese && turno.subagentes.length > 0;
  const sinteseVisivel = turno.resposta !== null && turno.resposta !== "";
  useEffect(() => {
    if (montaSintese && sinteseVisivel) sintesesJaAnimadas.add(turno.id);
  }, [montaSintese, sinteseVisivel, turno.id]);
  // Pedidos já encerrados mostram só os marcos: as centenas de ações dos
  // agentes interessam enquanto acontecem, não no histórico.
  const linhas = emAndamento ? turno.log : turno.log.filter((linha) => linha.tipo !== "ferramenta");
  const recuperacao = turno.recuperacao ?? null;
  const retomada = turno.retomada ?? null;
  const motor = turno.motor ?? MOTOR_PADRAO;
  const rotuloDoMotorDoTurno = useRotuloDoMotor(motor);
  // Como o sinal de vida, o progresso só interessa enquanto o pedido roda.
  const tarefas = emAndamento ? (turno.tarefas ?? []) : [];
  // O papel de cada Subagente do pedido, para o nome na origem das linhas.
  const papeis = new Map(turno.subagentes.map((subagente) => [subagente.id, subagente.papel]));
  // No fio, a resposta final (que não é plano) é o cartão de síntese e o fio termina em "Síntese entregue".
  const sinteseComoCartao =
    !logTecnico &&
    turno.situacao === "concluido" &&
    turno.resposta !== null &&
    turno.resposta !== "" &&
    turno.modo !== "planejamento" &&
    turno.decisaoDoPlano === null;

  return (
    <div className="flex flex-col gap-1.5">
      {retomada === null && turno.origem === "continuacao" ? (
        // Retomado pelo app após a decisão do usuário: linha discreta do sistema; o texto bruto fica no title e no detalhe.
        <div className="linha-de-continuacao" role="status" title={turno.texto}>
          <svg aria-hidden="true" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M3 8h9M8.5 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{t("canvasNos.transcricao.continuacaoAutomatica")}</span>
        </div>
      ) : retomada === null ? (
        <div className="prompt-registrado">
          <span className="text-active">❯</span>
          {turno.comando === undefined ? (
            <span className="texto-longo">{turno.texto}</span>
          ) : (
            <PedidoDeComando comando={turno.comando} texto={turno.texto} />
          )}
        </div>
      ) : (
        // O app abriu este turno sozinho: a mensagem de retomada não é um pedido do usuário e fica recolhida.
        <>
          <div className="prompt-registrado prompt-de-retomada">
            <span className="text-active">↻</span>
            <span>{t("canvasNos.transcricao.retomadaAutomatica", { tentativa: retomada.tentativa })}</span>
          </div>
          <details className="mensagem-de-retomada">
            <summary>{t("canvasNos.transcricao.mensagemRetomada")}</summary>
            <p className="texto-longo">{turno.texto}</p>
          </details>
        </>
      )}
      {turno.anexos.length > 0 && (
        <div className="anexos-do-turno">
          {turno.anexos.map((anexo) =>
            ehAnexoDeImagem(anexo) ? (
              <a
                key={anexo.id}
                href={api.enderecoDoAnexo(orquestradorId, anexo.arquivo)}
                target="_blank"
                rel="noreferrer"
                title={t("canvasNos.transcricao.anexoTitle", { nome: anexo.nome })}
              >
                <img src={api.enderecoDoAnexo(orquestradorId, anexo.arquivo)} alt={anexo.nome} loading="lazy" />
              </a>
            ) : (
              // Documento: o servidor o entrega como download; o `download` do link devolve o nome original.
              <ChipDeAnexo
                key={anexo.id}
                nome={anexo.nome}
                tamanhoEmBytes={anexo.tamanhoEmBytes}
                href={api.enderecoDoAnexo(orquestradorId, anexo.arquivo)}
              />
            ),
          )}
        </div>
      )}
      {/* O motor só aparece quando não é o Claude Code (o padrão): quem executou o pedido. */}
      {motor !== MOTOR_PADRAO && (
        <div className="linha-do-motor-do-turno">
          <span
            className="chip selo-do-motor-do-turno"
            data-testid="selo-do-motor"
            title={t("canvasNos.transcricao.motorDoPedidoTitle", { motor: rotuloDoMotorDoTurno })}
          >
            {rotuloDoMotorDoTurno}
          </span>
        </div>
      )}
      {/* A conta que atendeu o pedido: só nos pedidos que o app roteou pelas contas do Claude. */}
      {turno.contaDoClaude !== undefined && (
        <div className="linha-do-motor-do-turno">
          <span
            className="chip selo-da-conta-do-turno"
            data-testid="selo-da-conta"
            title={t(turno.contaDoClaude === "principal" ? "canvasNos.transcricao.contaPrincipalTitle" : "canvasNos.transcricao.contaSecundariaTitle")}
          >
            {t(turno.contaDoClaude === "principal" ? "canvasNos.transcricao.contaPrincipal" : "canvasNos.transcricao.contaSecundaria")}
          </span>
        </div>
      )}
      {turno.trocaDeMotor != null && <AvisoDeTrocaDeMotor troca={turno.trocaDeMotor} />}
      {turno.trocaDeConta != null && <AvisoDeTrocaDeConta troca={turno.trocaDeConta} />}
      {logTecnico ? (
        <div className="flex flex-col">
          {linhas.map((linha) => (
            <LinhaDoTerminal key={linha.sequencia} linha={linha} papel={papeis.get(linha.origem) ?? null} />
          ))}
        </div>
      ) : (
        <>
          <FioDeRaciocinio turno={turno} sinteseEntregue={sinteseComoCartao} animaSintese={montaSintese} />
          {/* Os erros não têm passo no fio, mas não podem sumir: ficam como no log técnico. */}
          {linhas.some((linha) => linha.tipo === "erro") && (
            <div className="flex flex-col">
              {linhas
                .filter((linha) => linha.tipo === "erro")
                .map((linha) => (
                  <LinhaDoTerminal key={linha.sequencia} linha={linha} papel={papeis.get(linha.origem) ?? null} />
                ))}
            </div>
          )}
        </>
      )}
      {tarefas.length > 0 && <ProgressoDasTarefas tarefas={tarefas} />}
      {emAndamento &&
        (desconectado ? (
          // Sem servidor não há notícia dos agentes: o spinner daria a
          // impressão de que o trabalho segue normalmente.
          <div className="linha-do-terminal linha-erro">
            <span />
            <span className="linha-simbolo">
              <IconeAlerta tamanho={12} className="inline-block align-[-1px]" />
            </span>
            <span className="linha-texto col-span-2">{t("canvasNos.transcricao.semConexao")}</span>
          </div>
        ) : pausado ? (
          <LinhaDaPausa />
        ) : (
          <SinalDoTurno turno={turno} sinal={sinal} />
        ))}
      {turno.resposta !== null &&
        turno.resposta !== "" &&
        // Plano também sai de um pedido de execução, quando o Orquestrador o propõe antes de uma mudança grande.
        (turno.modo === "planejamento" || turno.decisaoDoPlano !== null ? (
          <CartaoDoPlano
            turno={turno}
            configuracao={configuracao}
            ultimo={ultimo}
            desconectado={desconectado}
            acoes={acoesDoPlano}
          />
        ) : (
          <div
            className={`flex flex-col${montaSintese ? " sintese-monta" : ""}`}
            style={{ "--fichas": turno.subagentes.length } as CSSProperties}
          >
            <FichasDaSintese subagentes={turno.subagentes} />
            {sinteseComoCartao ? (
              <CartaoDeSintese turno={turno}>
                <TextoFormatado texto={turno.resposta} className="markdown-terminal" />
              </CartaoDeSintese>
            ) : (
              <div className="resposta-no-terminal">
                <TextoFormatado texto={turno.resposta} className="markdown-terminal" />
              </div>
            )}
          </div>
        ))}
      {/* Respondida quando já há um pedido depois deste: a escolha (ou outra mensagem) já foi enviada. */}
      {turno.situacao === "concluido" && turno.perguntas !== undefined && turno.perguntas.length > 0 && (
        <CartaoDePergunta
          perguntas={turno.perguntas}
          respondida={!ultimo}
          desabilitado={desconectado || trabalhando}
          aoResponder={aoResponderPergunta}
        />
      )}
      {turno.situacao === "concluido" &&
        (turno.permissoes ?? []).map((pedido) => (
          <CartaoDePermissao
            key={pedido.id}
            orquestradorId={orquestradorId}
            nomeDoOrquestrador={nomeDoOrquestrador}
            pedido={pedido}
            desabilitado={desconectado}
          />
        ))}
      {/* Faltou uma permissão do macOS a um comando do computador: o cartão leva direto aos Ajustes. */}
      {(turno.permissoesDoComputadorFaltando ?? []).length > 0 && (
        <CartaoDasPermissoesDoMac
          faltando={turno.permissoesDoComputadorFaltando ?? []}
          {...(ultimo ? { aoContinuar: () => aoResponderPergunta(t("canvasNos.permissoesDoMac.textoDeContinuar")) } : {})}
          desabilitado={desconectado || trabalhando}
        />
      )}
      {turno.situacao === "falhou" &&
        (turno.causaDaFalha === "login_expirado" ? (
          // A sessão da conta expirou: o que fazer em vez da mensagem técnica (que fica recolhida no aviso).
          <AvisoDeLoginExpirado
            conta={turno.contaDoClaude ?? null}
            ehClaude={motor === MOTOR_PADRAO}
            rotuloDoMotor={rotuloDoMotorDoTurno}
            detalhe={turno.motivoDaFalha}
            {...repeticaoDoPedido(turno, ultimo, aoRepetirPedido)}
            desabilitado={desconectado || trabalhando}
          />
        ) : (
          turno.motivoDaFalha !== null && <p className="mono texto-longo text-error">{turno.motivoDaFalha}</p>
        ))}
      {/* Só no último pedido: com um pedido depois, a espera já acabou (retomou ou o usuário seguiu). */}
      {ultimo && recuperacao?.etapa === "aguardando" && (
        <CartaoDeRetomada orquestradorId={orquestradorId} recuperacao={recuperacao} desconectado={desconectado} />
      )}
      {recuperacao?.etapa === "desistiu" && <CartaoDeDesistencia recuperacao={recuperacao} />}
      {/* O consumo é medido depois do fim do pedido; até lá, nada aparece. */}
      {turno.consumo !== undefined && turno.consumo !== null && <CustoDoTurno consumo={turno.consumo} />}
      {/* Fora do Claude Code não há índice de custo: os tokens que o CLI informou, ou que ele não informou. */}
      {motor !== MOTOR_PADRAO && turno.uso !== null && <UsoForaDoClaude uso={turno.uso} motor={motor} />}
    </div>
  );
});

interface Props {
  orquestradorId: string;
  nome: string;
  pastaDeTrabalho: string;
  /** Configuração atual do Orquestrador; a mesma referência enquanto o conteúdo não muda. */
  configuracao: DadosDaConfiguracao;
  /** A predefinição que a configuração atual reproduz (ex.: modo econômico), se houver. */
  predefinicao?: NomeDaPredefinicao | null;
  /** Os pedidos da conversa deste Orquestrador (`EstadoDaConversa.turnos`). */
  turnos: readonly TurnoNaTela[];
  /** Quando a conversa atual começou (/clear); nulo enquanto é a primeira. */
  conversaIniciadaEm: string | null;
  /** O que o /clear deixou para trás (worktree alterada, plano descartado), junto do separador. */
  avisosDaConversaNova?: AvisosDaConversaNova;
  sinal: SinalDeVida | undefined;
  desconectado: boolean;
  /** Aprovar, ajustar ou descartar o plano pendente do último pedido (Plan Mode). */
  acoesDoPlano: AcoesDoPlano;
  /** Envia a resposta às perguntas do último pedido como um pedido novo, pelo envio do prompt; lança se recusar. */
  aoResponderPergunta: (texto: string) => Promise<void>;
  /** Repete um pedido que falhou por login expirado (mesmo texto e modo); lança se recusar. Ausente: não oferece. */
  aoRepetirPedido?: (texto: string, modo: ModoDoTurno) => Promise<void>;
  /** O Orquestrador está pausado: o pedido em andamento (congelado) não mostra o sinal de vida. Padrão: falso. */
  pausado?: boolean;
}

/**
 * O que aparece dentro do terminal: a apresentação e cada pedido com seu log.
 *
 * Memorizada e com props primitivas ou de identidade estável: só re-renderiza
 * quando a conversa, o sinal de vida ou os dados deste Orquestrador mudam —
 * não no arraste do terminal nem com eventos de outros Orquestradores.
 */
/** Quantos pedidos a transcrição desenha de uma vez; "Mostrar anteriores" revela mais esse tanto. */
const TURNOS_POR_PAGINA = 20;

export const TranscricaoDoTerminal = memo(function TranscricaoDoTerminal({
  orquestradorId,
  nome,
  pastaDeTrabalho,
  configuracao,
  predefinicao = null,
  turnos,
  conversaIniciadaEm,
  avisosDaConversaNova = SEM_AVISOS_DA_CONVERSA_NOVA,
  sinal,
  desconectado,
  acoesDoPlano,
  aoResponderPergunta,
  aoRepetirPedido,
  pausado = false,
}: Props) {
  const [quantosTurnos, setQuantosTurnos] = useState(TURNOS_POR_PAGINA);
  const logTecnico = useLogTecnico();
  // Só os últimos turnos são desenhados (poupa memória); os demais continuam no estado.
  const primeiroVisivel = Math.max(0, turnos.length - quantosTurnos);
  const trabalhando = turnos.some((turno) => turno.situacao === "em_andamento");
  // Ligar o controle do computador (pelo cartão de permissão ou pela configuração) já confere as permissões
  // do macOS: o cartão aparece antes de o primeiro comando falhar. Fora do Mac ele não mostra nada.
  const computadorLigado = configuracao.controleDoComputador === true;
  const [computadorAntes, setComputadorAntes] = useState(computadorLigado);
  const [conferirPermissoesDoMac, setConferirPermissoesDoMac] = useState(false);
  if (computadorLigado !== computadorAntes) {
    setComputadorAntes(computadorLigado);
    setConferirPermissoesDoMac(computadorLigado);
  }
  const avisos = [
    avisosDaConversaNova.worktreeComAlteracoes ? t("canvasNos.transcricao.avisoWorktree") : null,
    avisosDaConversaNova.planoDescartado ? t("canvasNos.transcricao.avisoPlano") : null,
  ].filter((aviso) => aviso !== null);
  return (
    <div className="flex flex-col gap-5">
      <div className="banner-do-terminal">
        <div className="flex items-center gap-2 text-active">
          <IconeOrquestrador tamanho={15} />
          <span className="font-titulo text-[13px] font-semibold text-primary">{nome}</span>
        </div>
        <p>
          <span className="text-muted">{t("canvasNos.transcricao.pasta")} </span>
          {pastaDeTrabalho}
        </p>
        <p>
          <span className="text-muted">{t("canvasNos.transcricao.config")} </span>
          {descreverConfiguracao(configuracao).toLowerCase()}
          {predefinicao === "economico" && (
            <span className="chip ml-1.5" title={t("canvasNos.transcricao.economicoTitle")}>
              {t("canvasNos.transcricao.economico")}
            </span>
          )}
        </p>
        <p className="text-muted">
          {turnos.length === 0
            ? t("canvasNos.transcricao.vazio")
            : t(turnos.length === 1 ? "canvasNos.transcricao.umPedido" : "canvasNos.transcricao.nPedidos", { n: turnos.length })}
        </p>
      </div>
      {conversaIniciadaEm !== null && (
        <div className="flex flex-col gap-0.5">
          <p className="mono hint text-center">{t("canvasNos.transcricao.conversaNova", { hora: formatarMomento(conversaIniciadaEm) })}</p>
          {/* A conversa nova parte da worktree como ela está: sem o aviso, ninguém saberia de onde vieram as alterações. */}
          {avisos.length > 0 && (
            <p className="mono hint-warning text-center" role="note" aria-label={t("canvasNos.transcricao.avisosAria")}>
              {avisos.join(" · ")}
            </p>
          )}
        </div>
      )}
      {turnos.length > 0 && (
        <label className="interruptor-do-log-tecnico">
          <input type="checkbox" checked={logTecnico} onChange={(e) => definirLogTecnico(e.target.checked)} />
          {t("canvasNos.transcricao.logTecnico")}
        </label>
      )}
      {primeiroVisivel > 0 && (
        <button
          type="button"
          className="btn btn-sm btn-outline self-center"
          onClick={() => setQuantosTurnos((atual) => atual + TURNOS_POR_PAGINA)}
        >
          {t("canvasNos.transcricao.mostrarAnteriores", { n: Math.min(primeiroVisivel, TURNOS_POR_PAGINA) })}
        </button>
      )}
      {turnos.slice(primeiroVisivel).map((turno, posicao) => {
        const indice = primeiroVisivel + posicao;
        return (
        <Turno
          key={turno.id}
          turno={turno}
          orquestradorId={orquestradorId}
          nomeDoOrquestrador={nome}
          configuracao={configuracao}
          ultimo={indice === turnos.length - 1}
          // Só o pedido em andamento mostra o sinal de vida: os outros não
          // precisam re-renderizar a cada sinal que chega.
          sinal={turno.situacao === "em_andamento" ? sinal : undefined}
          desconectado={desconectado}
          trabalhando={trabalhando}
          pausado={pausado && turno.situacao === "em_andamento"}
          acoesDoPlano={acoesDoPlano}
          aoResponderPergunta={aoResponderPergunta}
          aoRepetirPedido={aoRepetirPedido}
          logTecnico={logTecnico}
        />
        );
      })}
      {conferirPermissoesDoMac && <CartaoDasPermissoesDoMac faltando={[]} proativo />}
    </div>
  );
});

/** O pedido de um turno que nasceu de um comando de barra: o comando em chip e o resto (o argumento) como texto. */
function PedidoDeComando({ comando, texto }: { comando: string; texto: string }) {
  const aparado = texto.trim();
  const prefixo = `/${comando}`;
  const resto = aparado.toLowerCase().startsWith(prefixo.toLowerCase()) ? aparado.slice(prefixo.length).trim() : aparado;
  return (
    <span className="texto-longo">
      <span className="chip-de-comando" title={t("chatETelas.comandosDeBarra.chipTitle")}>
        {prefixo}
      </span>
      {resto !== "" && <> {resto}</>}
    </span>
  );
}

