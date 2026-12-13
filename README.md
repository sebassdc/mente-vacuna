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
3. El anfitrión puede ajustar tiempo de ronda y vacas para ganar, y usar **Agregar bots de prueba** para probar en solitario.
4. Cada ronda: el **Vaquero** saca pregunta → respuestas secretas con temporizador → revelación y fusión de grupos → puntuación.
5. **Mis notas**: panel privado (solo en tu pantalla, guardado en `localStorage`).

## Reglas implementadas

- **Mayoría**: el grupo de respuestas más numeroso suma **+1 vaca** a cada miembro.
- **Empate** a la mayoría: nadie suma vaca.
- **Vaca Rosa**: si **exactamente una** persona tiene respuesta única, recibe la Vaca Rosa (se la quita al anterior dueño).
- **Victoria**: alcanzar la meta de vacas **sin** tener la Vaca Rosa.

## Pruebas

```bash
npm test
```

Incluye tests unitarios de la lógica de puntuación.

## Tecnología

- Servidor: Node.js, TypeScript, Express, WebSockets (`ws`)
- Cliente: HTML/CSS/TypeScript (Vite)
- Un solo puerto para API, WebSocket y frontend

## Estructura

- `src/shared/` — tipos, normalización, puntuación, mazo de preguntas
- `src/server/` — salas, temporizador, sincronización
- `src/client/` — interfaz en español