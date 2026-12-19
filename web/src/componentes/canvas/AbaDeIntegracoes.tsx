import { useCallback, useEffect, useRef, useState } from "react";

import { t } from "../../i18n";
import { ErroDaApi, mensagemDeErro } from "../../shared/api/cliente";
import { apiDeIntegracoes, type EstadoDaIntegracao } from "../../shared/api/integracoes";
import "../../theme/integracoes.css";
import { IconeDeIntegracao } from "./IconesDeIntegracao";

export const INTERVALO_DA_CONSULTA_MS = 2_000;
const LIMITE_DA_ESPERA_MS = 5 * 60_000;

interface Ponte {
  loginPopup?: (dados: { url: string; prefixoDeRetorno: string }) => Promise<unknown>;
}

function ponteDasIntegracoes(): Ponte | null {
  return (window as unknown as { electron?: { integracoes?: Ponte } }).electron?.integracoes ?? null;
}

/** O que a ponte devolve é a URL de retorno (ou nada, se a janela foi fechada). */
function urlDeRetorno(resultado: unknown): string | null {
  if (typeof resultado === "string") return resultado || null;
  if (typeof resultado === "object" && resultado !== null && "url" in resultado && typeof resultado.url === "string") {
    return resultado.url || null;
  }
  return null;
}

function mensagemAmigavel(erro: unknown): string {
  if (erro instanceof ErroDaApi && erro.status === 409) {
    return t("chatETelas.abaDeIntegracoes.thisIntegrationHasNoProvider");
  }
  return mensagemDeErro(erro);
}

type Situacao = "desconectada" | "conectando" | "conectada" | "erro" | "embreve";

function situacaoDe(item: EstadoDaIntegracao, aguardando: boolean): Situacao {
  if (item.conectada) return "conectada";
  if (!item.configurada) return "embreve";
  if (aguardando || item.conectando) return "conectando";
  return item.erro !== null ? "erro" : "desconectada";
}

const ROTULO: Record<Situacao, string> = {
  desconectada: t("canvasConfiguracoes.integracoes.desconectada"),
  conectando: t("canvasConfiguracoes.integracoes.conectando"),
  conectada: t("canvasConfiguracoes.integracoes.conectada"),
  erro: t("canvasConfiguracoes.integracoes.comErro"),
  embreve: t("canvasConfiguracoes.integracoes.emBreve"),
};

/** Configuradas (ou conectadas) primeiro; "em breve" depois; a ordem do catálogo vale dentro de cada grupo. */
function ordenar(lista: readonly EstadoDaIntegracao[]): EstadoDaIntegracao[] {
  const pronta = (item: EstadoDaIntegracao) => item.configurada || item.conectada;
  return [...lista.filter(pronta), ...lista.filter((item) => !pronta(item))];
}

/** Integrações (GitHub, Gmail, Agenda, Slack, Notion): conectar, testar e desconectar. */
export function AbaDeIntegracoes() {
  const [lista, setLista] = useState<EstadoDaIntegracao[] | null>(null);
  const [falhaAoListar, setFalhaAoListar] = useState<string | null>(null);
  const [aguardando, setAguardando] = useState<ReadonlySet<string>>(new Set());
  const [ocupadas, setOcupadas] = useState<ReadonlySet<string>>(new Set());
  const [avisos, setAvisos] = useState<Readonly<Record<string, { texto: string; erro: boolean }>>>({});
  const consultas = useRef(new Map<string, ReturnType<typeof setInterval>>());
  const montada = useRef(true);

  const avisar = useCallback((id: string, texto: string | null, erro = false) => {
    setAvisos((atuais) => {
      const proximos = { ...atuais };
      delete proximos[id];
      return texto === null ? proximos : { ...proximos, [id]: { texto, erro } };
    });
  }, []);

  const marcar = useCallback((conjunto: "aguardando" | "ocupadas", id: string, ligado: boolean) => {
    const atualizar = (atuais: ReadonlySet<string>) => {
      const proximo = new Set(atuais);
      if (ligado) proximo.add(id);
      else proximo.delete(id);
      return proximo;
    };
    (conjunto === "aguardando" ? setAguardando : setOcupadas)(atualizar);
  }, []);

  const trocar = useCallback((novo: EstadoDaIntegracao) => {
    setLista((atual) => atual?.map((item) => (item.id === novo.id ? novo : item)) ?? atual);
  }, []);

  const pararConsulta = useCallback(
    (id: string) => {
      const intervalo = consultas.current.get(id);
      if (intervalo !== undefined) clearInterval(intervalo);
      consultas.current.delete(id);
      marcar("aguardando", id, false);
    },
    [marcar],
  );

  useEffect(() => {
    montada.current = true;
    const ativas = consultas.current;
    apiDeIntegracoes
      .listar()
      .then((dados) => {
        if (montada.current) setLista(dados);
      })
      .catch((erro: unknown) => {
        if (montada.current) setFalhaAoListar(mensagemDeErro(erro));
      });
    return () => {
      montada.current = false;
      for (const intervalo of ativas.values()) clearInterval(intervalo);
      ativas.clear();
    };
  }, []);

  /** Encerra de verdade o login pendente no backend (loopback, "conectando"); falhas aqui são ignoradas. */
  const abandonar = async (id: string) => {
    try {
      const { integracao } = await apiDeIntegracoes.cancelar(id);
      if (montada.current) trocar(integracao);
    } catch {
      // Sem o backend não há o que limpar; o login expira sozinho.
    }
  };

  /** Login pelo navegador do sistema: o backend recebe o retorno; aqui só se espera ficar conectado. */
  const esperarNavegador = (id: string) => {
    marcar("aguardando", id, true);
    avisar(id, t("canvasConfiguracoes.integracoes.termineLogin"));
    const inicio = Date.now();
    const intervalo = setInterval(() => {
      apiDeIntegracoes
        .listar()
        .then((dados) => {
          if (!montada.current || !consultas.current.has(id)) return;
          setLista(dados);
          const atual = dados.find((item) => item.id === id);
          if (atual?.conectada) {
            pararConsulta(id);
            avisar(id, null);
          } else if (atual?.erro) {
            pararConsulta(id);
            avisar(id, atual.erro, true);
          } else if (Date.now() - inicio > LIMITE_DA_ESPERA_MS) {
            pararConsulta(id);
            void abandonar(id);
            avisar(id, t("canvasConfiguracoes.integracoes.loginDemorou"), true);
          }
        })
        .catch(() => {
          // Uma consulta perdida não importa: a próxima tenta de novo.
        });
    }, INTERVALO_DA_CONSULTA_MS);
    consultas.current.set(id, intervalo);
  };

  const conectar = async (item: EstadoDaIntegracao) => {
    marcar("ocupadas", item.id, true);
    avisar(item.id, null);
    let iniciado = false;
    try {
      const inicio = await apiDeIntegracoes.conectar(item.id);
      iniciado = true;
      if (inicio.modo === "navegador") {
        esperarNavegador(item.id);
        return;
      }
      const ponte = ponteDasIntegracoes();
      if (ponte?.loginPopup === undefined) {
        await abandonar(item.id);
        avisar(item.id, t("canvasConfiguracoes.integracoes.soDesktop"), true);
        return;
      }
      marcar("aguardando", item.id, true);
      // Fechar a janela faz o Electron rejeitar com "Login cancelado." (embrulhado em "Error invoking remote method..."):
      // trata como cancelamento, igual a um retorno vazio, em vez de mostrar o erro técnico.
      const bruto = await ponte.loginPopup({ url: inicio.url, prefixoDeRetorno: inicio.redirectUri }).catch((erro: unknown) => {
        if (erro instanceof Error && /login cancelado/i.test(erro.message)) return null;
        throw erro;
      });
      const retorno = urlDeRetorno(bruto);
      if (retorno === null) {
        await abandonar(item.id);
        avisar(item.id, t("canvasConfiguracoes.integracoes.loginCancelado"));
        return;
      }
      const { integracao } = await apiDeIntegracoes.concluir(item.id, retorno);
      if (montada.current) trocar(integracao);
    } catch (erro) {
      if (iniciado) await abandonar(item.id);
      if (montada.current) avisar(item.id, mensagemAmigavel(erro), true);
    } finally {
      if (montada.current) {
        marcar("ocupadas", item.id, false);
        if (!consultas.current.has(item.id)) marcar("aguardando", item.id, false);
      }
    }
  };

  const cancelar = (id: string) => {
    pararConsulta(id);
    avisar(id, t("canvasConfiguracoes.integracoes.conexaoCancelada"));
    void abandonar(id);
  };

  const executar = async (id: string, acao: () => Promise<void>) => {
    marcar("ocupadas", id, true);
    try {
      await acao();
    } catch (erro) {
      if (montada.current) avisar(id, mensagemAmigavel(erro), true);
    } finally {
      if (montada.current) marcar("ocupadas", id, false);
    }
  };

  const testar = (item: EstadoDaIntegracao) =>
    executar(item.id, async () => {
      avisar(item.id, null);
      const resposta = await apiDeIntegracoes.testar(item.id);
      const conta = resposta.conta;
      // O backend grava a conta consultada; reflete aqui sem recarregar a lista.
      if (conta && montada.current) {
        setLista((atual) => atual?.map((outro) => (outro.id === item.id ? { ...outro, conta } : outro)) ?? atual);
      }
      avisar(item.id, resposta.conta ? t("canvasConfiguracoes.integracoes.funcionandoComo", { conta: resposta.conta }) : t("canvasConfiguracoes.integracoes.funcionando"));
    });

  const desconectar = (item: EstadoDaIntegracao) =>
    executar(item.id, async () => {
      avisar(item.id, null);
      trocar((await apiDeIntegracoes.desconectar(item.id)).integracao);
    });

  if (falhaAoListar !== null) {
    return (
      <div className="alert alert-error" role="alert">
        {t("canvasConfiguracoes.integracoes.naoCarregou", { motivo: falhaAoListar })}
      </div>
    );
  }
  if (lista === null) {
    return (
      <p className="integ-vazio" role="status">
        {t("canvasConfiguracoes.integracoes.carregando")}
      </p>
    );
  }

  return (
    <>
      <p className="integ-intro">
        {t("canvasConfiguracoes.integracoes.intro")}
      </p>
      <ul className="integ-lista" aria-label={t("canvasConfiguracoes.abas.conexoes")}>
        {ordenar(lista).map((item, indice) => {
          const espera = aguardando.has(item.id);
          const situacao = situacaoDe(item, espera);
          const ocupada = ocupadas.has(item.id);
          const aviso = avisos[item.id];
          const idDoTitulo = `integ-${item.id}-titulo`;
          return (
            <li
              key={item.id}
              className="integ-cartao"
              data-situacao={situacao}
              style={{ "--integ-ordem": indice } as React.CSSProperties}
              aria-labelledby={idDoTitulo}
            >
              <div className="integ-topo">
                <span className="integ-icone">
                  <IconeDeIntegracao id={item.id} />
                </span>
                <div className="integ-texto">
                  <b id={idDoTitulo}>{item.nome}</b>
                  <span>{item.descricao}</span>
                </div>
                <span className="integ-selo mono" data-situacao={situacao}>
                  {ROTULO[situacao]}
                </span>
              </div>

              {situacao === "conectada" && (
                <p className="integ-conta">
                  {t("canvasConfiguracoes.integracoes.conectadaComo")} <strong>{item.conta ?? t("canvasConfiguracoes.integracoes.contaSemNome")}</strong>
                </p>
              )}
              {situacao === "embreve" && <p className="integ-vazio">{t("canvasConfiguracoes.integracoes.disponivelEmBreve")}</p>}
              {situacao === "desconectada" && (
                <p className="integ-vazio">{t("canvasConfiguracoes.integracoes.depoisDeConectar")}</p>
              )}
              {aviso !== undefined && (
                <p className={aviso.erro ? "integ-aviso integ-aviso-erro" : "integ-aviso"} role={aviso.erro ? "alert" : "status"}>
                  {aviso.texto}
                </p>
              )}
              {aviso === undefined && situacao === "erro" && item.erro !== null && (
                <p className="integ-aviso integ-aviso-erro" role="alert">
                  {item.erro}
                </p>
              )}

              {situacao !== "embreve" && (
              <div className="integ-acoes">
                {situacao === "conectada" ? (
                  <>
                    <button type="button" className="btn btn-outline" disabled={ocupada} onClick={() => void testar(item)}>
                      {t("canvasConfiguracoes.integracoes.testar")}
                    </button>
                    <button type="button" className="btn btn-outline" disabled={ocupada} onClick={() => void desconectar(item)}>
                      {t("canvasConfiguracoes.integracoes.desconectar")}
                    </button>
                  </>
                ) : espera && consultas.current.has(item.id) ? (
                  <button type="button" className="btn btn-outline" onClick={() => cancelar(item.id)}>
                    {t("canvasConfiguracoes.integracoes.cancelar")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-cta"
                    disabled={ocupada || espera}
                    aria-busy={ocupada || espera}
                    onClick={() => void conectar(item)}
                  >
                    {ocupada || espera ? t("canvasConfiguracoes.integracoes.conectandoReticencias") : situacao === "erro" ? t("canvasConfiguracoes.app.tentarDeNovo") : t("canvasConfiguracoes.integracoes.conectar")}
                  </button>
                )}
              </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
