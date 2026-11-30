import { useEffect, useId, useRef, useState } from "react";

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
import { type SituacaoDosMotores, useMotores } from "../../shared/hooks/useDadosDaConfiguracao";
import { DICA_DAS_VARIAVEIS, tamanhoDasInstrucoes } from "../../shared/instrucoes";
import { motorAutomatico, motorPadraoEfetivo } from "../../shared/motorPadrao";
import { CampoDeInstrucoes } from "../CampoDeInstrucoes";
import { Dica } from "../Dica";

/** O estado de um motor numa palavra, para a opção do seletor; nulo sem a verificação. */
function estadoNaOpcao(situacao: SituacaoDoMotor | undefined): string | null {
  if (situacao === undefined) {
    return null;
  }
  if (!situacao.instalado) {
    return "não instalado";
  }
  return situacao.logado === true ? "pronto" : situacao.logado === false ? "sem login" : "instalado";
}

/** "Automático (o primeiro pronto: hoje, Codex)"; sem a verificação, sem o "hoje". */
function rotuloDoAutomatico(motores: SituacaoDosMotores): string {
  if (motores.motores === null) {
    return motores.naoVerificou ? "Automático (o primeiro pronto)" : "Automático (o primeiro pronto: verificando…)";
  }
  return `Automático (o primeiro pronto: hoje, ${rotuloDoMotor(motorAutomatico(motores.motores))})`;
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
          Motor padrão dos novos Orquestradores
        </label>
        <Dica sobre="Motor padrão dos novos Orquestradores" titulo="Onde nasce um orquestrador novo.">
          Vale para o orquestrador e os subagentes de cada orquestrador criado daqui em diante; os que já existem não
          mudam, e cada um continua editável na engrenagem. Automático escolhe o primeiro motor instalado e logado, na
          ordem da lista; sem nenhum, o Claude Code.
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
        {desconhecido && <option value={valor}>{`${valor} (não encontrado)`}</option>}
      </select>
      {caiNoAutomatico ? (
        <span className="text-[11px] text-warning" role="status">
          {`${rotuloDoMotor(valor)} não está instalado: até estar, os novos vão para o Automático (hoje, ${rotuloDoMotor(efetivo)}).`}
        </span>
      ) : (
        <span className="text-support">Os orquestradores que já existem não mudam.</span>
      )}
    </div>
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
    return "dê um nome.";
  }
  if (todos.some((outro) => outro.chave !== perfil.chave && chaveDoNome(outro.nome) === nome)) {
    return `troque o nome: já existe um "${perfil.nome.trim()}".`;
  }
  const tamanho = tamanhoDasInstrucoes(perfil.texto);
  if (tamanho === 0) {
    return "escreva o texto.";
  }
  if (tamanho > TAMANHO_MAXIMO_DAS_INSTRUCOES) {
    return `encurte o texto para até ${TAMANHO_MAXIMO_DAS_INSTRUCOES.toLocaleString("pt-BR")} caracteres.`;
  }
  return null;
}

interface Props {
  /** Depois de salvar: a página recarrega o que depende das instruções (os indicadores dos terminais). */
  aoSalvar?: () => void;
}

/**
 * A aba Padrões: o motor padrão dos novos orquestradores (ADR-55), as
 * instruções gerais (valem para todo orquestrador sem instruções próprias) e
 * os perfis de instruções (textos com nome que a ⚙ do terminal e a criação
 * copiam para as instruções do orquestrador). Salva só `motorPadrao`,
 * `instrucoesPadrao` e `perfisDeInstrucoes`, o que mudou. Descartar e Salvar
 * ocupam sempre o mesmo lugar: sem mudança ficam invisíveis, e o layout não
 * se mexe. O modelo e a permissão padrão não entram: hoje só existem por
 * orquestrador, não como configuração global.
 */
export function AbaDePadroesDasConfiguracoes({ aoSalvar }: Props) {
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
    return erro === null ? <span className="hint">carregando…</span> : <div className="alert alert-error">{erro}</div>;
  }

  return (
    <div ref={raiz} className="cfgapp-padroes">
      <p className="alert alert-info cfgapp-nota">
        Valem para todo orquestrador. Cada um pode mudar os seus, na engrenagem da própria janela.
      </p>

      <SeletorDoMotorPadrao valor={motorPadrao} aoMudar={mudarMotorPadrao} />

      <CampoDeInstrucoes
        rotulo="Instruções gerais"
        ajuda={`Valem a partir do próximo pedido de cada orquestrador. ${DICA_DAS_VARIAVEIS}`}
        placeholder="Ex.: Responda sempre em português, com tópicos curtos."
        valor={instrucoes}
        aoMudar={editarInstrucoes}
        linhas={8}
        dica={
          <Dica sobre="Instruções gerais" titulo="Valem para todos os orquestradores.">
            Entram no prompt de todo orquestrador que não tem instruções próprias. As instruções de um orquestrador
            substituem estas. Valem a partir do próximo pedido.
          </Dica>
        }
      />

      <section className="cfgapp-perfis" aria-labelledby={idDosPerfis}>
        <div className="flex flex-col gap-0.5">
          <span className="flex items-center gap-1.5">
            <h3 id={idDosPerfis} className="label">
              Perfis de instruções
            </h3>
            <Dica sobre="Perfis de instruções" titulo="Textos prontos para reaproveitar.">
              Aparecem em &quot;Aplicar perfil…&quot;, junto das instruções de cada orquestrador (na engrenagem do
              terminal e na criação). Aplicar copia o texto para as instruções dele: editar ou apagar o perfil depois não
              muda quem já o usou.
            </Dica>
          </span>
          <span className="text-support">Instruções que você usa em mais de um orquestrador, para aplicar sem copiar.</span>
        </div>

        {perfis.map((perfil, indice) => {
          const problema = problemas.get(perfil.chave) ?? null;
          return (
            <fieldset
              key={perfil.chave}
              className="flex flex-col gap-2 rounded-md border border-border p-3"
              aria-label={`Perfil ${indice + 1}`}
            >
              <div className="flex items-center gap-2">
                <input
                  data-perfil={perfil.chave}
                  className="input campo-escuro min-w-0 flex-1"
                  aria-label="Nome do perfil"
                  value={perfil.nome}
                  placeholder="Ex.: Backend com testes"
                  maxLength={TAMANHO_MAXIMO_DO_NOME_DO_PERFIL}
                  onChange={(evento) => alterarPerfil(perfil.chave, { nome: evento.target.value })}
                />
                <button type="button" className="btn btn-sm btn-danger shrink-0" onClick={() => removerPerfil(perfil.chave)}>
                  Apagar
                </button>
              </div>
              <CampoDeInstrucoes
                rotulo="Texto do perfil"
                ajuda={DICA_DAS_VARIAVEIS}
                placeholder="Ex.: Use Jest nos testes e rode o lint antes de concluir."
                valor={perfil.texto}
                aoMudar={(texto) => alterarPerfil(perfil.chave, { texto })}
                linhas={4}
              />
              {problema !== null && <span className="text-[11px] text-warning">Para salvar, {problema}</span>}
            </fieldset>
          );
        })}

        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-sm btn-outline" disabled={cheia} onClick={novoPerfil}>
            + Novo perfil
          </button>
          <span className={`mono ${cheia ? "text-warning" : "text-muted"}`}>
            {perfis.length} / {MAXIMO_DE_PERFIS_DE_INSTRUCOES}
          </span>
        </div>
      </section>

      {erro !== null && <div className="alert alert-error">{erro}</div>}

      {/* Sempre no fim da aba, colada à base da rolagem; sem mudança, só os botões somem (o espaço fica). */}
      <div className="cfgapp-acoes">
        <span className="hint" role="status">
          {recemSalvo && !alterado ? "Alterações salvas." : ""}
        </span>
        <div className="cfgapp-acoes-botoes" data-oculto={alterado ? undefined : ""}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={descartar}>
            Descartar
          </button>
          <button
            type="button"
            className="btn btn-sm btn-cta"
           
            onClick={() => void salvar()}
            disabled={salvando || algumProblema}
          >
            {salvando ? "Salvando…" : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
}
