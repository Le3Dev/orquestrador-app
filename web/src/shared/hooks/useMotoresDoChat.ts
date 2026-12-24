import { useEffect, useState } from "react";

import { api } from "../api/cliente";
import type { Motor, MotoresDoChat } from "../api/tipos";
import { MOTOR_PADRAO } from "../catalogoDosMotores";

function ehMotoresDoChat(valor: unknown): valor is MotoresDoChat {
  if (typeof valor !== "object" || valor === null) {
    return false;
  }
  const { automatico, chat, chamadasCurtas } = valor as Partial<Record<keyof MotoresDoChat, unknown>>;
  return [automatico, chat, chamadasCurtas].every((motor) => typeof motor === "string" && motor !== "");
}

/**
 * Os motores do chat agora: o do Automático (o motor padrão efetivo), o que responde a próxima pergunta e o da
 * melhoria do pedido e da escuta. Lidos de `GET /api/chat/motores` ao abrir, quando o servidor volta e quando o
 * motor escolhido muda. Sem a resposta (servidor antigo ou fora do ar), o Automático vale o Claude Code e as
 * chamadas curtas seguem o motor do chat.
 */
export function useMotoresDoChat(motorEscolhido: Motor | null, conectado: boolean): MotoresDoChat {
  const [lidos, setLidos] = useState<MotoresDoChat | null>(null);

  useEffect(() => {
    if (!conectado) {
      return;
    }
    let ativo = true;
    api
      .lerMotoresDoChat()
      .then((motores) => {
        if (ativo && ehMotoresDoChat(motores)) {
          setLidos(motores);
        }
      })
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [motorEscolhido, conectado]);

  const automatico = lidos?.automatico ?? MOTOR_PADRAO;
  const chat = motorEscolhido ?? automatico;
  // Uma leitura de antes da troca do motor não vale: até a próxima, as chamadas curtas seguem o do chat.
  const chamadasCurtas = lidos !== null && lidos.chat === chat ? lidos.chamadasCurtas : chat;
  return { automatico, chat, chamadasCurtas };
}
