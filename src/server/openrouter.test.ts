import { afterEach, describe, expect, it, vi } from "vitest";
import { createOpenRouter } from "./openrouter.js";

function response(content: unknown) {
  return Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("OpenRouter", () => {
  it("no se habilita sin clave", () => {
    expect(createOpenRouter(" ")).toBeUndefined();
  });

  it("limita el historial, valida el contenido y usa el modelo configurado", async () => {
    const request = vi.fn().mockResolvedValue(response({
      preguntas: ["¿Qué empacarías para un viaje?", 3, "https://ejemplo.com", "   ", "<script>hola</script>", "x".repeat(161)],
    }));
    vi.stubGlobal("fetch", request);
    const history = Array.from({length: 45}, (_, i) => "Pregunta " + i);
    expect(await createOpenRouter("prueba", "modelo/prueba")!.questions(history))
      .toEqual(["¿Qué empacarías para un viaje?"]);
    const [url, init] = request.mock.calls[0];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer prueba");
    const body = JSON.parse(init.body);
    expect(body.model).toBe("modelo/prueba");
    expect(JSON.parse(body.messages[1].content)).toEqual({ recientes: history.slice(-30) });
  });

  it("rechaza pares mal formados o fuera de rango", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({
      pares: [[0, 1], [1, 1], [0, 5], [-1, 1], [0, "1"], [0, 1, 2], {}, null],
    })));
    expect(await createOpenRouter("prueba")!.synonyms("¿Qué fruta?", ["fresa", "frutilla"])).toEqual([[0, 1]]);
  });

  it("corta las solicitudes lentas", async () => {
    const signal = AbortSignal.abort(new Error("tiempo"));
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(signal);
    vi.stubGlobal("fetch", vi.fn(async (_url, init) => init.signal.throwIfAborted()));
    await expect(createOpenRouter("prueba")!.questions([])).rejects.toThrow("tiempo");
    expect(timeout).toHaveBeenCalledWith(6500);
  });

  it("no reintenta respuestas inválidas y comparte el límite entre operaciones", async () => {
    const request = vi.fn().mockResolvedValueOnce(new Response("error", {status: 429}))
      .mockResolvedValueOnce(response({ otros: [] }))
      .mockImplementation(async () => response({ preguntas: [] }));
    vi.stubGlobal("fetch", request);
    const ai = createOpenRouter("prueba")!;
    await expect(ai.questions([])).rejects.toThrow();
    await expect(ai.synonyms("Pregunta", ["a", "b"])).rejects.toThrow();
    for (let i = 0; i < 10; i++) await ai.questions([]);
    await expect(ai.questions([])).rejects.toThrow("Límite");
    expect(request).toHaveBeenCalledTimes(12);
  });
});
