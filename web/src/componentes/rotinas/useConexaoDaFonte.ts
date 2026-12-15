import { useCallback, useEffect, useState } from "react";

import { apiDeIntegracoes, type EstadoDaIntegracao } from "../../shared/api/integracoes";
import type { FonteDoEvento } from "../../shared/api/rotinas";

/**
 * Se a integração da fonte do evento (GitHub ou Slack) está conectada, do jeito
 * que a aba Integrações lê (`GET /api/integracoes`); só leitura.
 * - `conferindo`: a resposta ainda não chegou;
 * - `indisponivel`: a integração não está configurada nesta instalação ("Em breve");
 * - `desconhecida`: não deu para ler (o aviso não aparece: quem decide é o servidor).
 */
export type ConexaoDaFonte = "conferindo" | "conectada" | "desconectada" | "indisponivel" | "desconhecida";

interface Leitura {
  tentativa: number;
  /** Nula se a leitura falhou. */
  integracoes: EstadoDaIntegracao[] | null;
}

/** Com `fonte` nula (a rotina não é por evento), nada é lido. `conferirDeNovo` relê, para depois de conectar. */
export function useConexaoDaFonte(fonte: FonteDoEvento | null): { conexao: ConexaoDaFonte; conferirDeNovo: () => void } {
  const [tentativa, setTentativa] = useState(0);
  const [leitura, setLeitura] = useState<Leitura | null>(null);
  const ligado = fonte !== null;

  useEffect(() => {
    if (!ligado) {
      return;
    }
    let atual = true;
    apiDeIntegracoes
      .listar()
      .then((integracoes) => {
        if (atual) {
          setLeitura({ tentativa, integracoes });
        }
      })
      .catch(() => {
        if (atual) {
          setLeitura({ tentativa, integracoes: null });
        }
      });
    return () => {
      atual = false;
    };
  }, [ligado, tentativa]);

  const conferirDeNovo = useCallback(() => setTentativa((atual) => atual + 1), []);

  let conexao: ConexaoDaFonte = "conferindo";
  if (leitura !== null && leitura.tentativa === tentativa) {
    const integracao = leitura.integracoes?.find((item) => item.id === fonte);
    if (leitura.integracoes === null || integracao === undefined) {
      conexao = "desconhecida";
    } else if (integracao.conectada) {
      conexao = "conectada";
    } else {
      conexao = integracao.configurada ? "desconectada" : "indisponivel";
    }
  }
  return { conexao, conferirDeNovo };
}
