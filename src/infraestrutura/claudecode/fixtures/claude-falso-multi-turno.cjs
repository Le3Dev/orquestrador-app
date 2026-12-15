// CLI falso do Claude Code com várias mensagens no stdin (stream-json): usado nos testes do processo pronto.
// Cada linha recebida vira um trecho de texto e um `result`. "MORRER" derruba o processo; "TRAVAR" nunca responde.
const readline = require("node:readline");

let turno = 0;
readline.createInterface({ input: process.stdin }).on("line", (linha) => {
  const mensagem = JSON.parse(linha);
  const texto = mensagem.message.content.find((parte) => parte.type === "text").text;
  turno += 1;
  if (texto.includes("MORRER")) {
    process.exit(3);
  }
  if (texto.includes("TRAVAR")) {
    return;
  }
  const resposta = `resposta ${turno} (pid ${process.pid})`;
  const saida = (objeto) => process.stdout.write(`${JSON.stringify(objeto)}\n`);
  saida({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", delta: { type: "text_delta", text: resposta } } });
  saida({
    type: "result",
    subtype: "success",
    is_error: false,
    result: resposta,
    duration_ms: 5,
    modelUsage: { "claude-haiku-5-5": { inputTokens: 3, outputTokens: 4 } },
  });
});
