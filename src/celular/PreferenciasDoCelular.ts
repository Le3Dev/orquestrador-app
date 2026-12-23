import { ErroDoCelular } from "./ErroDoCelular";

/** Como o computador avisa o celular. Objeto de valor (imutável). */
export interface PreferenciasDoCelular {
  /** Mostra o botão "Aprovar" na notificação de plano. */
  readonly acoesRapidas: boolean;
  /** Minutos sem mexer no computador para a pessoa contar como longe. */
  readonly longeAposMinutos: number;
  /** Avisa mesmo com a pessoa no computador. */
  readonly avisarSempre: boolean;
}

export const PREFERENCIAS_PADRAO: PreferenciasDoCelular = Object.freeze({
  acoesRapidas: true,
  longeAposMinutos: 5,
  avisarSempre: false,
});

export const MINIMO_DE_MINUTOS_LONGE = 1;
export const MAXIMO_DE_MINUTOS_LONGE = 240;

function minutosValidos(valor: unknown): valor is number {
  return (
    typeof valor === "number" &&
    Number.isInteger(valor) &&
    valor >= MINIMO_DE_MINUTOS_LONGE &&
    valor <= MAXIMO_DE_MINUTOS_LONGE
  );
}

function registro(valor: unknown): Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor) ? (valor as Record<string, unknown>) : {};
}

/** As preferências gravadas no disco; campo ausente ou inválido vale o padrão. Nunca lança. */
export function preferenciasGravadas(valor: unknown): PreferenciasDoCelular {
  const dados = registro(valor);
  return Object.freeze({
    acoesRapidas: typeof dados.acoesRapidas === "boolean" ? dados.acoesRapidas : PREFERENCIAS_PADRAO.acoesRapidas,
    longeAposMinutos: minutosValidos(dados.longeAposMinutos)
      ? dados.longeAposMinutos
      : PREFERENCIAS_PADRAO.longeAposMinutos,
    avisarSempre: typeof dados.avisarSempre === "boolean" ? dados.avisarSempre : PREFERENCIAS_PADRAO.avisarSempre,
  });
}

/**
 * As preferências com as alterações do corpo parcial (só os campos informados mudam).
 * @throws ErroDoCelular 400 `dados-invalidos` com a mensagem do primeiro campo inválido.
 */
export function alterarPreferencias(atual: PreferenciasDoCelular, alteracoes: unknown): PreferenciasDoCelular {
  if (typeof alteracoes !== "object" || alteracoes === null || Array.isArray(alteracoes)) {
    throw new ErroDoCelular(400, "dados-invalidos", "Envie as preferências do celular num objeto JSON.");
  }
  const dados = alteracoes as Record<string, unknown>;
  for (const campo of ["acoesRapidas", "avisarSempre"] as const) {
    if (dados[campo] !== undefined && typeof dados[campo] !== "boolean") {
      throw new ErroDoCelular(400, "dados-invalidos", `A opção "${campo}" deve ser verdadeira ou falsa.`);
    }
  }
  if (dados.longeAposMinutos !== undefined && !minutosValidos(dados.longeAposMinutos)) {
    throw new ErroDoCelular(
      400,
      "dados-invalidos",
      `"longeAposMinutos" deve ser um número inteiro de ${MINIMO_DE_MINUTOS_LONGE} a ${MAXIMO_DE_MINUTOS_LONGE}.`,
    );
  }
  return Object.freeze({
    acoesRapidas: typeof dados.acoesRapidas === "boolean" ? dados.acoesRapidas : atual.acoesRapidas,
    longeAposMinutos: minutosValidos(dados.longeAposMinutos) ? dados.longeAposMinutos : atual.longeAposMinutos,
    avisarSempre: typeof dados.avisarSempre === "boolean" ? dados.avisarSempre : atual.avisarSempre,
  });
}
