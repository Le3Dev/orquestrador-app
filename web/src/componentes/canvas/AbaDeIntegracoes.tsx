import { useCallback, useEffect, useRef, useState } from "react";

import { ErroDaApi, mensagemDeErro } from "../../shared/api/cliente";
import { apiDeIntegracoes, type EstadoDaIntegracao } from "../../shared/api/integracoes";
import "../../theme/integracoes.css";
import { IconeDeIntegracao } from "./IconesDeIntegracao";
import { SeletorDeOrquestradores, type OrquestradorEscolhivel } from "./SeletorDeOrquestradores";

export const INTERVALO_DA_CONSULTA_MS = 2_000;
const LIMITE_DA_ESPERA_MS = 5 * 60_000;

interface Props {
  orquestradores?: readonly OrquestradorEscolhivel[];
}

const MAXIMO_DE_CHIPS = 3;

/** Resumo do acesso: quantos orquestradores usam a integração, com até 3 nomes em chips e o botão Escolher. */
function FaixaDeAcesso({
  item,
  orquestradores,
  ocupada,
  aoEscolher,
}: {
  item: EstadoDaIntegracao;
  orquestradores: readonly OrquestradorEscolhivel[];
  ocupada: boolean;
  aoEscolher: (botao: HTMLButtonElement) => void;
}) {
  const total = orquestradores.length;
  if (total === 0) {
    return (
      <div className="integ-acesso">
        <span className="integ-acesso-rotulo">Acesso</span>
        <p className="integ-vazio">Nenhum orquestrador no canvas ainda.</p>
      </div>
    );
  }
  const ligados = orquestradores.filter((orq) => item.orquestradoresLigados.includes(orq.id));
  const resumo = ligados.length === 0 ? "Nenhum orquestrador pode usar" : ligados.length === total ? `Todos os ${total}` : `${ligados.length} de ${total} orquestradores`;
  return (
    <div className="integ-acesso">
      <span className="integ-acesso-rotulo">Acesso</span>
      <span className={ligados.length === 0 ? "integ-acesso-resumo integ-acesso-alerta" : "integ-acesso-resumo"}>{resumo}</span>
      {ligados.length > 0 && (
        <ul className="integ-chips" aria-label="Orquestradores com acesso">
          {ligados.slice(0, MAXIMO_DE_CHIPS).map((orq) => (
            <li key={orq.id} className="integ-chip" title={orq.nome}>
              {orq.nome}
            </li>
          ))}
          {ligados.length > MAXIMO_DE_CHIPS && <li className="integ-chip integ-chip-mais">+{ligados.length - MAXIMO_DE_CHIPS}</li>}
        </ul>
      )}
      <button
        type="button"
        className="btn btn-outline btn-sm integ-escolher"
        disabled={ocupada}
        aria-label={`Escolher orquestradores de ${item.nome}`}
        onClick={(evento) => aoEscolher(evento.currentTarget)}
      >
        Escolher
      </button>
    </div>
  );
}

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
    return "Esta integração ainda não foi configurada neste app: falta o client ID do provedor. Veja o README (seção Integrações) e defina INTEGRACAO_<PROVEDOR>_CLIENT_ID e INTEGRACAO_<PROVEDOR>_CLIENT_SECRET no arquivo .env.";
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
  desconectada: "desconectada",
  conectando: "conectando",
  conectada: "conectada",
  erro: "com erro",
  embreve: "em breve",
};

/** Configuradas (ou conectadas) primeiro; "em breve" depois; a ordem do catálogo vale dentro de cada grupo. */
function ordenar(lista: readonly EstadoDaIntegracao[]): EstadoDaIntegracao[] {
  const pronta = (item: EstadoDaIntegracao) => item.configurada || item.conectada;
  return [...lista.filter(pronta), ...lista.filter((item) => !pronta(item))];
}

/** Integrações (GitHub, Gmail, Agenda, Slack, Notion): conectar, testar e escolher quais orquestradores as usam. */
export function AbaDeIntegracoes({ orquestradores = [] }: Props) {
  const [lista, setLista] = useState<EstadoDaIntegracao[] | null>(null);
  const [falhaAoListar, setFalhaAoListar] = useState<string | null>(null);
  const [aguardando, setAguardando] = useState<ReadonlySet<string>>(new Set());
  const [ocupadas, setOcupadas] = useState<ReadonlySet<string>>(new Set());
  const [avisos, setAvisos] = useState<Readonly<Record<string, { texto: string; erro: boolean }>>>({});
  const [seletorDe, setSeletorDe] = useState<string | null>(null);
  const [erroDoSeletor, setErroDoSeletor] = useState<string | null>(null);
  const botaoDoSeletor = useRef<HTMLButtonElement | null>(null);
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
    avisar(id, "Termine o login no navegador. Esta tela atualiza sozinha quando a conta for conectada.");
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
            avisar(id, "O login demorou demais e foi interrompido. Tente conectar de novo.", true);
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
        avisar(item.id, "Este login só funciona no app desktop. Abra o Go subagents pelo aplicativo para conectar.", true);
        return;
      }
      marcar("aguardando", item.id, true);
      const retorno = urlDeRetorno(await ponte.loginPopup({ url: inicio.url, prefixoDeRetorno: inicio.redirectUri }));
      if (retorno === null) {
        await abandonar(item.id);
        avisar(item.id, "Login cancelado: a janela foi fechada antes do fim.");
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
    avisar(id, "Conexão cancelada.");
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
      avisar(item.id, resposta.conta ? `Conexão funcionando como ${resposta.conta}.` : "Conexão funcionando.");
    });

  const desconectar = (item: EstadoDaIntegracao) =>
    executar(item.id, async () => {
      avisar(item.id, null);
      trocar((await apiDeIntegracoes.desconectar(item.id)).integracao);
    });

  /** Liga/desliga só os orquestradores informados (um a um); a falha aparece dentro do diálogo. */
  const aplicarNoSeletor = async (item: EstadoDaIntegracao, ids: readonly string[], ligada: boolean) => {
    if (ids.length === 0) return;
    marcar("ocupadas", item.id, true);
    setErroDoSeletor(null);
    try {
      for (const orquestradorId of ids) {
        const { integracao } = await apiDeIntegracoes.ligar(item.id, orquestradorId, ligada);
        if (montada.current) trocar(integracao);
      }
    } catch (erro) {
      if (montada.current) setErroDoSeletor(`Não foi possível atualizar o acesso: ${mensagemAmigavel(erro)}`);
    } finally {
      if (montada.current) marcar("ocupadas", item.id, false);
    }
  };

  const fecharSeletor = () => {
    setSeletorDe(null);
    setErroDoSeletor(null);
    const botao = botaoDoSeletor.current;
    // Depois do desmonte do diálogo, devolve o foco a quem o abriu.
    setTimeout(() => {
      if (botao?.isConnected === true) botao.focus();
    }, 0);
  };

  const itemDoSeletor = seletorDe === null ? undefined : lista?.find((item) => item.id === seletorDe && item.conectada);

  if (falhaAoListar !== null) {
    return (
      <div className="alert alert-error" role="alert">
        Não foi possível carregar as integrações: {falhaAoListar}
      </div>
    );
  }
  if (lista === null) {
    return (
      <p className="integ-vazio" role="status">
        Carregando integrações…
      </p>
    );
  }

  return (
    <>
      <p className="integ-intro">
        Conecte contas para os orquestradores lerem e agirem nelas. Escritas (enviar e-mail, criar evento ou issue)
        sempre pedem a sua confirmação no canvas.
      </p>
      <ul className="integ-lista" aria-label="Integrações">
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
                  Conectada como <strong>{item.conta ?? "conta sem nome"}</strong>
                </p>
              )}
              {situacao === "embreve" && <p className="integ-vazio">Disponível em breve.</p>}
              {situacao === "desconectada" && (
                <p className="integ-vazio">Depois de conectar, escolha aqui quais orquestradores podem usá-la.</p>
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
                      Testar
                    </button>
                    <button type="button" className="btn btn-outline" disabled={ocupada} onClick={() => void desconectar(item)}>
                      Desconectar
                    </button>
                  </>
                ) : espera && consultas.current.has(item.id) ? (
                  <button type="button" className="btn btn-outline" onClick={() => cancelar(item.id)}>
                    Cancelar
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-cta"
                    disabled={ocupada || espera}
                    aria-busy={ocupada || espera}
                    onClick={() => void conectar(item)}
                  >
                    {ocupada || espera ? "Conectando…" : situacao === "erro" ? "Tentar de novo" : "Conectar"}
                  </button>
                )}
              </div>
              )}

              {situacao === "conectada" && (
                <FaixaDeAcesso
                  item={item}
                  orquestradores={orquestradores}
                  ocupada={ocupada}
                  aoEscolher={(botao) => {
                    botaoDoSeletor.current = botao;
                    setErroDoSeletor(null);
                    setSeletorDe(item.id);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
      {itemDoSeletor !== undefined && (
        <SeletorDeOrquestradores
          integracao={itemDoSeletor.nome}
          orquestradores={orquestradores}
          ligados={itemDoSeletor.orquestradoresLigados}
          ocupado={ocupadas.has(itemDoSeletor.id)}
          erro={erroDoSeletor}
          aoAlternar={(orquestradorId, ligada) => void aplicarNoSeletor(itemDoSeletor, [orquestradorId], ligada)}
          aoAplicarEmLote={(ligada) =>
            void aplicarNoSeletor(
              itemDoSeletor,
              orquestradores.filter((orq) => itemDoSeletor.orquestradoresLigados.includes(orq.id) !== ligada).map((orq) => orq.id),
              ligada,
            )
          }
          aoFechar={fecharSeletor}
        />
      )}
    </>
  );
}
