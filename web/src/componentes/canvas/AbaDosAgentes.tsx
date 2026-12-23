import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as EventoDeTeclado,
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
  textoDoTeste,
  validarAgente,
} from "../../shared/agentesAcp";
import { api, ErroDaApi, mensagemDeErro } from "../../shared/api/cliente";
import { entrarNoMotor, ErroDosMotoresDoComputador, motoresDoComputadorDisponiveis } from "../../shared/api/motoresDoComputador";
import type { AgenteAcp, DadosDoAgenteAcp, ModeloProntoDeAgente, SituacaoDoMotor, TipoDeMotor } from "../../shared/api/tipos";
import { type AcoesDosShells, useAcoesDosShellsSeHouver } from "../../shared/canvas/shells";
import { motoresDoCatalogo, registrarMotor, registrarMotores } from "../../shared/catalogoDosMotores";
import "../../theme/motores.css";
import { SecaoContasDoClaude } from "./SecaoContasDoClaude";

/*
 * A aba "Agentes de IA" das Configurações: um cartão por motor (os embutidos e os agentes ACP cadastrados), com o
 * estado, o que fazer, Entrar (abre um terminal no canvas e digita o login), Testar conexão e, nos cadastrados,
 * Editar e Remover (com Desfazer). Embaixo, o cadastro de um agente ACP: um modelo pronto ou um comando livre.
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
    return "Este servidor ainda não sabe verificar os motores. Atualize o app.";
  }
  return `Não deu para verificar os motores: ${mensagemDeErro(falha)}`;
}

function falhaDosAgentes(falha: unknown): string {
  if (falha instanceof ErroDaApi && falha.status === 404) {
    return "Este servidor ainda não aceita agentes ACP. Atualize o app para cadastrar outros agentes.";
  }
  return `Não deu para ler os agentes cadastrados: ${mensagemDeErro(falha)}`;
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
              : "O servidor mandou a lista dos motores num formato que a tela não entende.",
        agentes: listagem === null ? anterior.agentes : Array.isArray(listagem.agentes) ? listagem.agentes : [],
        modelosProntos:
          listagem !== null && Array.isArray(listagem.modelosProntos) ? listagem.modelosProntos : anterior.modelosProntos,
        erroDosAgentes:
          listagem !== null
            ? null
            : agentes.status === "rejected"
              ? falhaDosAgentes(agentes.reason)
              : "O servidor mandou os agentes num formato que a tela não entende.",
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
  return entradas.sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR", { sensitivity: "base" }));
}

// ---------------- Cartão do motor ----------------

type NivelDoResultado = "info" | "ok" | "aviso" | "erro";

interface Resultado {
  nivel: NivelDoResultado;
  texto: string;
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
  const detalhes = [
    textoDaVersao(situacao?.versao ?? null),
    situacao?.caminho ?? (agente === null ? null : linhaDeComando(agente)),
  ].filter((parte): parte is string => parte !== null && parte !== "");

  const testar = async () => {
    if (testando) {
      return;
    }
    setTestando(true);
    setResultado({ nivel: "info", texto: `Testando o ${rotulo}…` });
    try {
      const nova = await api.testarMotor(motor);
      aoVerificar(nova);
      const pronto = lerSituacaoDoMotor(nova, rotulo).nivel === "pronto";
      setResultado({ nivel: pronto ? "ok" : "aviso", texto: textoDoTeste(nova) });
    } catch (falha) {
      setResultado({
        nivel: "erro",
        texto:
          falha instanceof ErroDaApi && falha.status === 404
            ? `O ${rotulo} não existe mais no servidor. Clique em Verificar de novo.`
            : `Não deu para testar: ${mensagemDeErro(falha)}`,
      });
    } finally {
      setTestando(false);
    }
  };

  /** No app desktop, o Codex entra sem terminal (o app abre o navegador); falhou, o terminal fica de alternativa. */
  const entrarSemTerminal = async (): Promise<boolean> => {
    setEntrando(true);
    setResultado({ nivel: "info", texto: `Abrimos o navegador para você entrar no ${rotulo}. Termine por lá e volte aqui.` });
    try {
      await entrarNoMotor("codex");
      setResultado({ nivel: "ok", texto: `Conectado ao ${rotulo}.` });
      setEntrando(false);
      await testar();
      return true;
    } catch (falha) {
      const motivo = falha instanceof Error ? falha.message : String(falha);
      if (falha instanceof ErroDosMotoresDoComputador && (falha.codigo === "cancelado" || falha.codigo === "sem-assinatura")) {
        setResultado({ nivel: "aviso", texto: motivo });
        return true;
      }
      setResultado({ nivel: "aviso", texto: `${motivo} Abrindo o terminal como alternativa…` });
      return false;
    } finally {
      setEntrando(false);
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
      setResultado({ nivel: "info", texto: `Rode ${comandoDeLogin} num terminal deste computador e depois teste a conexão.` });
      return;
    }
    setEntrando(true);
    try {
      // O terminal abre na pasta dos projetos: o login não depende de pasta.
      const { raiz } = await api.listarPastas();
      shells.abrirShell({ pasta: raiz }, { comandoInicial: comandoDeLogin });
      setResultado({
        nivel: "info",
        texto: `Um terminal abriu no canvas rodando ${comandoDeLogin}. Termine o login por lá e clique em Testar conexão.`,
      });
    } catch (falha) {
      setResultado({ nivel: "erro", texto: `Não deu para abrir o terminal: ${mensagemDeErro(falha)}` });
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
      setResultado({
        nivel: "aviso",
        texto: `${agente.nome} é o motor padrão dos novos orquestradores. Se remover, o padrão volta para Automático. Clique em Confirmar remoção para seguir.`,
      });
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
            : { nivel: "erro", texto: `Não deu para remover: ${mensagemDeErro(falha)}` },
        );
        setConfirmandoRemocao(false);
        setRemovendo(false);
        return;
      }
    }
    await aoRemovido(agente, eraPadrao);
  };

  return (
    <article
      className={`cartao-do-motor cartao-do-motor-${leitura.nivel}`}
      aria-labelledby={`${id}-nome`}
      aria-describedby={`${id}-orientacao`}
      aria-busy={testando}
      data-motor={motor}
      style={{ "--ordem": ordem } as CSSProperties}
    >
      <div className="cartao-do-motor-sigla" aria-hidden="true">
        {siglaDoMotor(rotulo)}
        <i className="cartao-do-motor-led" />
      </div>
      <div className="cartao-do-motor-corpo">
        <div className="cartao-do-motor-topo">
          <h4 id={`${id}-nome`}>{rotulo}</h4>
          {tipo === "acp" && <span className="chip">ACP</span>}
          <span className="selo-do-motor">{leitura.selo}</span>
        </div>
        {detalhes.length > 0 && (
          <p className="cartao-do-motor-detalhe mono" title={detalhes.join(" · ")}>
            {detalhes.join(" · ")}
          </p>
        )}
        <p id={`${id}-orientacao`} className="cartao-do-motor-orientacao">
          {leitura.orientacao}
        </p>
        <div className="cartao-do-motor-acoes">
          {podeEntrar && (
            <button
              type="button"
              className={`btn btn-sm ${leitura.nivel === "sem-login" ? "btn-cta" : "btn-outline"}`}
              aria-label={`Entrar no ${rotulo}`}
              title={
                motor === "codex" && motoresDoComputadorDisponiveis()
                  ? "Abre o navegador para você entrar na sua conta"
                  : `Abre um terminal no canvas e roda ${comandoDeLogin}`
              }
              aria-busy={entrando}
              disabled={entrando}
              onClick={() => void entrar()}
            >
              {entrando ? "Abrindo…" : "Entrar"}
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-outline"
            aria-label={`Testar a conexão do ${rotulo}`}
            title="Verifica de novo, sem gastar cota"
            disabled={testando}
            onClick={() => void testar()}
          >
            {testando ? "Testando…" : "Testar conexão"}
          </button>
          {agente !== null && (
            <>
              <span className="cartao-do-motor-respiro" aria-hidden="true" />
              <button
                id={idDoEditar}
                type="button"
                className="btn btn-sm btn-ghost"
                aria-label={`Editar ${rotulo}`}
                aria-expanded={editando}
                onClick={() => aoEditar(agente)}
              >
                Editar
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                aria-label={confirmandoRemocao ? `Confirmar a remoção de ${rotulo}` : `Remover ${rotulo}`}
                aria-busy={removendo}
                disabled={removendo}
                onClick={() => void remover()}
              >
                {removendo ? "Removendo…" : confirmandoRemocao ? "Confirmar remoção" : "Remover"}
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
      </div>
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
        {obrigatorio && <span className="campo-obrigatorio"> (obrigatório)</span>}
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

  const titulo = modo === "novo" ? "Adicionar agente ACP" : `Editar ${inicial.nome}`;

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
          <legend className="sr-only">De onde o agente vem</legend>
          <div className="segmentado">
            {(
              [
                { origem: "modelo", rotulo: "Modelo pronto", dica: "Preenche tudo por você" },
                { origem: "livre", rotulo: "Comando livre", dica: "Qualquer CLI que fale ACP" },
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
          <legend className="label">Escolha o agente</legend>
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
              Escolha um dos agentes ou passe para Comando livre.
            </span>
          )}
        </fieldset>
      )}

      {modelo !== null && escolhendoModelo && (
        <p className="hint nota-do-modelo-pronto">
          Preenchido com o modelo do {modelo.nome}; dá para ajustar.{" "}
          <a href={modelo.site} target="_blank" rel="noreferrer noopener" className="link-do-agente">
            Site do {modelo.nome}
            <span aria-hidden="true"> ↗</span>
            <span className="sr-only"> (abre fora do app)</span>
          </a>
        </p>
      )}

      {!faltaModelo && (
        <div className="campos-do-agente">
          <CampoDoFormulario
            id={`${id}-nome`}
            campo="nome"
            rotulo="Nome"
            valor={rascunho.nome}
            obrigatorio
            maxLength={LIMITE_DO_NOME_DO_AGENTE + 20}
            placeholder="Ex.: Qwen Code"
            ajuda="Como ele aparece na escolha do motor."
            erro={erroVisivel("nome")}
            registrar={registrar("nome")}
            aoMudar={mudar}
            aoSair={tocar("nome")}
          />
          <CampoDoFormulario
            id={`${id}-comando`}
            campo="comando"
            rotulo="Comando"
            valor={rascunho.comando}
            obrigatorio
            mono
            placeholder="Ex.: qwen"
            ajuda="O programa, como você o roda no terminal."
            erro={erroVisivel("comando")}
            registrar={registrar("comando")}
            aoMudar={mudar}
            aoSair={tocar("comando")}
          />
          <CampoDoFormulario
            id={`${id}-argumentos`}
            campo="argumentos"
            rotulo="Argumentos"
            valor={rascunho.argumentos}
            largo
            mono
            placeholder="Ex.: --experimental-acp"
            ajuda="Separados por espaço; use aspas para um argumento com espaços."
            erro={erroVisivel("argumentos")}
            registrar={registrar("argumentos")}
            aoMudar={mudar}
            aoSair={tocar("argumentos")}
          />
          <CampoDoFormulario
            id={`${id}-instalar`}
            campo="comoInstalar"
            rotulo="Como instalar"
            valor={rascunho.comoInstalar}
            mono
            placeholder="Ex.: npm install -g @qwen-code/qwen-code"
            ajuda="Aparece no cartão enquanto ele não estiver instalado."
            aoMudar={mudar}
          />
          <CampoDoFormulario
            id={`${id}-entrar`}
            campo="comoEntrar"
            rotulo="Como entrar"
            valor={rascunho.comoEntrar}
            mono
            placeholder="Ex.: qwen"
            ajuda="O que o Entrar digita no terminal. Vazio: sem login pelo terminal."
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
          Cancelar
        </button>
        <button type="submit" className="btn btn-sm btn-cta" disabled={salvando} aria-busy={salvando}>
          {salvando ? "Salvando…" : modo === "novo" ? "Adicionar agente" : "Salvar alterações"}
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
      texto: `${salvo.nome} ${editado === null ? "foi adicionado" : "foi salvo"}. Clique em Testar conexão para ver se ele responde.`,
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
        doPadrao = " O motor padrão dos novos orquestradores voltou para Automático.";
      } catch (falha) {
        doPadrao = ` Não deu para voltar o motor padrão para Automático: ${mensagemDeErro(falha)}`;
      }
    }
    tirarAgente(agente.id);
    if (edicao?.tipo === "editar" && edicao.agente.id === agente.id) {
      setEdicao(null);
    }
    setFaixa({ nivel: "ok", texto: `${agente.nome} foi removido.${doPadrao}`, desfazer: agente, eraPadrao });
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
          doPadrao = " Ele é de novo o motor padrão dos novos orquestradores.";
        } catch (falha) {
          doPadrao = ` Não deu para torná-lo o motor padrão de novo: ${mensagemDeErro(falha)}`;
        }
      }
      setFaixa({ nivel: "ok", texto: `${devolvido.nome} voltou.${doPadrao}` });
      setFocar(idDoEditar(devolvido.id));
      recarregar();
    } catch (falha) {
      setFaixa({
        nivel: "erro",
        texto: `Não deu para trazer ${agente.nome} de volta: ${mensagemDeErro(falha)}`,
        desfazer: agente,
        eraPadrao,
      });
    } finally {
      setDesfazendo(false);
    }
  };

  const cartao = (entrada: { motor: string; rotulo: string; tipo: TipoDeMotor; situacao: SituacaoDoMotor | null; agente: AgenteAcp | null }, ordem: number) => (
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
    />
  );

  return (
    <div className="agentes-de-ia">
      <p className="agentes-de-ia-introducao">
        Os motores que rodam seus Orquestradores e Subagentes. Entre uma vez em cada um neste computador; qualquer CLI
        que fale ACP também pode virar um motor.
      </p>

      <div className="agentes-de-ia-cabecalho">
        <h3 className="cfgapp-titulo" id={`${id}-embutidos`}>
          Embutidos
        </h3>
        {!dados.carregando && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-busy={dados.atualizando}
            disabled={dados.atualizando}
            onClick={recarregar}
          >
            {dados.atualizando ? "Verificando…" : "Verificar de novo"}
          </button>
        )}
      </div>
      {dados.carregando ? (
        <EsqueletoDosCartoes quantidade={4} rotulo="Verificando os motores…" />
      ) : dados.motores === null ? (
        <div className="alert alert-error agentes-de-ia-falha" role="alert">
          <span>{dados.erroDosMotores ?? "Não deu para verificar os motores."}</span>
          <button type="button" className="btn btn-sm btn-outline" onClick={recarregar} disabled={dados.atualizando}>
            Tentar de novo
          </button>
        </div>
      ) : (
        <>
          {dados.erroDosMotores !== null && (
            <p className="alert alert-warning" role="alert">
              {dados.erroDosMotores} Os cartões mostram a última verificação.
            </p>
          )}
          <ul className="lista-de-motores" aria-labelledby={`${id}-embutidos`}>
            {embutidos.map((situacao, indice) => (
              <li key={situacao.motor}>
                {cartao(
                  { motor: situacao.motor, rotulo: situacao.rotulo || situacao.motor, tipo: "embutido", situacao, agente: null },
                  indice,
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="cfgapp-titulo" id={`${id}-agentes`}>
        Agentes ACP
      </h3>
      {dados.carregando ? (
        <EsqueletoDosCartoes quantidade={1} rotulo="Lendo os agentes cadastrados…" />
      ) : (
        <>
          {dados.erroDosAgentes !== null && (
            <div className="alert alert-error agentes-de-ia-falha" role="alert">
              <span>{dados.erroDosAgentes}</span>
              <button type="button" className="btn btn-sm btn-outline" onClick={recarregar} disabled={dados.atualizando}>
                Tentar de novo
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
              <p>
                <b>Nenhum agente ACP ainda.</b> Qwen Code, OpenCode, Goose e outros CLIs que falam ACP viram motores como
                os embutidos: escolha um modelo pronto ou informe o comando.
              </p>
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
              {desfazendo ? "Desfazendo…" : "Desfazer"}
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
        !dados.carregando &&
        cadastroDisponivel && (
          <button
            id={idDoAdicionar}
            type="button"
            className={`btn btn-sm ${agentes.length === 0 ? "btn-cta" : "btn-outline"} botao-de-adicionar-agente`}
            onClick={() => {
              setFaixa(null);
              setEdicao({ tipo: "novo" });
            }}
          >
            <span aria-hidden="true">+</span> Adicionar agente ACP
          </button>
        )
      )}

      <SecaoContasDoClaude />
    </div>
  );
}
