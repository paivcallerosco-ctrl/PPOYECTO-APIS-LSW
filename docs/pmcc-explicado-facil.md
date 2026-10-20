# El PMCC explicado fácil (para quien empieza desde cero)

Usaremos números redondos inventados para que se entienda. Después, al final, lo conectamos con los
números reales de nuestra API.

---

## Parte 1. Las palabras, con ejemplos de la vida diaria

### ¿Qué es una acción?
Un pedacito de una empresa. Si compras 1 acción de Apple, eres dueño de una parte diminuta de Apple.
Su precio sube y baja todos los días.

### ¿Qué es una opción?
Piensa en un **apartado** de una tienda. Pagas un poco hoy para **guardar el derecho** de comprar algo
después a un precio fijo. Si al final ya no te conviene, no lo compras y solo pierdes lo que pagaste por
el apartado.

Una opción es eso, pero con acciones, y **siempre es por 100 acciones**.

### Call
Es el apartado para **comprar**. "Tengo derecho a comprar 100 acciones de Apple a 80 dólares cada una,
hasta tal fecha."
(Existe también el *put*, que es para vender, pero en el PMCC no se usa.)

### Strike
El **precio fijo** del apartado. En el ejemplo de arriba, el strike es 80.

### Vencimiento
La **fecha límite** del apartado. Después de ese día el contrato ya no existe.

### Prima
Lo que **cuesta** el apartado. Se dice "por acción", y como el contrato es de 100 acciones, se
multiplica por 100.
Prima 3 = pagas 3 × 100 = **300 dólares**.

### Comprar una opción vs. vender una opción
- **Comprar** (pata larga): tú pagas la prima y tú tienes el derecho.
- **Vender** (pata corta): a ti te pagan la prima, y a cambio tú tienes la **obligación** de cumplir
  si la otra persona usa su derecho.

### LEAPS
Simplemente una opción con **vencimiento muy lejano** (más de un año). Es un apartado de largo plazo.

### Asignación
Cuando la persona a la que le **vendiste** la call decide usar su derecho: "ahora sí, véndeme las
acciones al strike". Tú tienes que cumplir.

### Débito neto
Lo que **sale de tu bolsillo** al abrir la estrategia: lo que pagas menos lo que te pagan.
Es lo **máximo que puedes perder**.

### Breakeven (punto de equilibrio)
El precio de la acción en el que **ni ganas ni pierdes**. Arriba de ese precio ganas; abajo, pierdes.

### Volatilidad
Qué tan **nervioso** es el precio. Si brinca mucho, la volatilidad es alta y los apartados cuestan más.
0.27 significa 27% al año.

### Las "griegas" (son solo medidores)
| Nombre | Pregunta que contesta | Ejemplo |
|---|---|---|
| **Delta** | Si la acción sube 1 dólar, ¿cuánto sube mi opción? | Delta 0.85 → sube 85 centavos |
| **Theta** | ¿Cuánto valor pierde mi opción cada día que pasa? | Theta −0.05 → pierde 5 centavos al día |
| **Gamma** | ¿Qué tan rápido cambia la delta? | Casi no la usarás en la presentación |
| **Vega** | Si la volatilidad sube 1%, ¿cuánto cambia el precio? | |
| **Rho** | Si la tasa de interés sube 1%, ¿cuánto cambia el precio? | |

La más importante para el PMCC es **theta**: el tiempo le quita valor a los apartados, y **más rápido a
los de corto plazo**. Por eso a ti te conviene **vender** el de corto plazo.

### Paper trading
Operar con **dinero de mentira** para practicar. Todo lo nuestro es paper.

---

## Parte 2. ¿Qué es el PMCC y por qué existe?

### Primero, la "call cubierta" normal
1. Compras 100 acciones de una empresa que cuesta 100 dólares → pagas **10,000**.
2. Vendes una call de 1 mes con strike 110 y te pagan, digamos, **200**.
3. Si la acción no llega a 110, nadie te compra nada y te quedas los 200. Repites cada mes.

Es como **rentar** tus acciones: cobras renta cada mes. Problema: necesitas 10,000 dólares.

### El PMCC = la versión barata
En lugar de comprar las 100 acciones, compras una **LEAPS** (apartado de largo plazo) con strike
**bajo**. Esa LEAPS se mueve casi igual que las acciones (delta ≈ 0.80 o más) pero cuesta mucho menos.

Luego haces lo mismo de antes: **vendes cada mes** una call de corto plazo y cobras la "renta".

> Analogía: en vez de **comprar** una casa para rentarla, consigues un **contrato de largo plazo**
> sobre la casa (más barato) y la **subarriendas** mes por mes.

---

## Parte 3. Paso a paso con números redondos

La acción vale hoy **100 dólares**.

### Paso 1. Comprar la LEAPS (la pata larga)
- Compras **1 call**, strike **80**, que vence en **1 año y medio**.
- Cuesta **25** por acción → pagas **2,500**.
- Tiene delta 0.85: se mueve casi como 85 acciones, pero pagaste 2,500 en vez de 10,000.

### Paso 2. Vender la call corta (la pata corta)
- Vendes **1 call**, strike **110**, que vence en **1 mes**.
- Te pagan **1** por acción → recibes **100**.

### Paso 3. Revisar cuánto pusiste y la regla de seguridad
- Débito neto = 25 − 1 = **24** por acción (**2,400** en total). Es lo máximo que puedes perder.
- **Regla:** strike corta − strike LEAPS > débito neto → 110 − 80 = **30**, y 30 > 24 ✔.
  Si no se cumpliera, en el peor caso podrías perder aunque la acción suba.

### Paso 4. Esperar al vencimiento de la corta (1 mes) y ver qué pasó

**Caso A: la acción se queda entre 100 y 110 (el mejor caso normal).**
La call que vendiste vence sin valor (a nadie le conviene comprar a 110 si está en 105).
Te quedas los 100 que cobraste, y tu LEAPS sigue viva y hasta subió un poco.
→ Vuelves al **paso 2** y vendes otra call para el siguiente mes. Así cobras "renta" cada mes.

**Caso B: la acción sube mucho, por ejemplo a 120.**
La call corta vale ahora 10 (120 − 110), y podrían asignarte.
Tu LEAPS también subió mucho (la tuya da derecho a comprar a 80 algo que vale 120).
Lo normal es **cerrar todo**: vendes la LEAPS y recompras la corta. Ganas, pero la ganancia tiene tope,
porque arriba de 110 lo que gana la LEAPS lo pierde la corta. Por eso la regla del paso 3 es
importante: garantiza que, en ese caso, sí terminas ganando.

**Caso C: la acción baja, por ejemplo a 85.**
La corta vence sin valor (te quedas los 100), pero tu LEAPS perdió valor.
Pierdes dinero, aunque nunca más del débito (2,400). Como la LEAPS vence en más de un año, todavía
hay tiempo de que se recupere; puedes seguir vendiendo calls cortas o cerrar.

### Paso 5. "Rodar" la corta
Rodar = cerrar la call corta que está por vencer y vender otra nueva del mes siguiente. Es el ciclo que
se repite mientras la LEAPS siga viva.

### Resumen en una línea
**Compro un apartado largo y barato que se mueve como las acciones, y cada mes vendo un apartado corto
para cobrar renta, cuidando que la diferencia de strikes sea mayor que lo que pagué.**

---

## Parte 4. Lo mismo, pero con lo que devuelve nuestra API

Cuerpo que mandamos (Apple a 343.39):

| Campo | Qué es en palabras simples |
|---|---|
| `k_leaps: 260` | Strike del apartado largo que **compro** |
| `fecha_leaps: 2027-12-17` | Cuándo vence ese apartado largo |
| `k_short: 370` | Strike del apartado corto que **vendo** |
| `fecha_short: 2026-11-20` | Cuándo vence el apartado corto (el mes que cobro) |
| `volatilidad: 0.27` | Qué tan nervioso está el precio (27%) |

Lo que responde:

| Dato | Significa |
|---|---|
| `debito_neto: 100.31` | Pongo 10,031 dólares (100.31 × 100). Es lo máximo que puedo perder |
| `regla_ancho_vs_debito: true` | 370 − 260 = 110, mayor que 100.31 ✔ |
| `breakevens: 341.91` | Si Apple está arriba de 341.91 el 20 de noviembre, voy ganando |
| `max_ganancia: 26.01` | Lo mejor que me puede ir este mes: 2,601 dólares, si Apple termina cerca de 370 |
| `griegas_netas.delta: 0.71` | Mi posición se mueve como si tuviera 71 acciones |
| `griegas_netas.theta: 0.08` | Cada día que pasa gano unos 8 dólares solo por el tiempo |
| `simbolo_occ` | El "nombre" de cada apartado para el broker. `AAPL271217C00260000` = Apple, 17‑dic‑2027, Call, strike 260 |
