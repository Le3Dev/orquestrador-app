import { type FormEvent, useCallback, useEffect, useId, useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import {
  desconectarTelegram,
  type EstadoDoTelegram,
  gerarNovoCodigo,
  obterEstadoDoTelegram,
  salvarTokenDoBot,
} from "../../shared/api/telegram";
import { ts } from "./textos";

export interface ApiDoTelegram {
  obter: () => Promise<EstadoDoTelegram>;
  salvarToken: (token: string) => Promise<EstadoDoTelegram>;
  novoCodigo: () => Promise<EstadoDoTelegram>;
  desconectar: () => Promise<void>;
}

const API_REAL: ApiDoTelegram = {
  obter: obterEstadoDoTelegram,
  salvarToken: salvarTokenDoBot,
  novoCodigo: gerarNovoCodigo,
  desconectar: desconectarTelegram,
};

/** De quanto em quanto tempo a tela confere se o pareamento terminou. */
export const INTERVALO_DO_PAREAMENTO_MS = 3_000;

const ENDERECO_DO_BOTFATHER = "https://t.me/BotFather";

interface Props {
  api?: Partial<ApiDoTelegram>;
  /** Avisa quem mostra o estado em outro lugar (Ajustes, Reuniões). */
  aoMudarEstado?: (estado: EstadoDoTelegram) => void;
}

/**
 * Pedidos pelo Telegram: a pessoa cria o próprio bot no @BotFather, cola o
 * token e abre o link de pareamento no celular. Mostra o passo a passo, o
 * pareamento (com o código) e o estado conectado.
 */
export function Telegram({ api, aoMudarEstado }: Props) {
  const [cliente] = useState<ApiDoTelegram>(() => ({ ...API_REAL, ...api }));
  const [estado, setEstado] = useState<EstadoDoTelegram | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const aplicar = useCallback(
    (novo: EstadoDoTelegram) => {
      setEstado(novo);
      aoMudarEstado?.(novo);
    },
    [aoMudarEstado],
  );

  useEffect(() => {
    cliente
      .obter()
      .then(aplicar)
      .catch((falha: unknown) => setErro(ts("telegram.erro.ler", { motivo: mensagemDeErro(falha) })));
  }, [cliente, aplicar]);

  // Aguardando o pareamento: confere de tempos em tempos até a conversa ser vinculada.
  const aguardando = estado?.situacao === "aguardando-pareamento";
  useEffect(() => {
    if (!aguardando) return;
    const intervalo = setInterval(() => {
      cliente.obter().then(aplicar).catch(() => undefined);
    }, INTERVALO_DO_PAREAMENTO_MS);
    return () => clearInterval(intervalo);
  }, [aguardando, cliente, aplicar]);

  async function executar(acao: () => Promise<EstadoDoTelegram | void>) {
    setOcupado(true);
    setErro(null);
    try {
      const novo = await acao();
      aplicar(novo ?? { situacao: "desconectado" });
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  let conteudo;
  if (estado === null) {
    conteudo = erro === null ? <p className="ms-descricao">{ts("comum.carregando")}</p> : null;
  } else if (estado.situacao === "conectado") {
    conteudo = (
      <div className="ms-conectado">
        <span className="ms-icone-redondo ms-icone-ok" aria-hidden="true">
          <svg width={22} height={22} viewBox="0 0 24 24">
            <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <div className="ms-forte">
            {estado.nomeDoBot !== undefined ? ts("telegram.conectadoAo", { bot: estado.nomeDoBot }) : ts("telegram.conectado")}
          </div>
          <div className="ms-descricao">
            {estado.contaVinculada !== undefined ? ts("telegram.conta", { conta: estado.contaVinculada }) : ts("telegram.mandeQuando")}
          </div>
        </div>
        <button type="button" className="btn btn-sm" disabled={ocupado} onClick={() => void executar(cliente.desconectar)}>
          {ts("telegram.desconectar")}
        </button>
      </div>
    );
  } else if (estado.situacao === "aguardando-pareamento") {
    conteudo = (
      <div className="ms-pareamento">
        <h2 className="ms-titulo-2">{ts("telegram.quaseLa")}</h2>
        <p className="ms-subtitulo">{ts("telegram.abraOBot")}</p>
        {estado.linkDePareamento !== undefined && (
          <a className="btn btn-cta ms-link-botao" href={estado.linkDePareamento} target="_blank" rel="noreferrer">
            {ts("telegram.abrirNoCelular", { bot: estado.nomeDoBot ?? "" })}
          </a>
        )}
        {estado.linkDePareamento !== undefined && <p className="ms-caminho">{estado.linkDePareamento}</p>}
        {estado.codigo !== undefined && (
          <div className="ms-campo">
            <span className="ms-rotulo-pequeno">{ts("telegram.ouMandeOCodigo")}</span>
            <div className="ms-codigo">{estado.codigo}</div>
          </div>
        )}
        <p className="ms-aviso-discreto" role="status">
          <span className="ms-digitando" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {ts("telegram.esperando")}
        </p>
        <div className="ms-acoes">
          <button type="button" className="btn btn-ghost" disabled={ocupado} onClick={() => void executar(cliente.desconectar)}>
            {ts("comum.cancelar")}
          </button>
          <button type="button" className="btn" disabled={ocupado} onClick={() => void executar(cliente.novoCodigo)}>
            {ts("telegram.novoCodigo")}
          </button>
        </div>
      </div>
    );
  } else {
    conteudo = (
      <PassoAPasso
        ocupado={ocupado}
        erroDoServidor={estado.situacao === "erro" ? (estado.erro ?? null) : null}
        aoConectar={(token) => void executar(() => cliente.salvarToken(token))}
      />
    );
  }

  return (
    <div className="ms-duas-colunas ms-telegram">
      <div className="ms-cartao ms-coluna" aria-live="polite">
        {conteudo}
        {erro !== null && (
          <p role="alert" className="ms-erro">
            {erro}
          </p>
        )}
      </div>
      <section className="ms-cartao ms-coluna" aria-labelledby="ms-como-funciona">
        <h2 id="ms-como-funciona" className="ms-titulo-3">
          {ts("telegram.comoFunciona")}
        </h2>
        <ul className="ms-regras">
          <li>
            <strong>{ts("telegram.regra1")}</strong>
            <span className="ms-descricao">{ts("telegram.regra1Desc")}</span>
          </li>
          <li>
            <strong>{ts("telegram.regra2")}</strong>
            <span className="ms-descricao">{ts("telegram.regra2Desc")}</span>
          </li>
          <li>
            <strong>{ts("telegram.regra3")}</strong>
            <span className="ms-descricao">{ts("telegram.regra3Desc")}</span>
          </li>
        </ul>
      </section>
    </div>
  );
}

function PassoAPasso({ ocupado, erroDoServidor, aoConectar }: { ocupado: boolean; erroDoServidor: string | null; aoConectar: (token: string) => void }) {
  const id = useId();
  const [token, setToken] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    const limpo = token.trim();
    if (!/^\d+:[\w-]{20,}$/.test(limpo)) {
      setAviso(ts("telegram.tokenInvalido"));
      return;
    }
    setAviso(null);
    aoConectar(limpo);
  }

  return (
    <form className="ms-passo-a-passo" onSubmit={enviar}>
      <h2 className="ms-titulo-2">{ts("telegram.conectar")}</h2>
      <p className="ms-subtitulo">{ts("telegram.conectarDesc")}</p>
      <ol className="ms-passos">
        <li>
          {ts("telegram.passo1")}{" "}
          <a href={ENDERECO_DO_BOTFATHER} target="_blank" rel="noreferrer" className="ms-link">
            @BotFather
          </a>
        </li>
        <li>{ts("telegram.passo2")}</li>
        <li>{ts("telegram.passo3")}</li>
        <li>{ts("telegram.passo4")}</li>
        <li>{ts("telegram.passo5")}</li>
      </ol>
      <label className="ms-campo" htmlFor={`${id}-token`}>
        <span className="ms-rotulo-pequeno">{ts("telegram.token")}</span>
      </label>
      <input
        id={`${id}-token`}
        className="ms-entrada ms-mono"
        autoComplete="off"
        spellCheck={false}
        placeholder="123456789:AA…"
        value={token}
        onChange={(evento) => setToken(evento.target.value)}
      />
      <p className="ms-descricao">{ts("telegram.tokenSeguro")}</p>
      {(aviso ?? erroDoServidor) !== null && (
        <p role="alert" className="ms-erro">
          {aviso ?? erroDoServidor}
        </p>
      )}
      <div className="ms-acoes">
        <button type="submit" className="btn btn-cta" disabled={ocupado} aria-busy={ocupado}>
          {ocupado ? ts("telegram.conectando") : ts("telegram.botaoConectar")}
        </button>
      </div>
    </form>
  );
}
