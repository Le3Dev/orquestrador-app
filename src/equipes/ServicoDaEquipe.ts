import { assentoDe, campoDe, equipeDe, minhaEquipeDe, situacaoDoToken } from "./AdaptadorDaEquipe";
import { Assento, Equipe, ErroDaEquipe, MinhaEquipe, SituacaoNaEquipe } from "./Equipe";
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
