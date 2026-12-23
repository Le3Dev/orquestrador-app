import { type FormEvent, useCallback, useEffect, useId, useState } from "react";

import { formatarData } from "../../i18n";
import { mensagemDeErro } from "../../shared/api/cliente";
import {
  apagarReuniao,
  type Ata,
  buscarReuniao,
  listarReunioes,
  type Reuniao,
  type ResumoDaReuniao,
  salvarAtaEmDocumentos,
} from "../../shared/api/reunioes";
import { enviarAoTelegram } from "../../shared/api/telegram";
import { type GravacaoDaReuniaoNaTela, useGravacaoDaReuniao } from "../../shared/reunioes/useGravacaoDaReuniao";
import { ataEmTexto, formatarTempo } from "./reuniao";
import { ts } from "./textos";

export interface DependenciasDasReunioes {
  useGravacao: () => GravacaoDaReuniaoNaTela;
  listar: () => Promise<ResumoDaReuniao[]>;
  buscar: (id: string) => Promise<Reuniao>;
  apagar: (id: string) => Promise<void>;
  salvarAta: (id: string) => Promise<{ caminho: string }>;
  enviarAoTelegram: (texto: string, caminho?: string) => Promise<void>;
}

const DEPENDENCIAS_REAIS: DependenciasDasReunioes = {
  useGravacao: useGravacaoDaReuniao,
  listar: listarReunioes,
  buscar: buscarReuniao,
  apagar: apagarReuniao,
  salvarAta: salvarAtaEmDocumentos,
  enviarAoTelegram,
};

interface Props {
  /** Se o Telegram está conectado (o "Mandar no meu Telegram" depende dele). */
  telegramConectado: boolean;
  aoAbrirTelegram: () => void;
  dependencias?: Partial<DependenciasDasReunioes>;
}

/** Reuniões e ligações: gravar com consentimento, acompanhar ao vivo e ver a ata. */
export function Reunioes({ telegramConectado, aoAbrirTelegram, dependencias }: Props) {
  const [dep] = useState<DependenciasDasReunioes>(() => ({ ...DEPENDENCIAS_REAIS, ...dependencias }));
  const gravacao = dep.useGravacao();
  const [anteriores, setAnteriores] = useState<ResumoDaReuniao[] | null>(null);
  const [aberta, setAberta] = useState<Reuniao | null>(null);
  const [mostrarInicio, setMostrarInicio] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const recarregar = useCallback(async () => {
    try {
      setAnteriores(await dep.listar());
    } catch (falha) {
      setErro(ts("reunioes.erro.lista", { motivo: mensagemDeErro(falha) }));
    }
  }, [dep]);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  // Ao ficar pronta, a lista ganha a reunião nova e a ata aparece.
  useEffect(() => {
    if (gravacao.estado === "pronta") {
      setMostrarInicio(false);
      setAberta(null);
      void recarregar();
    }
  }, [gravacao.estado, recarregar]);

  async function abrir(id: string) {
    setErro(null);
    try {
      setAberta(await dep.buscar(id));
    } catch (falha) {
      setErro(ts("reunioes.erro.abrir", { motivo: mensagemDeErro(falha) }));
    }
  }

  async function apagar(id: string) {
    try {
      await dep.apagar(id);
      if (aberta?.id === id) setAberta(null);
      await recarregar();
    } catch (falha) {
      setErro(ts("reunioes.erro.apagar", { motivo: mensagemDeErro(falha) }));
    }
  }

  const reuniaoDaAta = aberta ?? (gravacao.estado === "pronta" && !mostrarInicio ? (gravacao.reuniao ?? null) : null);

  let conteudo;
  if (gravacao.estado === "gravando") {
    conteudo = <Gravando gravacao={gravacao} />;
  } else if (gravacao.estado === "organizando") {
    conteudo = (
      <div className="ms-centro" role="status">
        <span className="ms-pulsando" aria-hidden="true" />
        <h2 className="ms-titulo-2">{ts("reunioes.organizando")}</h2>
        <p className="ms-subtitulo">{ts("reunioes.organizandoDesc")}</p>
      </div>
    );
  } else if (reuniaoDaAta !== null && reuniaoDaAta.ata !== undefined) {
    conteudo = (
      <ResultadoDaReuniao
        reuniao={reuniaoDaAta}
        ata={reuniaoDaAta.ata}
        telegramConectado={telegramConectado}
        aoAbrirTelegram={aoAbrirTelegram}
        dependencias={dep}
        aoNovaGravacao={() => {
          setAberta(null);
          setMostrarInicio(true);
        }}
      />
    );
  } else {
    conteudo = <AntesDeGravar gravacao={gravacao} reuniaoSemAta={reuniaoDaAta} />;
  }

  return (
    <div className="ms-duas-colunas ms-reunioes">
      <div className="ms-cartao ms-painel-reuniao" aria-live="polite">
        {erro !== null && (
          <p role="alert" className="ms-erro">
            {erro}
          </p>
        )}
        {conteudo}
      </div>
      <aside className="ms-cartao ms-anteriores" aria-labelledby="ms-reunioes-anteriores">
        <h2 id="ms-reunioes-anteriores" className="ms-etiqueta">
          {ts("reunioes.anteriores")}
        </h2>
        {anteriores === null && <p className="ms-descricao">{ts("comum.carregando")}</p>}
        {anteriores !== null && anteriores.length === 0 && <p className="ms-vazio">{ts("reunioes.nenhuma")}</p>}
        {anteriores !== null && anteriores.length > 0 && (
          <ul className="ms-lista">
            {anteriores.map((reuniao) => (
              <ItemDaReuniao key={reuniao.id} reuniao={reuniao} aoAbrir={() => void abrir(reuniao.id)} aoApagar={() => void apagar(reuniao.id)} />
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}

function ItemDaReuniao({ reuniao, aoAbrir, aoApagar }: { reuniao: ResumoDaReuniao; aoAbrir: () => void; aoApagar: () => void }) {
  const [confirmando, setConfirmando] = useState(false);
  const data = formatarData(new Date(reuniao.inicio), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <li className="ms-item-reuniao">
      <button type="button" className="ms-item-reuniao-abrir" onClick={aoAbrir} disabled={!reuniao.temAta}>
        <span className="ms-forte ms-truncar">{reuniao.titulo}</span>
        <span className="ms-descricao">
          {data}
          {!reuniao.temAta && ` · ${reuniao.situacao === "erro" ? ts("reunioes.semAtaErro") : ts("reunioes.semAta")}`}
        </span>
      </button>
      {confirmando ? (
        <span className="ms-confirmar">
          <button type="button" className="btn btn-sm btn-danger" onClick={aoApagar}>
            {ts("reunioes.apagarMesmo")}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmando(false)}>
            {ts("comum.cancelar")}
          </button>
        </span>
      ) : (
        <button type="button" className="btn btn-sm btn-ghost" aria-label={ts("reunioes.apagarA", { titulo: reuniao.titulo })} onClick={() => setConfirmando(true)}>
          {ts("reunioes.apagar")}
        </button>
      )}
    </li>
  );
}

function AntesDeGravar({ gravacao, reuniaoSemAta }: { gravacao: GravacaoDaReuniaoNaTela; reuniaoSemAta: Reuniao | null }) {
  const id = useId();
  const [consentindo, setConsentindo] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [avisei, setAvisei] = useState(false);
  const [iniciando, setIniciando] = useState(false);

  async function comecar(evento: FormEvent) {
    evento.preventDefault();
    if (!avisei) return;
    setIniciando(true);
    try {
      await gravacao.iniciar(titulo.trim() === "" ? undefined : titulo.trim());
    } finally {
      setIniciando(false);
      setConsentindo(false);
      setAvisei(false);
    }
  }

  return (
    <div className="ms-centro">
      <button
        type="button"
        className="ms-botao-gravar"
        aria-label={ts("reunioes.gravar")}
        disabled={!gravacao.disponivel || consentindo}
        onClick={() => setConsentindo(true)}
      >
        <svg width={40} height={40} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
        </svg>
      </button>
      <h2 className="ms-titulo-2">{ts("reunioes.gravar")}</h2>
      <p className="ms-subtitulo">{ts("reunioes.serve")}</p>
      {gravacao.motivoIndisponivel !== undefined && (
        <p className={gravacao.disponivel ? "ms-aviso-discreto" : "ms-erro"} role="status">
          {gravacao.motivoIndisponivel}
        </p>
      )}
      <p className="ms-aviso-discreto">{ts("reunioes.foneDeOuvido")}</p>
      <p className="ms-aviso-discreto">{ts("reunioes.ficaNoComputador")}</p>
      {gravacao.estado === "erro" && gravacao.erro !== undefined && (
        <p role="alert" className="ms-erro">
          {gravacao.erro}
        </p>
      )}
      {reuniaoSemAta !== null && reuniaoSemAta.erro !== undefined && (
        <p role="alert" className="ms-erro">
          {reuniaoSemAta.erro}
        </p>
      )}

      {consentindo && (
        <form className="ms-consentimento" role="dialog" aria-labelledby={`${id}-consentimento`} onSubmit={(evento) => void comecar(evento)}>
          <h3 id={`${id}-consentimento`} className="ms-titulo-3">
            {ts("reunioes.antesDeComecar")}
          </h3>
          <p className="ms-aviso">
            <strong>{ts("reunioes.avise")}</strong> {ts("reunioes.aviseDesc")}
          </p>
          <label className="ms-campo">
            <span className="ms-rotulo-pequeno">{ts("reunioes.nome")}</span>
            <input className="ms-entrada" value={titulo} placeholder={ts("reunioes.nomeExemplo")} onChange={(evento) => setTitulo(evento.target.value)} autoFocus />
          </label>
          <label className="ms-marcar">
            <input type="checkbox" checked={avisei} onChange={(evento) => setAvisei(evento.target.checked)} />
            {ts("reunioes.eAvisei")}
          </label>
          <div className="ms-acoes">
            <button type="button" className="btn btn-ghost" onClick={() => setConsentindo(false)}>
              {ts("comum.cancelar")}
            </button>
            <button type="submit" className="btn btn-cta" disabled={!avisei || iniciando} aria-busy={iniciando}>
              {ts("reunioes.comecarAGravar")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function Gravando({ gravacao }: { gravacao: GravacaoDaReuniaoNaTela }) {
  const [parando, setParando] = useState(false);
  return (
    <div className="ms-gravando">
      <div className="ms-gravando-topo">
        <span className="ms-ponto-rec" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="ms-forte">{gravacao.reuniao?.titulo ?? ts("reunioes.semTitulo")}</div>
          <div className="ms-descricao">{ts("reunioes.gravandoAvisadas")}</div>
        </div>
        <span className="ms-tempo" role="timer" aria-label={ts("reunioes.tempo")}>
          {formatarTempo(gravacao.segundos)}
        </span>
        <button
          type="button"
          className="btn btn-danger"
          disabled={parando}
          onClick={() => {
            setParando(true);
            void gravacao.parar().finally(() => setParando(false));
          }}
        >
          {ts("reunioes.parar")}
        </button>
      </div>
      {gravacao.erro !== undefined && (
        <p className="ms-aviso" role="status">
          {gravacao.erro}
        </p>
      )}
      <span className="ms-etiqueta">{ts("reunioes.aoVivo")}</span>
      <ol className="ms-transcricao" aria-live="off">
        {gravacao.falasAoVivo.length === 0 && <li className="ms-descricao">{ts("reunioes.esperandoFalas")}</li>}
        {gravacao.falasAoVivo.map((fala) => (
          <li key={`${fala.origem}-${fala.inicioMs}`} className={`ms-fala ms-fala-${fala.origem}`}>
            <span className="ms-quem">{fala.origem === "voce" ? ts("reunioes.voce") : ts("reunioes.outras")}</span>
            <span>{fala.texto}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ResultadoDaReuniao({
  reuniao,
  ata,
  telegramConectado,
  aoAbrirTelegram,
  dependencias,
  aoNovaGravacao,
}: {
  reuniao: Reuniao;
  ata: Ata;
  telegramConectado: boolean;
  aoAbrirTelegram: () => void;
  dependencias: DependenciasDasReunioes;
  aoNovaGravacao: () => void;
}) {
  const [aviso, setAviso] = useState<{ texto: string; erro: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const inicio = new Date(reuniao.inicio);
  const minutos = reuniao.fim === undefined ? null : Math.max(1, Math.round((new Date(reuniao.fim).getTime() - inicio.getTime()) / 60_000));
  const emailCompleto = `${ts("reunioes.assunto")}: ${ata.emailDeRetorno.assunto}\n\n${ata.emailDeRetorno.corpo}`;

  async function fazer(acao: () => Promise<string>) {
    setOcupado(true);
    try {
      setAviso({ texto: await acao(), erro: false });
    } catch (falha) {
      setAviso({ texto: ts("reunioes.erro.acao", { motivo: mensagemDeErro(falha) }), erro: true });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="ms-resultado">
      <div className="ms-resultado-topo">
        <div className="min-w-0 flex-1">
          <h2 className="ms-titulo-2">{reuniao.titulo}</h2>
          <p className="ms-descricao">
            {formatarData(inicio, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
            {minutos !== null && ` · ${ts("reunioes.minutos", { n: minutos })}`}
          </p>
        </div>
        <button type="button" className="btn btn-sm" onClick={aoNovaGravacao}>
          {ts("reunioes.novaGravacao")}
        </button>
      </div>
      <section>
        <h3 className="ms-titulo-3">{ts("reunioes.resumo")}</h3>
        <p>{ata.resumo}</p>
      </section>
      <section>
        <h3 className="ms-titulo-3">{ts("reunioes.decisoes")}</h3>
        {ata.decisoes.length === 0 ? (
          <p className="ms-descricao">{ts("reunioes.semDecisoes")}</p>
        ) : (
          <ul className="ms-marcadores">
            {ata.decisoes.map((decisao) => (
              <li key={decisao}>{decisao}</li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h3 className="ms-titulo-3">{ts("reunioes.tarefas")}</h3>
        {ata.tarefas.length === 0 ? (
          <p className="ms-descricao">{ts("reunioes.semTarefas")}</p>
        ) : (
          <table className="ms-tabela">
            <thead>
              <tr>
                <th>{ts("reunioes.oQue")}</th>
                <th>{ts("reunioes.quem")}</th>
                <th>{ts("reunioes.ateQuando")}</th>
              </tr>
            </thead>
            <tbody>
              {ata.tarefas.map((tarefa) => (
                <tr key={`${tarefa.oque}-${tarefa.quem ?? ""}`}>
                  <td>{tarefa.oque}</td>
                  <td>{tarefa.quem ?? "—"}</td>
                  <td>{tarefa.quando ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section>
        <h3 className="ms-titulo-3">{ts("reunioes.email")}</h3>
        <pre className="ms-email">{emailCompleto}</pre>
      </section>
      <div className="ms-botoes-linha">
        <button
          type="button"
          className="btn btn-sm"
          disabled={ocupado}
          onClick={() =>
            void fazer(async () => {
              await navigator.clipboard.writeText(emailCompleto);
              return ts("reunioes.emailCopiado");
            })
          }
        >
          {ts("reunioes.copiarEmail")}
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={ocupado || !telegramConectado}
          title={telegramConectado ? undefined : ts("reunioes.telegramDesconectado")}
          onClick={() =>
            void fazer(async () => {
              await dependencias.enviarAoTelegram(ataEmTexto(reuniao.titulo, ata));
              return ts("reunioes.enviadoTelegram");
            })
          }
        >
          {ts("reunioes.mandarTelegram")}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-cta"
          disabled={ocupado}
          onClick={() =>
            void fazer(async () => {
              const { caminho } = await dependencias.salvarAta(reuniao.id);
              return ts("reunioes.salvaEm", { caminho });
            })
          }
        >
          {ts("reunioes.salvarDocumentos")}
        </button>
      </div>
      {!telegramConectado && (
        <p className="ms-aviso-discreto">
          {ts("reunioes.telegramDesconectado")}{" "}
          <button type="button" className="ms-link" onClick={aoAbrirTelegram}>
            {ts("reunioes.conectarTelegram")}
          </button>
        </p>
      )}
      {aviso !== null && (
        <p role={aviso.erro ? "alert" : "status"} className={aviso.erro ? "ms-erro" : "ms-sucesso"}>
          {aviso.texto}
        </p>
      )}
    </div>
  );
}
