import { type RefObject, useEffect, useId, useRef, useState } from "react";

import { api, mensagemDeErro } from "../../shared/api/cliente";
import {
  MAXIMO_DE_SUBAGENTES_PRONTOS,
  TAMANHO_MAXIMO_DA_DESCRICAO_DO_SUBAGENTE,
  TAMANHO_MAXIMO_DO_PROMPT_DO_SUBAGENTE,
  type DadosDoSubagentePronto,
} from "../../shared/api/tipos";
import { rotuloDoMotor, useMotoresDoCatalogo } from "../../shared/catalogoDosMotores";
import { tamanhoDasInstrucoes } from "../../shared/instrucoes";
import { MODELO_PADRAO_DO_CLI, modelosDoCli, ROTULO_DO_MODELO_PADRAO_DO_CLI } from "../../shared/modelos";
import {
  familiaDoMotorDoSubagente,
  MODELOS_CLAUDE_DO_SUBAGENTE,
  nomeDeSubagente,
  problemaDoModeloDoSubagente,
  rotuloDoChipDoSubagente,
  subagenteAtivo,
} from "../../shared/subagentesProntos";
import { formatarNumero, t } from "../../i18n";
import { Dica } from "../Dica";
import { IconeFechar, IconePessoas } from "../Icones";

/** Como o servidor confere (`TAMANHO_MAXIMO_DO_NOME_DO_SUBAGENTE`). */
const TAMANHO_MAXIMO_DO_NOME = 40;

/** Vale para o motor e o modelo: sem motor próprio, o do orquestrador; sem modelo próprio, o dos subagentes dele. */
const HERDAR = "herdar";
/** Opção do select que abre o campo do id; nunca vai para o servidor. */
const OUTRO_MODELO = "__outro__";

/** Um subagente na edição, com uma chave estável para a lista e a seleção. */
interface SubagenteEmEdicao extends DadosDoSubagentePronto {
  chave: string;
}

/** Como vai para o servidor: sem a chave e com `ativo` sempre presente (os salvos antes da opção vêm sem ele). */
function semChave(subagente: DadosDoSubagentePronto): DadosDoSubagentePronto {
  const { nome, descricao, prompt, motor, modelo } = subagente;
  // Sem motor próprio, o campo nem vai (ausente = herdar), como nos salvos antes da opção.
  return { nome, descricao, prompt, ...(motor === undefined ? {} : { motor }), modelo, ativo: subagenteAtivo(subagente) };
}

/** "a", "a e b", "a, b e c". */
function emLista(nomes: readonly string[]): string {
  return nomes.length <= 1 ? (nomes[0] ?? "") : t("canvasConfiguracoes.subagentes.listaE", { inicio: nomes.slice(0, -1).join(", "), fim: nomes[nomes.length - 1] ?? "" });
}

/**
 * O que impede salvar este subagente (em minúscula, para seguir "Para salvar,"), na mesma ordem em que o servidor
 * confere. Os nomes reservados ficam com o servidor, que responde com a
 * mensagem exata.
 */
function problemaDo(subagente: SubagenteEmEdicao, todos: readonly SubagenteEmEdicao[]): string | null {
  if (subagente.nome === "") {
    return t("canvasConfiguracoes.padroes.deUmNome");
  }
  if (!/^[a-z]/.test(subagente.nome)) {
    return t("canvasConfiguracoes.subagentes.comeceLetra");
  }
  if (todos.some((outro) => outro.chave !== subagente.chave && outro.nome === subagente.nome)) {
    return t("canvasConfiguracoes.padroes.troqueONome", { nome: subagente.nome });
  }
  const problemaDoModelo = problemaDoModeloDoSubagente(subagente);
  if (problemaDoModelo !== null) {
    return problemaDoModelo;
  }
  if (subagente.descricao.trim() === "") {
    return t("canvasConfiguracoes.subagentes.digaQuando");
  }
  const prompt = tamanhoDasInstrucoes(subagente.prompt);
  if (prompt === 0) {
    return t("canvasConfiguracoes.subagentes.escrevaPrompt");
  }
  if (prompt > TAMANHO_MAXIMO_DO_PROMPT_DO_SUBAGENTE) {
    return t("canvasConfiguracoes.subagentes.encurtePrompt", { max: formatarNumero(TAMANHO_MAXIMO_DO_PROMPT_DO_SUBAGENTE) });
  }
  return null;
}

interface PropsDoEditor {
  subagente: SubagenteEmEdicao;
  problema: string | null;
  aoMudar: (alteracao: Partial<DadosDoSubagentePronto>) => void;
  aoRemover: () => void;
  campoDoNome: RefObject<HTMLInputElement | null>;
}

/** O lado direito: os campos do subagente escolhido, com o rótulo à esquerda. */
function EditorDoSubagente({ subagente, problema, aoMudar, aoRemover, campoDoNome }: PropsDoEditor) {
  const id = useId();
  const tamanhoDoPrompt = tamanhoDasInstrucoes(subagente.prompt);
  const passouDoPrompt = tamanhoDoPrompt > TAMANHO_MAXIMO_DO_PROMPT_DO_SUBAGENTE;
  const catalogo = useMotoresDoCatalogo();
  const motores =
    subagente.motor === undefined || catalogo.some((item) => item.motor === subagente.motor)
      ? catalogo
      : [...catalogo, { motor: subagente.motor, rotulo: rotuloDoMotor(subagente.motor), tipo: "acp" as const }];
  const embutidos = motores.filter((item) => item.tipo !== "acp");
  const agentes = motores.filter((item) => item.tipo === "acp");
  const familia = familiaDoMotorDoSubagente(subagente.motor);
  const problemaDoModelo = problemaDoModeloDoSubagente(subagente);
  // Um id fora da lista do CLI (salvo antes ou digitado) abre direto no "Outro modelo…".
  const conhecido =
    subagente.modelo === HERDAR ||
    subagente.modelo === MODELO_PADRAO_DO_CLI ||
    (subagente.motor !== undefined && modelosDoCli(subagente.motor).some((item) => item.modelo === subagente.modelo));
  const [outroModelo, setOutroModelo] = useState(familia === "cli" && !conhecido);
  const valorDoModelo = familia === "cli" && (outroModelo || !conhecido) ? OUTRO_MODELO : subagente.modelo;
  const campoDoOutroModelo = useRef<HTMLInputElement>(null);
  const focarNoOutroModelo = useRef(false);
  useEffect(() => {
    if (outroModelo && focarNoOutroModelo.current) {
      focarNoOutroModelo.current = false;
      campoDoOutroModelo.current?.focus();
    }
  }, [outroModelo]);
  return (
    <div className="subagentes-editor custom-scrollbar">
      <div className="linha-de-campo">
        <span className="rotulo-de-campo">
          <label htmlFor={`${id}-nome`}>{t("canvasConfiguracoes.subagentes.nome")}</label>
          <Dica sobre={t("canvasConfiguracoes.subagentes.nome")} titulo={t("canvasConfiguracoes.subagentes.nomeDica")}>
            {t("canvasConfiguracoes.subagentes.nomeExplicacao")}
          </Dica>
        </span>
        <input
          ref={campoDoNome}
          id={`${id}-nome`}
          className="input campo-escuro mono"
          value={subagente.nome}
          placeholder={t("canvasConfiguracoes.subagentes.nomeExemplo")}
          maxLength={TAMANHO_MAXIMO_DO_NOME}
          spellCheck={false}
          onChange={(evento) => aoMudar({ nome: nomeDeSubagente(evento.target.value) })}
        />
      </div>
      <div className="linha-de-campo">
        <span className="rotulo-de-campo">
          <label htmlFor={`${id}-motor`}>{t("canvasConfiguracoes.subagentes.motor")}</label>
          <Dica sobre={t("canvasConfiguracoes.subagentes.motor")} titulo={t("canvasConfiguracoes.subagentes.motorDica")}>
            {t("canvasConfiguracoes.subagentes.motorExplicacao")}
          </Dica>
        </span>
        <select
          id={`${id}-motor`}
          className="select campo-escuro select-do-subagente"
          value={subagente.motor ?? HERDAR}
          onChange={(evento) => {
            const valor = evento.target.value;
            setOutroModelo(false);
            aoMudar({ motor: valor === HERDAR ? undefined : valor, modelo: HERDAR });
          }}
        >
          <option value={HERDAR}>{t("canvasConfiguracoes.subagentes.herdar")}</option>
          {agentes.length === 0 ? (
            embutidos.map((motor) => (
              <option key={motor.motor} value={motor.motor}>
                {motor.rotulo}
              </option>
            ))
          ) : (
            <>
              <optgroup label={t("canvasConfiguracoes.motores.embutidos")}>
                {embutidos.map((motor) => (
                  <option key={motor.motor} value={motor.motor}>
                    {motor.rotulo}
                  </option>
                ))}
              </optgroup>
              <optgroup label={t("canvasConfiguracoes.motores.agentesAcp")}>
                {agentes.map((motor) => (
                  <option key={motor.motor} value={motor.motor}>
                    {motor.rotulo}
                  </option>
                ))}
              </optgroup>
            </>
          )}
        </select>
      </div>
      <div className="linha-de-campo">
        <span className="rotulo-de-campo">
          <label htmlFor={`${id}-modelo`}>{t("canvasConfiguracoes.subagentes.modelo")}</label>
          <Dica sobre={t("canvasConfiguracoes.subagentes.modelo")} titulo={t("canvasConfiguracoes.subagentes.modeloDica")}>
            {t("canvasConfiguracoes.subagentes.modeloExplicacao")}
          </Dica>
        </span>
        <div className="flex flex-col gap-1">
          <select
            id={`${id}-modelo`}
            className="select campo-escuro select-do-subagente"
            value={valorDoModelo}
            disabled={familia === "acp"}
            aria-describedby={familia === "acp" ? `${id}-modelo-acp` : undefined}
            onChange={(evento) => {
              const valor = evento.target.value;
              focarNoOutroModelo.current = valor === OUTRO_MODELO;
              setOutroModelo(valor === OUTRO_MODELO);
              aoMudar({ modelo: valor === OUTRO_MODELO ? "" : valor });
            }}
          >
            <option value={HERDAR}>{t("canvasConfiguracoes.subagentes.herdar")}</option>
            {familia === "claude" &&
              MODELOS_CLAUDE_DO_SUBAGENTE.map((modelo) => (
                <option key={modelo.valor} value={modelo.valor}>
                  {modelo.rotulo}
                </option>
              ))}
            {familia === "cli" && subagente.motor !== undefined && (
              <>
                <option value={MODELO_PADRAO_DO_CLI}>{ROTULO_DO_MODELO_PADRAO_DO_CLI}</option>
                {modelosDoCli(subagente.motor).map((modelo) => (
                  <option key={modelo.modelo} value={modelo.modelo}>
                    {modelo.nome}
                  </option>
                ))}
                <option value={OUTRO_MODELO}>{t("canvasConfiguracoes.menuDeModelo.outroModelo")}</option>
              </>
            )}
          </select>
          {familia === "cli" && valorDoModelo === OUTRO_MODELO && (
            <input
              className="input campo-escuro mono"
              aria-label={t("canvasConfiguracoes.subagentes.idDoModelo")}
              value={subagente.modelo}
              placeholder={t("canvasConfiguracoes.subagentes.idExemplo")}
              maxLength={64}
              spellCheck={false}
              ref={campoDoOutroModelo}
              aria-invalid={problemaDoModelo !== null}
              onChange={(evento) => aoMudar({ modelo: evento.target.value.trim() })}
            />
          )}
          {familia === "acp" && (
            <span id={`${id}-modelo-acp`} className="hint">
              {t("canvasConfiguracoes.subagentes.valeModeloAgente")}
            </span>
          )}
        </div>
      </div>
      <div className="linha-de-campo">
        <span className="rotulo-de-campo">
          <label htmlFor={`${id}-descricao`}>{t("canvasConfiguracoes.subagentes.quandoUsar")}</label>
          <Dica sobre={t("canvasConfiguracoes.subagentes.quandoUsar")} titulo={t("canvasConfiguracoes.subagentes.quandoDica")}>
            {t("canvasConfiguracoes.subagentes.quandoExplicacao")}
          </Dica>
        </span>
        <input
          id={`${id}-descricao`}
          className="input campo-escuro"
          value={subagente.descricao}
          placeholder={t("canvasConfiguracoes.subagentes.quandoExemplo")}
          maxLength={TAMANHO_MAXIMO_DA_DESCRICAO_DO_SUBAGENTE}
          onChange={(evento) => aoMudar({ descricao: evento.target.value })}
        />
      </div>
      <div className="linha-de-campo">
        <span className="rotulo-de-campo">
          <label htmlFor={`${id}-prompt`}>{t("canvasConfiguracoes.subagentes.prompt")}</label>
          <Dica sobre={t("canvasConfiguracoes.subagentes.prompt")} titulo={t("canvasConfiguracoes.subagentes.promptDica")}>
            {t("canvasConfiguracoes.subagentes.promptExplicacao")}
          </Dica>
        </span>
        <div className="flex flex-col gap-1">
          <textarea
            id={`${id}-prompt`}
            className="textarea campo-escuro textarea-instrucoes textarea-do-subagente custom-scrollbar"
            rows={9}
            value={subagente.prompt}
            placeholder={t("canvasConfiguracoes.subagentes.promptExemplo")}
            aria-invalid={passouDoPrompt}
            onChange={(evento) => aoMudar({ prompt: evento.target.value })}
          />
          <span className={`font-mono self-end text-[10.5px] ${passouDoPrompt ? "text-error" : "text-muted"}`} aria-live="polite">
            {formatarNumero(tamanhoDoPrompt)} / {formatarNumero(TAMANHO_MAXIMO_DO_PROMPT_DO_SUBAGENTE)}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3 border-t border-border pt-3">
        <button type="button" className="btn btn-sm btn-danger" onClick={aoRemover}>
          {t("canvasConfiguracoes.subagentes.remover")}
        </button>
        {problema !== null && <span className="text-[11px] text-warning">{t("canvasConfiguracoes.padroes.paraSalvar", { problema })}</span>}
      </div>
    </div>
  );
}

interface Props {
  aoFechar: () => void;
  /** Depois de salvar: a página atualiza a contagem do botão da barra. */
  aoSalvar: () => void;
}

/**
 * Subagentes prontos, logo abaixo da barra do canvas, em mestre e detalhe:
 * a lista à esquerda e o escolhido à direita. Todo orquestrador recebe a
 * lista e decide quando chamar cada um pela frase de "quando usar". Salva só
 * `subagentesProntos` (a lista troca inteira no servidor).
 */
export function PainelDeSubagentes({ aoFechar, aoSalvar }: Props) {
  const [salvos, setSalvos] = useState<DadosDoSubagentePronto[] | null>(null);
  const [subagentes, setSubagentes] = useState<SubagenteEmEdicao[]>([]);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const proximaChave = useRef(0);
  const campoDoNome = useRef<HTMLInputElement>(null);
  const focarNoNome = useRef(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const idDoLimite = useId();

  useEffect(() => {
    let atual = true;
    api
      .lerPreferencias()
      .then((preferencias) => {
        if (atual) {
          const salvosAgora = preferencias.subagentesProntos.map(semChave);
          const lista = salvosAgora.map((subagente, indice) => ({ ...subagente, chave: `salvo-${indice}` }));
          setSalvos(salvosAgora);
          setSubagentes(lista);
          setEscolhido(lista[0]?.chave ?? null);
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

  // Esc fecha sem salvar, como o Cancelar. Só o Esc dado no painel (ou sem
  // nada focado): o painel não é modal, e um Esc num terminal, numa nota ou
  // num menu da criação não pode jogar fora a edição daqui.
  const painel = useRef<HTMLElement>(null);
  useEffect(() => {
    function aoTeclar(evento: KeyboardEvent) {
      const alvo = evento.target;
      const noPainel = alvo === document.body || (alvo instanceof Node && painel.current?.contains(alvo) === true);
      if (evento.key === "Escape" && !evento.defaultPrevented && noPainel) {
        aoFechar();
      }
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aoFechar]);

  // Um subagente novo já abre com o cursor no nome.
  useEffect(() => {
    if (focarNoNome.current) {
      focarNoNome.current = false;
      campoDoNome.current?.focus();
    }
  }, [escolhido]);

  const atual = subagentes.find((subagente) => subagente.chave === escolhido) ?? null;
  const cheia = subagentes.length >= MAXIMO_DE_SUBAGENTES_PRONTOS;
  const problemas = new Map(subagentes.map((subagente) => [subagente.chave, problemaDo(subagente, subagentes)]));
  const algumProblema = [...problemas.values()].some((problema) => problema !== null);
  const alterado = salvos !== null && JSON.stringify(subagentes.map(semChave)) !== JSON.stringify(salvos);
  // Os que estavam ligados e ficam desligados ao salvar: o servidor cancela o que estiver rodando deles.
  const desligando = subagentes
    .filter((subagente) => !subagenteAtivo(subagente))
    .filter((subagente) => salvos?.some((salvo) => salvo.nome === subagente.nome && subagenteAtivo(salvo)) === true)
    .map((subagente) => subagente.nome);

  function novo(): void {
    const chave = `novo-${proximaChave.current++}`;
    setSubagentes((atuais) => [...atuais, { chave, nome: "", descricao: "", prompt: "", modelo: "herdar", ativo: true }]);
    focarNoNome.current = true;
    setEscolhido(chave);
  }

  function alterar(alteracao: Partial<DadosDoSubagentePronto>): void {
    setSubagentes((atuais) =>
      atuais.map((subagente) => (subagente.chave === escolhido ? { ...subagente, ...alteracao } : subagente)),
    );
  }

  function alternarAtivo(chave: string): void {
    setSubagentes((atuais) =>
      atuais.map((subagente) =>
        subagente.chave === chave ? { ...subagente, ativo: !subagenteAtivo(subagente) } : subagente,
      ),
    );
  }

  function remover(): void {
    const indice = subagentes.findIndex((subagente) => subagente.chave === escolhido);
    const restantes = subagentes.filter((subagente) => subagente.chave !== escolhido);
    setSubagentes(restantes);
    // Fica no vizinho: o que veio para o lugar dele, ou o anterior se era o último.
    setEscolhido(restantes[Math.min(indice, restantes.length - 1)]?.chave ?? null);
  }

  async function salvar(): Promise<void> {
    setErro(null);
    setSalvando(true);
    try {
      const preferencias = await api.alterarPreferencias({ subagentesProntos: subagentes.map(semChave) });
      setSalvos(preferencias.subagentesProntos.map(semChave));
      aoSalvar();
      aoFechar();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section ref={painel} className="painel-flutuante vidro-modal painel-da-barra painel-de-subagentes mt-2" aria-label={t("canvasConfiguracoes.subagentes.prontos")}>
      <header className="painel-da-barra-cabecalho">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-[14px]">{t("canvasConfiguracoes.subagentes.prontos")}</h2>
          <span className="text-support">
            {t("canvasConfiguracoes.subagentes.subtitulo")}
          </span>
        </div>
        <button type="button" className="botao-icone shrink-0" aria-label={t("canvasConfiguracoes.subagentes.fechar")} onClick={aoFechar}>
          <IconeFechar tamanho={16} />
        </button>
      </header>

      {salvos === null ? (
        <div className="painel-da-barra-corpo">
          {erro === null ? <span className="hint">{t("canvasConfiguracoes.menuNovo.carregando")}</span> : <div className="alert alert-error">{erro}</div>}
        </div>
      ) : subagentes.length === 0 ? (
        <div className="subagentes-vazio">
          <IconePessoas tamanho={22} className="text-muted" />
          <strong className="font-titulo text-[13px]">{t("canvasConfiguracoes.subagentes.nenhum")}</strong>
          <span className="text-support max-w-sm">
            {t("canvasConfiguracoes.subagentes.vazioExplicacao")}
          </span>
          <button type="button" className="btn btn-sm btn-outline" onClick={novo}>
            {t("canvasConfiguracoes.subagentes.novo")}
          </button>
        </div>
      ) : (
        <div className="subagentes-corpo">
          <div className="subagentes-lista">
            <ul className="custom-scrollbar" aria-label={t("canvasConfiguracoes.subagentes.lista")}>
              {subagentes.map((subagente) => {
                const ativo = subagenteAtivo(subagente);
                const nomeVisivel = subagente.nome === "" ? t("canvasConfiguracoes.subagentes.semNome") : subagente.nome;
                const rotuloDoChip = rotuloDoChipDoSubagente(subagente);
                return (
                  <li key={subagente.chave} className="item-subagente-linha">
                    <button
                      type="button"
                      className={`item-subagente ${ativo ? "" : "item-subagente-desativado"}`}
                      aria-pressed={subagente.chave === escolhido}
                      onClick={() => setEscolhido(subagente.chave)}
                    >
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`mono item-subagente-nome item-subagente-apagavel truncate ${subagente.nome === "" ? "text-muted italic" : "text-primary"}`}
                        >
                          {nomeVisivel}
                        </span>
                        {problemas.get(subagente.chave) !== null && (
                          <span className="ponto-de-status ponto-pendente" title={problemas.get(subagente.chave) ?? undefined} />
                        )}
                        {ativo ? (
                          <span className="chip-de-modelo ml-auto" title={rotuloDoChip}>
                            {rotuloDoChip}
                          </span>
                        ) : (
                          <span className="chip-de-modelo chip-desativado ml-auto">{t("canvasConfiguracoes.menuNovo.desativado")}</span>
                        )}
                      </span>
                      <span className="item-subagente-apagavel truncate text-[11.5px] text-muted">
                        {subagente.descricao.trim() === "" ? t("canvasConfiguracoes.subagentes.descrevaQuando") : subagente.descricao}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      className="interruptor interruptor-do-subagente"
                      aria-checked={ativo}
                      aria-label={t(ativo ? "canvasConfiguracoes.subagentes.desativar" : "canvasConfiguracoes.subagentes.ativar", { nome: nomeVisivel })}
                      title={ativo ? t("canvasConfiguracoes.subagentes.ligado") : t("canvasConfiguracoes.subagentes.desligado")}
                      onClick={() => alternarAtivo(subagente.chave)}
                    >
                      <span className="interruptor-trilho" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-col gap-1.5 border-t border-border p-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn btn-sm btn-ghost flex-1"
                  disabled={cheia}
                  aria-describedby={cheia ? idDoLimite : undefined}
                  onClick={novo}
                >
                  {t("canvasConfiguracoes.subagentes.novo")}
                </button>
                <span className={`mono ${cheia ? "text-warning" : "text-muted"}`}>
                  {subagentes.length} / {MAXIMO_DE_SUBAGENTES_PRONTOS}
                </span>
              </div>
              {cheia && (
                <span id={idDoLimite} className="text-center text-[11px] text-muted">
                  {t("canvasConfiguracoes.subagentes.limite", { max: MAXIMO_DE_SUBAGENTES_PRONTOS })}
                </span>
              )}
            </div>
          </div>
          {atual !== null && (
            <EditorDoSubagente
              key={atual.chave}
              subagente={atual}
              problema={problemas.get(atual.chave) ?? null}
              aoMudar={alterar}
              aoRemover={remover}
              campoDoNome={campoDoNome}
            />
          )}
        </div>
      )}

      {desligando.length > 0 && (
        <div className="alert alert-warning mx-4 mb-1" role="status">
          {t(desligando.length > 1 ? "canvasConfiguracoes.subagentes.cancelaVarios" : "canvasConfiguracoes.subagentes.cancelaUm", { nomes: emLista(desligando.map((nome) => t("canvasConfiguracoes.subagentes.oNome", { nome }))) })}
        </div>
      )}
      {salvos !== null && erro !== null && <div className="alert alert-error mx-4 mb-1">{erro}</div>}
      <div className="painel-da-barra-rodape">
        <span className="mr-auto text-support">{t("canvasConfiguracoes.subagentes.rodam")}</span>
        <button type="button" className="btn btn-sm btn-ghost" onClick={aoFechar}>
          {t("canvasConfiguracoes.integracoes.cancelar")}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-cta"
          onClick={() => void salvar()}
          disabled={salvando || !alterado || algumProblema}
        >
          {salvando ? t("canvasConfiguracoes.padroes.salvando") : t("canvasConfiguracoes.padroes.salvar")}
        </button>
      </div>
    </section>
  );
}
