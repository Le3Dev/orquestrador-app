import { useCallback, useEffect, useState } from "react";

import {
  aoProgredirInstalacao,
  entrarNoMotor,
  instalarMotor,
  type MotorDoComputador,
  motoresDoComputadorDisponiveis,
  type ProgressoDaInstalacao,
  situacaoDoMotor,
  type SituacaoDoMotorNoComputador,
} from "../../shared/api/motoresDoComputador";
import { mensagemDeErro } from "../../shared/api/cliente";
import { type EstadoDoTelegram, obterEstadoDoTelegram } from "../../shared/api/telegram";
import { type ModoDoApp, useModoDoApp } from "../../shared/hooks/useModoDoApp";
import { type PreferenciaDeTema, usePreferenciasDaTela } from "../../shared/hooks/usePreferenciasDaTela";
import { ts } from "./textos";

export interface DependenciasDosAjustes {
  disponivel: () => boolean;
  situacao: (motor: MotorDoComputador) => Promise<SituacaoDoMotorNoComputador>;
  instalar: (motor: MotorDoComputador) => Promise<void>;
  entrar: (motor: MotorDoComputador) => Promise<void>;
  aoProgredir: (callback: (progresso: ProgressoDaInstalacao) => void) => () => void;
  estadoDoTelegram: () => Promise<EstadoDoTelegram>;
}

const DEPENDENCIAS_REAIS: DependenciasDosAjustes = {
  disponivel: motoresDoComputadorDisponiveis,
  situacao: situacaoDoMotor,
  instalar: instalarMotor,
  entrar: entrarNoMotor,
  aoProgredir: aoProgredirInstalacao,
  estadoDoTelegram: obterEstadoDoTelegram,
};

interface Props {
  aoAbrirTelegram: () => void;
  /** Abre as Configurações em Conexões (Gmail e outras contas). */
  aoAbrirConexoes: () => void;
  dependencias?: Partial<DependenciasDosAjustes>;
}

const MOTORES: readonly MotorDoComputador[] = ["codex", "claude"];
const MODOS: readonly ModoDoApp[] = ["simples", "avancado"];
const TEMAS: readonly PreferenciaDeTema[] = ["claro", "escuro", "automatico"];

/** Ajustes do Modo Simples: o modo, a IA, o Telegram, a aparência e os avisos. */
export function AjustesDoModoSimples({ aoAbrirTelegram, aoAbrirConexoes, dependencias }: Props) {
  const [dep] = useState<DependenciasDosAjustes>(() => ({ ...DEPENDENCIAS_REAIS, ...dependencias }));
  const { modo, definirModo, erro: erroDoModo } = useModoDoApp();
  const { preferencias, mudarPreferencias } = usePreferenciasDaTela();
  const [telegram, setTelegram] = useState<EstadoDoTelegram | null>(null);
  const [trocando, setTrocando] = useState(false);

  useEffect(() => {
    dep.estadoDoTelegram().then(setTelegram).catch(() => setTelegram(null));
  }, [dep]);

  async function trocarModo(novo: ModoDoApp) {
    if (novo === modo || trocando) return;
    setTrocando(true);
    try {
      await definirModo(novo);
    } finally {
      setTrocando(false);
    }
  }

  return (
    <div className="ms-ajustes">
      <section className="ms-cartao ms-secao" aria-labelledby="ms-aj-modo">
        <div className="ms-linha">
          <div className="min-w-0 flex-1">
            <h2 id="ms-aj-modo" className="ms-titulo-3">
              {ts("ajustes.modo")}
            </h2>
            <p className="ms-descricao">{modo === "simples" ? ts("ajustes.modoSimplesDesc") : ts("ajustes.modoAvancadoDesc")}</p>
          </div>
          <div className="ms-segmentado" role="radiogroup" aria-labelledby="ms-aj-modo">
            {MODOS.map((item) => (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={modo === item}
                disabled={trocando}
                onClick={() => void trocarModo(item)}
              >
                {ts(`ajustes.modo.${item}`)}
              </button>
            ))}
          </div>
        </div>
        <p className="ms-aviso-discreto">{ts("ajustes.oQueMuda")}</p>
        {erroDoModo !== null && (
          <p role="alert" className="ms-erro">
            {erroDoModo}
          </p>
        )}
      </section>

      <section className="ms-cartao ms-secao" aria-labelledby="ms-aj-ia">
        <h2 id="ms-aj-ia" className="ms-titulo-3">
          {ts("ajustes.suaIa")}
        </h2>
        {dep.disponivel() ? (
          MOTORES.map((motor) => <LinhaDaIa key={motor} motor={motor} dependencias={dep} />)
        ) : (
          <p className="ms-descricao">{ts("ajustes.iaSoNoApp")}</p>
        )}
      </section>

      <section className="ms-cartao ms-secao" aria-labelledby="ms-aj-conexoes">
        <h2 id="ms-aj-conexoes" className="ms-titulo-3">
          {ts("ajustes.conexoes")}
        </h2>
        <div className="ms-linha">
          <div className="min-w-0 flex-1">
            <div className="ms-forte">{ts("navegacao.telegram")}</div>
            <div className="ms-descricao">
              {telegram === null
                ? ts("ajustes.telegramDesconhecido")
                : telegram.situacao === "conectado"
                  ? ts("ajustes.telegramConectado", { bot: telegram.nomeDoBot ?? "" })
                  : telegram.situacao === "aguardando-pareamento"
                    ? ts("ajustes.telegramAguardando")
                    : ts("ajustes.telegramDesconectado")}
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={aoAbrirTelegram}>
            {telegram?.situacao === "conectado" ? ts("ajustes.ver") : ts("ajustes.conectar")}
          </button>
        </div>
        <div className="ms-linha">
          <div className="min-w-0 flex-1">
            <div className="ms-forte">{ts("ajustes.outrasContas")}</div>
            <div className="ms-descricao">{ts("ajustes.outrasContasDesc")}</div>
          </div>
          <button type="button" className="btn btn-sm" onClick={aoAbrirConexoes}>
            {ts("ajustes.abrir")}
          </button>
        </div>
      </section>

      <section className="ms-cartao ms-secao" aria-labelledby="ms-aj-aparencia">
        <h2 id="ms-aj-aparencia" className="ms-titulo-3">
          {ts("ajustes.aparencia")}
        </h2>
        <div className="ms-linha">
          <div className="min-w-0 flex-1" id="ms-aj-cores">
            {ts("ajustes.cores")}
          </div>
          <div className="ms-segmentado" role="radiogroup" aria-labelledby="ms-aj-cores">
            {TEMAS.map((tema) => (
              <button key={tema} type="button" role="radio" aria-checked={preferencias.tema === tema} onClick={() => mudarPreferencias({ tema })}>
                {ts(`ajustes.tema.${tema}`)}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="ms-cartao ms-secao" aria-labelledby="ms-aj-avisos">
        <h2 id="ms-aj-avisos" className="ms-titulo-3">
          {ts("ajustes.avisos")}
        </h2>
        <Interruptor
          rotulo={ts("ajustes.avisoTerminou")}
          ligado={preferencias.notificacaoNoComputador}
          aoAlternar={() => mudarPreferencias({ notificacaoNoComputador: !preferencias.notificacaoNoComputador })}
        />
        <Interruptor
          rotulo={ts("ajustes.somPergunta")}
          ligado={preferencias.somDaPergunta}
          aoAlternar={() => mudarPreferencias({ somDaPergunta: !preferencias.somDaPergunta })}
        />
        <Interruptor
          rotulo={ts("ajustes.somTerminou")}
          ligado={preferencias.somDoTermino}
          aoAlternar={() => mudarPreferencias({ somDoTermino: !preferencias.somDoTermino })}
        />
      </section>
    </div>
  );
}

function Interruptor({ rotulo, ligado, aoAlternar }: { rotulo: string; ligado: boolean; aoAlternar: () => void }) {
  return (
    <button type="button" role="switch" className="ms-interruptor" aria-checked={ligado} onClick={aoAlternar}>
      <span className="ms-trilho" aria-hidden="true" />
      <span>{rotulo}</span>
    </button>
  );
}

function LinhaDaIa({ motor, dependencias }: { motor: MotorDoComputador; dependencias: DependenciasDosAjustes }) {
  const [situacao, setSituacao] = useState<SituacaoDoMotorNoComputador | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [progresso, setProgresso] = useState<ProgressoDaInstalacao | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const ler = useCallback(async () => {
    try {
      setSituacao(await dependencias.situacao(motor));
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    }
  }, [dependencias, motor]);

  useEffect(() => {
    void ler();
  }, [ler]);

  async function agir(acao: "instalar" | "entrar") {
    setOcupado(true);
    setErro(null);
    const parar = acao === "instalar" ? dependencias.aoProgredir(setProgresso) : () => undefined;
    try {
      await (acao === "instalar" ? dependencias.instalar(motor) : dependencias.entrar(motor));
      await ler();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      parar();
      setProgresso(null);
      setOcupado(false);
    }
  }

  const nome = ts(`ajustes.ia.${motor}`);
  const pronta = situacao?.instalado === true && situacao.logado === true;
  const descricao =
    situacao === null
      ? ts("comum.carregando")
      : !situacao.instalado
        ? ts("ajustes.iaNaoInstalada")
        : situacao.logado === true
          ? ts("ajustes.iaConectada")
          : situacao.logado === false
            ? ts("ajustes.iaSemConta")
            : ts("ajustes.iaNaoSei");

  return (
    <div className="ms-linha">
      <div className="min-w-0 flex-1">
        <div className="ms-forte">{nome}</div>
        <div className={`ms-descricao ${pronta ? "ms-texto-ok" : ""}`}>
          {progresso !== null
            ? `${progresso.etapa}${progresso.porcentagem !== undefined ? ` · ${Math.round(progresso.porcentagem)}%` : ""}`
            : descricao}
        </div>
        {erro !== null && (
          <p role="alert" className="ms-erro">
            {erro}
          </p>
        )}
      </div>
      {situacao !== null && !situacao.instalado && (
        <button type="button" className="btn btn-sm" disabled={ocupado} aria-busy={ocupado} onClick={() => void agir("instalar")}>
          {ts("ajustes.instalar", { nome })}
        </button>
      )}
      {situacao?.instalado === true && situacao.logado !== true && (
        <button type="button" className="btn btn-sm btn-cta" disabled={ocupado} aria-busy={ocupado} onClick={() => void agir("entrar")}>
          {ts("ajustes.entrar")}
        </button>
      )}
    </div>
  );
}
