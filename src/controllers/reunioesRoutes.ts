import { Response, Router } from "express";
import { z, ZodError } from "zod";

import { ErroDeReunioes, MotivoDoErroDeReunioes } from "../reunioes/ErroDeReunioes";
import { ORIGENS_DA_FALA } from "../reunioes/Fala";
import { ServicoDeReunioes } from "../reunioes/ServicoDeReunioes";

interface Dependencias {
  servico: ServicoDeReunioes;
}

/** Aqui só se confere o formato do corpo; as regras são do domínio, que devolve a mensagem certa. */
const esquemaDaNovaReuniao = z.object({
  titulo: z.string({ error: "O título deve ser um texto." }).optional(),
});

const esquemaDasFalas = z.object(
  {
    falas: z.array(
      z.object({
        origem: z.enum(ORIGENS_DA_FALA, { error: 'A origem da fala deve ser "voce" ou "outras".' }),
        texto: z.string({ error: "O texto da fala deve ser um texto." }),
        inicioMs: z.number({ error: "O início da fala deve ser um número." }),
        fimMs: z.number({ error: "O fim da fala deve ser um número." }),
      }),
      { error: "Envie as falas numa lista." },
    ),
  },
  { error: "Envie as falas da reunião." },
);

const STATUS_POR_MOTIVO: Readonly<Record<MotivoDoErroDeReunioes, number>> = {
  dados_invalidos: 400,
  nao_encontrada: 404,
  situacao_invalida: 409,
  falha_do_motor: 502,
};

function responderErro(resposta: Response, erro: unknown): void {
  if (erro instanceof ErroDeReunioes) {
    resposta.status(STATUS_POR_MOTIVO[erro.motivo]).json({ erro: erro.message });
    return;
  }
  if (erro instanceof ZodError) {
    resposta.status(400).json({ erro: erro.issues[0]?.message ?? "Dados inválidos." });
    return;
  }
  console.error("[http] Erro inesperado:", erro);
  const detalhe = erro instanceof Error ? erro.message : String(erro);
  resposta.status(500).json({ erro: `Erro inesperado no servidor: ${detalhe}` });
}

/**
 * Assistente de reuniões e ligações (montar em `/api`):
 *
 * GET    /reunioes                   lista (resumos, mais recentes primeiro)
 * POST   /reunioes                   { titulo? } → 201, a reunião gravando
 * GET    /reunioes/:id               a reunião completa (falas e ata)
 * POST   /reunioes/:id/falas         { falas: Fala[] } → { quantidadeDeFalas }
 * POST   /reunioes/:id/encerrar      → 202, a reunião organizando (a ata sai em segundo plano)
 * POST   /reunioes/:id/organizar     → 202, refaz a ata (depois de erro)
 * POST   /reunioes/:id/salvar-ata    → { caminho } do .md em Documentos/Reuniões
 * DELETE /reunioes/:id               → 204
 */
export function criarReunioesRoutes({ servico }: Dependencias): Router {
  const rotas = Router();

  rotas.get("/reunioes", (_requisicao, resposta) => {
    try {
      resposta.json(servico.listar());
    } catch (erro) {
      responderErro(resposta, erro);
    }
  });

  rotas.post("/reunioes", async (requisicao, resposta) => {
    try {
      const { titulo } = esquemaDaNovaReuniao.parse(requisicao.body ?? {});
      const reuniao = await servico.iniciar(titulo);
      resposta.status(201).json(reuniao.paraDados());
    } catch (erro) {
      responderErro(resposta, erro);
    }
  });

  rotas.get("/reunioes/:id", (requisicao, resposta) => {
    try {
      resposta.json(servico.buscar(requisicao.params.id).paraDados());
    } catch (erro) {
      responderErro(resposta, erro);
    }
  });

  rotas.post("/reunioes/:id/falas", async (requisicao, resposta) => {
    try {
      const { falas } = esquemaDasFalas.parse(requisicao.body ?? {});
      const reuniao = await servico.acrescentarFalas(requisicao.params.id, falas);
      resposta.json({ quantidadeDeFalas: reuniao.falas.length });
    } catch (erro) {
      responderErro(resposta, erro);
    }
  });

  rotas.post("/reunioes/:id/encerrar", async (requisicao, resposta) => {
    try {
      const reuniao = await servico.encerrar(requisicao.params.id);
      resposta.status(202).json(reuniao.paraDados());
    } catch (erro) {
      responderErro(resposta, erro);
    }
  });

  rotas.post("/reunioes/:id/organizar", async (requisicao, resposta) => {
    try {
      const reuniao = await servico.organizarDeNovo(requisicao.params.id);
      resposta.status(202).json(reuniao.paraDados());
    } catch (erro) {
      responderErro(resposta, erro);
    }
  });

  rotas.post("/reunioes/:id/salvar-ata", async (requisicao, resposta) => {
    try {
      resposta.json(await servico.salvarAtaEmDocumentos(requisicao.params.id));
    } catch (erro) {
      responderErro(resposta, erro);
    }
  });

  rotas.delete("/reunioes/:id", async (requisicao, resposta) => {
    try {
      await servico.apagar(requisicao.params.id);
      resposta.status(204).end();
    } catch (erro) {
      responderErro(resposta, erro);
    }
  });

  return rotas;
}
