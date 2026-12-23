import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as EventoDeTeclado,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import {
  AVISO_DE_SEGURANCA_DO_AGENTE,
  CAMPOS_DO_AGENTE,
  type CampoDoAgente,
  dadosDoAgente,
  dadosDoRascunho,
  LIMITE_DO_NOME_DO_AGENTE,
  lerSituacaoDoMotor,
  linhaDeComando,
  type OrigemDoAgente,
  type RascunhoDoAgente,
  rascunhoDoAgente,
  rascunhoDoModeloPronto,
  rascunhoVazio,
  siglaDoMotor,
  temErros,
  textoDaVersao,
  validarAgente,
} from "../../shared/agentesAcp";
import { localeAtual, t } from "../../i18n";
import { api, ErroDaApi, mensagemDeErro } from "../../shared/api/cliente";
import { entrarNoMotor, ErroDosMotoresDoComputador, motoresDoComputadorDisponiveis } from "../../shared/api/motoresDoComputador";
import type { AgenteAcp, DadosDoAgenteAcp, ModeloProntoDeAgente, SituacaoDoMotor, TipoDeMotor } from "../../shared/api/tipos";
import { type AcoesDosShells, useAcoesDosShellsSeHouver } from "../../shared/canvas/shells";
import { motoresDoCatalogo, registrarMotor, registrarMotores } from "../../shared/catalogoDosMotores";
import "../../theme/motores.css";
import { Dica } from "../Dica";
import { IconeAbrirFora } from "../Icones";
import { SecaoContasDoClaude } from "./SecaoContasDoClaude";

/*
 * A aba "Motores" das Configurações. Em cima, os motores instalados (as contas do Claude ficam dentro do cartão do
 * Claude Code), com o estado em palavras, Entrar (abre um terminal no canvas e digita o login) e Testar conexão.
 * Os que faltam instalar ficam num grupo recolhido, com Copiar comando e Verificar. Embaixo, "Outros motores": os
 * agentes ACP cadastrados (Editar e Remover, com Desfazer) e o cadastro de um novo, por modelo pronto ou comando livre.
 */

// ---------------- Dados ----------------

interface DadosDaAba {
  motores: readonly SituacaoDoMotor[] | null;
  erroDosMotores: string | null;
  agentes: readonly AgenteAcp[] | null;
  modelosProntos: readonly ModeloProntoDeAgente[];
  erroDosAgentes: string | null;
  /** A primeira leitura: a tela mostra o esqueleto dos cartões. */
  carregando: boolean;
  /** Verificando de novo, com os cartões na tela. */
  atualizando: boolean;
}

const DADOS_INICIAIS: DadosDaAba = {
  motores: null,
  erroDosMotores: null,
  agentes: null,
  modelosProntos: [],
  erroDosAgentes: null,
  carregando: true,
  atualizando: false,
};

function falhaDosMotores(falha: unknown): string {
  if (falha instanceof ErroDaApi && falha.status === 404) {
    return t("chatETelas.abaDosAgentes.thisServerCannotCheckEngines");
  }
  return t("chatETelas.abaDosAgentes.couldNotCheckEngines", { 0: mensagemDeErro(falha) });
}

function falhaDosAgentes(falha: unknown): string {
  if (falha instanceof ErroDaApi && falha.status === 404) {
    return t("chatETelas.abaDosAgentes.thisServerDoesNotSupport");
  }
  return t("chatETelas.abaDosAgentes.couldNotLoadOtherEngines", { 0: mensagemDeErro(falha) });
}

/** As duas listas da aba (`GET /api/motores` e `GET /api/agentes`), lidas ao abrir e de novo a pedido. */
function useDadosDaAba() {
  const [dados, setDados] = useState<DadosDaAba>(DADOS_INICIAIS);
  const [pedido, setPedido] = useState(0);

  useEffect(() => {
    let vivo = true;
    void Promise.allSettled([api.listarMotores(), api.listarAgentes()]).then(([motores, agentes]) => {
      const listaDeMotores = motores.status === "fulfilled" && Array.isArray(motores.value) ? motores.value : null;
      if (listaDeMotores !== null) {
        // O catálogo é da tela toda: os nomes novos valem mesmo com a aba já fechada.
        registrarMotores(listaDeMotores);
      }
      if (!vivo) {
        return;
      }
      const listagem =
        agentes.status === "fulfilled" && typeof agentes.value === "object" && agentes.value !== null ? agentes.value : null;
      setDados((anterior) => ({
        motores: listaDeMotores ?? anterior.motores,
        erroDosMotores:
          listaDeMotores !== null
            ? null
            : motores.status === "rejected"
              ? falhaDosMotores(motores.reason)
              : t("canvasConfiguracoes.agentes.formatoMotores"),
        agentes: listagem === null ? anterior.agentes : Array.isArray(listagem.agentes) ? listagem.agentes : [],
        modelosProntos:
          listagem !== null && Array.isArray(listagem.modelosProntos) ? listagem.modelosProntos : anterior.modelosProntos,
        erroDosAgentes:
          listagem !== null
            ? null
            : agentes.status === "rejected"
              ? falhaDosAgentes(agentes.reason)
              : t("canvasConfiguracoes.agentes.formatoAgentes"),
        carregando: false,
        atualizando: false,
      }));
    });
    return () => {
      vivo = false;
    };
  }, [pedido]);

  const recarregar = useCallback(() => {
    setDados((anterior) => ({ ...anterior, atualizando: true }));
    setPedido((atual) => atual + 1);
  }, []);

  /** Um motor verificado de novo: troca no cartão e no catálogo da tela. */
  const trocarSituacao = useCallback((situacao: SituacaoDoMotor) => {
    registrarMotor(situacao);
    setDados((anterior) => {
      const motores = anterior.motores ?? [];
      return {
        ...anterior,
        motores: motores.some((item) => item.motor === situacao.motor)
          ? motores.map((item) => (item.motor === situacao.motor ? situacao : item))
          : [...motores, situacao],
      };
    });
  }, []);

  /** O agente que o servidor acabou de devolver (cadastro, edição, desfazer) já aparece; a lista chega depois. */
  const guardarAgente = useCallback((agente: AgenteAcp) => {
    setDados((anterior) => {
      const agentes = anterior.agentes ?? [];
      return {
        ...anterior,
        agentes: agentes.some((item) => item.id === agente.id)
          ? agentes.map((item) => (item.id === agente.id ? agente : item))
          : [...agentes, agente],
      };
    });
  }, []);

  /** A remoção deu certo: o cartão sai já. */
  const tirarAgente = useCallback((id: string) => {
    setDados((anterior) => ({
      ...anterior,
      agentes: anterior.agentes?.filter((item) => item.id !== id) ?? null,
      motores: anterior.motores?.filter((item) => item.motor !== id) ?? null,
    }));
  }, []);

  return { ...dados, recarregar, trocarSituacao, guardarAgente, tirarAgente };
}

/** Um agente ACP na tela: o cadastro (para editar e remover) e a situação (do catálogo de motores). */
interface EntradaDoAgente {
  id: string;
  rotulo: string;
  agente: AgenteAcp | null;
  situacao: SituacaoDoMotor | null;
}

/** Os agentes cadastrados com a situação de cada um, pelo nome; um motor ACP sem cadastro lido aparece sem editar. */
function entradasDosAgentes(
  agentes: readonly AgenteAcp[] | null,
  motores: readonly SituacaoDoMotor[] | null,
): EntradaDoAgente[] {
  const entradas: EntradaDoAgente[] = (agentes ?? []).map((agente) => ({
    id: agente.id,
    rotulo: agente.nome,
    agente,
    situacao: motores?.find((motor) => motor.motor === agente.id) ?? null,
  }));
  for (const motor of motores ?? []) {
    if (motor.tipo === "acp" && !entradas.some((entrada) => entrada.id === motor.motor)) {
      entradas.push({ id: motor.motor, rotulo: motor.rotulo || motor.motor, agente: null, situacao: motor });
    }
  }
  return entradas.sort((a, b) => a.rotulo.localeCompare(b.rotulo, localeAtual(), { sensitivity: "base" }));
}

// ---------------- Cartão do motor ----------------

type NivelDoResultado = "info" | "ok" | "aviso" | "erro";

interface Resultado {
  nivel: NivelDoResultado;
  texto: string;
}

/** O comando de instalar dos embutidos, quando a mensagem do servidor não o traz entre parênteses. */
const COMANDO_DE_INSTALAR: Readonly<Record<string, string>> = {
  "claude-code": "npm install -g @anthropic-ai/claude-code",
  codex: "npm install -g @openai/codex",
  copilot: "npm install -g @github/copilot",
  antigravity: "irm https://antigravity.google/cli/install.ps1 | iex",
};

/** O que copiar para instalar o motor: o do cadastro, o da mensagem do servidor ou o conhecido do embutido. */
function comandoDeInstalar(situacao: SituacaoDoMotor | null, agente: AgenteAcp | null): string | null {
  const doCadastro = agente?.comoInstalar?.trim() ?? "";
  if (doCadastro !== "") {
    return doCadastro;
  }
  const daMensagem = /\(((?:npm|pnpm|yarn|pipx|pip|brew|winget|cargo) [^)]+)\)/.exec(situacao?.mensagem ?? "")?.[1];
  return daMensagem ?? (situacao === null ? null : (COMANDO_DE_INSTALAR[situacao.motor] ?? null));
}

async function copiarTexto(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

/** O resultado do teste em poucas palavras: o selo já diz o estado. */
function textoCurtoDoTeste(situacao: SituacaoDoMotor, rotulo: string): Resultado {
  switch (lerSituacaoDoMotor(situacao, rotulo).nivel) {
    case "pronto":
      return { nivel: "ok", texto: t("canvasConfiguracoes.agentes.funciona") };
    case "sem-login":
      return { nivel: "aviso", texto: t("canvasConfiguracoes.agentes.faltaEntrar") };
    case "instalado":
      return { nivel: "aviso", texto: t("chatETelas.abaDosAgentes.engineRespondedCouldNotConfirm") };
    case "nao-instalado":
      return { nivel: "aviso", texto: t("chatETelas.abaDosAgentes.notInstalledOnThisComputer") };
    default:
      return { nivel: "aviso", texto: t("chatETelas.abaDosAgentes.noResponseCheckWhetherYou") };
  }
}

/** A seta dos grupos recolhidos: aponta para a direita e gira para baixo quando o grupo abre (só CSS). */
function IconeDoGrupo() {
  return (
    <svg className="seta-do-grupo" width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="m6 3.5 4.5 4.5L6 12.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconeMais() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

interface PropsDoCartao {
  motor: string;
  rotulo: string;
  tipo: TipoDeMotor;
  situacao: SituacaoDoMotor | null;
  /** Só nos agentes cadastrados: habilita Editar e Remover. */
  agente: AgenteAcp | null;
  /** A posição na lista: a entrada dos cartões vem escalonada. */
  ordem: number;
  shells: AcoesDosShells | null;
  idDoEditar: string;
  editando: boolean;
  aoVerificar: (situacao: SituacaoDoMotor) => void;
  aoEditar: (agente: AgenteAcp) => void;
  /** `eraPadrao`: o agente era o motor padrão dos novos orquestradores (a preferência volta para Automático). */
  aoRemovido: (agente: AgenteAcp, eraPadrao: boolean) => Promise<void>;
  /** O que vai dentro do cartão, embaixo das ações (as contas, no do Claude Code). */
  children?: ReactNode;
}

/** Se o motor é o padrão dos novos orquestradores (`motorPadrao` das preferências); sem como saber, não é. */
async function ehOMotorPadrao(motor: string): Promise<boolean> {
  try {
    return (await api.lerPreferencias()).motorPadrao === motor;
  } catch {
    return false;
  }
}

function CartaoDoMotor({
  motor,
  rotulo,
  tipo,
  situacao,
  agente,
  ordem,
  shells,
  idDoEditar,
  editando,
  aoVerificar,
  aoEditar,
  aoRemovido,
  children,
}: PropsDoCartao) {
  const id = useId();
  const [testando, setTestando] = useState(false);
  const [entrando, setEntrando] = useState(false);
  const [removendo, setRemovendo] = useState(false);
  /** O agente é o motor padrão: o primeiro Remover só avisa, e o segundo confirma. */
  const [confirmandoRemocao, setConfirmandoRemocao] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const leitura = lerSituacaoDoMotor(situacao, rotulo, agente?.comoInstalar ?? null);
  const comandoDeLogin = (situacao?.comandoDeLogin ?? agente?.comoEntrar ?? "").trim();
  const podeEntrar = comandoDeLogin !== "" && (situacao === null || situacao.instalado);
  // Sem nada instalado (ou sem verificação), "Testar conexão" não resolve: o cartão oferece Copiar comando e Verificar.
  const semInstalar = leitura.nivel === "nao-instalado" || leitura.nivel === "desconhecido";
  const comandoParaCopiar = leitura.nivel === "nao-instalado" ? comandoDeInstalar(situacao, agente) : null;
  const detalhes = [
    textoDaVersao(situacao?.versao ?? null),
    situacao?.caminho ?? (agente === null ? null : linhaDeComando(agente)),
  ].filter((parte): parte is string => parte !== null && parte !== "");

  const testar = async () => {
    if (testando) {
      return;
    }
    setTestando(true);
    setResultado({ nivel: "info", texto: semInstalar ? "Verificando…" : "Testando…" });
    try {
      const nova = await api.testarMotor(motor);
      aoVerificar(nova);
      setResultado(textoCurtoDoTeste(nova, rotulo));
    } catch (falha) {
      setResultado({
        nivel: "erro",
        texto:
          falha instanceof ErroDaApi && falha.status === 404
            ? t("canvasConfiguracoes.agentes.naoExisteMais")
            : t("canvasConfiguracoes.agentes.naoTestou", { motivo: mensagemDeErro(falha) }),
      });
    } finally {
      setTestando(false);
    }
  };

  /** No app desktop, o Codex entra sem terminal (o app abre o navegador); falhou, o terminal fica de alternativa. */
  const entrarSemTerminal = async (): Promise<boolean> => {
    setEntrando(true);
    setResultado({ nivel: "info", texto: t("canvasConfiguracoes.agentes.abrimosONavegador", { motor: rotulo }) });
    try {
      await entrarNoMotor("codex");
      setResultado({ nivel: "ok", texto: t("canvasConfiguracoes.agentes.conectadoAo", { motor: rotulo }) });
      setEntrando(false);
      await testar();
      return true;
    } catch (falha) {
      const motivo = falha instanceof Error ? falha.message : String(falha);
      if (falha instanceof ErroDosMotoresDoComputador && (falha.codigo === "cancelado" || falha.codigo === "sem-assinatura")) {
        setResultado({ nivel: "aviso", texto: motivo });
        return true;
      }
      setResultado({ nivel: "aviso", texto: t("canvasConfiguracoes.agentes.terminalComoAlternativa", { motivo }) });
      return false;
    } finally {
      setEntrando(false);
    }
  };

  const copiar = async () => {
    if (comandoParaCopiar !== null) {
      setResultado(
        (await copiarTexto(comandoParaCopiar))
          ? { nivel: "ok", texto: t("canvasConfiguracoes.agentes.copiado") }
          : { nivel: "aviso", texto: t("canvasConfiguracoes.agentes.naoCopiou") },
      );
    }
  };

  const entrar = async () => {
    if (entrando || comandoDeLogin === "") {
      return;
    }
    if (motor === "codex" && motoresDoComputadorDisponiveis() && (await entrarSemTerminal())) {
      return;
    }
    if (shells === null) {
      setResultado({ nivel: "info", texto: t("canvasConfiguracoes.agentes.rode", { comando: comandoDeLogin }) });
      return;
    }
    setEntrando(true);
    try {
      // O terminal abre na pasta dos projetos: o login não depende de pasta.
      const { raiz } = await api.listarPastas();
      shells.abrirShell({ pasta: raiz }, { comandoInicial: comandoDeLogin });
      setResultado({ nivel: "info", texto: t("canvasConfiguracoes.agentes.terminalAberto", { comando: comandoDeLogin }) });
    } catch (falha) {
      setResultado({ nivel: "erro", texto: t("canvasConfiguracoes.agentes.naoAbriuTerminal", { motivo: mensagemDeErro(falha) }) });
    } finally {
      setEntrando(false);
    }
  };

  const remover = async () => {
    if (agente === null || removendo) {
      return;
    }
    setRemovendo(true);
    setResultado(null);
    const eraPadrao = await ehOMotorPadrao(agente.id);
    if (eraPadrao && !confirmandoRemocao) {
      setConfirmandoRemocao(true);
      setResultado({ nivel: "aviso", texto: t("canvasConfiguracoes.agentes.eOPadrao") });
      setRemovendo(false);
      return;
    }
    try {
      await api.removerAgente(agente.id);
    } catch (falha) {
      // 404: já não estava lá; para a tela, removido.
      if (!(falha instanceof ErroDaApi && falha.status === 404)) {
        setResultado(
          falha instanceof ErroDaApi && falha.status === 409
            ? { nivel: "aviso", texto: mensagemDeErro(falha) }
            : { nivel: "erro", texto: t("canvasConfiguracoes.agentes.naoRemoveu", { motivo: mensagemDeErro(falha) }) },
        );
        setConfirmandoRemocao(false);
        setRemovendo(false);
        return;
      }
    }
    await aoRemovido(agente, eraPadrao);
  };

  const cancelarRemocao = () => {
    setConfirmandoRemocao(false);
    setResultado(null);
  };

  // Pronto, o selo já diz tudo: a frase de orientação só aparece quando há algo a fazer.
  const orientacao = leitura.nivel === "pronto" ? null : (comandoParaCopiar ?? leitura.orientacao);

  return (
    <article
      className={`cartao-do-motor cartao-do-motor-${leitura.nivel}`}
      aria-labelledby={`${id}-nome`}
      aria-describedby={orientacao === null ? undefined : `${id}-orientacao`}
      aria-busy={testando}
      data-motor={motor}
      style={{ "--ordem": ordem } as CSSProperties}
    >
      <div className="cartao-do-motor-sigla" aria-hidden="true">
        {siglaDoMotor(rotulo)}
      </div>
      <div className="cartao-do-motor-corpo">
        <div className="cartao-do-motor-topo">
          <h4 id={`${id}-nome`}>{rotulo}</h4>
          {tipo === "acp" && <span className="chip">ACP</span>}
          <span className="selo-do-motor">
            <i aria-hidden="true" />
            {leitura.selo}
          </span>
        </div>
        {detalhes.length > 0 && (
          <p className="cartao-do-motor-detalhe mono" title={detalhes.join(" · ")}>
            {detalhes.join(" · ")}
          </p>
        )}
        {orientacao !== null && (
          <p
            id={`${id}-orientacao`}
            className={`cartao-do-motor-orientacao${comandoParaCopiar === null ? "" : " mono"}`}
            title={orientacao}
          >
            {orientacao}
          </p>
        )}
        <div className="cartao-do-motor-acoes">
          {podeEntrar && (
            <button
              type="button"
              className={`btn btn-sm ${leitura.nivel === "sem-login" ? "btn-cta" : "btn-outline"}`}
              aria-label={t("canvasConfiguracoes.agentes.entrarAria", { motor: rotulo })}
              title={
                motor === "codex" && motoresDoComputadorDisponiveis()
                  ? t("canvasConfiguracoes.agentes.entrarNoNavegadorDica")
                  : t("canvasConfiguracoes.agentes.entrarDica", { comando: comandoDeLogin })
              }
              aria-busy={entrando}
              disabled={entrando}
              onClick={() => void entrar()}
            >
              {entrando ? "Abrindo…" : t("canvasConfiguracoes.agentes.entrar")}
            </button>
          )}
          {comandoParaCopiar !== null && (
            <button
              type="button"
              className="btn btn-sm btn-outline"
              aria-label={t("canvasConfiguracoes.agentes.copiarInstalarAria", { motor: rotulo })}
              onClick={() => void copiar()}
            >
              {t("canvasConfiguracoes.agentes.copiarComando")}
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-outline"
            aria-label={semInstalar ? t("canvasConfiguracoes.agentes.verificarAria", { motor: rotulo }) : t("canvasConfiguracoes.agentes.testarAria", { motor: rotulo })}
            title={t("canvasConfiguracoes.agentes.verificaSemCota")}
            disabled={testando}
            onClick={() => void testar()}
          >
            {testando ? (semInstalar ? t("canvasConfiguracoes.agentes.verificando") : t("canvasConfiguracoes.agentes.testando")) : semInstalar ? t("canvasConfiguracoes.agentes.verificar") : t("canvasConfiguracoes.agentes.testarConexao")}
          </button>
          {agente !== null && (
            <>
              <span className="cartao-do-motor-respiro" aria-hidden="true" />
              {confirmandoRemocao ? (
                <button type="button" className="btn btn-sm btn-ghost" disabled={removendo} onClick={cancelarRemocao}>
                  {t("canvasConfiguracoes.integracoes.cancelar")}
                </button>
              ) : (
                <button
                  id={idDoEditar}
                  type="button"
                  className="btn btn-sm btn-ghost"
                  aria-label={t("canvasConfiguracoes.agentes.editarAria", { motor: rotulo })}
                  aria-expanded={editando}
                  onClick={() => aoEditar(agente)}
                >
                  {t("canvasConfiguracoes.agentes.editar")}
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-danger"
                aria-label={confirmandoRemocao ? t("canvasConfiguracoes.agentes.confirmarRemocaoAria", { motor: rotulo }) : t("canvasConfiguracoes.agentes.removerAria", { motor: rotulo })}
                aria-busy={removendo}
                disabled={removendo}
                onClick={() => void remover()}
              >
                {removendo ? "Removendo…" : t("canvasConfiguracoes.agentes.remover")}
              </button>
            </>
          )}
        </div>
        {/* Sempre na página: o leitor de tela anuncia o que muda aqui (o teste, o Entrar, a recusa da remoção). */}
        <p
          className={`cartao-do-motor-resultado${resultado === null ? "" : ` cartao-do-motor-resultado-${resultado.nivel}`}`}
          role="status"
          aria-live="polite"
        >
          {resultado?.texto}
        </p>
        {children}
      </div>
    </article>
  );
}

/** Um motor embutido que falta instalar: uma linha no grupo "Para instalar", com Copiar comando e Verificar. */
function LinhaParaInstalar({ situacao, aoVerificar }: { situacao: SituacaoDoMotor; aoVerificar: (situacao: SituacaoDoMotor) => void }) {
  const id = useId();
  const rotulo = situacao.rotulo || situacao.motor;
  const comando = comandoDeInstalar(situacao, null);
  const [verificando, setVerificando] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const copiar = async () => {
    if (comando !== null) {
      setResultado(
        (await copiarTexto(comando))
          ? { nivel: "ok", texto: t("canvasConfiguracoes.agentes.copiado") }
          : { nivel: "aviso", texto: t("canvasConfiguracoes.agentes.naoCopiou") },
      );
    }
  };

  const verificar = async () => {
    if (verificando) {
      return;
    }
    setVerificando(true);
    setResultado({ nivel: "info", texto: "Verificando…" });
    try {
      const nova = await api.testarMotor(situacao.motor);
      // Instalado, o motor sobe para os prontos e esta linha sai; senão, a linha diz que ainda falta.
      setResultado(nova.instalado ? null : { nivel: "aviso", texto: t("canvasConfiguracoes.agentes.naoInstalado") });
      aoVerificar(nova);
    } catch (falha) {
      setResultado({ nivel: "erro", texto: t("canvasConfiguracoes.agentes.naoVerificou", { motivo: mensagemDeErro(falha) }) });
    } finally {
      setVerificando(false);
    }
  };

  const linha = comando ?? lerSituacaoDoMotor(situacao, rotulo).orientacao;
  return (
    <article className="linha-para-instalar" aria-labelledby={`${id}-nome`} aria-busy={verificando} data-motor={situacao.motor}>
      <span className="cartao-do-motor-sigla" aria-hidden="true">
        {siglaDoMotor(rotulo)}
      </span>
      <div className="linha-para-instalar-texto">
        <b id={`${id}-nome`}>{rotulo}</b>
        <span className={comando === null ? undefined : "mono"} title={linha}>
          {linha}
        </span>
      </div>
      <div className="linha-para-instalar-acoes">
        {comando !== null && (
          <button
            type="button"
            className="btn btn-sm btn-outline"
            aria-label={t("canvasConfiguracoes.agentes.copiarInstalarAria", { motor: rotulo })}
            onClick={() => void copiar()}
          >
            {t("canvasConfiguracoes.agentes.copiarComando")}
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          aria-label={t("canvasConfiguracoes.agentes.verificarAria", { motor: rotulo })}
          aria-busy={verificando}
          disabled={verificando}
          onClick={() => void verificar()}
        >
          {verificando ? "Verificando…" : t("canvasConfiguracoes.agentes.verificar")}
        </button>
      </div>
      <p
        className={`cartao-do-motor-resultado${resultado === null ? "" : ` cartao-do-motor-resultado-${resultado.nivel}`}`}
        role="status"
        aria-live="polite"
      >
        {resultado?.texto}
      </p>
    </article>
  );
}

/** A forma dos cartões enquanto a primeira leitura não chega. */
function EsqueletoDosCartoes({ quantidade, rotulo }: { quantidade: number; rotulo: string }) {
  return (
    <div className="lista-de-motores" role="status" aria-label={rotulo}>
      <span className="sr-only">{rotulo}</span>
      {Array.from({ length: quantidade }, (_, indice) => (
        <div key={indice} className="cartao-do-motor cartao-do-motor-esqueleto" aria-hidden="true">
          <span className="cartao-do-motor-sigla" />
          <span className="cartao-do-motor-corpo">
            <i />
            <i />
            <i />
          </span>
        </div>
      ))}
    </div>
  );
}

// ---------------- Formulário do agente ----------------

interface PropsDoCampo {
  id: string;
  campo: keyof RascunhoDoAgente;
  rotulo: string;
  valor: string;
  ajuda?: string;
  erro?: string;
  obrigatorio?: boolean;
  largo?: boolean;
  mono?: boolean;
  placeholder?: string;
  maxLength?: number;
  registrar?: (elemento: HTMLInputElement | null) => void;
  aoMudar: (campo: keyof RascunhoDoAgente, valor: string) => void;
  aoSair?: () => void;
}

function CampoDoFormulario({
  id,
  campo,
  rotulo,
  valor,
  ajuda,
  erro,
  obrigatorio = false,
  largo = false,
  mono = false,
  placeholder,
  maxLength,
  registrar,
  aoMudar,
  aoSair,
}: PropsDoCampo) {
  const descricao = [ajuda === undefined ? null : `${id}-ajuda`, erro === undefined ? null : `${id}-erro`]
    .filter((parte) => parte !== null)
    .join(" ");
  return (
    <div className={`field${largo ? " campo-largo" : ""}`}>
      <label className="label" htmlFor={id}>
        {rotulo}
        {obrigatorio && <span className="campo-obrigatorio"> {t("canvasConfiguracoes.agentes.obrigatorio")}</span>}
      </label>
      <input
        ref={registrar}
        id={id}
        className={`input campo-escuro${mono ? " campo-mono" : ""}`}
        value={valor}
        placeholder={placeholder}
        maxLength={maxLength}
        spellCheck={false}
        autoComplete="off"
        aria-required={obrigatorio}
        aria-invalid={erro !== undefined}
        aria-describedby={descricao === "" ? undefined : descricao}
        onChange={(evento) => aoMudar(campo, evento.target.value)}
        onBlur={aoSair}
      />
      {ajuda !== undefined && (
        <span id={`${id}-ajuda`} className="hint">
          {ajuda}
        </span>
      )}
      {erro !== undefined && (
        <span id={`${id}-erro`} className="hint-error">
          {erro}
        </span>
      )}
    </div>
  );
}

interface PropsDoFormulario {
  modo: "novo" | "editar";
  inicial: RascunhoDoAgente;
  modelosProntos: readonly ModeloProntoDeAgente[];
  /** Os nomes dos outros motores: o nome do agente não pode repetir nenhum. */
  nomesEmUso: readonly string[];
  /** Lança em caso de recusa: o formulário mostra a mensagem e continua aberto. */
  aoSalvar: (dados: DadosDoAgenteAcp) => Promise<void>;
  aoCancelar: () => void;
}

function FormularioDoAgente({ modo, inicial, modelosProntos, nomesEmUso, aoSalvar, aoCancelar }: PropsDoFormulario) {
  const id = useId();
  const formulario = useRef<HTMLFormElement>(null);
  const campos = useRef(new Map<CampoDoAgente, HTMLInputElement>());
  const [rascunho, setRascunho] = useState(inicial);
  const [tocados, setTocados] = useState<ReadonlySet<CampoDoAgente>>(() => new Set());
  const [enviou, setEnviou] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erroDoServidor, setErroDoServidor] = useState<string | null>(null);
  const alertaDoServidor = useRef<HTMLParagraphElement>(null);

  // Ao abrir, o foco vai ao primeiro campo (a escolha da origem, no cadastro).
  useEffect(() => {
    formulario.current?.querySelector<HTMLInputElement>("input")?.focus();
  }, []);

  // A recusa do servidor fica embaixo do formulário: enviada com Enter num campo do topo, ficaria fora da vista.
  useEffect(() => {
    if (erroDoServidor !== null) {
      alertaDoServidor.current?.scrollIntoView?.({ block: "nearest" });
      alertaDoServidor.current?.focus({ preventScroll: true });
    }
  }, [erroDoServidor]);

  const erros = validarAgente(rascunho, nomesEmUso);
  const erroVisivel = (campo: CampoDoAgente) => (enviou || tocados.has(campo) ? erros[campo] : undefined);
  const modelo = modelosProntos.find((item) => item.chave === rascunho.modeloPronto) ?? null;
  const escolhendoModelo = modo === "novo" && rascunho.origem === "modelo";
  const faltaModelo = escolhendoModelo && modelo === null;

  const mudar = (campo: keyof RascunhoDoAgente, valor: string) => {
    setRascunho((anterior) => ({ ...anterior, [campo]: valor }));
    setErroDoServidor(null);
  };
  const tocar = (campo: CampoDoAgente) => () => setTocados((anteriores) => new Set(anteriores).add(campo));
  const registrar = (campo: CampoDoAgente) => (elemento: HTMLInputElement | null) => {
    if (elemento === null) {
      campos.current.delete(campo);
    } else {
      campos.current.set(campo, elemento);
    }
  };

  const escolherOrigem = (origem: OrigemDoAgente) => {
    setRascunho((anterior) => (origem === "livre" ? { ...anterior, origem, modeloPronto: null } : { ...anterior, origem }));
    setErroDoServidor(null);
  };

  const enviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (salvando) {
      return;
    }
    setEnviou(true);
    if (faltaModelo) {
      formulario.current?.querySelector<HTMLInputElement>('input[name$="-modelo"]')?.focus();
      return;
    }
    if (temErros(erros)) {
      const primeiro = CAMPOS_DO_AGENTE.find((campo) => erros[campo] !== undefined);
      if (primeiro !== undefined) {
        campos.current.get(primeiro)?.focus();
      }
      return;
    }
    setSalvando(true);
    setErroDoServidor(null);
    try {
      await aoSalvar(dadosDoRascunho(rascunho));
    } catch (falha) {
      setErroDoServidor(mensagemDeErro(falha));
      setSalvando(false);
    }
  };

  // Esc fecha só o formulário (não o painel das Configurações).
  const aoTeclar = (evento: EventoDeTeclado<HTMLFormElement>) => {
    if (evento.key === "Escape" && !salvando) {
      evento.preventDefault();
      evento.stopPropagation();
      aoCancelar();
    }
  };

  const titulo = modo === "novo" ? t("canvasConfiguracoes.agentes.adicionarMotor") : t("canvasConfiguracoes.agentes.editarAria", { motor: inicial.nome });

  return (
    <form
      ref={formulario}
      className="formulario-do-agente surgir surgir-do-topo"
      aria-labelledby={`${id}-titulo`}
      noValidate
      onSubmit={(evento) => void enviar(evento)}
      onKeyDown={aoTeclar}
    >
      <h4 id={`${id}-titulo`}>{titulo}</h4>

      {modo === "novo" && modelosProntos.length > 0 && (
        <fieldset className="origem-do-agente">
          <legend className="sr-only">{t("canvasConfiguracoes.agentes.deOndeVem")}</legend>
          <div className="segmentado">
            {(
              [
                { origem: "modelo", rotulo: t("canvasConfiguracoes.agentes.modeloPronto"), dica: t("canvasConfiguracoes.agentes.preencheTudo") },
                { origem: "livre", rotulo: t("canvasConfiguracoes.agentes.comandoLivre"), dica: t("canvasConfiguracoes.agentes.qualquerCli") },
              ] as const
            ).map((opcao) => (
              <label key={opcao.origem}>
                <input
                  type="radio"
                  name={`${id}-origem`}
                  value={opcao.origem}
                  checked={rascunho.origem === opcao.origem}
                  onChange={() => escolherOrigem(opcao.origem)}
                />
                <span className="text-[12.5px] font-medium">{opcao.rotulo}</span>
                <span className="text-support">{opcao.dica}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {escolhendoModelo && (
        <fieldset className="modelos-prontos-do-agente" aria-describedby={faltaModelo && enviou ? `${id}-falta-modelo` : undefined}>
          <legend className="label">{t("canvasConfiguracoes.agentes.escolhaAgente")}</legend>
          <div className="modelos-prontos">
            {modelosProntos.map((item) => (
              <label key={item.chave} className="modelo-pronto">
                <input
                  type="radio"
                  name={`${id}-modelo`}
                  value={item.chave}
                  checked={rascunho.modeloPronto === item.chave}
                  onChange={() => {
                    setRascunho(rascunhoDoModeloPronto(item));
                    setErroDoServidor(null);
                  }}
                />
                <b>{item.nome}</b>
                <span>{linhaDeComando(item)}</span>
              </label>
            ))}
          </div>
          {faltaModelo && enviou && (
            <span id={`${id}-falta-modelo`} className="hint-error">
              {t("canvasConfiguracoes.agentes.escolhaOuLivre")}
            </span>
          )}
        </fieldset>
      )}

      {modelo !== null && escolhendoModelo && (
        <p className="hint nota-do-modelo-pronto">
          {t("canvasConfiguracoes.agentes.preenchidoComModelo", { nome: modelo.nome })}{" "}
          <a href={modelo.site} target="_blank" rel="noreferrer noopener" className="link-do-agente">
            {t("canvasConfiguracoes.agentes.siteDo", { nome: modelo.nome })} <IconeAbrirFora tamanho={12} className="link-do-agente-icone" />
            <span className="sr-only"> {t("canvasConfiguracoes.agentes.externo")}</span>
          </a>
        </p>
      )}

      {!faltaModelo && (
        <div className="campos-do-agente">
          <CampoDoFormulario
            id={`${id}-nome`}
            campo="nome"
            rotulo={t("canvasConfiguracoes.agentes.nome")}
            valor={rascunho.nome}
            obrigatorio
            maxLength={LIMITE_DO_NOME_DO_AGENTE + 20}
            placeholder={t("canvasConfiguracoes.agentes.exQwenCode")}
            ajuda={t("canvasConfiguracoes.agentes.ajudaNome")}
            erro={erroVisivel("nome")}
            registrar={registrar("nome")}
            aoMudar={mudar}
            aoSair={tocar("nome")}
          />
          <CampoDoFormulario
            id={`${id}-comando`}
            campo="comando"
            rotulo={t("canvasConfiguracoes.agentes.comando")}
            valor={rascunho.comando}
            obrigatorio
            mono
            placeholder={t("canvasConfiguracoes.agentes.exComando")}
            ajuda={t("canvasConfiguracoes.agentes.ajudaPrograma")}
            erro={erroVisivel("comando")}
            registrar={registrar("comando")}
            aoMudar={mudar}
            aoSair={tocar("comando")}
          />
          <CampoDoFormulario
            id={`${id}-argumentos`}
            campo="argumentos"
            rotulo={t("canvasConfiguracoes.agentes.argumentos")}
            valor={rascunho.argumentos}
            largo
            mono
            placeholder={t("canvasConfiguracoes.agentes.exArgumentos")}
            ajuda={t("canvasConfiguracoes.agentes.ajudaArgumentos")}
            erro={erroVisivel("argumentos")}
            registrar={registrar("argumentos")}
            aoMudar={mudar}
            aoSair={tocar("argumentos")}
          />
          <CampoDoFormulario
            id={`${id}-instalar`}
            campo="comoInstalar"
            rotulo={t("canvasConfiguracoes.agentes.instalar")}
            valor={rascunho.comoInstalar}
            mono
            placeholder={t("canvasConfiguracoes.agentes.exInstalar")}
            ajuda={t("canvasConfiguracoes.agentes.ajudaInstalar")}
            aoMudar={mudar}
          />
          <CampoDoFormulario
            id={`${id}-entrar`}
            campo="comoEntrar"
            rotulo={t("canvasConfiguracoes.agentes.login")}
            valor={rascunho.comoEntrar}
            mono
            placeholder={t("canvasConfiguracoes.agentes.exComando")}
            ajuda={t("canvasConfiguracoes.agentes.ajudaLogin")}
            erro={erroVisivel("comoEntrar")}
            registrar={registrar("comoEntrar")}
            aoMudar={mudar}
            aoSair={tocar("comoEntrar")}
          />
        </div>
      )}

      <p className="alert alert-warning aviso-de-seguranca-do-agente">{AVISO_DE_SEGURANCA_DO_AGENTE}</p>

      {erroDoServidor !== null && (
        <p ref={alertaDoServidor} className="alert alert-error" role="alert" tabIndex={-1}>
          {erroDoServidor}
        </p>
      )}

      <div className="formulario-do-agente-acoes">
        <button type="button" className="btn btn-sm btn-ghost" disabled={salvando} onClick={aoCancelar}>
          {t("canvasConfiguracoes.integracoes.cancelar")}
        </button>
        <button type="submit" className="btn btn-sm btn-cta" disabled={salvando} aria-busy={salvando}>
          {salvando ? t("canvasConfiguracoes.padroes.salvando") : modo === "novo" ? t("canvasConfiguracoes.agentes.adicionarAgente") : t("canvasConfiguracoes.agentes.salvarAlteracoes")}
        </button>
      </div>
    </form>
  );
}

// ---------------- A aba ----------------

type Edicao = { tipo: "novo" } | { tipo: "editar"; agente: AgenteAcp };

/** O recado da seção dos agentes: o que acabou de acontecer e, depois de uma remoção, o Desfazer. */
interface Faixa {
  nivel: "ok" | "erro";
  texto: string;
  desfazer?: AgenteAcp;
  /** O agente removido era o motor padrão: o Desfazer o devolve à preferência. */
  eraPadrao?: boolean;
}

export function AbaDosAgentes() {
  const dados = useDadosDaAba();
  const { recarregar, trocarSituacao, guardarAgente, tirarAgente } = dados;
  const shells = useAcoesDosShellsSeHouver();
  const id = useId();
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [faixa, setFaixa] = useState<Faixa | null>(null);
  const [desfazendo, setDesfazendo] = useState(false);
  const [focar, setFocar] = useState<string | null>(null);
  const idDoAdicionar = `${id}-adicionar`;
  const idDoEditar = (agenteId: string) => `${id}-editar-${agenteId}`;

  // Depois de fechar o formulário ou remover, o foco volta a quem fez sentido (o Editar do cartão, o Adicionar).
  useEffect(() => {
    if (focar !== null) {
      document.getElementById(focar)?.focus();
      setFocar(null);
    }
  }, [focar]);

  const agentes = entradasDosAgentes(dados.agentes, dados.motores);
  const embutidos = (dados.motores ?? []).filter(
    (motor) => motor.tipo !== "acp" && !agentes.some((entrada) => entrada.id === motor.motor),
  );
  const cadastroDisponivel = dados.agentes !== null;

  /** Os nomes que o agente não pode repetir: os dos outros motores e agentes (menos o que está sendo editado). */
  const nomesEmUso = (exceto: AgenteAcp | null): string[] => [
    ...motoresDoCatalogo()
      .filter((item) => item.motor !== exceto?.id)
      .map((item) => item.rotulo),
    ...(dados.agentes ?? []).filter((item) => item.id !== exceto?.id).map((item) => item.nome),
  ];

  const fecharFormulario = () => {
    const atual = edicao;
    setEdicao(null);
    setFocar(atual?.tipo === "editar" ? idDoEditar(atual.agente.id) : idDoAdicionar);
  };

  const salvar = async (corpo: DadosDoAgenteAcp) => {
    const editado = edicao?.tipo === "editar" ? edicao.agente : null;
    const salvo = editado === null ? await api.cadastrarAgente(corpo) : await api.alterarAgente(editado.id, corpo);
    guardarAgente(salvo);
    setEdicao(null);
    setFaixa({
      nivel: "ok",
      texto: t(editado === null ? "canvasConfiguracoes.agentes.adicionadoTeste" : "canvasConfiguracoes.agentes.salvoTeste", { nome: salvo.nome }),
    });
    setFocar(idDoEditar(salvo.id));
    recarregar();
  };

  const aoRemovido = async (agente: AgenteAcp, eraPadrao: boolean) => {
    // Era o motor padrão: a preferência volta para o Automático, para não apontar para um motor que não existe.
    let doPadrao = "";
    if (eraPadrao) {
      try {
        await api.alterarPreferencias({ motorPadrao: null });
        doPadrao = t("canvasConfiguracoes.agentes.padraoVoltouAuto");
      } catch (falha) {
        doPadrao = t("canvasConfiguracoes.agentes.naoVoltouAuto", { motivo: mensagemDeErro(falha) });
      }
    }
    tirarAgente(agente.id);
    if (edicao?.tipo === "editar" && edicao.agente.id === agente.id) {
      setEdicao(null);
    }
    setFaixa({ nivel: "ok", texto: `${t("canvasConfiguracoes.agentes.removido", { nome: agente.nome })}${doPadrao}`, desfazer: agente, eraPadrao });
    setFocar(`${id}-desfazer`);
    recarregar();
  };

  /** Cadastra de novo com o mesmo id e, se ele era o motor padrão, devolve a preferência. */
  const desfazer = async (agente: AgenteAcp, eraPadrao: boolean) => {
    setDesfazendo(true);
    try {
      const devolvido = await api.cadastrarAgente(dadosDoAgente(agente));
      guardarAgente(devolvido);
      let doPadrao = "";
      if (eraPadrao) {
        try {
          await api.alterarPreferencias({ motorPadrao: devolvido.id });
          doPadrao = t("canvasConfiguracoes.agentes.deNovoPadrao");
        } catch (falha) {
          doPadrao = t("canvasConfiguracoes.agentes.naoVoltouPadrao", { motivo: mensagemDeErro(falha) });
        }
      }
      setFaixa({ nivel: "ok", texto: `${t("canvasConfiguracoes.agentes.voltou", { nome: devolvido.nome })}${doPadrao}` });
      setFocar(idDoEditar(devolvido.id));
      recarregar();
    } catch (falha) {
      setFaixa({
        nivel: "erro",
        texto: t("canvasConfiguracoes.agentes.naoTrouxe", { nome: agente.nome, motivo: mensagemDeErro(falha) }),
        desfazer: agente,
        eraPadrao,
      });
    } finally {
      setDesfazendo(false);
    }
  };

  const cartao = (
    entrada: { motor: string; rotulo: string; tipo: TipoDeMotor; situacao: SituacaoDoMotor | null; agente: AgenteAcp | null },
    ordem: number,
    dentro?: ReactNode,
  ) => (
    <CartaoDoMotor
      motor={entrada.motor}
      rotulo={entrada.rotulo}
      tipo={entrada.tipo}
      situacao={entrada.situacao}
      agente={entrada.agente}
      ordem={ordem}
      shells={shells}
      idDoEditar={idDoEditar(entrada.motor)}
      editando={edicao?.tipo === "editar" && edicao.agente.id === entrada.motor}
      aoVerificar={trocarSituacao}
      aoEditar={(agente) => {
        setFaixa(null);
        setEdicao({ tipo: "editar", agente });
      }}
      aoRemovido={aoRemovido}
    >
      {dentro}
    </CartaoDoMotor>
  );

  const prontos = embutidos.filter((motor) => motor.instalado);
  const paraInstalar = embutidos.filter((motor) => !motor.instalado);

  const botaoDeAdicionar = (
    <button
      id={idDoAdicionar}
      type="button"
      className="btn btn-sm btn-outline botao-de-adicionar-agente"
      onClick={() => {
        setFaixa(null);
        setEdicao({ tipo: "novo" });
      }}
    >
      <IconeMais />
      {t("canvasConfiguracoes.agentes.adicionarMotor")}
    </button>
  );

  return (
    <div className="agentes-de-ia">
      <div className="agentes-de-ia-cabecalho">
        <h3 className="cfgapp-titulo" id={`${id}-prontos`}>
          {t("canvasConfiguracoes.agentes.prontosParaUsar")}
        </h3>
        {!dados.carregando && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-busy={dados.atualizando}
            disabled={dados.atualizando}
            onClick={recarregar}
          >
            {dados.atualizando ? "Verificando…" : t("canvasConfiguracoes.agentes.rever")}
          </button>
        )}
      </div>
      {dados.carregando ? (
        <EsqueletoDosCartoes quantidade={3} rotulo={t("chatETelas.abaDosAgentes.checkingEngines")} />
      ) : dados.motores === null ? (
        <div className="alert alert-error agentes-de-ia-falha" role="alert">
          <span>{dados.erroDosMotores ?? t("canvasConfiguracoes.agentes.naoVerificouMotores")}</span>
          <button type="button" className="btn btn-sm btn-outline" onClick={recarregar} disabled={dados.atualizando}>
            {t("canvasConfiguracoes.app.tentarDeNovo")}
          </button>
        </div>
      ) : (
        <>
          {dados.erroDosMotores !== null && (
            <div className="alert alert-warning agentes-de-ia-falha" role="alert" title={dados.erroDosMotores}>
              <span>{t("canvasConfiguracoes.agentes.naoVerificouAgora")}</span>
              <button type="button" className="btn btn-sm btn-outline" onClick={recarregar} disabled={dados.atualizando}>
                {t("canvasConfiguracoes.app.tentarDeNovo")}
              </button>
            </div>
          )}
          {prontos.length === 0 ? (
            <p className="agentes-de-ia-vazio">{t("canvasConfiguracoes.agentes.nenhumInstalado")}</p>
          ) : (
            <ul className="lista-de-motores" aria-labelledby={`${id}-prontos`}>
              {prontos.map((situacao, indice) => (
                <li key={situacao.motor}>
                  {cartao(
                    { motor: situacao.motor, rotulo: situacao.rotulo || situacao.motor, tipo: "embutido", situacao, agente: null },
                    indice,
                    situacao.motor === "claude-code" ? <SecaoContasDoClaude /> : undefined,
                  )}
                </li>
              ))}
            </ul>
          )}
          {paraInstalar.length > 0 && (
            <details className="grupo-para-instalar">
              <summary>
                <IconeDoGrupo />
                <span id={`${id}-instalar`}>{t("canvasConfiguracoes.agentes.paraInstalar")}</span>
                <span className="chip">{paraInstalar.length}</span>
              </summary>
              <ul className="lista-para-instalar" aria-labelledby={`${id}-instalar`}>
                {paraInstalar.map((situacao) => (
                  <li key={situacao.motor}>
                    <LinhaParaInstalar situacao={situacao} aoVerificar={trocarSituacao} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      <div className="agentes-de-ia-cabecalho">
        <h3 className="cfgapp-titulo" id={`${id}-agentes`}>
          {t("canvasConfiguracoes.agentes.outrosMotores")}
        </h3>
        <Dica sobre={t("canvasConfiguracoes.agentes.outrosMotores")} titulo={t("canvasConfiguracoes.agentes.motoresPorAcp")}>
          {t("canvasConfiguracoes.agentes.acpExplicacao")}
        </Dica>
      </div>
      {dados.carregando ? (
        <EsqueletoDosCartoes quantidade={1} rotulo={t("chatETelas.abaDosAgentes.loadingOtherEngines")} />
      ) : (
        <>
          {dados.erroDosAgentes !== null && (
            <div className="alert alert-error agentes-de-ia-falha" role="alert">
              <span>{dados.erroDosAgentes}</span>
              <button type="button" className="btn btn-sm btn-outline" onClick={recarregar} disabled={dados.atualizando}>
                {t("canvasConfiguracoes.app.tentarDeNovo")}
              </button>
            </div>
          )}
          {agentes.length > 0 && (
            <ul className="lista-de-motores" aria-labelledby={`${id}-agentes`}>
              {agentes.map((entrada, indice) => (
                <li key={entrada.id}>
                  {cartao({ motor: entrada.id, rotulo: entrada.rotulo, tipo: "acp", situacao: entrada.situacao, agente: entrada.agente }, indice)}
                  {edicao?.tipo === "editar" && edicao.agente.id === entrada.id && (
                    <FormularioDoAgente
                      modo="editar"
                      inicial={rascunhoDoAgente(edicao.agente)}
                      modelosProntos={dados.modelosProntos}
                      nomesEmUso={nomesEmUso(edicao.agente)}
                      aoSalvar={salvar}
                      aoCancelar={fecharFormulario}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          {agentes.length === 0 && cadastroDisponivel && edicao?.tipo !== "novo" && (
            <div className="agentes-de-ia-vazio">
              <span>{t("canvasConfiguracoes.agentes.nenhumAinda")}</span>
              {botaoDeAdicionar}
            </div>
          )}
        </>
      )}

      {faixa !== null && (
        <div className={`faixa-dos-agentes faixa-dos-agentes-${faixa.nivel}`} role="status">
          <span>{faixa.texto}</span>
          {faixa.desfazer !== undefined && (
            <button
              id={`${id}-desfazer`}
              type="button"
              className="btn btn-sm btn-outline"
              aria-busy={desfazendo}
              disabled={desfazendo}
              onClick={() => {
                if (faixa.desfazer !== undefined) {
                  void desfazer(faixa.desfazer, faixa.eraPadrao === true);
                }
              }}
            >
              {desfazendo ? "Desfazendo…" : t("canvasConfiguracoes.agentes.desfazer")}
            </button>
          )}
        </div>
      )}

      {edicao?.tipo === "novo" ? (
        <FormularioDoAgente
          modo="novo"
          inicial={rascunhoVazio(dados.modelosProntos.length > 0 ? "modelo" : "livre")}
          modelosProntos={dados.modelosProntos}
          nomesEmUso={nomesEmUso(null)}
          aoSalvar={salvar}
          aoCancelar={fecharFormulario}
        />
      ) : (
        !dados.carregando && cadastroDisponivel && agentes.length > 0 && botaoDeAdicionar
      )}
    </div>
  );
}
