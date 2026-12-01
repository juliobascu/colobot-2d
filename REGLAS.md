# Colobot 2D — automatizar todo (aprender lógica)

**Objetivo pedagógico:** casi todo lo que haces a mano se puede programar en CBOT (`P`).  
Usa `loop`, `if`, `radar`, `grab`/`drop` y condiciones para componer comportamientos.

## Filosofía
1. Un robot = un programa (recolector, defensa, fábrica, research…).
2. Empieza con un ciclo corto → luego `loop` → luego `if` para bordes (energía, calor, carga).
3. Los ejemplos del editor son plantillas: cópialos, cámbialos, combínalos.

## Condiciones CBOT
```
if (energy < 0.3) { recharge(0.3); }
if (distance < 200) { fire(); }
if (heat > 0.75) { wait(2); }
if (carrying) { drop(); }
if (!carrying) { grab(); }
if (carrying == "titanium") { … }
```

## Comandos clave (automatización)
| Acción | CBOT |
|--------|------|
| Ir a recurso/edificio | `radar("titaniumOre");` / `radar("converter");` |
| Agarrar / soltar | `grab();` `drop();` |
| Almacén | `radar("storage");` `take();` / `drop();` |
| Celda en slot | `grab();` `install();` · `eject();` |
| Intercambio Ti→celda | `radar("exchangePost");` `drop();` |
| Houston | `radar("houston");` `grab();` |
| Fabricar robot | cerca fábrica: `produce("grabber");` |
| Construir | Ingeniero: `build("converter");` |
| Investigación | `radar("lab");` `drop();` (Ti) |
| Combate | `radar("queen");` `aim();` `fire();` `shield(on);` |
| Despegue | research takeoff + Ti en almacén: `radar("spaceship");` `takeoff();` |
| Mensajes bots | `send(1,"sos");` `receive(1);` |

## Radar útiles
`titaniumOre` · `titanium` · `powerCell` · `uraniumOre` · `deposit` · `alien` · `queen` · `converter` · `factory` · `storage` · `lab` · `houston` · `exchangePost` · `vault` · `powerStation` / `station` · `spaceship` · `derrick` · `tower` · `repair` · `pararrayos`

## Research (Lab, 1 Ti por paso)
1. Shooter + Healer  
2. Phazer  
3. Orugas (+velocidad flota)  
4. Alas (++velocidad)  
5. **Despegue** → `takeoff();`

## Edificios / sistemas
- Slot de celda, Intercambio, Bóveda, Houston, Pararrayos + tormentas, Nuclear, Repair  
- Overheat del cañón (`if (heat > …)`)  
- Reina alienígena  

## Campaña
Tutorial · M02 Depósitos · M03 Tormenta · M04 Reina · Libre (Reina + tormentas)

## Ejemplos editor (automatizar)
- **colonia** — mineral→convertidor→almacén  
- **intercambio** / **houston** / **produce** / **celda**  
- **reina** — combate + heat  
- **research** / **takeoff**

## Aún falta (menor)
- OrgaShooter / más fauna  
- Jet fino / pen drawing  
- Más misiones 05+

---

## Orden típico + programas
1. Grabber: ciclo colonia  
2. Sniffer: sniffLoop  
3. Segundo Grabber: fábrica / intercambio  
4. Lab + Shooter/Phazer: huntQueen  
5. Orugas/alas + takeoff cuando haya Ti  
