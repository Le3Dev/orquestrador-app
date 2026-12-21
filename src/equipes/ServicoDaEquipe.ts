import {
  assentoDe,
  campoDe,
  consumoDaEquipeDe,
  equipeDe,
  faturasDe,
  minhaEquipeDe,
  situacaoDoToken,
} from "./AdaptadorDaEquipe";
import { Assento, ConsumoDaEquipe, Equipe, ErroDaEquipe, Fatura, MinhaEquipe, SituacaoNaEquipe } from "./Equipe";
import { FachadaDoServidorDeEquipes } from "./FachadaDoServidorDeEquipes";

/** Casos de uso da tela "Minha equipe" (sem estado; o servidor é a fonte da verdade). */
export class ServicoDaEquipe {
  constructor(private readonly fachada: FachadaDoServidorDeEquipes) {}

  /** Lida do token da licença, sem rede. */
  situacao(): SituacaoNaEquipe {
    return situacaoDoToken(this.fachada.token());
  }

  async minhaEquipe(): Promise<MinhaEquipe> {
    return minhaEquipeDe(await this.fachada.chamar("GET", "/equipes/minha"));
  }

  /** Consumo por pessoa e por dia; `mes` (AAAA-MM) opcional = mês atual no servidor. */
  async consumo(mes?: unknown): Promise<ConsumoDaEquipe> {
    if (mes !== undefined && (typeof mes !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes))) {
      throw new ErroDaEquipe(400, "mes-invalido", "Mês inválido: use o formato AAAA-MM.");
    }
    const consulta = mes === undefined ? "" : `?mes=${encodeURIComponent(mes)}`;
    return consumoDaEquipeDe(await this.fachada.chamar("GET", `/equipes/consumo${consulta}`));
  }

  /** Faturas do Stripe da assinatura da equipe. */
  async faturas(): Promise<{ faturas: Fatura[] }> {
    return { faturas: faturasDe(await this.fachada.chamar("GET", "/equipes/faturas")) };
  }

  async vincular(idDoAssento: string, email: unknown): Promise<Assento> {
    if (typeof email !== "string" || email.trim() === "") {
      throw new ErroDaEquipe(400, "email-invalido", "Informe o e-mail do membro.");
    }
    const corpo = await this.fachada.chamar("PUT", `/equipes/assentos/${encodeURIComponent(idDoAssento)}/vinculo`, {
      email: email.trim(),
    });
    return assentoDe(campoDe(corpo, "assento"));
  }

  async desvincular(idDoAssento: string): Promise<Assento> {
    const corpo = await this.fachada.chamar("DELETE", `/equipes/assentos/${encodeURIComponent(idDoAssento)}/vinculo`);
    return assentoDe(campoDe(corpo, "assento"));
  }

  async alterarAssentosContratados(quantidade: unknown): Promise<Equipe> {
    if (typeof quantidade !== "number" || !Number.isInteger(quantidade) || quantidade < 1) {
      throw new ErroDaEquipe(400, "quantidade-invalida", "A quantidade de assentos deve ser um número inteiro positivo.");
    }
    const corpo = await this.fachada.chamar("PUT", "/equipes/assentos-contratados", { quantidade });
    return equipeDe(campoDe(corpo, "equipe"));
  }
}
