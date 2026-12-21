import { Router } from "express";

import { definirIdiomaDoApp, ehIdiomaDoApp, obterIdiomaDoApp } from "../idioma/IdiomaDoApp";

/** O idioma do app: o web informa (PUT) na inicialização e na troca; o backend o lê ao montar instruções. */
export function criarIdiomaRoutes(): Router {
  const rotas = Router();

  rotas.get("/idioma", (_requisicao, resposta) => {
    resposta.json({ idioma: obterIdiomaDoApp() });
  });

  rotas.put("/idioma", (requisicao, resposta) => {
    const idioma: unknown = (requisicao.body as { idioma?: unknown } | undefined)?.idioma;
    if (!ehIdiomaDoApp(idioma)) {
      resposta.status(400).json({ erro: 'Informe idioma: "pt-BR" ou "en".' });
      return;
    }
    definirIdiomaDoApp(idioma);
    resposta.json({ idioma });
  });

  return rotas;
}
