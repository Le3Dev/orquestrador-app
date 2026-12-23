import { t, formatarNumero } from "../i18n";
import { useId, useState } from "react";

import { mensagemDeErro } from "../shared/api/cliente";
import {
  type DadosDaConfiguracao,
  type DadosDaPredefinicao,
  type EsforcosHerdados,
  type NivelDePermissao,
  type NomeDaPredefinicao,
  type SelecaoDeSubagentesProntos,
  TAMANHO_MAXIMO_DAS_INSTRUCOES,
} from "../shared/api/tipos";
import { type EscalaDaLetra, OPCOES_DA_ESCALA_DA_LETRA } from "../shared/canvas/layout";
import {
  AJUDA_DOS_ARTEFATOS_ONLINE,
  ROTULO_DOS_ARTEFATOS_ONLINE,
  ROTULOS_DAS_PERMISSOES,
} from "../shared/formatacao";
import {
  ajudaDaPredefinicao,
  useEsforcosHerdados,
  useMotores,
  usePredefinicoes,
  usePreferencias,
} from "../shared/hooks/useDadosDaConfiguracao";
import { tamanhoDasInstrucoes } from "../shared/instrucoes";
import { comPredefinicao } from "../shared/modelos";
import { subagenteAtivo } from "../shared/subagentesProntos";
import { IconeDaPermissao, Rotulo, SeletorDePerfil } from "./canvas/LinhasDaConfiguracao";
import { LinhaDaCompactacao, LinhaDaReserva, LinhaDoComputador, LinhaDoNavegador, LinhaDosPapeis } from "./canvas/LinhasDosMotores";
import { QuantidadeDeSubagentes } from "./canvas/QuantidadeDeSubagentes";
import { PreviaDoPromptFinal } from "./PreviaDoPromptFinal";

const PERMISSOES: readonly NivelDePermissao[] = ["leitura", "edicao", "edicao_e_comandos"];

type ModoDosProntos = "todos" | "nenhum" | "escolher";

const MODOS_DOS_PRONTOS: readonly { valor: ModoDosProntos; titulo: string }[] = [
  { valor: "todos", titulo: t("chatETelas.camposDaConfiguracao.all") },
  { valor: "nenhum", titulo: t("chatETelas.camposDaConfiguracao.none") },
  { valor: "escolher", titulo: t("chatETelas.camposDaConfiguracao.choose") },
];

interface Props {
  valor: DadosDaConfiguracao;
  aoMudar: (configuracao: DadosDaConfiguracao) => void;
  /**
   * Busca o esforço que o Claude Code usaria em "padrao", para avisar quando
   * ele gasta tokens demais. Deve mudar de identidade quando os modelos ou a
   * pasta mudam. Sem ela, não há aviso.
   */
  buscarEsforcoHerdado?: () => Promise<EsforcosHerdados>;
  /**
   * Aplica a predefinição no servidor e devolve a configuração resultante (⚙ de
   * um Orquestrador existente). Sem ela, o botão só preenche os campos, que
   * continuam editáveis.
   */
  aplicarPredefinicao?: (predefinicao: NomeDaPredefinicao) => Promise<DadosDaConfiguracao>;
  /** A pasta do orquestrador, para a pré-visualização do prompt. */
  pastaDeTrabalho?: string | undefined;
  /** O nome do orquestrador, para `{{nome}}` na pré-visualização do prompt. */
  nome?: string | undefined;
  /**
   * O tamanho da letra do cartão no canvas (⚙ de um Orquestrador existente).
   * Não é dado do servidor: fica no layout do canvas e vale na hora. Sem ele,
   * o campo não aparece.
   */
  tamanhoDaLetra?: { valor: EscalaDaLetra; aoMudar: (escala: EscalaDaLetra) => void };
}

/**
 * As linhas da ⚙ do terminal, com a mesma cara da criação (NoRascunho):
 * permissão, modelos com o menu de esforço, quantidade, subagentes prontos,
 * opções, tamanho da letra e instruções. Pasta e nome não aparecem aqui: a pasta
 * não muda depois de criado, e o nome (rota própria) fica no ⚙ do terminal,
 * acima destas linhas.
 * Precisa estar dentro de um `.corpo-da-criacao` (a consulta de contêiner
 * empilha as linhas).
 */
export function CamposDaConfiguracao({
  valor,
  aoMudar,
  buscarEsforcoHerdado,
  aplicarPredefinicao,
  pastaDeTrabalho,
  nome,
  tamanhoDaLetra,
}: Props) {
  const idDoCampo = useId();
  const idDaPermissao = useId();
  const idDaLetra = useId();
  const predefinicoes = usePredefinicoes();
  const herdados = useEsforcosHerdados(buscarEsforcoHerdado);
  // Quais motores estão instalados; sem a resposta, nenhum é desabilitado.
  const motores = useMotores();
  // Uma leitura só: a biblioteca de subagentes prontos e os perfis de instruções.
  const preferencias = usePreferencias();
  const biblioteca = preferencias?.subagentesProntos ?? null;
  const idDosProntos = useId();
  const [aplicando, setAplicando] = useState(false);
  const [erroDaPredefinicao, setErroDaPredefinicao] = useState<string | null>(null);

  const comandos = valor.nivelDePermissao === "edicao_e_comandos";
  // Commit e push são comandos git: sem permissão de rodar comandos, a opção não tem efeito.
  const commitSemComandos = valor.permitirCommitEPush && !comandos;
  const tamanho = tamanhoDasInstrucoes(valor.instrucoesPersonalizadas);
  const passouDoLimite = tamanho > TAMANHO_MAXIMO_DAS_INSTRUCOES;
  // Ausente (orquestrador antigo): recebe todos, como antes da opção.
  const prontos: SelecaoDeSubagentesProntos = valor.subagentesProntos ?? "todos";
  const modoDosProntos: ModoDosProntos = Array.isArray(prontos) ? "escolher" : prontos;
  // Ausente (orquestrador antigo): avisa no celular.
  const avisarNoCelular = valor.avisarNoCelular ?? true;

  function mudar<Campo extends keyof DadosDaConfiguracao>(campo: Campo, novo: DadosDaConfiguracao[Campo]): void {
    aoMudar({ ...valor, [campo]: novo });
  }

  /** "Escolher" começa do que ele recebe hoje: todos os ligados marcados, ou nenhum. */
  function mudarModoDosProntos(modo: ModoDosProntos): void {
    if (modo === modoDosProntos) {
      return;
    }
    if (modo !== "escolher") {
      mudar("subagentesProntos", modo);
      return;
    }
    mudar(
      "subagentesProntos",
      prontos === "todos" ? (biblioteca ?? []).filter(subagenteAtivo).map((subagente) => subagente.nome) : [],
    );
  }

  /** Marca ou desmarca um; a lista sai na ordem da biblioteca e sem nomes que já não existem. */
  function alternarPronto(nome: string, marcado: boolean): void {
    const escolhidos = new Set(Array.isArray(prontos) ? prontos : []);
    if (marcado) {
      escolhidos.add(nome);
    } else {
      escolhidos.delete(nome);
    }
    mudar(
      "subagentesProntos",
      (biblioteca ?? []).map((subagente) => subagente.nome).filter((existente) => escolhidos.has(existente)),
    );
  }

  async function usarPredefinicao(predefinicao: DadosDaPredefinicao): Promise<void> {
    setErroDaPredefinicao(null);
    if (aplicarPredefinicao === undefined) {
      // Como no servidor: o motor de cada papel fica; fora do Claude Code, o modelo vai para o padrão do CLI.
      aoMudar(comPredefinicao(valor, predefinicao.configuracao));
      return;
    }
    setAplicando(true);
    try {
      aoMudar(await aplicarPredefinicao(predefinicao.nome));
    } catch (falha) {
      setErroDaPredefinicao(t("chatETelas.camposDaConfiguracao.couldNotApply", { 0: predefinicao.rotulo.toLowerCase(), 1: mensagemDeErro(falha) }));
    } finally {
      setAplicando(false);
    }
  }

  return (
    <>
      <div className="linha-da-criacao">
        <Rotulo
          id={idDaPermissao}
          titulo={t("chatETelas.camposDaConfiguracao.permission")}
          dica={t("chatETelas.camposDaConfiguracao.whatTheOrchestratorCanDo")}
          explicacao={t("chatETelas.camposDaConfiguracao.appliesToTheOrchestratorAnd", { 0: ROTULOS_DAS_PERMISSOES.edicao_e_comandos.nome })}
          alinharAoTopo
        />
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="permissoes-da-criacao" role="radiogroup" aria-labelledby={idDaPermissao}>
            {PERMISSOES.map((nivel) => {
              const escolhida = valor.nivelDePermissao === nivel;
              return (
                <label
                  key={nivel}
                  className={`opcao-da-permissao ${escolhida && nivel === "edicao_e_comandos" ? "opcao-da-permissao-risco" : ""}`}
                  title={ROTULOS_DAS_PERMISSOES[nivel].nome}
                >
                  <input
                    type="radio"
                    name={`${idDaPermissao}-nivel`}
                    value={nivel}
                    checked={escolhida}
                    onChange={() => mudar("nivelDePermissao", nivel)}
                  />
                  <IconeDaPermissao nivel={nivel} />
                  <span className="truncate">{ROTULOS_DAS_PERMISSOES[nivel].nome}</span>
                </label>
              );
            })}
          </div>
          {(comandos || ROTULOS_DAS_PERMISSOES[valor.nivelDePermissao].descricao !== "") && (
            <span className={`text-[12px] ${comandos ? "text-warning" : "text-secondary"}`}>
              {comandos
                ? t("chatETelas.camposDaConfiguracao.allowsEditingInstallingTestingAnd")
                : ROTULOS_DAS_PERMISSOES[valor.nivelDePermissao].descricao}
            </span>
          )}
        </div>
      </div>

      <LinhaDosPapeis idDoCampo={idDoCampo} valor={valor} aoMudar={aoMudar} motores={motores} herdados={herdados} />

      <LinhaDaReserva valor={valor} aoMudar={aoMudar} motores={motores} />

      <div className="linha-da-criacao">
        <Rotulo
          titulo={t("chatETelas.camposDaConfiguracao.count")}
          dica={t("chatETelas.camposDaConfiguracao.howManyCanRunAt")}
          explicacao={t("chatETelas.camposDaConfiguracao.automaticLetsTheOrchestratorChoose")}
          alinharAoTopo
        />
        <QuantidadeDeSubagentes
          valor={valor.quantidadeDeSubagentes}
          aoMudar={(quantidade) => mudar("quantidadeDeSubagentes", quantidade)}
        />
      </div>


      <div className="linha-da-criacao">
        <Rotulo
          id={idDosProntos}
          titulo={t("chatETelas.camposDaConfiguracao.savedSubagents")}
          dica={t("chatETelas.camposDaConfiguracao.whichOnesTheOrchestratorCan")}
          explicacao={t("chatETelas.camposDaConfiguracao.createSubagentsWithTheSubagents")}
          alinharAoTopo
        />
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="permissoes-da-criacao w-fit" role="radiogroup" aria-labelledby={idDosProntos}>
            {MODOS_DOS_PRONTOS.map((opcao) => (
              <label key={opcao.valor} className="opcao-da-permissao">
                <input
                  type="radio"
                  name={`${idDosProntos}-modo`}
                  value={opcao.valor}
                  checked={modoDosProntos === opcao.valor}
                  onChange={() => mudarModoDosProntos(opcao.valor)}
                />
                {opcao.titulo}
              </label>
            ))}
          </div>
          {biblioteca !== null && biblioteca.length === 0 ? (
            <span className="text-[12px] text-secondary">{t("chatETelas.camposDaConfiguracao.noSavedSubagentsYet")}</span>
          ) : (
            Array.isArray(prontos) &&
            biblioteca !== null && (
              <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-1" role="group" aria-label={t("chatETelas.camposDaConfiguracao.selectedSubagents")}>
                {biblioteca.map((subagente) => {
                  // Desligado na biblioteca: fica à vista, cinza e sem marcar; a escolha dele volta se for religado.
                  const ativo = subagenteAtivo(subagente);
                  return (
                    <label
                      key={subagente.nome}
                      className={`flex min-w-0 items-center gap-1.5 text-[12.5px] ${ativo ? "" : "cursor-not-allowed text-muted"}`}
                      title={ativo ? subagente.descricao : t("chatETelas.camposDaConfiguracao.disabledInTheLibrary")}
                    >
                      <input
                        type="checkbox"
                        checked={ativo && prontos.includes(subagente.nome)}
                        disabled={!ativo}
                        title={ativo ? undefined : t("chatETelas.camposDaConfiguracao.disabledInTheLibrary")}
                        onChange={(evento) => alternarPronto(subagente.nome, evento.target.checked)}
                      />
                      <span className="mono truncate">{subagente.nome}</span>
                    </label>
                  );
                })}
              </div>
            )
          )}
        </div>
      </div>

      <div className="linha-da-criacao">
        <Rotulo
          titulo={t("chatETelas.camposDaConfiguracao.options")}
          dica={t("chatETelas.camposDaConfiguracao.commitAndPushEachFeature")}
          explicacao={t("chatETelas.camposDaConfiguracao.commitAndPushPerFeatureTexto", { 0: ROTULO_DOS_ARTEFATOS_ONLINE, 1: AJUDA_DOS_ARTEFATOS_ONLINE })}
          alinharAoTopo
        />
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              role="switch"
              className="interruptor"
              aria-checked={valor.permitirCommitEPush}
              onClick={() => mudar("permitirCommitEPush", !valor.permitirCommitEPush)}
            >
              <span className={`interruptor-trilho ${commitSemComandos ? "interruptor-sem-efeito" : ""}`} aria-hidden="true" />
              {t("chatETelas.camposDaConfiguracao.commitAndPushPerFeature")}
            </button>
            <button
              type="button"
              role="switch"
              className="interruptor"
              title={AJUDA_DOS_ARTEFATOS_ONLINE}
              aria-checked={valor.permitirArtefatosOnline}
              onClick={() => mudar("permitirArtefatosOnline", !valor.permitirArtefatosOnline)}
            >
              <span className="interruptor-trilho" aria-hidden="true" />
              {ROTULO_DOS_ARTEFATOS_ONLINE}
            </button>
            {predefinicoes.length > 0 && (
              <span className="ml-auto flex shrink-0 gap-1">
                {predefinicoes.map((predefinicao) => (
                  <button
                    key={predefinicao.nome}
                    type="button"
                    className="btn btn-sm btn-ghost shrink-0"
                    title={ajudaDaPredefinicao(predefinicao)}
                    aria-pressed={valor.modelosAutomaticos === true ? predefinicao.nome === "automatico" : undefined}
                    disabled={aplicando}
                    aria-busy={aplicando}
                    onClick={() => void usarPredefinicao(predefinicao)}
                  >
                    {aplicando ? t("chatETelas.camposDaConfiguracao.applying") : predefinicao.rotulo}
                  </button>
                ))}
              </span>
            )}
          </div>
          {/* Os avisos ficam embaixo: o Modo econômico não muda de lugar quando eles aparecem. */}
          {commitSemComandos && (
            <span className="text-[11.5px] text-warning">{t("chatETelas.camposDaConfiguracao.requires")} {ROTULOS_DAS_PERMISSOES.edicao_e_comandos.nome}.</span>
          )}
          {erroDaPredefinicao !== null && (
            <span role="alert" className="hint-error">
              {erroDaPredefinicao}
            </span>
          )}
        </div>
      </div>

      <LinhaDoNavegador valor={valor} aoMudar={aoMudar} />
      <LinhaDoComputador valor={valor} aoMudar={aoMudar} />
      <LinhaDaCompactacao valor={valor} aoMudar={aoMudar} />

      <div className="linha-da-criacao">
        <Rotulo
          titulo={t("canvasConfiguracoes.celular.orquestradorTitulo")}
          dica={t("canvasConfiguracoes.celular.orquestradorDica")}
          explicacao={t("canvasConfiguracoes.celular.orquestradorExplicacao")}
        />
        <div className="flex min-w-0 flex-col gap-1">
          <button
            type="button"
            role="switch"
            className="interruptor self-start"
            aria-checked={avisarNoCelular}
            onClick={() => mudar("avisarNoCelular", !avisarNoCelular)}
          >
            <span className="interruptor-trilho" aria-hidden="true" />
            {t("canvasConfiguracoes.celular.avisarNoCelular")}
          </button>
        </div>
      </div>

      {tamanhoDaLetra !== undefined && (
        <div className="linha-da-criacao">
          <Rotulo
            id={idDaLetra}
            titulo={t("chatETelas.camposDaConfiguracao.fontSize")}
            dica={t("chatETelas.camposDaConfiguracao.onlyForThisOrchestratorOn")}
            explicacao={t("chatETelas.camposDaConfiguracao.enlargesTheTextInSettings")}
          />
          <div className="permissoes-da-criacao w-fit" role="radiogroup" aria-labelledby={idDaLetra}>
            {OPCOES_DA_ESCALA_DA_LETRA.map((opcao) => (
              <label key={opcao.valor} className="opcao-da-permissao">
                <input
                  type="radio"
                  name={`${idDaLetra}-escala`}
                  value={opcao.valor}
                  checked={tamanhoDaLetra.valor === opcao.valor}
                  onChange={() => tamanhoDaLetra.aoMudar(opcao.valor)}
                />
                {opcao.titulo}
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="linha-da-criacao linha-instrucoes">
        <Rotulo
          htmlFor={`${idDoCampo}-instrucoes`}
          titulo={t("chatETelas.camposDaConfiguracao.instructions")}
          dica={t("chatETelas.camposDaConfiguracao.rulesForThisOrchestratorOnly")}
          explicacao={t("chatETelas.camposDaConfiguracao.theseRulesBecomePartOf")}
          alinharAoTopo
        />
        <div className="flex min-w-0 flex-col gap-1.5">
          <SeletorDePerfil
            perfis={preferencias?.perfisDeInstrucoes ?? []}
            textoAtual={valor.instrucoesPersonalizadas}
            aoAplicar={(texto) => mudar("instrucoesPersonalizadas", texto)}
          />
          <textarea
            id={`${idDoCampo}-instrucoes`}
            className="textarea instrucoes-da-criacao custom-scrollbar"
            value={valor.instrucoesPersonalizadas}
            placeholder={t("chatETelas.camposDaConfiguracao.optionalExampleReplyInShort")}
            aria-invalid={passouDoLimite}
            spellCheck
            onChange={(evento) => mudar("instrucoesPersonalizadas", evento.target.value)}
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <PreviaDoPromptFinal configuracao={valor} pastaDeTrabalho={pastaDeTrabalho} nome={nome} comoLink />
            </div>
            <span className={`mono shrink-0 text-[11px] ${passouDoLimite ? "text-error" : "text-muted"}`} aria-live="polite">
              {formatarNumero(tamanho)} / {formatarNumero(TAMANHO_MAXIMO_DAS_INSTRUCOES)}
            </span>
          </div>
          {passouDoLimite && (
            <span className="text-[11px] text-error" role="alert">
              {t("chatETelas.camposDaConfiguracao.overTheLimitOf")} {formatarNumero(TAMANHO_MAXIMO_DAS_INSTRUCOES)} {t("chatETelas.camposDaConfiguracao.charactersShortenTheTextTo")}
            </span>
          )}
        </div>
      </div>
    </>
  );
}
