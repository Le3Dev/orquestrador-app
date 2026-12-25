import { describe, expect, it } from "vitest";

import { cifrar, gerarParDeChaves } from "./Cifra";
import { Envelope, LIMITE_DA_CARGA, envelopeValido, frameDeControleValido, lerFrameDaPonte } from "./Envelope";

const computador = gerarParDeChaves();
const celular = gerarParDeChaves();

function umEnvelope(): Envelope {
  return {
    v: 1,
    id: "env-1",
    dispositivoId: "disp-1",
    sentido: "ao-computador",
    ...cifrar('{"tipo":"listar-orquestradores","pedidoId":"p"}', computador.chavePublica, celular.chaveSecreta),
    enviadoEm: "2026-12-23T12:00:00.000Z",
  };
}

describe("envelopeValido", () => {
  it("aceita um envelope v1, inclusive com campos extras", () => {
    expect(envelopeValido(umEnvelope())).toBe(true);
    expect(envelopeValido({ ...umEnvelope(), extra: 1 })).toBe(true);
    expect(envelopeValido({ ...umEnvelope(), sentido: "ao-celular" })).toBe(true);
  });

  it("recusa versão, sentido, ids, nonce ou carga inválidos", () => {
    const base = umEnvelope();
    const invalidos: unknown[] = [
      null,
      "texto",
      [base],
      { ...base, v: 2 },
      { ...base, sentido: "aos-dois" },
      { ...base, id: "" },
      { ...base, dispositivoId: 7 },
      { ...base, nonce: "curto" },
      { ...base, carga: "não é base64" },
      { ...base, carga: "A".repeat(LIMITE_DA_CARGA + 4) },
      { ...base, enviadoEm: undefined },
    ];
    for (const x of invalidos) expect(envelopeValido(x)).toBe(false);
  });

  it("aceita carga no limite de 256 KB", () => {
    expect(envelopeValido({ ...umEnvelope(), carga: "A".repeat(LIMITE_DA_CARGA) })).toBe(true);
  });
});

describe("frames de controle", () => {
  it("valida eventos conhecidos, com ou sem dispositivoId", () => {
    expect(frameDeControleValido({ tipo: "controle", evento: "computador-conectado" })).toBe(true);
    expect(frameDeControleValido({ tipo: "controle", evento: "dispositivo-revogado", dispositivoId: "d" })).toBe(true);
    expect(frameDeControleValido({ tipo: "controle", evento: "outro" })).toBe(false);
    expect(frameDeControleValido({ tipo: "controle", evento: "celular-conectado", dispositivoId: "" })).toBe(false);
  });

  it("lerFrameDaPonte separa envelope, controle e lixo", () => {
    const envelope = umEnvelope();
    expect(lerFrameDaPonte(JSON.stringify(envelope))).toEqual(envelope);
    expect(lerFrameDaPonte('{"tipo":"controle","evento":"celular-desconectado"}')).toEqual({
      tipo: "controle",
      evento: "celular-desconectado",
    });
    expect(lerFrameDaPonte("{")).toBeNull();
    expect(lerFrameDaPonte('{"tipo":"outro"}')).toBeNull();
  });
});
