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
2. Comparte el enlace `/join/CODIGO` con tus amigos (3–30 jugadores, incluidos los bots).
3. El anfitrión puede ajustar tiempo de ronda y vacas para ganar, y usar **Completar con bots** para probar en solitario.
4. Cada ronda: el **Vaquero** saca pregunta → respuestas secretas con temporizador → revelación y fusión de grupos → puntuación.
5. **Mis notas** se guarda en el navegador y en la memoria del servidor para tu sesión. Solo tú recibes el texto.

## Cartas, animaciones y sonido

La interfaz actualiza los elementos que cambian con Lit y mantiene los campos de texto, las notas y el marcador en su sitio. Las ilustraciones y las fuentes se sirven desde el juego.

Las cartas se voltean por tandas cuando el servidor revela las respuestas. Pulsa **Saltar** para verlas todas enseguida. Si vuelves a la sala durante la revisión, verás los grupos directamente. Al confirmar los puntos, un cerdito disfrazado de vaca anuncia quién recibe la Vaca Rosa.

El botón del altavoz activa los sonidos de la partida. Están apagados al principio y la preferencia se guarda en el dispositivo. El juego respeta la opción de reducir movimiento del sistema.

## Salir, recuperar el puesto y administrar la sala

- **Salir** está disponible durante toda la partida. Al confirmar, vuelves al inicio y se borra la sesión de esa pestaña. Los puntos ya confirmados de los demás se conservan. Si sales antes de puntuar, se quita tu respuesta.
- **Forzar salida** permite volver al inicio sin conexión. Si el aviso de salida no llega al servidor, el puesto se libera al vencer la reserva.
- La sala reserva el puesto durante 90 segundos desde que detecta la desconexión. Puedes recargar la misma pestaña para volver. Una pestaña nueva tiene su propia sesión. Si duplicas una sesión, la última conexión toma el control.
- Si el anfitrión sale o pierde la conexión, otra persona conectada asume el control. En **Administrar sala** puede expulsar jugadores o bots, reiniciar los marcadores sin perder el historial de preguntas ni las notas, o cerrar la sala para todos. Expulsar permite volver a entrar con el código cuando haya plaza.
- Si quedan menos de tres participantes en línea al responder o revisar, la ronda se pausa. Al responder se conserva el tiempo restante. Pueden esperar una reconexión, invitar a alguien o completar con bots. Si entra un reemplazo después de revelar, la sala vuelve a la espera y esa ronda queda sin puntuar.
- Con tres o más participantes en línea, se conservan las respuestas enviadas antes de perder la conexión. Un puesto reservado sin respuesta no retrasa la revelación ni cuenta como respuesta única.
- Al salir la última persona o vencer la última reserva, la sala desaparece aunque queden bots.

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

Las pruebas de WebSocket y navegador usan puertos locales temporales. Las pruebas cubren salidas simultáneas en salas de 3, 5, 20 y 30 personas, reservas de 90 segundos con reloj simulado, permisos y privacidad. Chromium prueba rondas con OpenRouter simulado, recargas, pestañas duplicadas y salida sin conexión. Usa `CHROMIUM_PATH` si el ejecutable está fuera de `/usr/bin/chromium` o instala Chromium con `npx playwright-core install chromium` antes de ejecutarla.

## Tecnología

- Servidor: Node.js, TypeScript, Express, WebSockets (`ws`)
- Cliente: HTML/CSS/TypeScript (Vite)
- Un solo puerto para API, WebSocket y frontend

## Estructura

- `src/shared/` — tipos, normalización, puntuación, mazo de preguntas
- `src/server/` — salas, temporizador, sincronización
- `src/client/` — interfaz en español
