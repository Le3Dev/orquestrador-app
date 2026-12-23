import {
  type KeyboardEvent as EventoDeTecladoDoReact,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { t, type ChaveDeTexto } from "../../i18n";
import type { DadosDaSkill, DadosDoSubagentePronto, ResumoDoOrquestrador } from "../../shared/api/tipos";
import {
  IconeEngrenagem,
  IconeNavegador,
  IconeOrquestrador,
  IconePessoas,
  IconeRelogio,
  IconeShell,
  IconeSkills,
} from "../Icones";
import {
  IconeLista,
  IconeLupa,
  IconeMais,
  IconeParado,
  IconeSetaDireita,
  IconeTrabalhando,
} from "./IconesDasIlhas";
import { useEhModoSimples } from "../simples/navegacao";
import { subagenteAtivo } from "../../shared/subagentesProntos";
import { nomeAmigavel } from "./dadosDoPlugin";
import { IconeExplorar } from "./IconesDoMarketplace";
import "../../theme/ilhas.css";

/** O submenu aberto ao lado do menu: a lista de orquestradores, a de subagentes prontos ou a de skills. */
type IdDoSubmenu = "orquestradores" | "subagentes" | "skills";

interface ItemDeAcao {
  tipo: "acao";
  id: string;
  rotulo: string;
  icone: ReactNode;
  /** Como aparece à direita (mono, apagado); vazio, nada aparece. */
  atalho?: string;
  /** O mesmo atalho no formato do `aria-keyshortcuts`. */
  teclas?: string;
  dica: string;
  /** Execuções de rotinas esperando o usuário aprovar ou recusar: com mais de zero, vira o selo à direita. */
  aguardandoAprovacao?: number;
  executar: () => void;
}

interface ItemDeSubmenu {
  tipo: "submenu";
  id: IdDoSubmenu;
  rotulo: string;
  icone: ReactNode;
  /** Quantos itens a lista tem; nulo enquanto não se sabe. */
  contagem: number | null;
  dica: string;
}

type ItemDoMenu = ItemDeAcao | ItemDeSubmenu;

export interface PropsDoMenuNovo {
  aoCriar: () => void;
  aoCriarNota: () => void;
  aoCriarPrevia: () => void;
  /** Sem ela, o item "Terminal" não aparece. */
  aoCriarShell?: () => void;
  /** Abre a paleta de comandos (o mesmo do Ctrl+K). */
  aoBuscar: () => void;
  aoAbrirConfiguracoes: () => void;
  /** Nulo enquanto a lista não chegou. */
  orquestradores: readonly ResumoDoOrquestrador[] | null;
  erroDosOrquestradores: string | null;
  /** Os orquestradores que já têm janela no canvas. */
  noCanvas: ReadonlySet<string>;
  /** Foca a janela do orquestrador; se ela não está no canvas, abre. */
  aoEscolherOrquestrador: (id: string) => void;
  /** Nulo enquanto a lista não chegou. */
  subagentes: readonly DadosDoSubagentePronto[] | null;
  /** "Novo subagente", "Gerenciar subagentes" e um subagente da lista: todos abrem o painel de subagentes prontos. */
  aoAbrirSubagentes: () => void;
  /** "Rotinas": abre o painel das rotinas agendadas (um painel da barra por vez, como os outros). */
  aoAbrirRotinas: () => void;
  /**
   * Execuções de rotinas aguardando aprovação: o número vira um selo no item "Rotinas" e, com mais de zero,
   * também no botão `+ Novo`, para a pendência não passar batido com o menu fechado.
   */
  rotinasAguardandoAprovacao: number;
  /** As skills do Claude Code (do usuário e de plugins). Nulo enquanto a lista não chegou. */
  skills: readonly DadosDaSkill[] | null;
  erroDasSkills: string | null;
  /** Uma skill da lista e "Ver todas as skills": abrem o painel das skills do Claude Code, na aba Instaladas. */
  aoAbrirSkills: () => void;
  /** "Explorar marketplace": abre o mesmo painel já na aba Explorar, o catálogo de plugins. */
  aoExplorarMarketplace: () => void;
}

/** O texto de um orquestrador para o leitor de tela. */
function descreverOrquestrador(orquestrador: ResumoDoOrquestrador, noCanvas: boolean): string {
  const situacao = textoDaSituacao(orquestrador.situacao);
  return `${orquestrador.nome}, ${situacao}, ${t("canvasConfiguracoes.menuNovo.pasta", { pasta: orquestrador.nomeDaPasta })}, ${noCanvas ? t("canvasConfiguracoes.menuNovo.abertoNoCanvas") : t("canvasConfiguracoes.menuNovo.fechadoAbre")}`;
}

function textoDaSituacao(situacao: string): string {
  if (situacao === "ocioso") return t("canvasConfiguracoes.menuNovo.parado");
  if (situacao === "trabalhando") return t("canvasConfiguracoes.menuNovo.trabalhando");
  return situacao;
}

function plural(total: number, chaveUm: ChaveDeTexto, chaveVarios: ChaveDeTexto): string {
  return t(total === 1 ? chaveUm : chaveVarios, { total });
}

/** "2 rotinas aguardando aprovação": o texto do selo para o leitor de tela e para a dica. */
function descreverAprovacoes(total: number): string {
  return plural(total, "canvasConfiguracoes.menuNovo.aprovUm", "canvasConfiguracoes.menuNovo.aprovVarios");
}

interface PropsDoSeloDeAprovacoes {
  total: number;
  /** Só o posicionamento de quem usa o selo. */
  className?: string;
  testId: string;
}

/** O selo amarelo com o número de execuções aguardando aprovação; o texto acessível fica no botão que o carrega. */
function SeloDeAprovacoes({ total, className = "", testId }: PropsDoSeloDeAprovacoes) {
  return (
    <span
      className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-warning px-1 text-[10px] font-semibold leading-none text-surface ${className}`}
      data-testid={testId}
      aria-hidden="true"
    >
      {total}
    </span>
  );
}

/**
 * O botão `+ Novo` da ilha do canto superior esquerdo e o menu dele, no estilo
 * do menu do Excalidraw: cai para baixo, com ícone, rótulo e atalho à direita
 * e divisores entre os grupos. Grupo 1: o que criar. Grupo 2: "Orquestradores ›",
 * "Subagentes ›" e "Skills ›", cada um com a quantidade à direita, que abrem um segundo
 * painel à direita (ao passar o mouse, clicar ou com →); escolher uma skill ou
 * "Ver todas as skills" abre o painel das skills, e "Explorar marketplace" o abre no catálogo de plugins.
 * "Rotinas" (entre Subagentes e Skills) não tem submenu: abre o painel das rotinas e leva o selo das execuções
 * aguardando aprovação, que também aparece no `+ Novo` enquanto houver pendência. Grupo 3: busca e configurações.
 *
 * Teclado: ↓ ou Enter no botão abrem; ↑/↓ (e Home/End) navegam; → entra no
 * submenu e ← (ou Esc) volta dele; Enter ativa; Esc, Tab e clique fora fecham.
 */
export function MenuNovo({
  aoCriar,
  aoCriarNota,
  aoCriarPrevia,
  aoCriarShell,
  aoBuscar,
  aoAbrirConfiguracoes,
  orquestradores,
  erroDosOrquestradores,
  noCanvas,
  aoEscolherOrquestrador,
  subagentes,
  aoAbrirSubagentes,
  aoAbrirRotinas,
  rotinasAguardandoAprovacao,
  skills,
  erroDasSkills,
  aoAbrirSkills,
  aoExplorarMarketplace,
}: PropsDoMenuNovo) {
  const simples = useEhModoSimples();
  const [aberto, setAberto] = useState(false);
  const [submenu, setSubmenu] = useState<IdDoSubmenu | null>(null);
  const ancora = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const itensPrincipais = useRef<(HTMLButtonElement | null)[]>([]);
  const itensDoSubmenu = useRef<(HTMLButtonElement | null)[]>([]);
  // Onde o foco cai no próximo render: o item de índice dado do menu, ou o primeiro do submenu.
  const focoPendente = useRef<{ onde: "menu"; indice: number } | { onde: "submenu" } | null>(null);
  const idBase = useId();
  const idDoMenu = `${idBase}-menu`;
  const idDoSubmenu = (id: IdDoSubmenu) => `${idBase}-${id}`;

  const fechar = useCallback((devolverFoco: boolean) => {
    setAberto(false);
    setSubmenu(null);
    if (devolverFoco) {
      botao.current?.focus();
    }
  }, []);

  const grupos = useMemo<ItemDoMenu[][]>(() => {
    const criar: ItemDoMenu[] = [
      {
        tipo: "acao",
        id: "orquestrador",
        rotulo: t("canvasConfiguracoes.menuNovo.novoOrquestrador"),
        icone: <IconeOrquestrador tamanho={18} />,
        atalho: "Ctrl+N",
        teclas: "Control+N",
        dica: t("canvasConfiguracoes.menuNovo.dicaNovoOrquestrador"),
        executar: aoCriar,
      },
      {
        tipo: "acao",
        id: "nota",
        rotulo: t("canvasConfiguracoes.menuNovo.nota"),
        icone: <span className="glifo-do-menu">✎</span>,
        atalho: "Ctrl+Shift+N",
        teclas: "Control+Shift+N",
        dica: t("canvasConfiguracoes.menuNovo.dicaNota"),
        executar: aoCriarNota,
      },
      ...(aoCriarShell === undefined
        ? []
        : [
            {
              tipo: "acao" as const,
              id: "terminal",
              rotulo: t("canvasConfiguracoes.menuNovo.terminal"),
              icone: <IconeShell tamanho={18} />,
              dica: t("canvasConfiguracoes.menuNovo.dicaTerminal"),
              executar: aoCriarShell,
            },
          ]),
      {
        tipo: "acao",
        id: "previa",
        rotulo: t("canvasConfiguracoes.menuNovo.previa"),
        icone: <IconeNavegador tamanho={18} />,
        dica: t("canvasConfiguracoes.menuNovo.dicaPrevia"),
        executar: aoCriarPrevia,
      },
    ];
    const listas: ItemDoMenu[] = [
      {
        tipo: "submenu",
        id: "orquestradores",
        rotulo: t("canvasConfiguracoes.menuNovo.orquestradores"),
        icone: <IconeLista tamanho={18} />,
        contagem: orquestradores?.length ?? null,
        dica: t("canvasConfiguracoes.menuNovo.dicaOrquestradores"),
      },
      {
        tipo: "submenu",
        id: "subagentes",
        rotulo: t("canvasConfiguracoes.menuNovo.subagentes"),
        icone: <IconePessoas tamanho={18} />,
        // Só os ligados: são os que os orquestradores podem chamar.
        contagem: subagentes?.filter(subagenteAtivo).length ?? null,
        dica: t("canvasConfiguracoes.menuNovo.dicaSubagentes"),
      },
      {
        tipo: "acao",
        id: "rotinas",
        rotulo: t("canvasConfiguracoes.menuNovo.rotinas"),
        icone: <IconeRelogio tamanho={18} />,
        dica:
          rotinasAguardandoAprovacao > 0
            ? t("canvasConfiguracoes.menuNovo.dicaRotinasAprovacao")
            : t("canvasConfiguracoes.menuNovo.dicaRotinas"),
        aguardandoAprovacao: rotinasAguardandoAprovacao,
        executar: aoAbrirRotinas,
      },
      {
        tipo: "submenu",
        id: "skills",
        rotulo: t("canvasConfiguracoes.menuNovo.skills"),
        icone: <IconeSkills tamanho={18} />,
        contagem: skills?.length ?? null,
        dica: t("canvasConfiguracoes.menuNovo.dicaSkills"),
      },
    ];
    const outros: ItemDoMenu[] = [
      {
        tipo: "acao",
        id: "buscar",
        rotulo: t("canvasConfiguracoes.menuNovo.buscar"),
        icone: <IconeLupa tamanho={18} />,
        atalho: "Ctrl+K",
        teclas: "Control+K",
        dica: t("canvasConfiguracoes.menuNovo.dicaBuscar"),
        executar: aoBuscar,
      },
      {
        tipo: "acao",
        id: "configuracoes",
        rotulo: t("canvasConfiguracoes.menuNovo.configuracoes"),
        icone: <IconeEngrenagem tamanho={18} />,
        dica: t("canvasConfiguracoes.menuNovo.dicaConfiguracoes"),
        executar: aoAbrirConfiguracoes,
      },
    ];
    if (simples) {
      // Modo Simples: sem terminal shell, subagentes e skills; as Rotinas viram a aba Automações do topo.
      const avancados = new Set(["terminal", "subagentes", "skills", "rotinas"]);
      return [criar, listas, outros].map((grupo) => grupo.filter((item) => !avancados.has(item.id)));
    }
    return [criar, listas, outros];
  }, [
    simples,
    aoCriar,
    aoCriarNota,
    aoCriarShell,
    aoCriarPrevia,
    aoBuscar,
    aoAbrirConfiguracoes,
    orquestradores,
    subagentes,
    aoAbrirRotinas,
    rotinasAguardandoAprovacao,
    skills,
  ]);
  const itens = useMemo(() => grupos.flat(), [grupos]);

  const abrir = (indice: number) => {
    if (aberto) {
      itensPrincipais.current[indice]?.focus();
      return;
    }
    focoPendente.current = { onde: "menu", indice };
    setAberto(true);
  };

  // O foco vai para onde o teclado pediu, depois de o menu ou o submenu aparecerem.
  useEffect(() => {
    const pendente = focoPendente.current;
    if (pendente === null || !aberto) {
      return;
    }
    if (pendente.onde === "menu") {
      itensPrincipais.current[pendente.indice]?.focus();
      focoPendente.current = null;
    } else if (submenu !== null) {
      itensDoSubmenu.current[0]?.focus();
      focoPendente.current = null;
    }
  }, [aberto, submenu]);

  // Clique fora (inclusive no canvas) fecha.
  useEffect(() => {
    if (!aberto) {
      return;
    }
    const aoPressionar = (evento: MouseEvent) => {
      if (ancora.current !== null && evento.target instanceof Node && !ancora.current.contains(evento.target)) {
        fechar(false);
      }
    };
    document.addEventListener("mousedown", aoPressionar, true);
    return () => document.removeEventListener("mousedown", aoPressionar, true);
  }, [aberto, fechar]);

  const executar = (item: ItemDeAcao) => {
    fechar(true);
    item.executar();
  };

  const escolherOrquestrador = (id: string) => {
    fechar(true);
    aoEscolherOrquestrador(id);
  };

  const abrirSubagentes = () => {
    fechar(true);
    aoAbrirSubagentes();
  };

  const abrirSkills = () => {
    fechar(true);
    aoAbrirSkills();
  };

  const explorarMarketplace = () => {
    fechar(true);
    aoExplorarMarketplace();
  };

  /** Abre o submenu e, vindo do teclado, leva o foco ao primeiro item dele. */
  const abrirSubmenu = (id: IdDoSubmenu, comFoco: boolean) => {
    if (comFoco && submenu === id) {
      // Já aberto (pelo mouse): não há render novo, o foco vai direto.
      itensDoSubmenu.current[0]?.focus();
      return;
    }
    if (comFoco) {
      focoPendente.current = { onde: "submenu" };
    }
    setSubmenu(id);
  };

  /** Fecha o submenu; `devolverFoco` põe o foco de volta no item que o abriu. */
  const fecharSubmenu = (devolverFoco: boolean) => {
    const dono = itens.findIndex((item) => item.tipo === "submenu" && item.id === submenu);
    setSubmenu(null);
    if (devolverFoco && dono >= 0) {
      itensPrincipais.current[dono]?.focus();
    }
  };

  const aoTeclarNoBotao = (evento: EventoDeTecladoDoReact<HTMLButtonElement>) => {
    if (evento.key === "ArrowDown") {
      evento.preventDefault();
      abrir(0);
    } else if (evento.key === "ArrowUp") {
      evento.preventDefault();
      abrir(itens.length - 1);
    }
  };

  const aoTeclarNoMenu = (evento: EventoDeTecladoDoReact<HTMLDivElement>) => {
    const alvo = evento.target;
    const dentroDoSubmenu = alvo instanceof Element && alvo.closest("[data-submenu]") !== null;
    const lista = dentroDoSubmenu ? itensDoSubmenu.current : itensPrincipais.current;
    const itensDaLista = lista.filter((item): item is HTMLButtonElement => item !== null);
    const atual = itensDaLista.findIndex((item) => item === alvo);
    const focar = (indice: number) => {
      const proximo = itensDaLista[indice];
      proximo?.focus();
      // Num submenu longo, o item some da área que rola; "nearest" o traz sem pular a lista.
      proximo?.scrollIntoView?.({ block: "nearest" });
    };
    switch (evento.key) {
      case "ArrowDown":
        evento.preventDefault();
        focar((atual + 1) % itensDaLista.length);
        break;
      case "ArrowUp":
        evento.preventDefault();
        focar(atual <= 0 ? itensDaLista.length - 1 : atual - 1);
        break;
      case "Home":
        evento.preventDefault();
        focar(0);
        break;
      case "End":
        evento.preventDefault();
        focar(itensDaLista.length - 1);
        break;
      case "ArrowRight": {
        const item = dentroDoSubmenu ? undefined : itens[atual];
        if (item?.tipo === "submenu") {
          evento.preventDefault();
          abrirSubmenu(item.id, true);
        }
        break;
      }
      case "ArrowLeft":
        if (dentroDoSubmenu) {
          evento.preventDefault();
          fecharSubmenu(true);
        }
        break;
      case "Enter":
      case " ": {
        evento.preventDefault();
        const item = dentroDoSubmenu ? undefined : itens[atual];
        if (item?.tipo === "submenu") {
          abrirSubmenu(item.id, true);
        } else if (alvo instanceof HTMLButtonElement) {
          alvo.click();
        }
        break;
      }
      case "Escape":
        evento.preventDefault();
        evento.stopPropagation();
        if (dentroDoSubmenu) {
          fecharSubmenu(true);
        } else {
          fechar(true);
        }
        break;
      case "Tab":
        // Sem impedir o Tab: o foco volta ao botão e segue dali.
        fechar(true);
        break;
    }
  };

  const conteudoDoSubmenu = (id: IdDoSubmenu): ReactNode => {
    itensDoSubmenu.current = [];
    let indice = 0;
    const refDoItem = () => {
      const meu = indice++;
      return (elemento: HTMLButtonElement | null) => {
        itensDoSubmenu.current[meu] = elemento;
      };
    };
    if (id === "orquestradores") {
      const trabalhando = (orquestradores ?? []).filter((item) => item.situacao === "trabalhando").length;
      return (
        <>
          <div className="titulo-do-submenu">
            {orquestradores === null
              ? t("canvasConfiguracoes.menuNovo.carregando")
              : `${plural(orquestradores.length, "canvasConfiguracoes.menuNovo.orqUm", "canvasConfiguracoes.menuNovo.orqVarios")}${trabalhando > 0 ? t("canvasConfiguracoes.menuNovo.trabalhandoN", { total: trabalhando }) : ""}`}
          </div>
          <div className="lista-do-submenu custom-scrollbar">
            {erroDosOrquestradores !== null && (
              <div className="alert alert-error m-1" role="alert">
                {erroDosOrquestradores}
              </div>
            )}
            {orquestradores !== null && orquestradores.length === 0 && (
              <p className="texto-do-submenu">{t("canvasConfiguracoes.menuNovo.nenhumOrquestrador")}</p>
            )}
            {(orquestradores ?? []).map((orquestrador) => {
              const trabalhandoAgora = orquestrador.situacao === "trabalhando";
              const abertoNoCanvas = noCanvas.has(orquestrador.id);
              return (
                <button
                  key={orquestrador.id}
                  ref={refDoItem()}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className="item-de-lista-do-menu"
                  data-orquestrador={orquestrador.id}
                  aria-label={descreverOrquestrador(orquestrador, abertoNoCanvas)}
                  title={abertoNoCanvas ? t("canvasConfiguracoes.menuNovo.irAteJanela") : t("canvasConfiguracoes.menuNovo.abrirTerminal")}
                  onClick={() => escolherOrquestrador(orquestrador.id)}
                >
                  <span className={`selo-do-item ${trabalhandoAgora ? "selo-do-item-ativo" : ""}`} aria-hidden="true">
                    {trabalhandoAgora ? (
                      <span className="giro-do-contador">
                        <IconeTrabalhando tamanho={16} />
                      </span>
                    ) : <IconeParado tamanho={12} />}
                  </span>
                  <span className="texto-do-item" aria-hidden="true">
                    <strong>{orquestrador.nome}</strong>
                    <span>
                      {textoDaSituacao(orquestrador.situacao)}
                      <span className="mono">· {orquestrador.nomeDaPasta}</span>
                    </span>
                  </span>
                  <span
                    className={`situacao-no-canvas ${abertoNoCanvas ? "situacao-no-canvas-aberto" : ""}`}
                    aria-hidden="true"
                  >
                    {abertoNoCanvas ? t("canvasConfiguracoes.menuNovo.noCanvas") : t("canvasConfiguracoes.menuNovo.abrir")}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="rodape-do-submenu">{t("canvasConfiguracoes.menuNovo.escolherLeva")}</p>
        </>
      );
    }
    if (id === "skills") {
      return (
        <>
          <div className="titulo-do-submenu">
            {skills === null ? t("canvasConfiguracoes.menuNovo.carregando") : plural(skills.length, "canvasConfiguracoes.menuNovo.skillUm", "canvasConfiguracoes.menuNovo.skillVarios")}
          </div>
          <div className="lista-do-submenu custom-scrollbar">
            {erroDasSkills !== null && (
              <div className="alert alert-error m-1" role="alert">
                {erroDasSkills}
              </div>
            )}
            {skills !== null && skills.length === 0 && erroDasSkills === null && (
              <p className="texto-do-submenu">{t("canvasConfiguracoes.menuNovo.nenhumaSkill")}</p>
            )}
            {(skills ?? []).map((skill) => (
              <button
                key={`${skill.origem}:${skill.plugin ?? ""}:${skill.nome}`}
                ref={refDoItem()}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className="item-de-lista-do-menu"
                aria-label={skill.descricao === "" ? skill.nome : `${skill.nome}: ${skill.descricao}`}
                title={skill.descricao === "" ? t("canvasConfiguracoes.menuNovo.abrirPainelSkills") : skill.descricao}
                onClick={abrirSkills}
              >
                <span className="selo-do-item" aria-hidden="true">
                  <IconeSkills tamanho={16} />
                </span>
                <span className="texto-do-item" aria-hidden="true">
                  <strong>{nomeAmigavel(skill)}</strong>
                  <span>
                    <span className="descricao-do-subagente">
                      {skill.descricao === "" ? t("canvasConfiguracoes.menuNovo.semDescricao") : skill.descricao}
                    </span>
                    {skill.origem === "plugin" && skill.plugin !== null && (
                      <span className="mono plugin-da-skill">· {skill.plugin}</span>
                    )}
                  </span>
                </span>
              </button>
            ))}
          </div>
          <div className="acoes-do-submenu">
            <button
              ref={refDoItem()}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="item-do-menu-novo is-explorar"
              title={t("canvasConfiguracoes.menuNovo.procurarPlugins")}
              onClick={explorarMarketplace}
            >
              <span className="icone-do-menu-novo" aria-hidden="true">
                <IconeExplorar tamanho={18} />
              </span>
              <span className="rotulo-do-menu-novo">{t("canvasConfiguracoes.menuNovo.explorar")}</span>
            </button>
            <button
              ref={refDoItem()}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="item-do-menu-novo"
              onClick={abrirSkills}
            >
              <span className="icone-do-menu-novo" aria-hidden="true">
                <IconeLista tamanho={18} />
              </span>
              <span className="rotulo-do-menu-novo">{t("canvasConfiguracoes.menuNovo.verTodas")}</span>
            </button>
          </div>
        </>
      );
    }
    return (
      <>
        <div className="titulo-do-submenu">
          {subagentes === null ? t("canvasConfiguracoes.menuNovo.carregando") : plural(subagentes.filter(subagenteAtivo).length, "canvasConfiguracoes.menuNovo.subUm", "canvasConfiguracoes.menuNovo.subVarios")}
        </div>
        <div className="lista-do-submenu custom-scrollbar">
          {subagentes !== null && subagentes.length === 0 && (
            <p className="texto-do-submenu">{t("canvasConfiguracoes.menuNovo.nenhumSubagente")}</p>
          )}
          {(subagentes ?? []).map((subagente) => {
            const ativo = subagenteAtivo(subagente);
            return (
            <button
              key={subagente.nome}
              ref={refDoItem()}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="item-de-lista-do-menu"
              aria-label={`${subagente.nome}${ativo ? "" : t("canvasConfiguracoes.menuNovo.desativadoParen")}: ${subagente.descricao}`}
              title={t("canvasConfiguracoes.menuNovo.abrirPainelSub")}
              onClick={abrirSubagentes}
            >
              <span className="selo-do-item" aria-hidden="true">
                <IconePessoas tamanho={16} />
              </span>
              <span className={`texto-do-item ${ativo ? "" : "opacity-50"}`} aria-hidden="true">
                <strong>{subagente.nome}</strong>
                <span>
                  <span className="descricao-do-subagente">{subagente.descricao}</span>
                </span>
              </span>
              {!ativo && (
                <span className="chip-de-modelo chip-desativado ml-auto" aria-hidden="true">
                  {t("canvasConfiguracoes.menuNovo.desativado")}
                </span>
              )}
            </button>
            );
          })}
        </div>
        <div className="acoes-do-submenu">
          <button
            ref={refDoItem()}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="item-do-menu-novo"
            onClick={abrirSubagentes}
          >
            <span className="icone-do-menu-novo" aria-hidden="true">
              <IconeMais tamanho={18} />
            </span>
            <span className="rotulo-do-menu-novo">{t("canvasConfiguracoes.menuNovo.novoSubagente")}</span>
          </button>
          <button
            ref={refDoItem()}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="item-do-menu-novo"
            onClick={abrirSubagentes}
          >
            <span className="icone-do-menu-novo" aria-hidden="true">
              <IconeEngrenagem tamanho={18} />
            </span>
            <span className="rotulo-do-menu-novo">{t("canvasConfiguracoes.menuNovo.gerenciarSub")}</span>
          </button>
        </div>
      </>
    );
  };

  itensPrincipais.current = [];
  let posicao = 0;
  const temAprovacoes = rotinasAguardandoAprovacao > 0;

  return (
    <div ref={ancora} className="ancora-do-menu-novo no-drag">
      <button
        ref={botao}
        type="button"
        className="botao-novo"
        aria-label={temAprovacoes ? `${t("canvasConfiguracoes.menuNovo.novo")}, ${descreverAprovacoes(rotinasAguardandoAprovacao)}` : t("canvasConfiguracoes.menuNovo.novo")}
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={aberto ? idDoMenu : undefined}
        title={
          temAprovacoes
            ? t("canvasConfiguracoes.menuNovo.abraEscolhaRotinas", { aprov: descreverAprovacoes(rotinasAguardandoAprovacao) })
            : t("canvasConfiguracoes.menuNovo.dicaBotao")
        }
        onClick={() => (aberto ? fechar(false) : abrir(0))}
        onKeyDown={aoTeclarNoBotao}
      >
        <IconeMais tamanho={14} className="icone-do-botao-novo" />
        {t("canvasConfiguracoes.menuNovo.novo")}
        {temAprovacoes && (
          <SeloDeAprovacoes total={rotinasAguardandoAprovacao} className="ring-2 ring-surface" testId="selo-do-botao-novo" />
        )}
      </button>
      {aberto && (
        <div
          id={idDoMenu}
          role="menu"
          aria-label={t("canvasConfiguracoes.menuNovo.novo")}
          className="menu-novo nodrag nopan nowheel"
          onKeyDown={aoTeclarNoMenu}
        >
          {grupos.map((grupo, indiceDoGrupo) => (
            <div key={indiceDoGrupo} role="none" className="grupo-do-menu-novo">
              {indiceDoGrupo > 0 && <div role="separator" className="divisor-do-menu-novo" />}
              {grupo.map((item) => {
                const meu = posicao++;
                const aoPassarOMouse = () => {
                  if (item.tipo === "submenu") {
                    setSubmenu(item.id);
                  } else if (submenu !== null) {
                    fecharSubmenu(false);
                  }
                };
                if (item.tipo === "acao") {
                  const aguardando = item.aguardandoAprovacao ?? 0;
                  return (
                    <button
                      key={item.id}
                      ref={(elemento) => {
                        itensPrincipais.current[meu] = elemento;
                      }}
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      className="item-do-menu-novo"
                      aria-keyshortcuts={item.teclas}
                      aria-label={aguardando > 0 ? `${item.rotulo}, ${descreverAprovacoes(aguardando)}` : undefined}
                      title={item.dica}
                      onMouseEnter={aoPassarOMouse}
                      onClick={() => executar(item)}
                    >
                      <span className="icone-do-menu-novo" aria-hidden="true">
                        {item.icone}
                      </span>
                      <span className="rotulo-do-menu-novo">{item.rotulo}</span>
                      {aguardando > 0 && <SeloDeAprovacoes total={aguardando} testId="selo-das-rotinas" />}
                      {item.atalho !== undefined && (
                        <kbd className="atalho-do-menu-novo" aria-hidden="true">
                          {item.atalho}
                        </kbd>
                      )}
                    </button>
                  );
                }
                const submenuAberto = submenu === item.id;
                return (
                  <div key={item.id} className="pai-de-submenu" onMouseEnter={aoPassarOMouse}>
                    <button
                      ref={(elemento) => {
                        itensPrincipais.current[meu] = elemento;
                      }}
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      className="item-do-menu-novo"
                      aria-haspopup="menu"
                      aria-expanded={submenuAberto}
                      aria-controls={submenuAberto ? idDoSubmenu(item.id) : undefined}
                      title={item.dica}
                      onClick={() => abrirSubmenu(item.id, false)}
                    >
                      <span className="icone-do-menu-novo" aria-hidden="true">
                        {item.icone}
                      </span>
                      <span className="rotulo-do-menu-novo">{item.rotulo}</span>
                      {item.contagem !== null && (
                        <span className="contagem-do-menu-novo" aria-hidden="true">
                          {item.contagem}
                        </span>
                      )}
                      <IconeSetaDireita className="seta-do-menu-novo" />
                    </button>
                    {submenuAberto && (
                      <div
                        id={idDoSubmenu(item.id)}
                        role="menu"
                        aria-label={item.rotulo}
                        data-submenu={item.id}
                        className="submenu-novo nodrag nopan nowheel"
                      >
                        {conteudoDoSubmenu(item.id)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
