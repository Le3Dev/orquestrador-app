import { type FormEvent, type RefObject, useEffect, useId, useRef, useState } from "react";

import { t } from "../../i18n";
import { api, mensagemDeErro } from "../../shared/api/cliente";
import type { Motor, PreferenciasDoChat } from "../../shared/api/tipos";
import { descricaoDoMotor, useMotoresDoCatalogo } from "../../shared/catalogoDosMotores";
import {
  AJUDA_DOS_ARTEFATOS_ONLINE_DO_CHAT,
  AVISO_DO_ULTRACODE,
  ROTULO_DOS_ARTEFATOS_ONLINE,
} from "../../shared/formatacao";
import {
  aceitaModelosClaude,
  ehModeloClaude,
  ESFORCOS_DO_CHAT,
  MODELO_PADRAO_DO_CLI,
  modeloDoChatNoMotor,
  MODELOS_DO_CHAT,
  modelosDoCli,
  MOTOR_PADRAO,
  nomeComVersao,
  nomeCurtoDoMotor,
  nomeDoModeloDoMotor,
  PADRAO_DO_ID_DE_MODELO,
  ROTULO_DO_MODELO_PADRAO_DO_CLI,
  rotuloDoEsforco,
  rotuloDoMotor,
} from "../../shared/modelos";
import { IconeMarcado } from "../Icones";

interface Props {
  preferencias: PreferenciasDoChat;
  /** Modelo informado pela última resposta (ex.: "claude-opus-5-5"), para mostrar a versão real. */
  modeloUsado: string | null;
  /** O motor que o Automático usa agora (o motor padrão efetivo); sem ele, o Claude Code. */
  motorDoAutomatico?: Motor;
  desabilitado: boolean;
  /** O campo do chat: o foco volta para ele ao fechar o menu. */
  campo: RefObject<HTMLTextAreaElement | null>;
  /** As preferências que o servidor gravou. */
  aoAlterar: (preferencias: PreferenciasDoChat) => void;
  aoFalhar: (mensagem: string) => void;
  /** Avisa quando o menu abre ou fecha (o composer não recolhe com ele aberto). */
  aoAlternarMenu?: (aberto: boolean) => void;
}

type Submenu = "motor" | "esforco" | null;

/**
 * Motor, modelo e esforço do chat, num menu que abre para cima: "Motor" com um
 * submenu (Automático, que segue o motor padrão dos novos orquestradores, e os
 * motores do catálogo); abaixo, os modelos do motor. No Claude Code, os modelos
 * do Claude com nome, descrição e ✓ no escolhido, "Esforço" com um submenu e o
 * interruptor "Publicar artefatos no claude.ai" (os dois só valem nele). Nos
 * outros motores, o modelo do próprio CLI ou o id de um modelo (num agente
 * cadastrado, vale o que ele tem configurado). Escolher grava no servidor, e a
 * escolha vira o padrão das próximas perguntas.
 */
export function SeletorDeModelo({
  preferencias,
  modeloUsado,
  motorDoAutomatico = MOTOR_PADRAO,
  desabilitado,
  campo,
  aoAlterar,
  aoFalhar,
  aoAlternarMenu,
}: Props) {
  const [aberto, setAberto] = useState(false);
  const [submenu, setSubmenu] = useState<Submenu>(null);
  const [salvando, setSalvando] = useState(false);
  const [outroModelo, setOutroModelo] = useState("");
  const raiz = useRef<HTMLDivElement>(null);
  const idDoMenu = useId();
  const idDoOutroModelo = useId();
  const motores = useMotoresDoCatalogo();

  const escolhido = preferencias.motor ?? null;
  const motor = escolhido ?? motorDoAutomatico;
  const noClaude = aceitaModelosClaude(motor);
  const modelo = modeloDoChatNoMotor(preferencias, motor);
  const agenteCadastrado = descricaoDoMotor(motor)?.tipo === "acp";
  const nomeDoModelo =
    noClaude && ehModeloClaude(modelo)
      ? nomeComVersao(modelo, modeloUsado)
      : `${nomeCurtoDoMotor(motor)} · ${nomeDoModeloDoMotor(motor, modelo)}`;
  const esforco = rotuloDoEsforco(preferencias.esforco);
  const rotuloDoEscolhido = escolhido === null ? t("chatETelas.seletor.automaticoCom", { motor: nomeCurtoDoMotor(motorDoAutomatico) }) : rotuloDoMotor(escolhido);
  const outroModeloValido = PADRAO_DO_ID_DE_MODELO.test(outroModelo.trim()) && !ehModeloClaude(outroModelo.trim());

  function fechar(): void {
    setAberto(false);
    setSubmenu(null);
    setOutroModelo("");
    campo.current?.focus();
  }

  useEffect(() => {
    aoAlternarMenu?.(aberto);
  }, [aberto, aoAlternarMenu]);

  // Esc e clique fora fecham. A referência a `fechar` muda a cada render; o
  // efeito só depende de `aberto`, e o campo é um ref estável.
  useEffect(() => {
    if (!aberto) {
      return;
    }
    const fecharMenu = () => {
      setAberto(false);
      setSubmenu(null);
      setOutroModelo("");
      campo.current?.focus();
    };
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") {
        evento.preventDefault();
        evento.stopPropagation();
        fecharMenu();
      }
    };
    const aoClicar = (evento: MouseEvent) => {
      if (raiz.current !== null && !raiz.current.contains(evento.target as Node | null)) {
        fecharMenu();
      }
    };
    document.addEventListener("keydown", aoTeclar, true);
    document.addEventListener("mousedown", aoClicar);
    return () => {
      document.removeEventListener("keydown", aoTeclar, true);
      document.removeEventListener("mousedown", aoClicar);
    };
  }, [aberto, campo]);

  async function escolher(alteracao: Partial<PreferenciasDoChat>): Promise<void> {
    fechar();
    if (
      (alteracao.motor === undefined || alteracao.motor === escolhido) &&
      (alteracao.modelo === undefined || alteracao.modelo === preferencias.modelo) &&
      (alteracao.esforco === undefined || alteracao.esforco === preferencias.esforco) &&
      (alteracao.permitirArtefatosOnline === undefined ||
        alteracao.permitirArtefatosOnline === preferencias.permitirArtefatosOnline)
    ) {
      return;
    }
    setSalvando(true);
    try {
      aoAlterar(await api.alterarPreferenciasDoChat(alteracao));
    } catch (falha) {
      aoFalhar(t("chatETelas.seletor.erroSalvar", { mensagem: mensagemDeErro(falha) }));
    } finally {
      setSalvando(false);
    }
  }

  function usarOutroModelo(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    if (outroModeloValido) {
      void escolher({ modelo: outroModelo.trim() });
    }
  }

  function alternarSubmenu(qual: Exclude<Submenu, null>): void {
    setSubmenu((atual) => (atual === qual ? null : qual));
  }

  return (
    <div ref={raiz} className="seletor-de-modelo">
      <button
        type="button"
        className="botao-do-seletor"
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={aberto ? idDoMenu : undefined}
        aria-label={
          noClaude
            ? t("chatETelas.seletor.ariaModeloEsforco", { modelo: nomeDoModelo, esforco: esforco.toLowerCase() })
            : t("chatETelas.seletor.ariaModelo", { modelo: nomeDoModelo })
        }
        disabled={desabilitado || salvando}
        onClick={() => (aberto ? fechar() : setAberto(true))}
      >
        {/* Como no protótipo: o modelo em cinza, o esforço em destaque (só no Claude Code) e a seta para baixo. */}
        <span>{nomeDoModelo}</span>
        {noClaude && <b>{esforco}</b>}
        <svg
          width={14}
          height={14}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m7 10 5 5 5-5" />
        </svg>
      </button>

      {aberto && (
        <div id={idDoMenu} role="menu" aria-label={t("chatETelas.seletor.menuAria")} className="menu-do-seletor painel-flutuante">
          <div className="relative">
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={submenu === "motor"}
              className="item-do-menu"
              onClick={() => alternarSubmenu("motor")}
            >
              <span className="font-titulo text-[12.5px] font-medium text-primary">{t("chatETelas.seletor.motor")}</span>
              <span className="min-w-0 truncate text-secondary">
                {rotuloDoEscolhido} <span aria-hidden="true">›</span>
              </span>
            </button>
            {submenu === "motor" && (
              <div role="menu" aria-label={t("chatETelas.seletor.motorAria")} className="submenu-do-seletor painel-flutuante">
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={escolhido === null}
                  className="item-do-menu"
                  onClick={() => void escolher({ motor: null })}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[12.5px] text-primary">{t("chatETelas.seletor.automatico")}</span>
                    <span className="text-[11px] text-secondary">{t("chatETelas.seletor.automaticoDescricao", { motor: rotuloDoMotor(motorDoAutomatico) })}</span>
                  </span>
                  <span aria-hidden="true" className="marca-do-item">
                    {escolhido === null && <IconeMarcado tamanho={13} />}
                  </span>
                </button>
                {motores.map((item) => (
                  <button
                    key={item.motor}
                    type="button"
                    role="menuitemradio"
                    aria-checked={escolhido === item.motor}
                    className="item-do-menu"
                    onClick={() => void escolher({ motor: item.motor })}
                  >
                    <span className="text-[12.5px] text-primary">{item.rotulo}</span>
                    <span aria-hidden="true" className="marca-do-item">
                      {escolhido === item.motor && <IconeMarcado tamanho={13} />}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <hr className="separador-do-menu" />

          {noClaude &&
            MODELOS_DO_CHAT.map((item) => {
              const marcado = item.modelo === modelo;
              return (
                <button
                  key={item.modelo}
                  type="button"
                  role="menuitemradio"
                  aria-checked={marcado}
                  className="item-do-menu"
                  onClick={() => void escolher({ modelo: item.modelo })}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="font-titulo text-[12.5px] font-medium text-primary">
                      {item.nome} {item.versao}
                    </span>
                    <span className="text-[11px] text-secondary">{item.descricao}</span>
                  </span>
                  <span aria-hidden="true" className="marca-do-item">
                    {marcado && <IconeMarcado tamanho={13} />}
                  </span>
                </button>
              );
            })}

          {!noClaude && (
            <>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={modelo === MODELO_PADRAO_DO_CLI}
                className="item-do-menu"
                disabled={escolhido === null}
                onClick={() => void escolher({ modelo: MODELO_PADRAO_DO_CLI })}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="font-titulo text-[12.5px] font-medium text-primary">{ROTULO_DO_MODELO_PADRAO_DO_CLI}</span>
                  <span className="text-[11px] text-secondary">{t("chatETelas.seletor.modeloDoCli", { motor: nomeCurtoDoMotor(motor) })}</span>
                </span>
                <span aria-hidden="true" className="marca-do-item">
                  {modelo === MODELO_PADRAO_DO_CLI && <IconeMarcado tamanho={13} />}
                </span>
              </button>
              {modelosDoCli(motor).map((item) => {
                const marcado = item.modelo === modelo;
                return (
                  <button
                    key={item.modelo}
                    type="button"
                    role="menuitemradio"
                    aria-checked={marcado}
                    className="item-do-menu"
                    disabled={escolhido === null}
                    onClick={() => void escolher({ modelo: item.modelo })}
                  >
                    <span className="font-titulo text-[12.5px] font-medium text-primary">{item.nome}</span>
                    <span aria-hidden="true" className="marca-do-item">
                      {marcado ? "✓" : ""}
                    </span>
                  </button>
                );
              })}
              {modelo !== MODELO_PADRAO_DO_CLI && !modelosDoCli(motor).some((item) => item.modelo === modelo) && (
                <button type="button" role="menuitemradio" aria-checked={true} className="item-do-menu" onClick={fechar}>
                  <span className="mono truncate text-[12.5px] text-primary">{modelo}</span>
                  <span aria-hidden="true" className="marca-do-item">
                    <IconeMarcado tamanho={13} />
                  </span>
                </button>
              )}
              {escolhido === null ? (
                <p className="hint px-2.5 pt-1 pb-1.5 leading-snug">
                  {t("chatETelas.seletor.dicaAutomatico")}
                </p>
              ) : agenteCadastrado ? (
                <p className="hint px-2.5 pt-1 pb-1.5 leading-snug">
                  {t("chatETelas.seletor.dicaAgente")}
                </p>
              ) : (
                <form className="flex items-center gap-1.5 px-2.5 pt-1 pb-1.5" onSubmit={usarOutroModelo}>
                  <label htmlFor={idDoOutroModelo} className="sr-only">
                    {t("chatETelas.seletor.outroModeloDo", { motor: rotuloDoMotor(motor) })}
                  </label>
                  <input
                    id={idDoOutroModelo}
                    className="input campo-escuro campo-do-id-do-modelo"
                    placeholder={t("chatETelas.seletor.outroModeloId")}
                    value={outroModelo}
                    aria-invalid={outroModelo.trim() !== "" && !outroModeloValido}
                    onChange={(evento) => setOutroModelo(evento.target.value)}
                  />
                  <button type="submit" className="btn btn-sm btn-outline" disabled={!outroModeloValido}>
                    {t("chatETelas.seletor.usar")}
                  </button>
                </form>
              )}
            </>
          )}

          {noClaude && (
            <>
              <hr className="separador-do-menu" />
              <div className="relative">
                <button
                  type="button"
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={submenu === "esforco"}
                  className="item-do-menu"
                  onClick={() => alternarSubmenu("esforco")}
                >
                  <span className="font-titulo text-[12.5px] font-medium text-primary">{t("chatETelas.seletor.esforco")}</span>
                  <span className="text-secondary">
                    {esforco} <span aria-hidden="true">›</span>
                  </span>
                </button>
                {submenu === "esforco" && (
                  <div role="menu" aria-label={t("chatETelas.seletor.esforco")} className="submenu-do-seletor painel-flutuante">
                    {ESFORCOS_DO_CHAT.map((item) => {
                      const marcado = item.esforco === preferencias.esforco;
                      return (
                        <button
                          key={item.esforco}
                          type="button"
                          role="menuitemradio"
                          aria-checked={marcado}
                          className="item-do-menu"
                          onClick={() => void escolher({ esforco: item.esforco })}
                        >
                          <span className="text-[12.5px] text-primary">{item.rotulo}</span>
                          <span aria-hidden="true" className="marca-do-item">
                            {marcado && <IconeMarcado tamanho={13} />}
                          </span>
                        </button>
                      );
                    })}
                    {preferencias.esforco === "ultracode" && (
                      <p className="hint-warning px-2.5 pt-1.5 pb-1 leading-snug">{AVISO_DO_ULTRACODE}</p>
                    )}
                  </div>
                )}
              </div>
              <hr className="separador-do-menu" />
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={preferencias.permitirArtefatosOnline}
                title={AJUDA_DOS_ARTEFATOS_ONLINE_DO_CHAT}
                className="item-do-menu"
                onClick={() => void escolher({ permitirArtefatosOnline: !preferencias.permitirArtefatosOnline })}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="font-titulo text-[12.5px] font-medium text-primary">{ROTULO_DOS_ARTEFATOS_ONLINE}</span>
                  <span className="text-[11px] text-secondary">{t("chatETelas.seletor.publicaPaginas")}</span>
                </span>
                <span aria-hidden="true" className="marca-do-item">
                  {preferencias.permitirArtefatosOnline && <IconeMarcado tamanho={13} />}
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
