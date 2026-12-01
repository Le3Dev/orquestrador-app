import { Response, Router } from "express";
import { z } from "zod";

import { ErroDeAgente, MotivoDoErroDeAgente } from "../agentes/ErroDeAgente";
import { ServicoDeAgentes } from "../agentes/ServicoDeAgentes";
import { criarRota, responderErroGenerico } from "./respostasHttp";

interface Dependencias {
  servico: ServicoDeAgentes;
}

/**
 * Aqui só se confere o formato do corpo; as regras (tamanhos, id do nome,
 * modelo pronto conhecido, nome repetido) são do agente e do serviço, com a
 * mensagem certa.
 */
const esquemaDoAgente = z.object(
  {
    nome: z.string({ error: "Dê um nome ao agente." }),
    comando: z.string({ error: "Informe o comando que inicia o agente." }),
    argumentos: z
      .array(z.string({ error: "Cada argumento do agente deve ser um texto." }), {
        error: "Os argumentos do agente devem ser uma lista de textos.",
      })
      .optional(),
    comoInstalar: z.string({ error: "Como instalar deve ser um texto." }).nullable().optional(),
    comoEntrar: z.string({ error: "Como entrar deve ser um texto." }).nullable().optional(),
    modeloPronto: z.string({ error: "O modelo pronto deve ser um texto." }).nullable().optional(),
  },
  { error: "Envie os dados do agente." },
);

/** O cadastro aceita também o `id` de um agente removido, que o Desfazer traz de volta igual. */
const esquemaDoCadastro = esquemaDoAgente.extend({
  id: z.string({ error: "O id do agente deve ser um texto." }).optional(),
});

const STATUS_POR_MOTIVO: Readonly<Record<MotivoDoErroDeAgente, number>> = {
  dados_invalidos: 400,
  nao_encontrado: 404,
  nome_repetido: 409,
  em_uso: 409,
};

function responderErro(resposta: Response, erro: unknown): void {
  if (erro instanceof ErroDeAgente) {
    resposta.status(STATUS_POR_MOTIVO[erro.motivo]).json({ erro: erro.message });
    return;
  }
  responderErroGenerico(resposta, erro, "[http] Erro inesperado nos agentes:");
}

const rota = criarRota(responderErro);

/**
 * Os agentes ACP cadastrados pelo usuário (Qwen Code, OpenCode, Goose...),
 * que viram motores como os embutidos.
 *
 * - `GET /agentes` → `{ agentes: AgenteAcp[], modelosProntos: ModeloProntoDeAgente[] }`
 *   (os agentes por nome).
 * - `POST /agentes` `{ nome, comando, argumentos?, comoInstalar?, comoEntrar?, modeloPronto?, id? }`
 *   → 201 com o agente (o id é o slug do nome; com `id`, o Desfazer de uma
 *   remoção traz o agente de volta com o id que ele tinha).
 * - `PUT /agentes/:id` (o mesmo corpo) → 200 com o agente; 404 se não existe. O id fica.
 * - `DELETE /agentes/:id` → 204; 404 se não existe; 409 se algum Orquestrador
 *   o usa (motor, subagentes ou reserva), com a lista na mensagem.
 *
 * Erros: `{ erro }` em português; 400 dados inválidos, 409 nome repetido.
 */
export function criarAgentesRoutes({ servico }: Dependencias): Router {
  const rotas = Router();

  rotas.get(
    "/agentes",
    rota((_requisicao, resposta) => {
      resposta.json({
        agentes: servico.listar().map((agente) => agente.paraDados()),
        modelosProntos: servico.modelosProntos().map((modelo) => ({ ...modelo, argumentos: [...modelo.argumentos] })),
      });
    }),
  );

  rotas.post(
    "/agentes",
    rota(async (requisicao, resposta) => {
      const { id, ...pedido } = esquemaDoCadastro.parse(requisicao.body ?? {});
      const agente = await servico.cadastrar(pedido, id ?? null);
      resposta.status(201).json(agente.paraDados());
    }),
  );

  rotas.put(
    "/agentes/:id",
    rota(async (requisicao, resposta) => {
      const pedido = esquemaDoAgente.parse(requisicao.body ?? {});
      const agente = await servico.editar(requisicao.params.id, pedido);
      resposta.json(agente.paraDados());
    }),
  );

  rotas.delete(
    "/agentes/:id",
    rota(async (requisicao, resposta) => {
      await servico.remover(requisicao.params.id);
      resposta.status(204).end();
    }),
  );

  return rotas;
}
