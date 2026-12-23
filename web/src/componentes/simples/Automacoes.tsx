import { type FormEvent, type KeyboardEvent, useCallback, useEffect, useId, useState } from "react";

import { formatarData } from "../../i18n";
import { mensagemDeErro } from "../../shared/api/cliente";
import {
  apiDasRotinas,
  type DadosDaExecucao,
  type FontesDeEventos,
  type NovaRotina,
  type ResumoDaRotina,
} from "../../shared/api/rotinas";
import { type EstadoDoTelegram, obterEstadoDoTelegram } from "../../shared/api/telegram";
import { NavegadorDePastas } from "../canvas/NavegadorDePastas";
import { assistenteDasAutomacoes, nomeDaPasta, pastaDeTrabalhoPadrao } from "./assistentes";
import {
  type DiaDaAutomacao,
  exemplosDeAutomacao,
  type GatilhoSimples,
  montarNovaRotina,
  pastaDeDownloads,
  problemaDoRascunho,
  type RascunhoDeAutomacao,
  rascunhoVazio,
  resumoDaAutomacao,
  type TipoDeArquivo,
} from "./automacao";
import { ts } from "./textos";

export interface DependenciasDasAutomacoes {
  listar: () => Promise<ResumoDaRotina[]>;
  criar: (nova: NovaRotina) => Promise<ResumoDaRotina>;
  alterar: (id: string, alteracoes: { ativa: boolean }) => Promise<ResumoDaRotina>;
  listarExecucoes: (id: string) => Promise<DadosDaExecucao[]>;
  fontesDeEventos: () => Promise<FontesDeEventos>;
  assistente: (pasta: string) => Promise<string>;
  estadoDoTelegram: () => Promise<EstadoDoTelegram>;
  pastaPadrao: () => Promise<string>;
}

const DEPENDENCIAS_REAIS: DependenciasDasAutomacoes = {
  listar: apiDasRotinas.listar,
  criar: apiDasRotinas.criar,
  alterar: apiDasRotinas.alterar,
  listarExecucoes: apiDasRotinas.listarExecucoes,
  fontesDeEventos: apiDasRotinas.fontesDeEventos,
  assistente: (pasta) => assistenteDasAutomacoes(pasta),
  estadoDoTelegram: obterEstadoDoTelegram,
  pastaPadrao: pastaDeTrabalhoPadrao,
};

interface Props {
  /** Abre as Configurações em Conexões (para conectar o Gmail). */
  aoAbrirConexoes: () => void;
  /** Abre a aba Telegram (para conectar o celular). */
  aoAbrirTelegram: () => void;
  dependencias?: Partial<DependenciasDasAutomacoes>;
}

const GATILHOS: readonly GatilhoSimples[] = ["email", "pasta", "telegram", "horario"];
const DIAS: readonly DiaDaAutomacao[] = ["todo-dia", 1, 2, 3, 4, 5, 6, 0];
const TIPOS: readonly TipoDeArquivo[] = ["qualquer", "pdf", "fotos"];

/** Automações (Rotinas) no Modo Simples: a lista e o criador "Quando… então…". */
export function Automacoes({ aoAbrirConexoes, aoAbrirTelegram, dependencias }: Props) {
  const dep: DependenciasDasAutomacoes = { ...DEPENDENCIAS_REAIS, ...dependencias };
  const [rotinas, setRotinas] = useState<ResumoDaRotina[] | null>(null);
  const [erroDaLista, setErroDaLista] = useState<string | null>(null);
  const [gmailConectado, setGmailConectado] = useState<boolean | null>(null);
  const [telegramConectado, setTelegramConectado] = useState<boolean | null>(null);
  const [pasta, setPasta] = useState("");

  // As dependências são estáveis por montagem: só a primeira leitura vale.
  const [carregar] = useState(() => dep);

  const recarregar = useCallback(async () => {
    try {
      setRotinas(await carregar.listar());
      setErroDaLista(null);
    } catch (falha) {
      setErroDaLista(ts("automacoes.erro.lista", { motivo: mensagemDeErro(falha) }));
    }
  }, [carregar]);

  useEffect(() => {
    void recarregar();
    void carregar
      .fontesDeEventos()
      .then((fontes) => setGmailConectado(fontes.fontes.some((fonte) => fonte.fonte === "gmail" && fonte.conectada)))
      .catch(() => setGmailConectado(false));
    void carregar
      .estadoDoTelegram()
      .then((estado) => setTelegramConectado(estado.situacao === "conectado"))
      .catch(() => setTelegramConectado(false));
    void carregar.pastaPadrao().then(setPasta);
  }, [carregar, recarregar]);

  async function alternar(rotina: ResumoDaRotina) {
    try {
      const alterada = await carregar.alterar(rotina.id, { ativa: !rotina.ativa });
      setRotinas((atuais) => atuais?.map((item) => (item.id === rotina.id ? alterada : item)) ?? null);
    } catch (falha) {
      setErroDaLista(ts("automacoes.erro.alternar", { motivo: mensagemDeErro(falha) }));
    }
  }

  return (
    <div className="ms-duas-colunas">
      <section className="ms-coluna" aria-labelledby="ms-suas-automacoes">
        <h2 id="ms-suas-automacoes" className="ms-etiqueta">
          {ts("automacoes.suas")}
        </h2>
        {erroDaLista !== null && (
          <p role="alert" className="ms-erro">
            {erroDaLista}
          </p>
        )}
        {rotinas === null && erroDaLista === null && <p className="ms-descricao">{ts("comum.carregando")}</p>}
        {rotinas !== null && rotinas.length === 0 && <p className="ms-vazio">{ts("automacoes.nenhuma")}</p>}
        {rotinas !== null && rotinas.length > 0 && (
          <ul className="ms-lista">
            {rotinas.map((rotina) => (
              <ItemDaAutomacao key={rotina.id} rotina={rotina} aoAlternar={() => void alternar(rotina)} listarExecucoes={carregar.listarExecucoes} />
            ))}
          </ul>
        )}
        <p className="ms-aviso-discreto">{ts("automacoes.avisoHonesto")}</p>
      </section>

      <CriadorDeAutomacao
        key={pasta}
        pasta={pasta}
        gmailConectado={gmailConectado}
        telegramConectado={telegramConectado}
        aoAbrirConexoes={aoAbrirConexoes}
        aoAbrirTelegram={aoAbrirTelegram}
        aoSalvar={async (rascunho) => {
          const assistenteId = await carregar.assistente(pasta);
          const criada = await carregar.criar(montarNovaRotina(rascunho, assistenteId));
          setRotinas((atuais) => [criada, ...(atuais ?? []).filter((item) => item.id !== criada.id)]);
        }}
      />
    </div>
  );
}

function ItemDaAutomacao({
  rotina,
  aoAlternar,
  listarExecucoes,
}: {
  rotina: ResumoDaRotina;
  aoAlternar: () => void;
  listarExecucoes: (id: string) => Promise<DadosDaExecucao[]>;
}) {
  const [ultima, setUltima] = useState<DadosDaExecucao | null | undefined>(undefined);

  useEffect(() => {
    if (rotina.ultimaExecucaoEm === null) {
      setUltima(null);
      return;
    }
    let ativo = true;
    listarExecucoes(rotina.id)
      .then((execucoes) => {
        if (ativo) setUltima(execucoes[0] ?? null);
      })
      .catch(() => {
        if (ativo) setUltima(null);
      });
    return () => {
      ativo = false;
    };
  }, [rotina.id, rotina.ultimaExecucaoEm, listarExecucoes]);

  const quando =
    rotina.ultimaExecucaoEm === null
      ? ts("automacoes.nuncaRodou")
      : ts("automacoes.ultimaVez", {
          quando: formatarData(new Date(rotina.ultimaExecucaoEm), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }),
        });
  const resultado =
    ultima === undefined || ultima === null
      ? null
      : ultima.situacao === "concluida"
        ? { texto: ts("automacoes.resultado.ok"), classe: "ms-selo-ok" }
        : ultima.situacao === "em_andamento" || ultima.situacao === "aguardando_aprovacao"
          ? { texto: ts("automacoes.resultado.andamento"), classe: "ms-selo-info" }
          : { texto: ts("automacoes.resultado.falhou"), classe: "ms-selo-erro" };

  return (
    <li className="ms-cartao ms-item-automacao">
      <div className="min-w-0 flex-1">
        <div className="ms-forte">{resumoDaAutomacao(rotina)}</div>
        <div className="ms-descricao ms-truncar" title={rotina.nome}>
          {rotina.nome}
        </div>
        <div className="ms-linha-pequena">
          <span>{quando}</span>
          {resultado !== null && <span className={`ms-selo ${resultado.classe}`}>{resultado.texto}</span>}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        className="ms-interruptor ms-interruptor-so"
        aria-checked={rotina.ativa}
        aria-label={ts(rotina.ativa ? "automacoes.desligar" : "automacoes.ligar", { nome: resumoDaAutomacao(rotina) })}
        onClick={aoAlternar}
      >
        <span className="ms-trilho" aria-hidden="true" />
      </button>
    </li>
  );
}

interface PropsDoCriador {
  pasta: string;
  gmailConectado: boolean | null;
  telegramConectado: boolean | null;
  aoAbrirConexoes: () => void;
  aoAbrirTelegram: () => void;
  aoSalvar: (rascunho: RascunhoDeAutomacao) => Promise<void>;
}

function CriadorDeAutomacao({ pasta, gmailConectado, telegramConectado, aoAbrirConexoes, aoAbrirTelegram, aoSalvar }: PropsDoCriador) {
  const id = useId();
  const [rascunho, setRascunho] = useState<RascunhoDeAutomacao>(() => rascunhoVazio(pasta));
  const [escolhendoPasta, setEscolhendoPasta] = useState<"gatilho" | "onde" | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salva, setSalva] = useState(false);
  const exemplos = exemplosDeAutomacao(pasta, pastaDeDownloads(pasta));

  const mudar = (parcial: Partial<RascunhoDeAutomacao>) => {
    setSalva(false);
    setRascunho((atual) => ({ ...atual, ...parcial }));
  };

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    const problema = problemaDoRascunho(rascunho);
    if (problema !== null) {
      setErro(problema);
      return;
    }
    if (rascunho.gatilho === "email" && gmailConectado !== true) {
      setErro(ts("automacoes.erro.gmail"));
      return;
    }
    setErro(null);
    setSalvando(true);
    try {
      await aoSalvar(rascunho);
      setSalva(true);
      setRascunho(rascunhoVazio(pasta));
    } catch (falha) {
      setErro(ts("automacoes.erro.salvar", { motivo: mensagemDeErro(falha) }));
    } finally {
      setSalvando(false);
    }
  }

  const aoTeclarNosGatilhos = (evento: KeyboardEvent<HTMLButtonElement>, indice: number) => {
    const total = GATILHOS.length;
    const destino =
      evento.key === "ArrowDown" || evento.key === "ArrowRight"
        ? (indice + 1) % total
        : evento.key === "ArrowUp" || evento.key === "ArrowLeft"
          ? (indice - 1 + total) % total
          : null;
    if (destino === null) return;
    evento.preventDefault();
    const proximo = GATILHOS[destino];
    if (proximo !== undefined) {
      mudar({ gatilho: proximo });
      evento.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role=radio]")[destino]?.focus();
    }
  };

  return (
    <form className="ms-cartao ms-criador" onSubmit={(evento) => void salvar(evento)} aria-labelledby={`${id}-titulo`}>
      <h2 id={`${id}-titulo`} className="ms-titulo-2">
        {ts("automacoes.nova")}
      </h2>

      <div className="ms-campo">
        <span className="ms-rotulo">{ts("automacoes.comeceExemplo")}</span>
        <div className="ms-exemplos">
          {exemplos.map((exemplo) => (
            <button
              key={exemplo.rotulo}
              type="button"
              className="ms-ficha"
              onClick={() => {
                setErro(null);
                setSalva(false);
                setRascunho(exemplo.rascunho);
              }}
            >
              {exemplo.rotulo}
            </button>
          ))}
        </div>
      </div>

      <div className="ms-campo">
        <div className="ms-quando-entao" id={`${id}-quando`}>
          <span>{ts("automacoes.quando")}</span>
          {ts("automacoes.istoAcontecer")}
        </div>
        <div className="ms-opcoes ms-opcoes-lista" role="radiogroup" aria-labelledby={`${id}-quando`}>
          {GATILHOS.map((gatilho, indice) => (
            <button
              key={gatilho}
              type="button"
              role="radio"
              className="ms-opcao ms-opcao-linha"
              aria-checked={rascunho.gatilho === gatilho}
              tabIndex={rascunho.gatilho === gatilho ? 0 : -1}
              onClick={() => mudar({ gatilho })}
              onKeyDown={(evento) => aoTeclarNosGatilhos(evento, indice)}
            >
              <span className="ms-bolinha" aria-hidden="true" />
              {ts(`automacoes.gatilho.${gatilho}`)}
            </button>
          ))}
        </div>

        {rascunho.gatilho === "email" && (
          <div className="ms-detalhe">
            {gmailConectado === false && (
              <div className="ms-aviso" role="status">
                <span>{ts("automacoes.gmailDesconectado")}</span>
                <button type="button" className="btn btn-sm" onClick={aoAbrirConexoes}>
                  {ts("automacoes.conectarGmail")}
                </button>
              </div>
            )}
            <label className="ms-campo">
              <span className="ms-rotulo-pequeno">{ts("automacoes.deQuem")}</span>
              <input
                className="ms-entrada"
                placeholder={ts("automacoes.qualquerPessoa")}
                value={rascunho.email.remetente}
                onChange={(evento) => mudar({ email: { ...rascunho.email, remetente: evento.target.value } })}
              />
            </label>
            <label className="ms-campo">
              <span className="ms-rotulo-pequeno">{ts("automacoes.assuntoContem")}</span>
              <input
                className="ms-entrada"
                value={rascunho.email.assuntoContem}
                onChange={(evento) => mudar({ email: { ...rascunho.email, assuntoContem: evento.target.value } })}
              />
            </label>
            <label className="ms-marcar">
              <input
                type="checkbox"
                checked={rascunho.email.comAnexoPdf}
                onChange={(evento) => mudar({ email: { ...rascunho.email, comAnexoPdf: evento.target.checked } })}
              />
              {ts("automacoes.soComPdf")}
            </label>
          </div>
        )}

        {rascunho.gatilho === "pasta" && (
          <div className="ms-detalhe">
            <div className="ms-campo">
              <span className="ms-rotulo-pequeno">{ts("automacoes.qualPasta")}</span>
              <div className="ms-campo-pasta">
                <div className="min-w-0 flex-1">
                  <div className="ms-forte">{rascunho.pasta.caminho === "" ? ts("automacoes.escolhaPasta") : nomeDaPasta(rascunho.pasta.caminho)}</div>
                  <div className="ms-caminho">{rascunho.pasta.caminho}</div>
                </div>
                <button type="button" className="btn btn-sm" onClick={() => setEscolhendoPasta("gatilho")}>
                  {ts("comum.trocar")}
                </button>
              </div>
            </div>
            <label className="ms-campo">
              <span className="ms-rotulo-pequeno">{ts("automacoes.tipoDeArquivo")}</span>
              <select
                className="ms-entrada"
                value={rascunho.pasta.tipo}
                onChange={(evento) => mudar({ pasta: { ...rascunho.pasta, tipo: evento.target.value as TipoDeArquivo } })}
              >
                {TIPOS.map((tipo) => (
                  <option key={tipo} value={tipo}>
                    {ts(`automacoes.tipo.${tipo}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {rascunho.gatilho === "telegram" && (
          <div className="ms-detalhe">
            {telegramConectado === false && (
              <div className="ms-aviso" role="status">
                <span>{ts("automacoes.telegramDesconectado")}</span>
                <button type="button" className="btn btn-sm" onClick={aoAbrirTelegram}>
                  {ts("automacoes.conectarTelegram")}
                </button>
              </div>
            )}
            <label className="ms-campo">
              <span className="ms-rotulo-pequeno">{ts("automacoes.aPalavra")}</span>
              <input
                className="ms-entrada"
                value={rascunho.telegram.palavraChave}
                onChange={(evento) => mudar({ telegram: { palavraChave: evento.target.value } })}
              />
            </label>
            <p className="ms-descricao">{ts("automacoes.soSuaConversa")}</p>
          </div>
        )}

        {rascunho.gatilho === "horario" && (
          <div className="ms-detalhe">
            <label className="ms-campo">
              <span className="ms-rotulo-pequeno">{ts("automacoes.quandoDia")}</span>
              <select
                className="ms-entrada"
                value={String(rascunho.horario.dia)}
                onChange={(evento) => {
                  const valor = evento.target.value;
                  const dia: DiaDaAutomacao = valor === "todo-dia" ? "todo-dia" : (Number(valor) as DiaDaAutomacao);
                  mudar({ horario: { ...rascunho.horario, dia } });
                }}
              >
                {DIAS.map((dia) => (
                  <option key={String(dia)} value={String(dia)}>
                    {dia === "todo-dia" ? ts("automacoes.todoDia") : ts(`automacoes.todo.${dia}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="ms-campo">
              <span className="ms-rotulo-pequeno">{ts("automacoes.horario")}</span>
              <input
                type="time"
                className="ms-entrada"
                value={rascunho.horario.hora}
                onChange={(evento) => mudar({ horario: { ...rascunho.horario, hora: evento.target.value } })}
              />
            </label>
          </div>
        )}
      </div>

      <div className="ms-campo">
        <label className="ms-quando-entao" htmlFor={`${id}-acao`}>
          <span>{ts("automacoes.entao")}</span>
          {ts("automacoes.facaIsto")}
        </label>
        <textarea
          id={`${id}-acao`}
          className="ms-entrada ms-pedido"
          placeholder={ts("automacoes.acaoExemplo")}
          value={rascunho.acao}
          onChange={(evento) => mudar({ acao: evento.target.value })}
        />
        <div className="ms-campo-pasta">
          <div className="min-w-0 flex-1">
            <div className="ms-forte">{ts("automacoes.ondeSalvar")}</div>
            <div className="ms-caminho">{rascunho.ondeSalvar === "" ? ts("automacoes.pastaDeTrabalho") : rascunho.ondeSalvar}</div>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => setEscolhendoPasta("onde")}>
            {ts("comum.trocar")}
          </button>
        </div>
        <button
          type="button"
          role="switch"
          className="ms-interruptor"
          aria-checked={rascunho.avisarNoTelegram}
          onClick={() => mudar({ avisarNoTelegram: !rascunho.avisarNoTelegram })}
        >
          <span className="ms-trilho" aria-hidden="true" />
          <span>
            <strong>{ts("automacoes.avisarNoTelegram")}</strong>
            <br />
            <span className="ms-descricao">
              {telegramConectado === false ? ts("automacoes.avisarSemTelegram") : ts("automacoes.avisarDesc")}
            </span>
          </span>
        </button>
      </div>

      {erro !== null && (
        <p role="alert" className="ms-erro">
          {erro}
        </p>
      )}
      {salva && (
        <p role="status" className="ms-sucesso">
          {ts("automacoes.salva")}
        </p>
      )}

      <div className="ms-acoes">
        <button type="submit" className="btn btn-cta" disabled={salvando} aria-busy={salvando}>
          {salvando ? ts("automacoes.salvando") : ts("automacoes.salvar")}
        </button>
      </div>

      {escolhendoPasta !== null && (
        <NavegadorDePastas
          caminhoInicial={(escolhendoPasta === "gatilho" ? rascunho.pasta.caminho : rascunho.ondeSalvar) || undefined}
          aoEscolher={(caminho) => {
            if (escolhendoPasta === "gatilho") {
              mudar({ pasta: { ...rascunho.pasta, caminho } });
            } else {
              mudar({ ondeSalvar: caminho });
            }
            setEscolhendoPasta(null);
          }}
          aoFechar={() => setEscolhendoPasta(null)}
        />
      )}
    </form>
  );
}
