---
titulo: "¿Cuál es la tarifa de luz más barata en {{fecha-mes}}? Según lo que gastas"
titulo_seo: "¿Cuál es la tarifa de luz más barata en {{fecha-mes}}?"
resumen: "Las tarifas de luz más baratas para un piso pequeño, un hogar medio y una casa grande, calculadas hora a hora y comparadas con la PVPC."
respuesta: "{{baratas-frase}}"
categoria: "Tarifas y compañías"
revisado: "2026-12-24"
publicado: "2026-12-24"
orden: 77
herramienta: { href: "/comparador/", texto: "La lista cambia con tu consumo y tus horas. Pon tu factura o tu fichero y calcula la tuya entre todas las ofertas." }
fuentes:
  - { nombre: "Comparador oficial de la CNMC (catálogo de ofertas)", url: "https://comparador.cnmc.gob.es/" }
  - { nombre: "Red Eléctrica: precios PVPC y del mercado (REData)", url: "https://www.ree.es/es/apidatos" }
  - { nombre: "Datos abiertos de tarifas de ComparadorTarifaLuz (CSV y JSON, CC BY 4.0)", url: "https://comparadortarifaluz.es/datos/" }
faq:
  - { p: "¿Cuál es la tarifa de luz más barata para un hogar medio?", r: "{{baratas-frase}}" }
  - { p: "¿La tarifa más barata es la misma para todos?", r: "No. Con poco consumo pesa más el precio de la potencia, y con mucho, el del kWh. Por eso cambia el orden entre un piso de 1.500 kWh al año y una casa de 5.000." }
  - { p: "¿Por qué no salen algunas ofertas con un precio más bajo?", r: "Porque no las puede contratar cualquiera: son solo para negocios, tienen plazas limitadas, piden placas solares o coche eléctrico, o su precio completo no está publicado. En el ranking se pueden ver quitando el filtro." }
  - { p: "¿Cambia cada día la tarifa más barata?", r: "Las ofertas de precio fijo cambian cuando la compañía las actualiza. El coste de la PVPC y de las indexadas se mueve un poco cada día, porque lo calculamos con los precios de los últimos doce meses." }
---

## Las más baratas hoy, por tipo de hogar

{{baratas}}

El orden sale solo del precio: ninguna compañía paga por aparecer ni por subir. Puedes ver la lista completa en el [ranking de tarifas](/tarifas/).

## Por qué cambia con tu consumo

Tu factura tiene una parte que pagas aunque no enciendas nada (la **potencia**) y otra que depende de lo que gastas (la **energía**).

- **Gastas poco** (hasta unos 1.500 kWh al año): busca una potencia barata. La energía pesa menos.
- **Gastas mucho** (más de 4.000 kWh al año): busca un kWh barato, aunque la potencia sea algo más cara.
- **Gastas de noche o en fin de semana**: mira también las de tres periodos. Lo calculamos en [precio único o tres periodos](/guias/precio-unico-o-tres-periodos/).

## Según lo que buscas

- **Un solo precio todo el día y sin ataduras:** [mejor tarifa de precio fijo](/guias/mejor-tarifa-precio-fijo/).
- **Coche eléctrico:** [tarifas para cargarlo en casa](/guias/coche-electrico/).
- **Placas solares:** [cuánto paga cada una por los excedentes](/guias/tarifas-placas-solares-excedentes/).
- **Dudas con la tarifa regulada:** [PVPC o mercado libre](/guias/pvpc-o-mercado-libre/).

## Qué comprobar antes de contratar la primera de la lista

1. **Cuánto dura el precio.** Mira si es para doce meses o para más y qué pasa después.
2. **La permanencia.** Con un precio fijo pueden cobrarte por irte antes de la primera renovación, con un tope. Lo explicamos en [permanencias y servicios](/guias/permanencias-y-servicios/).
3. **Los servicios añadidos.** Un mantenimiento de 6 € al mes son 72 € al año.
4. **Los límites.** Algunas ofertas solo valen hasta cierto consumo o potencia.
5. **El bono social.** Solo existe con la PVPC: si tienes derecho a él, normalmente es lo más barato.

## Cómo lo calculamos

Tomamos el consumo de un hogar tipo hora a hora durante los últimos doce meses y calculamos la factura completa con cada oferta: potencia, energía, bono social, impuesto eléctrico, contador e IVA. No contamos los descuentos del primer año. El método está en [cómo funciona](/como-funciona/) y las ofertas de cada mes se pueden descargar en [datos abiertos](/datos/).
