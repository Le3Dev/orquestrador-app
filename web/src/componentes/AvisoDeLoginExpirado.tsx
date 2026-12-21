import { useCallback, useEffect, useRef, useState } from "react";

import { pedirTelaDasContasDoClaude } from "../shared/abrirContasDoClaude";
import { api, mensagemDeErro } from "../shared/api/cliente";
import type { ContaDoClaude } from "../shared/api/tipos";
import { INTERVALO_DO_LOGIN_MS, LIMITE_DO_LOGIN_MS } from "../shared/contasDoClaude";
import "../theme/login-expirado.css";
import { IconeAlerta } from "./Icones";
import { t } from "../i18n";

/*
 * O pedido (ou a pergunta do chat) falhou porque a sessão de login da conta do motor expirou ou foi revogada
 * (`causa: "login_expirado"`). No lugar da mensagem técnica: o que aconteceu em linguagem simples, a ação de
 * entrar (a mesma das Contas do Claude: abre o login no navegador e consulta até a conta aparecer conectada) e,
 * depois de conectar, "Tentar de novo", que repete o mesmo pedido quando isso é seguro. A mensagem técnica fica
 * num detalhe recolhível. Nada do que já foi escrito some: o aviso só se soma ao que o pedido já mostrava.
 */

type EtapaDoLogin = "inicial" | "abrindo" | "aguardando" | "conectada" | "desconectada" | "tempo" | "erro";

type EtapaDoEnvio = { tipo: "parado" } | { tipo: "enviando" } | { tipo: "enviado" } | { tipo: "erro"; texto: string };

export interface PropsDoAvisoDeLoginExpirado {
  /** A conta do Claude do pedido; nula no login padrão da máquina e nos outros motores. */
  conta: ContaDoClaude | null;
  /** O motor é o Claude Code (o login padrão se faz com `claude auth login`). */
  ehClaude: boolean;
  /** O nome do motor, para o texto ("Codex", "Claude Code"...). */
  rotuloDoMotor: string;
  /** A mensagem técnica original, que fica recolhida. */
  detalhe: string | null;
  /** Repete o mesmo pedido; nulo quando repetir não é seguro (aí `semRepetirPorque` diz por quê). */
  aoTentarDeNovo: (() => Promise<void>) | null;
  semRepetirPorque: string | null;
  /** Sem servidor ou com outro pedido rodando: os botões ficam travados. */
  desabilitado: boolean;
  /** "terminal": no fio do Orquestrador; "chat": no chat rápido. Só muda o visual. */
  variante?: "terminal" | "chat";
}

export function AvisoDeLoginExpirado({
  conta,
  ehClaude,
  rotuloDoMotor,
  detalhe,
  aoTentarDeNovo,
  semRepetirPorque,
  desabilitado,
  variante = "terminal",
}: PropsDoAvisoDeLoginExpirado) {
  const [login, setLogin] = useState<EtapaDoLogin>("inicial");
  const [erroDoLogin, setErroDoLogin] = useState<string | null>(null);
  const [envio, setEnvio] = useState<EtapaDoEnvio>({ tipo: "parado" });
  const vivo = useRef(true);

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  /** Lê a situação da conta uma vez; `true` se ela aparece conectada. */
  const contaConectada = useCallback(async (): Promise<boolean> => {
    if (conta === null) {
      return false;
    }
    const listagem = await api.listarContasDoClaude();
    return Array.isArray(listagem?.contas) && listagem.contas.some((item) => item.id === conta && item.conectada);
  }, [conta]);

  // Aguardando o login: como nas Contas do Claude, consulta de tempos em tempos até a conta aparecer conectada.
  useEffect(() => {
    if (login !== "aguardando") {
      return;
    }
    const inicio = Date.now();
    let consultando = false;
    const relogio = setInterval(() => {
      if (Date.now() - inicio >= LIMITE_DO_LOGIN_MS) {
        clearInterval(relogio);
        setLogin("tempo");
        return;
      }
      if (consultando) {
        return;
      }
      consultando = true;
      void contaConectada()
        .then((conectada) => {
          if (conectada && vivo.current) {
            clearInterval(relogio);
            setLogin("conectada");
          }
        })
        .catch(() => undefined)
        .finally(() => {
          consultando = false;
        });
    }, INTERVALO_DO_LOGIN_MS);
    return () => clearInterval(relogio);
  }, [login, contaConectada]);

  const entrar = async () => {
    if (conta === null || login === "abrindo" || login === "aguardando") {
      return;
    }
    setLogin("abrindo");
    setErroDoLogin(null);
    try {
      await api.entrarNaContaDoClaude(conta);
      if (vivo.current) setLogin("aguardando");
    } catch (falha) {
      if (vivo.current) {
        setErroDoLogin(mensagemDeErro(falha));
        setLogin("erro");
      }
    }
  };

  /** "Já entrei": quem entrou pelas Configurações confere a conta sem abrir outro login. */
  const conferir = async () => {
    try {
      const conectada = await contaConectada();
      if (vivo.current) setLogin(conectada ? "conectada" : "desconectada");
    } catch (falha) {
      if (vivo.current) {
        setErroDoLogin(mensagemDeErro(falha));
        setLogin("erro");
      }
    }
  };

  const tentarDeNovo = async () => {
    if (aoTentarDeNovo === null || envio.tipo === "enviando" || envio.tipo === "enviado") {
      return;
    }
    setEnvio({ tipo: "enviando" });
    try {
      await aoTentarDeNovo();
      if (vivo.current) setEnvio({ tipo: "enviado" });
    } catch (falha) {
      if (vivo.current) setEnvio({ tipo: "erro", texto: t("canvasNos.loginExpirado.reenvioFalhou", { erro: mensagemDeErro(falha) }) });
    }
  };

  const nomeDaConta = conta === null ? null : t(conta === "principal" ? "canvasNos.contas.principal" : "canvasNos.contas.secundaria");
  const explicacao =
    conta !== null && nomeDaConta !== null
      ? t("canvasNos.loginExpirado.explicacaoConta", { conta: nomeDaConta.toLowerCase() })
      : ehClaude
        ? t("canvasNos.loginExpirado.explicacaoPadrao")
        : t("canvasNos.loginExpirado.explicacaoMotor", { motor: rotuloDoMotor });
  // Com a conta do app, só depois de conectar; no login padrão (ou noutro motor) o app não vê o login: o botão fica à mão.
  const podeOferecerRepetir = conta === null || login === "conectada";

  return (
    <div className={`aviso-de-login-expirado aviso-de-login-expirado-${variante}`} role="alert" data-testid="aviso-de-login-expirado">
      <span className="aviso-de-login-expirado-titulo">
        <IconeAlerta tamanho={12} />
        {t("canvasNos.loginExpirado.titulo")}
      </span>
      <p>{explicacao}</p>
      <p className="aviso-de-login-expirado-preservado">{t("canvasNos.loginExpirado.preservado")}</p>
      {conta !== null && (
        <div className="aviso-de-login-expirado-acoes">
          {login !== "conectada" && (
            <button
              type="button"
              className="btn btn-sm btn-cta"
              disabled={desabilitado || login === "abrindo" || login === "aguardando"}
              title={t("canvasNos.contas.entrarTitle")}
              onClick={() => void entrar()}
            >
              {login === "aguardando" ? t("canvasNos.contas.aguardando") : t("canvasNos.loginExpirado.entrar", { conta: (nomeDaConta ?? "").toLowerCase() })}
            </button>
          )}
          {(login === "inicial" || login === "desconectada") && (
            <button type="button" className="btn btn-sm btn-ghost" disabled={desabilitado} onClick={() => void conferir()}>
              {t("canvasNos.loginExpirado.jaEntrei")}
            </button>
          )}
        </div>
      )}
      {conta === null && ehClaude && (
        <div className="aviso-de-login-expirado-acoes">
          <button type="button" className="btn btn-sm btn-ghost" onClick={pedirTelaDasContasDoClaude}>
            {t("canvasNos.transcricao.contasClaude")}
          </button>
        </div>
      )}
      {login === "aguardando" && <p className="hint">{t("canvasNos.contas.terminarLogin")}</p>}
      {login === "desconectada" && <p className="hint-warning">{t("canvasNos.loginExpirado.aindaDesconectada")}</p>}
      {login === "tempo" && <p className="hint-warning">{t("canvasNos.contas.loginExpirou")}</p>}
      {login === "erro" && erroDoLogin !== null && <p className="text-error">{t("canvasNos.contas.loginFalhou", { erro: erroDoLogin })}</p>}
      {login === "conectada" && <p className="aviso-de-login-expirado-ok">{t("canvasNos.loginExpirado.conectadaDeNovo")}</p>}
      {podeOferecerRepetir &&
        (aoTentarDeNovo !== null ? (
          <div className="aviso-de-login-expirado-acoes">
            {conta === null && <span className="hint">{t("canvasNos.loginExpirado.depoisDeEntrar")}</span>}
            <button
              type="button"
              className="btn btn-sm btn-outline"
              disabled={desabilitado || envio.tipo === "enviando" || envio.tipo === "enviado"}
              onClick={() => void tentarDeNovo()}
            >
              {envio.tipo === "enviando" ? t("canvasNos.loginExpirado.reenviando") : t("canvasNos.loginExpirado.tentarDeNovo")}
            </button>
          </div>
        ) : (
          semRepetirPorque !== null && <p className="hint-warning">{semRepetirPorque}</p>
        ))}
      {envio.tipo === "enviado" && <p className="hint">{t("canvasNos.loginExpirado.reenviado")}</p>}
      {envio.tipo === "erro" && <p className="text-error">{envio.texto}</p>}
      {detalhe !== null && detalhe !== "" && (
        <details className="aviso-de-login-expirado-detalhe">
          <summary>{t("canvasNos.loginExpirado.mensagemTecnica")}</summary>
          <p className="mono texto-longo">{detalhe}</p>
        </details>
      )}
    </div>
  );
}
