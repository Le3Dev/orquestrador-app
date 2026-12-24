import { useCallback, useEffect, useId, useRef, useState } from "react";

import { api, ErroDaApi, mensagemDeErro } from "../../shared/api/cliente";
import type { ContaDoClaude, SituacaoDaContaDoClaude } from "../../shared/api/tipos";
import {
  esgotadaAteAgora,
  EXPLICACAO_DAS_CONTAS,
  INTERVALO_DO_LOGIN_MS,
  LIMITE_DO_LOGIN_MS,
  PAPEL_DA_CONTA,
} from "../../shared/contasDoClaude";
import { formatarMomento } from "../../shared/formatacao";
import "../../theme/motores.css";
import { Dica } from "../Dica";
import { t } from "../../i18n";

/*
 * "Contas do Claude": um subgrupo dentro do cartão do Claude Code (aba Motores das Configurações). A principal e a
 * secundária, cada uma numa linha com o login, o plano e, se o limite de uso a esgotou, até quando. Entrar abre o
 * login no navegador e a tela consulta o servidor de tempos em tempos até a conta aparecer conectada; Sair desconecta.
 */

const CONTAS_VAZIAS: readonly SituacaoDaContaDoClaude[] = [
  { id: "principal", rotulo: t("canvasNos.contas.principal"), conectada: false, email: null, plano: null, esgotadaAte: null },
  { id: "secundaria", rotulo: t("canvasNos.contas.secundaria"), conectada: false, email: null, plano: null, esgotadaAte: null },
];

function textoDoPlano(plano: string | null): string | null {
  return plano === null || plano === "" ? null : t("canvasNos.contas.plano", { plano: `${plano.charAt(0).toUpperCase()}${plano.slice(1)}` });
}

function falhaDasContas(falha: unknown): string {
  if (falha instanceof ErroDaApi && falha.status === 404) {
    return t("canvasNos.contas.servidorAntigo");
  }
  return t("canvasNos.contas.lerFalhou", { erro: mensagemDeErro(falha) });
}

interface Resultado {
  nivel: "info" | "ok" | "aviso" | "erro";
  texto: string;
}

export function SecaoContasDoClaude() {
  const id = useId();
  const [contas, setContas] = useState<readonly SituacaoDaContaDoClaude[] | null>(null);
  const [erroDeLeitura, setErroDeLeitura] = useState<string | null>(null);
  const [aguardando, setAguardando] = useState<ContaDoClaude | null>(null);
  const [saindo, setSaindo] = useState<ContaDoClaude | null>(null);
  const [resultados, setResultados] = useState<Partial<Record<ContaDoClaude, Resultado>>>({});
  const vivo = useRef(true);

  const dizer = useCallback((conta: ContaDoClaude, resultado: Resultado | null) => {
    setResultados((atuais) => {
      const proximos = { ...atuais };
      if (resultado === null) {
        delete proximos[conta];
      } else {
        proximos[conta] = resultado;
      }
      return proximos;
    });
  }, []);

  const ler = useCallback(async () => {
    try {
      const listagem = await api.listarContasDoClaude();
      if (!vivo.current) {
        return null;
      }
      const lidas = Array.isArray(listagem?.contas) ? listagem.contas : null;
      if (lidas === null) {
        setErroDeLeitura(t("canvasNos.contas.formato"));
        return null;
      }
      setContas(lidas);
      setErroDeLeitura(null);
      return lidas;
    } catch (falha) {
      if (vivo.current) {
        setErroDeLeitura(falhaDasContas(falha));
      }
      return null;
    }
  }, []);

  useEffect(() => {
    vivo.current = true;
    void ler();
    return () => {
      vivo.current = false;
    };
  }, [ler]);

  // Aguardando o login: consulta de 3 em 3 s, por até 3 min, até a conta aparecer conectada.
  useEffect(() => {
    if (aguardando === null) {
      return;
    }
    const conta = aguardando;
    const inicio = Date.now();
    let consultando = false;
    const relogio = setInterval(() => {
      if (Date.now() - inicio >= LIMITE_DO_LOGIN_MS) {
        clearInterval(relogio);
        setAguardando(null);
        dizer(conta, { nivel: "aviso", texto: t("canvasNos.contas.loginExpirou") });
        return;
      }
      if (consultando) {
        return;
      }
      consultando = true;
      void ler()
        .then((lidas) => {
          const lida = lidas?.find((item) => item.id === conta);
          if (lida?.conectada === true) {
            clearInterval(relogio);
            setAguardando(null);
            dizer(conta, { nivel: "ok", texto: lida.email === null ? t("canvasNos.contas.conectada") : t("canvasNos.contas.conectadaComo", { email: lida.email }) });
          }
        })
        .finally(() => {
          consultando = false;
        });
    }, INTERVALO_DO_LOGIN_MS);
    return () => clearInterval(relogio);
  }, [aguardando, ler, dizer]);

  const entrar = async (conta: ContaDoClaude) => {
    if (aguardando !== null) {
      return;
    }
    dizer(conta, null);
    try {
      await api.entrarNaContaDoClaude(conta);
      setAguardando(conta);
    } catch (falha) {
      dizer(conta, { nivel: "erro", texto: t("canvasNos.contas.loginFalhou", { erro: mensagemDeErro(falha) }) });
    }
  };

  const sair = async (conta: ContaDoClaude) => {
    if (saindo !== null) {
      return;
    }
    setSaindo(conta);
    dizer(conta, null);
    try {
      const { conta: nova } = await api.sairDaContaDoClaude(conta);
      setContas((atuais) => (atuais ?? CONTAS_VAZIAS).map((item) => (item.id === conta ? nova : item)));
      dizer(conta, { nivel: "info", texto: t("canvasNos.contas.desconectada") });
    } catch (falha) {
      dizer(conta, { nivel: "erro", texto: t("canvasNos.contas.sairFalhou", { erro: mensagemDeErro(falha) }) });
    } finally {
      setSaindo(null);
    }
  };

  const agora = new Date();
  const lista = contas ?? CONTAS_VAZIAS;

  return (
    <section className="contas-do-claude" aria-labelledby={`${id}-titulo`}>
      <div className="contas-do-claude-topo">
        <h5 id={`${id}-titulo`}>{t("canvasNos.contas.titulo")}</h5>
        <Dica sobre={t("canvasNos.contas.sobre")} titulo={t("canvasNos.contas.titulo")}>
          {EXPLICACAO_DAS_CONTAS}
        </Dica>
      </div>

      {erroDeLeitura !== null && (
        <div className="alert alert-error agentes-de-ia-falha" role="alert">
          <span>{erroDeLeitura}</span>
          <button type="button" className="btn btn-sm btn-outline" onClick={() => void ler()}>
            {t("canvasNos.contas.tentarDeNovo")}
          </button>
        </div>
      )}

      <ul className="lista-de-contas" aria-labelledby={`${id}-titulo`}>
        {lista.map((conta) => {
          const esgotada = conta.conectada ? esgotadaAteAgora(conta, agora) : null;
          const esperando = aguardando === conta.id;
          const estado = esperando ? "esperando" : !conta.conectada ? "sem-login" : esgotada !== null ? "no-limite" : "conectada";
          const selo = esperando
            ? t("canvasNos.contas.aguardando")
            : !conta.conectada
              ? t("canvasNos.contas.semLogin")
              : esgotada !== null
                ? t("canvasNos.contas.noLimite", { ate: formatarMomento(esgotada, agora) })
                : t("canvasNos.contas.conectada");
          const detalhe = conta.conectada
            ? [conta.email, textoDoPlano(conta.plano)].filter((parte): parte is string => parte !== null && parte !== "").join(" · ")
            : (PAPEL_DA_CONTA[conta.id] ?? "");
          const resultado = resultados[conta.id];
          const nome = (conta.id === "principal" ? t("canvasNos.contas.principal") : conta.id === "secundaria" ? t("canvasNos.contas.secundaria") : conta.rotulo).toLowerCase();
          return (
            <li key={conta.id}>
              <article
                className="linha-da-conta"
                data-estado={estado}
                aria-label={t("canvasNos.contas.contaAria", { nome })}
                aria-busy={esperando}
                data-conta={conta.id}
              >
                <div className="linha-da-conta-texto">
                  <b>{t("canvasNos.contas.conta", { nome })}</b>
                  {detalhe !== "" && (
                    <span className={conta.conectada ? "mono" : undefined} title={detalhe}>
                      {detalhe}
                    </span>
                  )}
                </div>
                <span className="selo-da-conta" data-estado={estado}>
                  <i aria-hidden="true" />
                  {selo}
                </span>
                {esperando ? (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAguardando(null)}>
                    {t("canvasNos.contas.cancelar")}
                  </button>
                ) : conta.conectada ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    aria-label={t("canvasNos.contas.sairAria", { nome })}
                    aria-busy={saindo === conta.id}
                    disabled={saindo !== null}
                    onClick={() => void sair(conta.id)}
                  >
                    {saindo === conta.id ? t("canvasNos.contas.saindo") : t("canvasNos.contas.sair")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm btn-cta"
                    aria-label={t("canvasNos.contas.entrarAria", { nome })}
                    title={t("canvasNos.contas.entrarTitle")}
                    disabled={aguardando !== null}
                    onClick={() => void entrar(conta.id)}
                  >
                    {t("canvasNos.contas.entrar")}
                  </button>
                )}
                <p
                  className={`cartao-do-motor-resultado${resultado === undefined ? "" : ` cartao-do-motor-resultado-${resultado.nivel}`}`}
                  role="status"
                  aria-live="polite"
                >
                  {esperando ? t("canvasNos.contas.terminarLogin") : resultado?.texto}
                </p>
              </article>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
