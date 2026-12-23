import { useCallback, useEffect, useId, useRef, useState } from "react";

import { formatarData, t } from "../../i18n";
import {
  apiDoCelular,
  type CelularConectado,
  type EstadoDoPareamento,
  type PareamentoIniciado,
  type PlataformaDoCelular,
  type PreferenciasDoCelular,
  type SituacaoDoCelular,
} from "../../shared/api/celular";
import { mensagemDeErro } from "../../shared/api/cliente";
import {
  InterruptorDaConfiguracao,
  LinhaDaConfiguracao,
  type OpcaoDoSegmentado,
  SegmentadoDaConfiguracao,
} from "./ControlesDasConfiguracoes";

/** De quanto em quanto tempo a aba pergunta ao servidor se o celular já leu o QR code. */
export const INTERVALO_DA_CONSULTA_MS = 2_000;

const MINUTOS_LONGE = ["2", "5", "10", "15"] as const;
type MinutosLonge = (typeof MINUTOS_LONGE)[number];

const OPCOES_DE_MINUTOS: readonly OpcaoDoSegmentado<MinutosLonge>[] = MINUTOS_LONGE.map((minutos) => ({
  valor: minutos,
  rotulo: t("canvasConfiguracoes.celular.minutos", { n: minutos }),
  dica: t("canvasConfiguracoes.celular.minutosDica", { n: minutos }),
}));

function nomeDaPlataforma(plataforma: PlataformaDoCelular): string {
  return plataforma === "ios" ? t("canvasConfiguracoes.celular.iphone") : t("canvasConfiguracoes.celular.android");
}

/** "4:05": o tempo que falta, em minutos e segundos. */
function formatarRestante(milissegundos: number): string {
  const segundos = Math.max(0, Math.ceil(milissegundos / 1000));
  return `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, "0")}`;
}

/** "482917" vira "482 917", mais fácil de comparar de olho; outros tamanhos ficam como vieram. */
function agruparCodigo(codigo: string): string {
  return codigo.length === 6 ? `${codigo.slice(0, 3)} ${codigo.slice(3)}` : codigo;
}

/** O SVG do servidor vira imagem: sem injetar marcação na página. */
function enderecoDoQr(qrSvg: string): string {
  return qrSvg.startsWith("data:") ? qrSvg : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`;
}

// ---------------- Pareamento ----------------

type InicioDoPareamento =
  | { tipo: "gerando" }
  | { tipo: "erro"; mensagem: string }
  | { tipo: "pronto"; dados: PareamentoIniciado; expiraEm: number };

interface PropsDoPareamento {
  /** O celular foi confirmado: a aba volta à lista. */
  aoConectar: () => void;
  aoCancelar: () => void;
}

/**
 * O QR code e a conferência. Montado só enquanto se conecta um celular: a consulta
 * (a cada 2 s, sem empilhar pedidos) para quando ele sai da tela, ao cancelar,
 * ao trocar de aba ou ao fechar as Configurações.
 */
function Pareamento({ aoConectar, aoCancelar }: PropsDoPareamento) {
  const [geracao, setGeracao] = useState(0);
  const [inicio, setInicio] = useState<InicioDoPareamento>({ tipo: "gerando" });
  const [estado, setEstado] = useState<EstadoDoPareamento>({ situacao: "aguardando" });
  const [agora, setAgora] = useState(() => Date.now());
  const [confirmando, setConfirmando] = useState(false);
  const [erroAoConfirmar, setErroAoConfirmar] = useState<string | null>(null);
  const montado = useRef(true);
  const idDoCodigo = useId();

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  // Gera o QR code ao abrir e a cada "Gerar outro QR".
  useEffect(() => {
    let ativo = true;
    apiDoCelular.iniciarPareamento().then(
      (dados) => {
        if (!ativo) return;
        setEstado({ situacao: "aguardando" });
        setAgora(Date.now());
        setInicio({ tipo: "pronto", dados, expiraEm: new Date(dados.expiraEm).getTime() });
      },
      (falha: unknown) => {
        if (ativo) setInicio({ tipo: "erro", mensagem: mensagemDeErro(falha) });
      },
    );
    return () => {
      ativo = false;
    };
  }, [geracao]);

  const pronto = inicio.tipo === "pronto" ? inicio : null;
  const pareamentoId = pronto?.dados.pareamentoId ?? null;
  const restante = pronto === null ? 0 : pronto.expiraEm - agora;
  // Passou da hora: vale como expirado mesmo antes de o servidor dizer.
  const situacao = pronto !== null && restante <= 0 && estado.situacao !== "confirmado" ? "expirado" : estado.situacao;
  const encerrado = situacao === "expirado" || situacao === "confirmado";

  // Consulta o pareamento: o próximo pedido só sai depois da resposta do anterior.
  useEffect(() => {
    if (pareamentoId === null || encerrado) return undefined;
    let ativo = true;
    let temporizador: number | undefined;
    const consultar = async () => {
      try {
        const novo = await apiDoCelular.lerPareamento(pareamentoId);
        if (!ativo) return;
        setEstado(novo);
        if (novo.situacao === "confirmado") {
          aoConectar();
          return;
        }
        if (novo.situacao === "expirado") return;
      } catch {
        // Falha passageira (rede, servidor reiniciando): tenta de novo na próxima volta.
        if (!ativo) return;
      }
      temporizador = window.setTimeout(() => void consultar(), INTERVALO_DA_CONSULTA_MS);
    };
    temporizador = window.setTimeout(() => void consultar(), INTERVALO_DA_CONSULTA_MS);
    return () => {
      ativo = false;
      window.clearTimeout(temporizador);
    };
  }, [pareamentoId, encerrado, aoConectar]);

  // O contador até expirar.
  useEffect(() => {
    if (pareamentoId === null || encerrado) return undefined;
    const relogio = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(relogio);
  }, [pareamentoId, encerrado]);

  const gerarOutro = () => {
    setInicio({ tipo: "gerando" });
    setErroAoConfirmar(null);
    setGeracao((atual) => atual + 1);
  };

  const confirmar = async () => {
    if (pareamentoId === null) return;
    setConfirmando(true);
    setErroAoConfirmar(null);
    try {
      await apiDoCelular.confirmarPareamento(pareamentoId);
      if (montado.current) aoConectar();
    } catch (falha) {
      if (!montado.current) return;
      setErroAoConfirmar(t("canvasConfiguracoes.celular.erroAoParear", { motivo: mensagemDeErro(falha) }));
      setConfirmando(false);
    }
  };

  const botaoCancelar = (
    <button type="button" className="btn btn-sm btn-outline" onClick={aoCancelar}>
      {t("canvasConfiguracoes.celular.cancelar")}
    </button>
  );

  if (inicio.tipo === "gerando") {
    return <p className="cfgapp-vazio" role="status">{t("canvasConfiguracoes.celular.gerandoQr")}</p>;
  }

  if (inicio.tipo === "erro") {
    return (
      <div className="cfgapp-pareamento">
        <p className="cfgapp-celular-erro" role="alert">
          {t("canvasConfiguracoes.celular.erroAoParear", { motivo: inicio.mensagem })}
        </p>
        <div className="cfgapp-confirmacao-botoes">
          {botaoCancelar}
          <button type="button" className="btn btn-sm btn-cta" onClick={gerarOutro}>
            {t("canvasConfiguracoes.celular.tentarDeNovo")}
          </button>
        </div>
      </div>
    );
  }

  if (situacao === "expirado") {
    return (
      <div className="cfgapp-pareamento">
        <p className="cfgapp-celular-texto" role="status">{t("canvasConfiguracoes.celular.expirado")}</p>
        <div className="cfgapp-confirmacao-botoes">
          {botaoCancelar}
          <button type="button" className="btn btn-sm btn-cta" onClick={gerarOutro}>
            {t("canvasConfiguracoes.celular.gerarOutro")}
          </button>
        </div>
      </div>
    );
  }

  const expira = (
    <span className="cfgapp-expira">{t("canvasConfiguracoes.celular.expiraEm", { tempo: formatarRestante(restante) })}</span>
  );

  if (situacao === "lido" && estado.codigoDeConferencia !== undefined) {
    const codigo = estado.codigoDeConferencia;
    const aparelho = estado.celular?.nomeDoAparelho ?? t("canvasConfiguracoes.celular.umCelular");
    return (
      <div className="cfgapp-pareamento cfgapp-conferencia" role="group" aria-labelledby={idDoCodigo}>
        <b id={idDoCodigo} role="status">
          {estado.celular === undefined
            ? aparelho
            : t("canvasConfiguracoes.celular.leuOQr", { aparelho, plataforma: nomeDaPlataforma(estado.celular.plataforma) })}
        </b>
        <span>{t("canvasConfiguracoes.celular.confiraCodigo")}</span>
        <span
          className="cfgapp-codigo-conferencia"
          role="img"
          aria-label={t("canvasConfiguracoes.celular.codigoAria", { codigo: codigo.split("").join(" ") })}
        >
          {agruparCodigo(codigo)}
        </span>
        <span>{t("canvasConfiguracoes.celular.codigosDiferentes")}</span>
        {expira}
        {erroAoConfirmar !== null && (
          <span className="cfgapp-celular-erro" role="alert">
            {erroAoConfirmar}
          </span>
        )}
        <div className="cfgapp-confirmacao-botoes">
          {botaoCancelar}
          <button
            type="button"
            className="btn btn-sm btn-cta"
            disabled={confirmando}
            aria-busy={confirmando}
            onClick={() => void confirmar()}
          >
            {confirmando ? t("canvasConfiguracoes.celular.confirmando") : t("canvasConfiguracoes.celular.codigosIguais")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="cfgapp-pareamento cfgapp-parear">
      <img
        className="cfgapp-qr"
        src={enderecoDoQr(inicio.dados.qrSvg)}
        alt={t("canvasConfiguracoes.celular.qrAlt")}
        width={168}
        height={168}
      />
      <div className="cfgapp-parear-texto">
        <ol className="cfgapp-passos">
          <li>{t("canvasConfiguracoes.celular.passo1")}</li>
          <li>{t("canvasConfiguracoes.celular.passo2")}</li>
          <li>{t("canvasConfiguracoes.celular.passo3")}</li>
        </ol>
        {expira}
        <p className="cfgapp-aguardando" role="status">{t("canvasConfiguracoes.celular.aguardando")}</p>
        <div className="cfgapp-confirmacao-botoes cfgapp-botoes-a-esquerda">{botaoCancelar}</div>
      </div>
    </div>
  );
}

// ---------------- Sem celulares ----------------

function SemCelulares({ aoConectar }: { aoConectar: () => void }) {
  const idDasLojas = useId();
  return (
    <div className="cfgapp-pareamento cfgapp-celular-vazio">
      <p>{t("canvasConfiguracoes.celular.semCelulares")}</p>
      <span id={idDasLojas} className="cfgapp-lojas-titulo">
        {t("canvasConfiguracoes.celular.lojas")}
      </span>
      <ul className="cfgapp-lojas" aria-labelledby={idDasLojas}>
        <li aria-disabled="true">
          App Store <small>{t("canvasConfiguracoes.celular.emBreve")}</small>
        </li>
        <li aria-disabled="true">
          Google Play <small>{t("canvasConfiguracoes.celular.emBreve")}</small>
        </li>
      </ul>
      <div>
        <button type="button" className="btn btn-sm btn-cta" onClick={aoConectar}>
          {t("canvasConfiguracoes.celular.conectar")}
        </button>
      </div>
    </div>
  );
}

// ---------------- Lista ----------------

interface PropsDaLista {
  dispositivos: CelularConectado[];
  /** Nulo enquanto um celular está sendo conectado: não dá para começar outro. */
  aoConectarOutro: (() => void) | null;
  aoDesconectar: (id: string) => void;
}

function descricaoDoCelular(celular: CelularConectado) {
  const plataforma = nomeDaPlataforma(celular.plataforma);
  if (celular.conectadoAgora) {
    return (
      <>
        {plataforma} · <em className="cfgapp-conectado-agora">{t("canvasConfiguracoes.celular.conectadoAgora")}</em>
      </>
    );
  }
  const data = (iso: string) => formatarData(new Date(iso), { dateStyle: "short", timeStyle: "short" });
  return `${plataforma} · ${
    celular.ultimoAcessoEm === null
      ? t("canvasConfiguracoes.celular.conectadoEm", { data: data(celular.criadoEm) })
      : t("canvasConfiguracoes.celular.ultimoAcesso", { data: data(celular.ultimoAcessoEm) })
  }`;
}

function ListaDeCelulares({ dispositivos, aoConectarOutro, aoDesconectar }: PropsDaLista) {
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null);
  const [desconectando, setDesconectando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const confirmando = dispositivos.find((celular) => celular.id === confirmandoId) ?? null;

  const desconectar = async (celular: CelularConectado) => {
    setDesconectando(true);
    setErro(null);
    try {
      await apiDoCelular.desconectar(celular.id);
      setConfirmandoId(null);
      aoDesconectar(celular.id);
    } catch (falha) {
      setErro(t("canvasConfiguracoes.celular.erroAoDesconectar", { motivo: mensagemDeErro(falha) }));
    } finally {
      setDesconectando(false);
    }
  };

  return (
    <div className="cfgapp-cartao">
      <ul className="cfgapp-lista-de-celulares" aria-label={t("canvasConfiguracoes.celular.conectadosTitulo")}>
        {dispositivos.map((celular) => (
          <li key={celular.id}>
            <LinhaDaConfiguracao titulo={celular.nomeDoAparelho} descricao={descricaoDoCelular(celular)}>
              {confirmandoId !== celular.id && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  aria-label={t("canvasConfiguracoes.celular.desconectarAria", { aparelho: celular.nomeDoAparelho })}
                  onClick={() => {
                    setErro(null);
                    setConfirmandoId(celular.id);
                  }}
                >
                  {t("canvasConfiguracoes.celular.desconectar")}
                </button>
              )}
            </LinhaDaConfiguracao>
            {confirmando?.id === celular.id && (
              <div className="cfgapp-confirmacao">
                <p role="alert">{t("canvasConfiguracoes.celular.confirmarDesconexao", { aparelho: celular.nomeDoAparelho })}</p>
                {erro !== null && (
                  <p className="cfgapp-celular-erro" role="alert">
                    {erro}
                  </p>
                )}
                <div className="cfgapp-confirmacao-botoes">
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmandoId(null)}>
                    {t("canvasConfiguracoes.celular.voltar")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={desconectando}
                    aria-busy={desconectando}
                    onClick={() => void desconectar(celular)}
                  >
                    {desconectando ? t("canvasConfiguracoes.celular.desconectando") : t("canvasConfiguracoes.celular.desconectar")}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {aoConectarOutro !== null && (
        <LinhaDaConfiguracao
          titulo={t("canvasConfiguracoes.celular.conectarOutro")}
          descricao={t("canvasConfiguracoes.celular.conectarOutroDescricao")}
        >
          <button type="button" className="btn btn-sm btn-outline" onClick={aoConectarOutro}>
            {t("canvasConfiguracoes.celular.conectarOutro")}
          </button>
        </LinhaDaConfiguracao>
      )}
    </div>
  );
}

// ---------------- Preferências ----------------

interface PropsDasPreferencias {
  preferencias: PreferenciasDoCelular;
  aoMudar: (preferencias: PreferenciasDoCelular) => void;
}

/** Muda na hora e grava só o campo alterado; se o servidor recusar, volta ao que era e avisa. */
function PreferenciasDosAvisos({ preferencias, aoMudar }: PropsDasPreferencias) {
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async (alteracoes: Partial<PreferenciasDoCelular>) => {
    const anteriores = preferencias;
    aoMudar({ ...preferencias, ...alteracoes });
    setSalvando(true);
    setErro(null);
    try {
      aoMudar(await apiDoCelular.alterarPreferencias(alteracoes));
    } catch (falha) {
      aoMudar(anteriores);
      setErro(t("canvasConfiguracoes.celular.erroAoSalvar", { motivo: mensagemDeErro(falha) }));
    } finally {
      setSalvando(false);
    }
  };

  const minutos = String(preferencias.longeAposMinutos);
  return (
    <div className="cfgapp-cartao">
      <InterruptorDaConfiguracao
        titulo={t("canvasConfiguracoes.celular.acoesRapidas")}
        descricao={t("canvasConfiguracoes.celular.acoesRapidasDescricao")}
        ligado={preferencias.acoesRapidas}
        ocupado={salvando}
        aoAlternar={() => void salvar({ acoesRapidas: !preferencias.acoesRapidas })}
      />
      <SegmentadoDaConfiguracao
        titulo={t("canvasConfiguracoes.celular.longe")}
        descricao={t("canvasConfiguracoes.celular.longeDescricao")}
        opcoes={OPCOES_DE_MINUTOS}
        valor={(MINUTOS_LONGE as readonly string[]).includes(minutos) ? (minutos as MinutosLonge) : "5"}
        aoEscolher={(escolha) => {
          if (Number(escolha) !== preferencias.longeAposMinutos) {
            void salvar({ longeAposMinutos: Number(escolha) });
          }
        }}
      />
      <InterruptorDaConfiguracao
        titulo={t("canvasConfiguracoes.celular.avisarSempre")}
        descricao={t("canvasConfiguracoes.celular.avisarSempreDescricao")}
        ligado={preferencias.avisarSempre}
        ocupado={salvando}
        aoAlternar={() => void salvar({ avisarSempre: !preferencias.avisarSempre })}
      />
      {erro !== null && (
        <div className="cfgapp-erro-solto">
          <p className="cfgapp-celular-erro" role="alert">
            {erro}
          </p>
        </div>
      )}
    </div>
  );
}

// ---------------- A aba ----------------

type Carga = { tipo: "carregando" } | { tipo: "erro"; mensagem: string } | { tipo: "pronta"; situacao: SituacaoDoCelular };

/**
 * A aba Celular das Configurações: conectar um celular pelo QR code (com o código
 * de conferência), ver e desconectar os celulares e ajustar quando avisar. Sem
 * licença ou sem o serviço, só diz por que não está disponível.
 */
export function AbaDoCelular() {
  const [carga, setCarga] = useState<Carga>({ tipo: "carregando" });
  const [leitura, setLeitura] = useState(0);
  const [pareando, setPareando] = useState(false);

  useEffect(() => {
    let ativo = true;
    apiDoCelular.ler().then(
      (situacao) => {
        if (ativo) setCarga({ tipo: "pronta", situacao });
      },
      (falha: unknown) => {
        if (ativo) setCarga({ tipo: "erro", mensagem: mensagemDeErro(falha) });
      },
    );
    return () => {
      ativo = false;
    };
  }, [leitura]);

  const recarregar = useCallback(() => setLeitura((atual) => atual + 1), []);

  const aoConectar = useCallback(() => {
    setPareando(false);
    recarregar();
  }, [recarregar]);

  const aoCancelar = useCallback(() => setPareando(false), []);

  const mudarSituacao = (mudar: (situacao: SituacaoDoCelular) => SituacaoDoCelular) =>
    setCarga((atual) => (atual.tipo === "pronta" ? { tipo: "pronta", situacao: mudar(atual.situacao) } : atual));

  if (carga.tipo === "carregando") {
    return (
      <div className="cfgapp-cartao">
        <p className="cfgapp-vazio" role="status">{t("canvasConfiguracoes.celular.carregando")}</p>
      </div>
    );
  }

  if (carga.tipo === "erro") {
    return (
      <div className="cfgapp-cartao">
        <LinhaDaConfiguracao
          titulo={t("canvasConfiguracoes.abas.celular")}
          descricao={
            <span className="cfgapp-erro" role="alert">
              {t("canvasConfiguracoes.celular.erroAoCarregar", { motivo: carga.mensagem })}
            </span>
          }
        >
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={() => {
              setCarga({ tipo: "carregando" });
              recarregar();
            }}
          >
            {t("canvasConfiguracoes.celular.tentarDeNovo")}
          </button>
        </LinhaDaConfiguracao>
      </div>
    );
  }

  const { situacao } = carga;
  if (!situacao.disponivel) {
    return (
      <div className="alert alert-warning" role="status">
        <b>{t("canvasConfiguracoes.celular.indisponivel")}</b>
        <p className="cfgapp-celular-texto">
          {situacao.motivoIndisponivel === "sem-licenca"
            ? t("canvasConfiguracoes.celular.semLicenca")
            : t("canvasConfiguracoes.celular.semServico")}
        </p>
      </div>
    );
  }

  const { dispositivos } = situacao;
  return (
    <>
      <p className="cfgapp-nota">{t("canvasConfiguracoes.celular.introducao")}</p>

      {(pareando || dispositivos.length === 0) && (
        <>
          <h3 className="cfgapp-titulo">{t("canvasConfiguracoes.celular.conectarTitulo")}</h3>
          <div className="cfgapp-cartao">
            {pareando ? (
              <Pareamento aoConectar={aoConectar} aoCancelar={aoCancelar} />
            ) : (
              <SemCelulares aoConectar={() => setPareando(true)} />
            )}
          </div>
        </>
      )}

      {dispositivos.length > 0 && (
        <>
          <h3 className="cfgapp-titulo">{t("canvasConfiguracoes.celular.conectadosTitulo")}</h3>
          <ListaDeCelulares
            dispositivos={dispositivos}
            aoConectarOutro={pareando ? null : () => setPareando(true)}
            aoDesconectar={(id) => {
              mudarSituacao((atual) => ({ ...atual, dispositivos: atual.dispositivos.filter((celular) => celular.id !== id) }));
              recarregar();
            }}
          />
        </>
      )}

      <h3 className="cfgapp-titulo">{t("canvasConfiguracoes.celular.avisosTitulo")}</h3>
      <PreferenciasDosAvisos
        preferencias={situacao.preferencias}
        aoMudar={(preferencias) => mudarSituacao((atual) => ({ ...atual, preferencias }))}
      />
    </>
  );
}
