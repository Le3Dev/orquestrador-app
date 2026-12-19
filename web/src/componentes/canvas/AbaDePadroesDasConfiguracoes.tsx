import { useEffect, useId, useRef, useState } from "react";

import { formatarNumero, t } from "../../i18n";
import { api, mensagemDeErro } from "../../shared/api/cliente";
import {
  MAXIMO_DE_PERFIS_DE_INSTRUCOES,
  type Motor,
  type PerfilDeInstrucoes,
  type SituacaoDoMotor,
  TAMANHO_MAXIMO_DAS_INSTRUCOES,
  TAMANHO_MAXIMO_DO_NOME_DO_PERFIL,
} from "../../shared/api/tipos";
import { rotuloDoMotor, useMotoresDoCatalogo } from "../../shared/catalogoDosMotores";
import type { AjustesDoAplicativo } from "../../shared/hooks/useAjustesDoAplicativo";
import { definirAutorrecuperacao, useValorDaAutorrecuperacao } from "../../shared/hooks/useAutorrecuperacao";
import { type SituacaoDosMotores, useMotores } from "../../shared/hooks/useDadosDaConfiguracao";
import { tamanhoDasInstrucoes } from "../../shared/instrucoes";
import { motorAutomatico, motorPadraoEfetivo } from "../../shared/motorPadrao";
import { CampoDeInstrucoes } from "../CampoDeInstrucoes";
import { Dica } from "../Dica";
import { InterruptorDaConfiguracao, LinhaDaConfiguracao } from "./ControlesDasConfiguracoes";

/** O estado de um motor numa palavra, para a opção do seletor; nulo sem a verificação. */
function estadoNaOpcao(situacao: SituacaoDoMotor | undefined): string | null {
  if (situacao === undefined) {
    return null;
  }
  if (!situacao.instalado) {
    return t("canvasConfiguracoes.padroes.naoInstalado");
  }
  return situacao.logado === true ? t("canvasConfiguracoes.padroes.pronto") : situacao.logado === false ? t("canvasConfiguracoes.padroes.semLogin") : t("canvasConfiguracoes.padroes.instalado");
}

/** "Automático (o primeiro pronto: hoje, Codex)"; sem a verificação, sem o "hoje". */
function rotuloDoAutomatico(motores: SituacaoDosMotores): string {
  if (motores.motores === null) {
    return motores.naoVerificou ? t("canvasConfiguracoes.padroes.autoPrimeiro") : t("canvasConfiguracoes.padroes.autoVerificando");
  }
  return t("canvasConfiguracoes.padroes.autoHoje", { motor: rotuloDoMotor(motorAutomatico(motores.motores)) });
}

interface PropsDoSeletor {
  valor: Motor | null;
  aoMudar: (motor: Motor | null) => void;
}

/**
 * O motor padrão dos novos orquestradores (ADR-55): Automático ou um motor do catálogo, cada um com o estado dele.
 * Um escolhido que não está instalado ganha o aviso de que, até ele estar, vale o Automático.
 */
function SeletorDoMotorPadrao({ valor, aoMudar }: PropsDoSeletor) {
  const id = useId();
  const catalogo = useMotoresDoCatalogo();
  const motores = useMotores();
  const situacao = (motor: Motor) => motores.motores?.find((item) => item.motor === motor);
  const desconhecido = valor !== null && !catalogo.some((item) => item.motor === valor);
  const efetivo = motores.motores === null ? null : motorPadraoEfetivo(valor, motores.motores);
  const caiNoAutomatico = valor !== null && efetivo !== null && efetivo !== valor;

  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-center gap-1.5">
        <label htmlFor={id} className="label">
          {t("canvasConfiguracoes.padroes.motorPadrao")}
        </label>
        <Dica sobre={t("canvasConfiguracoes.padroes.motorPadrao")} titulo={t("canvasConfiguracoes.padroes.motorPadraoDica")}>
          {t("canvasConfiguracoes.padroes.motorPadraoExplicacao")}
        </Dica>
      </span>
      <select
        id={id}
        className="select campo-escuro"
        value={valor ?? ""}
        onChange={(evento) => aoMudar(evento.target.value === "" ? null : evento.target.value)}
      >
        <option value="">{rotuloDoAutomatico(motores)}</option>
        {catalogo.map((item) => {
          const estado = estadoNaOpcao(situacao(item.motor));
          return (
            <option key={item.motor} value={item.motor}>
              {estado === null ? item.rotulo : `${item.rotulo} (${estado})`}
            </option>
          );
        })}
        {desconhecido && <option value={valor}>{t("canvasConfiguracoes.padroes.naoEncontrado", { valor })}</option>}
      </select>
      {caiNoAutomatico ? (
        <span className="text-[11px] text-warning" role="status">
          {t("canvasConfiguracoes.padroes.caiNoAutomatico", { motor: rotuloDoMotor(valor), hoje: rotuloDoMotor(efetivo) })}
        </span>
      ) : (
        <span className="text-support">{t("canvasConfiguracoes.padroes.quemJaExiste")}</span>
      )}
    </div>
  );
}

/**
 * A Autorrecuperação vale para todos os orquestradores e grava na hora, sem a
 * barra de Salvar: fica no servidor, e o valor é compartilhado com os
 * terminais (useAutorrecuperacao). A aba já leu as preferências antes de
 * montar esta linha, então aqui só se grava.
 */
function InterruptorDaAutorrecuperacao() {
  const autorrecuperacao = useValorDaAutorrecuperacao();
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const alternar = () => {
    if (autorrecuperacao === null || gravando) {
      return;
    }
    const nova = !autorrecuperacao;
    setErro(null);
    setGravando(true);
    definirAutorrecuperacao(nova);
    api
      .alterarPreferencias({ autorrecuperacao: nova })
      .then((gravadas) => definirAutorrecuperacao(gravadas.autorrecuperacao ?? nova))
      .catch((falha: unknown) => {
        definirAutorrecuperacao(!nova);
        setErro(mensagemDeErro(falha));
      })
      .finally(() => setGravando(false));
  };

  return (
    <InterruptorDaConfiguracao
      titulo={t("canvasConfiguracoes.padroes.autorrecuperacao")}
      descricao={
        erro ?? (
          <>
            {t("canvasConfiguracoes.padroes.retoma")}
            <Dica sobre={t("canvasConfiguracoes.padroes.autorrecuperacao")} titulo={t("canvasConfiguracoes.padroes.pedidoTravado")}>
              {t("canvasConfiguracoes.padroes.tambemQuando")}
            </Dica>
          </>
        )
      }
      comErro={erro !== null}
      ligado={autorrecuperacao ?? false}
      indisponivel={autorrecuperacao === null || gravando}
      ocupado={gravando}
      aoAlternar={alternar}
    />
  );
}

/** Um perfil na edição, com uma chave estável para a lista. */
interface PerfilEmEdicao extends PerfilDeInstrucoes {
  chave: string;
}

function semChave({ nome, texto }: PerfilEmEdicao): PerfilDeInstrucoes {
  return { nome, texto };
}

function comChaves(lista: readonly PerfilDeInstrucoes[]): PerfilEmEdicao[] {
  return lista.map((perfil, indice) => ({ ...perfil, chave: `salvo-${indice}` }));
}

/** Como o servidor compara os nomes: numa linha, aparado e sem diferenciar maiúsculas. */
function chaveDoNome(nome: string): string {
  return nome.replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR");
}

/** O que impede salvar este perfil (em minúscula, para seguir "Para salvar,"), na ordem em que o servidor confere. */
function problemaDo(perfil: PerfilEmEdicao, todos: readonly PerfilEmEdicao[]): string | null {
  const nome = chaveDoNome(perfil.nome);
  if (nome === "") {
    return t("canvasConfiguracoes.padroes.deUmNome");
  }
  if (todos.some((outro) => outro.chave !== perfil.chave && chaveDoNome(outro.nome) === nome)) {
    return t("canvasConfiguracoes.padroes.troqueONome", { nome: perfil.nome.trim() });
  }
  const tamanho = tamanhoDasInstrucoes(perfil.texto);
  if (tamanho === 0) {
    return t("canvasConfiguracoes.padroes.escrevaOTexto");
  }
  if (tamanho > TAMANHO_MAXIMO_DAS_INSTRUCOES) {
    return t("canvasConfiguracoes.padroes.encurte", { max: formatarNumero(TAMANHO_MAXIMO_DAS_INSTRUCOES) });
  }
  return null;
}

interface Props {
  /** Depois de salvar: a página recarrega o que depende das instruções (os indicadores dos terminais). */
  aoSalvar?: () => void;
  /** Os Ajustes do app desktop (pasta dos projetos e Claude Code); sem eles, a linha não aparece. */
  ajustes?: AjustesDoAplicativo;
}

/**
 * A aba Orquestradores: o motor padrão dos novos orquestradores (ADR-55), as
 * instruções gerais (valem para todo orquestrador sem instruções próprias) e
 * os perfis de instruções (textos com nome que a ⚙ do terminal e a criação
 * copiam para as instruções do orquestrador). Salva só `motorPadrao`,
 * `instrucoesPadrao` e `perfisDeInstrucoes`, o que mudou. Descartar e Salvar
 * ocupam sempre o mesmo lugar: sem mudança ficam invisíveis, e o layout não
 * se mexe. O modelo e a permissão padrão não entram: hoje só existem por
 * orquestrador, não como configuração global. No fim, Funcionamento: a
 * Autorrecuperação (grava na hora) e, só no app desktop, os Ajustes da pasta
 * dos projetos e do Claude Code.
 */
export function AbaDePadroesDasConfiguracoes({ aoSalvar, ajustes }: Props) {
  const [salvas, setSalvas] = useState<string | null>(null);
  const [instrucoes, setInstrucoes] = useState("");
  const [motorSalvo, setMotorSalvo] = useState<Motor | null>(null);
  const [motorPadrao, setMotorPadrao] = useState<Motor | null>(null);
  const [perfisSalvos, setPerfisSalvos] = useState<PerfilDeInstrucoes[]>([]);
  const [perfis, setPerfis] = useState<PerfilEmEdicao[]>([]);
  const proximaChave = useRef(0);
  const [focarEm, setFocarEm] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [recemSalvo, setRecemSalvo] = useState(false);
  const idDosPerfis = useId();
  const idDoFuncionamento = useId();
  const raiz = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let atual = true;
    api
      .lerPreferencias()
      .then((preferencias) => {
        if (atual) {
          // Servidor anterior aos perfis: lista vazia.
          const lista = preferencias.perfisDeInstrucoes ?? [];
          // Servidor anterior ao motor padrão: Automático.
          setMotorSalvo(preferencias.motorPadrao ?? null);
          setMotorPadrao(preferencias.motorPadrao ?? null);
          setSalvas(preferencias.instrucoesPadrao);
          setInstrucoes(preferencias.instrucoesPadrao);
          setPerfisSalvos(lista);
          setPerfis(comChaves(lista));
          // A mesma leitura serve a Autorrecuperação; a linha dela só monta depois daqui.
          definirAutorrecuperacao(preferencias.autorrecuperacao);
        }
      })
      .catch((falha: unknown) => {
        if (atual) {
          setErro(mensagemDeErro(falha));
        }
      });
    return () => {
      atual = false;
    };
  }, []);

  // Um perfil novo já abre com o cursor no nome.
  useEffect(() => {
    if (focarEm !== null) {
      raiz.current?.querySelector<HTMLInputElement>(`[data-perfil="${focarEm}"]`)?.focus();
      setFocarEm(null);
    }
  }, [focarEm]);

  const instrucoesAlteradas = salvas !== null && instrucoes !== salvas;
  const perfisAlterados = salvas !== null && JSON.stringify(perfis.map(semChave)) !== JSON.stringify(perfisSalvos);
  const motorAlterado = salvas !== null && motorPadrao !== motorSalvo;
  const alterado = instrucoesAlteradas || perfisAlterados || motorAlterado;
  const problemas = new Map(perfis.map((perfil) => [perfil.chave, problemaDo(perfil, perfis)]));
  const algumProblema =
    [...problemas.values()].some((problema) => problema !== null) ||
    tamanhoDasInstrucoes(instrucoes) > TAMANHO_MAXIMO_DAS_INSTRUCOES;
  const cheia = perfis.length >= MAXIMO_DE_PERFIS_DE_INSTRUCOES;

  function editarInstrucoes(texto: string): void {
    setRecemSalvo(false);
    setInstrucoes(texto);
  }

  function novoPerfil(): void {
    const chave = `novo-${proximaChave.current++}`;
    setRecemSalvo(false);
    setPerfis((atuais) => [...atuais, { chave, nome: "", texto: "" }]);
    setFocarEm(chave);
  }

  function alterarPerfil(chave: string, alteracao: Partial<PerfilDeInstrucoes>): void {
    setRecemSalvo(false);
    setPerfis((atuais) => atuais.map((perfil) => (perfil.chave === chave ? { ...perfil, ...alteracao } : perfil)));
  }

  function removerPerfil(chave: string): void {
    setRecemSalvo(false);
    setPerfis((atuais) => atuais.filter((perfil) => perfil.chave !== chave));
  }

  function mudarMotorPadrao(motor: Motor | null): void {
    setRecemSalvo(false);
    setMotorPadrao(motor);
  }

  function descartar(): void {
    setErro(null);
    setInstrucoes(salvas ?? "");
    setPerfis(comChaves(perfisSalvos));
    setMotorPadrao(motorSalvo);
  }

  async function salvar(): Promise<void> {
    setErro(null);
    setSalvando(true);
    try {
      const preferencias = await api.alterarPreferencias({
        ...(motorAlterado ? { motorPadrao } : {}),
        ...(instrucoesAlteradas ? { instrucoesPadrao: instrucoes } : {}),
        ...(perfisAlterados ? { perfisDeInstrucoes: perfis.map(semChave) } : {}),
      });
      setSalvas(preferencias.instrucoesPadrao);
      setPerfisSalvos(preferencias.perfisDeInstrucoes ?? []);
      if (motorAlterado) {
        setMotorSalvo(preferencias.motorPadrao ?? null);
        setMotorPadrao(preferencias.motorPadrao ?? null);
      }
      setRecemSalvo(true);
      aoSalvar?.();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  if (salvas === null) {
    return erro === null ? <span className="hint">{t("chatETelas.abaDePadroesDasConfiguracoes.loading")}</span> : <div className="alert alert-error">{erro}</div>;
  }

  return (
    <div ref={raiz} className="cfgapp-padroes">
      <p className="cfgapp-nota">{t("canvasConfiguracoes.padroes.nota")}</p>

      <SeletorDoMotorPadrao valor={motorPadrao} aoMudar={mudarMotorPadrao} />

      <CampoDeInstrucoes
        rotulo={t("canvasConfiguracoes.padroes.instrucoesGerais")}
        placeholder={t("canvasConfiguracoes.padroes.instrucoesExemplo")}
        valor={instrucoes}
        aoMudar={editarInstrucoes}
        linhas={8}
        dica={
          <Dica sobre={t("canvasConfiguracoes.padroes.instrucoesGerais")} titulo={t("canvasConfiguracoes.padroes.paraQuemNaoTem")}>
            {t("canvasConfiguracoes.padroes.asDeCada")}
          </Dica>
        }
      />

      <section className="cfgapp-perfis" aria-labelledby={idDosPerfis}>
        <span className="flex items-center gap-1.5">
          <h3 id={idDosPerfis} className="label">
            {t("canvasConfiguracoes.padroes.perfis")}
          </h3>
          <Dica sobre={t("canvasConfiguracoes.padroes.perfis")} titulo={t("canvasConfiguracoes.padroes.textosProntos")}>
            {t("canvasConfiguracoes.padroes.perfisExplicacao")}
          </Dica>
        </span>

        {perfis.map((perfil, indice) => {
          const problema = problemas.get(perfil.chave) ?? null;
          return (
            <fieldset
              key={perfil.chave}
              className="flex flex-col gap-2 rounded-md border border-border p-3"
              aria-label={t("canvasConfiguracoes.padroes.perfilN", { n: indice + 1 })}
            >
              <div className="flex items-center gap-2">
                <input
                  data-perfil={perfil.chave}
                  className="input campo-escuro min-w-0 flex-1"
                  aria-label={t("canvasConfiguracoes.padroes.nomeDoPerfil")}
                  value={perfil.nome}
                  placeholder={t("canvasConfiguracoes.padroes.nomeExemplo")}
                  maxLength={TAMANHO_MAXIMO_DO_NOME_DO_PERFIL}
                  onChange={(evento) => alterarPerfil(perfil.chave, { nome: evento.target.value })}
                />
                <button type="button" className="btn btn-sm btn-danger shrink-0" onClick={() => removerPerfil(perfil.chave)}>
                  {t("canvasConfiguracoes.padroes.apagar")}
                </button>
              </div>
              <CampoDeInstrucoes
                rotulo={t("canvasConfiguracoes.padroes.textoDoPerfil")}
                placeholder={t("canvasConfiguracoes.padroes.textoExemplo")}
                valor={perfil.texto}
                aoMudar={(texto) => alterarPerfil(perfil.chave, { texto })}
                linhas={4}
              />
              {problema !== null && <span className="text-[11px] text-warning">{t("canvasConfiguracoes.padroes.paraSalvar", { problema })}</span>}
            </fieldset>
          );
        })}

        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-sm btn-outline" disabled={cheia} onClick={novoPerfil}>
            {t("canvasConfiguracoes.padroes.novoPerfil")}
          </button>
          <span className={`mono ${cheia ? "text-warning" : "text-muted"}`}>
            {perfis.length} / {MAXIMO_DE_PERFIS_DE_INSTRUCOES}
          </span>
        </div>
      </section>

      <section className="cfgapp-funcionamento" aria-labelledby={idDoFuncionamento}>
        <h3 className="cfgapp-titulo" id={idDoFuncionamento}>
          {t("canvasConfiguracoes.padroes.funcionamento")}
        </h3>
        <div className="cfgapp-cartao">
          <InterruptorDaAutorrecuperacao />
          {ajustes?.disponivel === true && (
            <LinhaDaConfiguracao titulo={t("canvasConfiguracoes.padroes.pastaDosProjetos")} descricao={t("canvasConfiguracoes.padroes.eOClaude")}>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                aria-label={t("canvasConfiguracoes.padroes.alterarAria")}
                onClick={() => void ajustes.abrir()}
              >
                {t("canvasConfiguracoes.padroes.alterar")}
              </button>
            </LinhaDaConfiguracao>
          )}
        </div>
      </section>

      {erro !== null && <div className="alert alert-error">{erro}</div>}

      {/* Sempre no fim da aba, colada à base da rolagem; sem mudança, só os botões somem (o espaço fica). */}
      <div className="cfgapp-acoes">
        <span className="hint" role="status">
          {recemSalvo && !alterado ? t("canvasConfiguracoes.padroes.salvas") : ""}
        </span>
        <div className="cfgapp-acoes-botoes" data-oculto={alterado ? undefined : ""}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={descartar}>
            {t("canvasConfiguracoes.padroes.descartar")}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-cta"
           
            onClick={() => void salvar()}
            disabled={salvando || algumProblema}
          >
            {salvando ? t("canvasConfiguracoes.padroes.salvando") : t("canvasConfiguracoes.padroes.salvar")}
          </button>
        </div>
      </div>
    </div>
  );
}
