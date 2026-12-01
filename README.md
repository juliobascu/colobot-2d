# Colobot 2D

Remake 2D inspirado en **Colobot: Gold Edition**: RTS + programación de robots (CBOT simplificado), con **assets 100% intercambiables**.

## Cómo jugar

1. Sirve la carpeta del proyecto con cualquier servidor estático (los módulos ES no cargan bien con `file://`).

```bash
npx --yes serve . -p 5173
```

2. Abre `http://localhost:5173`
3. Controles:
   - **WASD** — mover unidad seleccionada
   - **E** — agarrar / soltar
   - **Q** — soltar
   - **F** — disparar (astronauta / shooter)
   - **Tab** — cambiar de unidad
   - **P** — editor CBOT del robot
   - **Clic** — seleccionar o colocar edificio
   - **Clic derecho / Esc** — cancelar construcción

### Bucle de juego (como Colobot)

1. Recoge **mineral de titanio** (`titaniumOre`)
2. Llévalo a un **Convertidor** (o constrúyelo con titanio)
3. Obtén **titanio** cúbico
4. Usa titanio para **edificios** y en la **Fábrica** para nuevos bots
5. Programa Grabbers con CBOT para automatizar

## Cambiar assets

Todo se controla desde [`assets/manifest.json`](assets/manifest.json).

1. Sustituye el archivo en `assets/sprites/...` (PNG, SVG o WebP)
2. O cambia la ruta `src` en el manifiesto
3. Si la imagen falla al cargar, el juego usa el color `fallback` automáticamente

Ejemplo:

```json
"grabber": {
  "src": "assets/sprites/units/mi_grabber.png",
  "fallback": "#4ecdc4",
  "size": 30,
  "label": "Grabber"
}
```

| Grupo | Carpeta | Contenido |
|-------|---------|-----------|
| `tiles` | `assets/sprites/tiles/` | suelo, roca, agua |
| `units` | `assets/sprites/units/` | astronauta, grabber, shooter |
| `buildings` | `assets/sprites/buildings/` | nave, convertidor, fábrica… |
| `items` | `assets/sprites/items/` | mineral, titanio, celdas |
| `aliens` | `assets/sprites/aliens/` | hormigas, arañas |
| `ui` | (en el JSON) | colores de interfaz |
| `sounds` | `assets/sounds/` | reservado (activar con `enabled: true`) |

Tamaño recomendado de sprites: **32×32** unidades/ítems, **48–64** edificios. El campo `size` escala el dibujo en juego.

## Misiones

Las misiones viven en `levels/`. El mapa es ASCII:

| Char | Tile |
|------|------|
| `.` | ground |
| `,` | groundAlt |
| `#` | rock |
| `~` | water |

Copia `mission01.json` para crear nuevas misiones (objetivos: `build`, `collect`, `eliminate`, `survive`).

## CBOT simplificado

Comandos disponibles:

```
goto(x, y);
move(distancia);
turn(grados);
wait(segundos);
grab();
drop();
fire();
radar("titaniumOre");
message("texto");
loop { ... }
```

## Estructura

```
assets/manifest.json   ← cambia assets aquí
assets/sprites/        ← tus imágenes
levels/                ← misiones
src/
  assets/AssetManager.js
  scripting/CBOT.js
  world/World.js
  game.js
index.html
```

## Sobre el original

Colobot Gold Edition es un RTS educativo donde **programas** robots en CBOT (parecido a C++/Java) para colonizar planetas: reunir titanio, construir base, investigar y defenderte de alienígenas. Este remake resume ese loop en vista cenital 2D, listo para skinnear.
