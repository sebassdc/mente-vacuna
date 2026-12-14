# Mente Vacuna (Herd Mentality)

Prototipo web multijugador en español del juego de mesa **Mente Vacuna** (*Herd Mentality*). Varios jugadores en la misma sala responden preguntas, buscan la mayoría y evitan la **Vaca Rosa**.

## Requisitos

- Node.js 20 o superior

## Instalación y ejecución

```bash
npm install
npm run dev
```

Abre **http://localhost:3847** en el navegador.

Para producción:

```bash
npm run build
npm start
```

## Cómo jugar

1. **Crear sala** o **unirse** con código y nombre.
2. Comparte el enlace `/join/CODIGO` con tus amigos (3–20 jugadores).
3. El anfitrión puede ajustar tiempo de ronda y vacas para ganar, y usar **Completar con bots** para probar en solitario.
4. Cada ronda: el **Vaquero** saca pregunta → respuestas secretas con temporizador → revelación y fusión de grupos → puntuación.
5. **Mis notas** se guarda en el navegador y en la memoria del servidor para tu sesión. Solo tú recibes el texto.

## Preguntas y coincidencias

La sala recuerda las preguntas jugadas, incluso si el grupo elige **Jugar de nuevo**. El historial se pierde al reiniciar el servidor o cambiar de sala. El juego bloquea repeticiones que solo cambian en mayúsculas, tildes o signos de puntuación y filtra reformulaciones parecidas por palabras en común. Una pregunta expresada de forma muy distinta puede pasar el filtro. Si se acaba el mazo, puedes escribir una pregunta nueva.

Las respuestas iguales se agrupan automáticamente. Al revelar, el anfitrión o el Vaquero puede **Unir** o **Descartar** pares como «piza» y «pizza» o «carro» y «auto». También puede seleccionar grupos completos o **Separar** a una persona antes de confirmar los puntajes. El juego detecta erratas y algunos sinónimos en el servidor, sin conexión a un modelo.

## OpenRouter opcional

Configura `OPENROUTER_API_KEY` como secreto del servidor en tiempo de ejecución. Puedes elegir otro modelo con `OPENROUTER_MODEL`. El valor predeterminado es `openai/gpt-4.1-mini`. El modelo debe admitir respuestas JSON. Para probar en local con Node.js 20.6 o superior, guarda las variables en un archivo `.env` excluido de Git y ejecuta lo siguiente.

```bash
npm run build
NODE_ENV=production HOST=127.0.0.1 node --env-file=.env dist/server/index.js
```

Con la clave configurada, el anfitrión puede activar **Usar IA para preguntas y sinónimos** en la sala de espera. Cada sala empieza con la IA desactivada.

- Si dejas la pregunta en blanco, el servidor pide hasta seis preguntas en español por lote. Envía las últimas 30 preguntas jugadas en la sala, incluidas las personalizadas y las anteriores a la activación. Compara cada sugerencia con todo el historial local.
- Una vez reveladas las respuestas, el servidor envía la pregunta actual y un texto por grupo no vacío para sugerir sinónimos. Excluye nombres de perfil, identificadores, notas y credenciales del mensaje. Evita escribir datos personales en preguntas y respuestas.
- OpenRouter puede generar cargos. El servidor limita el total a 12 solicitudes por minuto entre todas las salas y espera hasta 6,5 segundos por solicitud. Si falla, busca una carta sin usar y conserva las sugerencias locales. El cronómetro solo empieza al mostrar la pregunta y puedes puntuar sin esperar a la IA.

## Reglas implementadas

- **Mayoría**: el grupo de respuestas más numeroso suma **+1 vaca** a cada miembro.
- **Empate** a la mayoría: nadie suma vaca.
- **Vaca Rosa**: si **exactamente una** persona tiene respuesta única, recibe la Vaca Rosa (se la quita al anterior dueño).
- **Victoria**: alcanzar la meta de vacas **sin** tener la Vaca Rosa.

## Pruebas

```bash
npm test
npm run test:e2e
npm run test:browser
```

Las pruebas de WebSocket y navegador usan puertos locales temporales. La de navegador juega tres rondas en Chromium con OpenRouter simulado. Usa `CHROMIUM_PATH` si el ejecutable está fuera de `/usr/bin/chromium` o instala Chromium con `npx playwright-core install chromium` antes de ejecutarla.

## Tecnología

- Servidor: Node.js, TypeScript, Express, WebSockets (`ws`)
- Cliente: HTML/CSS/TypeScript (Vite)
- Un solo puerto para API, WebSocket y frontend

## Estructura

- `src/shared/` — tipos, normalización, puntuación, mazo de preguntas
- `src/server/` — salas, temporizador, sincronización
- `src/client/` — interfaz en español