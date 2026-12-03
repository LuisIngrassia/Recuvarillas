/**
 * El resultado del mes y cómo se reparte.
 *
 * La cuenta de cuánto entró y cuánto salió la hace la vista
 * `finanzas_mensuales`; acá está el reparto, que es donde se decide de quién
 * sale cada peso. Es la única parte del sistema que mueve plata entre personas,
 * así que vive en un solo archivo y se lee de corrido.
 */
import { db, unwrap } from './client'

/** El resultado de cada mes, del más reciente al más viejo. */
export async function listMonths({ limit = 24 } = {}) {
  return unwrap(
    await db()
      .from('finanzas_mensuales')
      .select('*')
      .order('mes', { ascending: false })
      .limit(limit),
  )
}

export async function listShares() {
  return unwrap(await db().from('profit_shares').select('*').order('orden'))
}

export async function createShare(values) {
  return unwrap(await db().from('profit_shares').insert(values).select().single())
}

export async function updateShare(id, changes) {
  return unwrap(await db().from('profit_shares').update(changes).eq('id', id).select().single())
}

export async function deleteShare(id) {
  unwrap(await db().from('profit_shares').delete().eq('id', id))
}

/**
 * Los pagos hechos a las partes del reparto.
 *
 * Sin argumento trae todos, que es lo que necesita la cuenta histórica de cada
 * socio. Con un mes ('AAAA-MM') trae sólo los de ese mes; en la base la columna
 * es una fecha, el día 1, igual que en `finanzas_mensuales`.
 *
 * La pantalla de Rentabilidad los pide todos una sola vez y filtra el mes en el
 * navegador: son unas pocas filas por mes y así el histórico y el detalle del
 * mes no se pueden contradecir por venir de dos consultas distintas.
 */
export async function listPayouts(mes) {
  let query = db()
    .from('profit_payouts')
    .select('*')
    .order('mes', { ascending: false })
    .order('fecha', { ascending: false })

  if (mes) query = query.eq('mes', `${mes}-01`)

  return unwrap(await query)
}

/**
 * Registra un pago a una parte del reparto.
 *
 * El monto se pasa desde la pantalla y no se recalcula acá: es lo que decía la
 * cuenta en el momento de pagar, y eso es justamente lo que hay que dejar
 * escrito.
 */
export async function createPayout({ share_id, mes, tipo, monto, fecha, nota }) {
  return unwrap(
    await db()
      .from('profit_payouts')
      .insert({
        share_id,
        mes: `${mes}-01`,
        tipo: tipo ?? 'reparto',
        monto: Math.round(Number(monto) * 100) / 100,
        fecha: fecha ?? undefined,
        nota: nota || null,
      })
      .select()
      .single(),
  )
}

/** Deshace un pago mal registrado. */
export async function deletePayout(id) {
  unwrap(await db().from('profit_payouts').delete().eq('id', id))
}

/* -------------------------------------------------------------------------
   El reparto

   La regla, en una frase: cada uno cobra su porcentaje sobre el valor del
   producto vendido, y después cada costo se le descuenta **a quien lo banca**,
   no a todos.

   Eso es lo que cambió. Antes los costos salían de arriba, de la ganancia, y
   por lo tanto los pagaban las tres partes en proporción a su porcentaje: un
   costo de producción de $100.000 le salía $50.000 a quien tenía el 50 y
   $20.000 a quien tenía el 20, sin que nadie lo hubiera acordado así. Ahora un
   costo lo pagan los socios que figuran como pagadores de su tipo de gasto, en
   mitades iguales entre ellos.

   La única excepción es la comisión del vendedor, que se sigue descontando
   antes de repartir —ya viene restada en `base_reparto`— y por eso la termina
   pagando cada parte en proporción a lo suyo. Un tipo de gasto marcado como
   `proporcional` sigue esa misma regla.
   ------------------------------------------------------------------------- */

const num = (valor) => Number(valor) || 0

/** Un peso arriba o abajo por los decimales no es una diferencia. */
const CENTAVO = 0.01

/**
 * Reparte un monto en mitades iguales entre quienes lo bancan.
 *
 * Mitades y no en proporción a los porcentajes: es lo que se acordó. Si dos
 * socios bancan la producción, le cuesta lo mismo a cada uno aunque uno tenga
 * el 50% del reparto y el otro el 25%. Repartirlo en proporción sería otra
 * regla, y una que le cobra más al que más arriesga.
 *
 * Sin pagadores devuelve la lista vacía y el monto queda sin asignar. No se
 * reparte entre todos por defecto: ese reparto silencioso es exactamente el que
 * se quiso dejar atrás, y un gasto sin dueño tiene que verse.
 */
function enMitades(monto, pagadores) {
  if (pagadores.length === 0) return []
  const parte = num(monto) / pagadores.length
  return pagadores.map((id) => ({ share_id: id, monto: parte }))
}

/**
 * Los gastos del mes, cada uno con su regla y sus pagadores.
 *
 * Junta tres orígenes que la pantalla ve como uno solo: los gastos cargados a
 * mano (`gastos_por_tipo`), el costo de producción —que no es un gasto cargado
 * sino lo que costó fabricar, y sale del stock— y el flete, que tiene ingreso
 * propio y se resuelve neto.
 */
function gastosDelMes(fila, tipos) {
  const porTipo = fila.gastos_por_tipo ?? {}
  const porClave = new Map(tipos.map((tipo) => [tipo.clave, tipo]))

  const lista = []

  for (const [clave, monto] of Object.entries(porTipo)) {
    const tipo = porClave.get(clave)
    /* Un gasto de un tipo que ya no existe no puede pasar —lo impide la clave
       foránea— pero si pasara, mejor mostrarlo sin dueño que descartarlo. */
    lista.push({
      clave,
      nombre: tipo?.nombre ?? clave,
      paga: tipo?.paga ?? 'socios',
      pagadores: tipo?.pagadores ?? [],
      monto: num(monto),
    })
  }

  /*
    La producción no se carga como gasto: es lo que costaba hacer cada varilla
    el día que se fabricó, y sale del movimiento de stock. Pero se paga igual
    que cualquier otro costo, así que entra acá con la regla de su tipo.
  */
  const produccion = porClave.get('produccion')
  if (num(fila.costo_produccion) > 0) {
    lista.push({
      clave: 'produccion',
      nombre: produccion?.nombre ?? 'Producción',
      paga: produccion?.paga ?? 'socios',
      pagadores: produccion?.pagadores ?? [],
      monto: num(fila.costo_produccion),
      delStock: true,
    })
  }

  return lista
}

/**
 * Reparte el mes: quién cobra cuánto, quién banca qué y cómo queda el pozo.
 *
 * El orden de la cascada importa y es éste:
 *
 * 1. **La base.** `base_reparto` es mercadería + servicios − comisiones. El
 *    flete facturado no entra: es un pasamanos que se resuelve aparte. A eso se
 *    le restan los gastos marcados como `proporcional` y el costo de lo
 *    vendido, que son los que salen de arriba.
 * 1b. **Lo que se le debe a cada uno por lo vendido.** Cada unidad vendida
 *    arrastra su costo por concepto —el material de Esteban, la fabricación de
 *    Seba—, y eso se le acredita a quien corresponde antes de los porcentajes.
 *    No es un gasto que alguien banca: es su pago por lo que puso.
 * 2. **Los porcentajes.** Cada parte cobra el suyo sobre esa base. La parte de
 *    reinversión no la cobra nadie: va al pozo.
 * 3. **Los pasamanos.** Los gastos de tipo `cliente` no se le cargan a nadie:
 *    el cliente los paga. El flete es el caso —se cotiza del tarifario, se le
 *    factura eso mismo y se le paga al fletero— así que ni el ingreso ni el
 *    costo entran en el reparto. Lo único que se mira es que den cero.
 * 4. **Los costos directos.** Cada gasto de un tipo `socios` se descuenta en
 *    mitades a sus pagadores.
 * 5. **El pozo.** Los gastos de tipo `pozo` los paga la reinversión. Lo que el
 *    pozo no llega a cubrir lo ponen, en mitades, los pagadores de cada tipo.
 *
 * Los porcentajes se aplican tal como están cargados, sin normalizarlos a 100.
 * Si suman 97, se reparte el 97% y sobra plata sin asignar; si suman 103, se
 * reparte de más. Las dos cosas son errores de carga y la pantalla los muestra
 * como lo que son: un reparto que cierra siempre no deja ver que la lista está
 * mal.
 *
 * @param fila         una fila de `finanzas_mensuales`
 * @param shares       las partes del reparto
 * @param tipos        los tipos de gasto, cada uno con sus `pagadores`
 * @param pozoEntrante lo acumulado en el pozo hasta el mes anterior
 */
export function splitProfit(fila, shares, tipos = [], pozoEntrante = 0) {
  const activas = shares.filter((share) => share.activo)
  const total = activas.reduce((sum, share) => sum + num(share.porcentaje), 0)
  const reinversion = activas.find((share) => share.es_reinversion)

  const gastos = gastosDelMes(fila, tipos)
  const proporcionales = gastos
    .filter((gasto) => gasto.paga === 'proporcional')
    .reduce((sum, gasto) => sum + gasto.monto, 0)

  /* El costo de lo vendido sale de cada venta antes de repartir: de una varilla
     de $3250, los $1250 de material y fabricación no son ganancia de nadie. */
  const costoVendido = num(fila.costo_vendido)

  /* Lo que queda para repartir por porcentaje. Puede ser negativo: un mes malo
     es un mes malo, y estirarlo a cero escondería la pérdida. */
  const base = num(fila.base_reparto) - proporcionales - costoVendido

  /* Lo que se le descuenta (o se le suma) a cada parte más allá de su
     porcentaje, con el detalle de por qué. Sin el detalle, un socio ve un
     número más chico y no tiene cómo saber de dónde salió. */
  const cargos = new Map(activas.map((share) => [share.id, []]))
  const anotar = (shareId, concepto, monto, extra = {}) => {
    const lista = cargos.get(shareId)
    /* Un cargo a una parte que no está activa no tiene dónde ir. Se cuenta como
       huérfano más abajo en vez de desaparecer. */
    if (lista) lista.push({ concepto, monto, ...extra })
  }

  /* Gastos sin pagador configurado: la plata salió y no hay de quién
     descontarla. No se reparte por defecto, se muestra. */
  const huerfanos = []

  // --- 1b. Lo que se le debe a cada uno por lo vendido ----------------------
  /*
    Va como un cargo en negativo: la pantalla ya muestra los cargos de cada uno
    con su signo, y un «+ $1.000 Material · Varilla (1 u.)» al lado del
    porcentaje dice exactamente de dónde salió la diferencia.

    Lo que no tiene a quién acreditarse —un concepto sin persona, o una parte
    que se desactivó o es la reinversión— igual es costo: salió de la base. Se
    junta aparte para mostrarlo, sin inventarle dueño.
  */
  const aTerceros = []
  for (const item of fila.costo_vendido_detalle ?? []) {
    const monto = num(item.monto)
    if (monto < CENTAVO) continue

    const concepto = `${item.concepto} · ${item.producto} (${item.unidades} u.)`
    const destino = activas.find((share) => share.id === item.share_id)

    if (destino && !destino.es_reinversion) {
      /* `clave` y `unidades` van aparte del texto para que la cuenta histórica
         pueda sumar todos los meses en una sola línea por concepto. */
      anotar(destino.id, concepto, -monto, {
        porVenta: true,
        clave: `${item.concepto} · ${item.producto}`,
        unidades: num(item.unidades),
      })
    } else {
      aTerceros.push({ concepto, monto, share_id: item.share_id ?? null })
    }
  }

  // --- 3. Los pasamanos -----------------------------------------------------
  /*
    Lo que paga el cliente no lo paga nadie de adentro. El flete se cotiza del
    tarifario del fletero, se le factura ese mismo número al cliente y se le
    paga al fletero: entra y sale la misma plata, así que ni el ingreso ni el
    costo tienen por qué tocar la parte de nadie.

    Y por eso mismo **tiene que dar cero**. Si lo facturado y lo pagado no
    coinciden, no hay plata de alguien en el medio: hay un dato mal cargado —un
    flete que se pagó y no se facturó, o al revés—. Se muestra como descalce en
    vez de buscarle dueño, que sería inventar un ingreso donde hay un error.
  */
  const facturadoAlCliente = num(fila.flete_facturado)
  const costoDelCliente = gastos
    .filter((gasto) => gasto.paga === 'cliente')
    .reduce((sum, gasto) => sum + gasto.monto, 0)
  const descalce = facturadoAlCliente - costoDelCliente

  // --- 4. Los costos directos ----------------------------------------------
  for (const gasto of gastos) {
    if (gasto.paga !== 'socios') continue

    const repartido = enMitades(gasto.monto, gasto.pagadores)
    if (repartido.length === 0) {
      huerfanos.push({ clave: gasto.clave, nombre: gasto.nombre, monto: gasto.monto })
      continue
    }
    for (const { share_id, monto } of repartido) {
      anotar(share_id, gasto.nombre, monto, { clave: gasto.clave })
    }
  }

  // --- 5. El pozo -----------------------------------------------------------
  const tasa = reinversion ? num(reinversion.porcentaje) : 0
  /* Con pérdida el pozo no crece, pero tampoco se come lo que ya había: un
     aporte negativo a una reserva no significa nada. */
  const aporte = Math.max((base * tasa) / 100, 0)
  const entrante = Math.max(num(pozoEntrante), 0)
  const disponible = entrante + aporte

  const delPozo = gastos.filter((gasto) => gasto.paga === 'pozo')
  const gastoPozo = delPozo.reduce((sum, gasto) => sum + gasto.monto, 0)

  /*
    El pozo cubre todos los tipos a la vez y en la misma proporción, no uno
    entero y después el otro. Si alcanzara para el 60%, cada tipo queda cubierto
    al 60% y cada uno arrastra su propio faltante a sus propios pagadores.
    Cubrirlos en orden daría un resultado distinto según cómo esté ordenada una
    tabla, que es decidir plata ajena por casualidad.
  */
  const cobertura = gastoPozo > 0 ? Math.min(1, disponible / gastoPozo) : 1
  const cubierto = gastoPozo * cobertura
  const faltante = gastoPozo - cubierto

  for (const gasto of delPozo) {
    const suFaltante = gasto.monto * (1 - cobertura)
    if (suFaltante < CENTAVO) continue

    const repartido = enMitades(suFaltante, gasto.pagadores)
    if (repartido.length === 0) {
      huerfanos.push({ clave: gasto.clave, nombre: gasto.nombre, monto: suFaltante })
      continue
    }
    for (const { share_id, monto } of repartido) {
      anotar(share_id, `${gasto.nombre} (lo que el pozo no cubrió)`, monto, {
        clave: gasto.clave,
        delPozo: true,
      })
    }
  }

  const saliente = disponible - cubierto

  // --- Y el reparto -------------------------------------------------------
  const partes = activas.map((share) => {
    const propio = num(share.porcentaje)
    const bruto = (base * propio) / 100
    const suyos = cargos.get(share.id) ?? []
    const descontado = suyos.reduce((sum, cargo) => sum + cargo.monto, 0)

    return {
      ...share,
      porcentaje: propio,
      bruto,
      cargos: suyos,
      descontado,
      /* La reinversión no cobra: su bruto es el aporte al pozo, y los gastos
         del pozo ya se descontaron del pozo, no de ella. */
      monto: share.es_reinversion ? bruto : bruto - descontado,
    }
  })

  return {
    base,
    proporcionales,
    costoVendido,
    /* Lo del costo de lo vendido que no se le acredita a nadie de adentro. */
    aTerceros,
    total,
    /* Un rato de tolerancia por los decimales: 25,694 + 20,556 + … no da 100. */
    cuadra: Math.abs(total - 100) < CENTAVO,
    sinAsignar: (base * (100 - total)) / 100,
    partes,
    socios: partes.filter((parte) => !parte.es_reinversion),

    /* Lo que entra y sale por cuenta del cliente. `descalce` en cero es lo
       normal; distinto de cero es algo mal cargado, no plata a repartir. */
    pasamanos: {
      facturado: facturadoAlCliente,
      costo: costoDelCliente,
      descalce,
      cuadra: Math.abs(descalce) < CENTAVO,
    },

    pozo: {
      tasa,
      entrante,
      aporte,
      disponible,
      gastos: gastoPozo,
      cubierto,
      faltante,
      saliente,
      /* En qué se fue lo que puso el pozo, tipo por tipo, y cuánto de cada uno
         tuvieron que poner los socios porque el pozo no llegó. */
      porTipo: delPozo.map((gasto) => ({
        clave: gasto.clave,
        nombre: gasto.nombre,
        cubierto: gasto.monto * cobertura,
        faltante: gasto.monto * (1 - cobertura),
      })),
    },

    /* Lo que salió de la caja y no tiene a quién cargarse. */
    huerfanos,
    sinDueno: huerfanos.reduce((sum, item) => sum + item.monto, 0),
  }
}

/**
 * Encadena los meses para arrastrar el pozo de uno al siguiente.
 *
 * Hay que recorrerlos del más viejo al más nuevo porque el pozo de un mes
 * depende de lo que quedó del anterior: no se puede calcular septiembre sin
 * haber calculado agosto. Se hace de una pasada y se guarda el resultado de
 * cada mes, en vez de recalcular la cadena entera cada vez que la pantalla
 * cambia de mes.
 *
 * **El pozo ya no vence.** Antes, lo que sobrevivía un mes sin usarse volvía al
 * socio minoritario: se lo trataba como plata parada que había que devolver.
 * Pero el pozo no es plata guardada esperando el mes que viene, es plata que ya
 * está invertida —en la marca, en las muestras, en lo que hace que el mes que
 * viene exista— y por eso se acumula. Lo que hay que mirar no es cuándo
 * devolverlo sino cuándo ya alcanza para invertir más fuerte, y eso lo decide
 * alguien, no una regla de vencimiento.
 *
 * Un mes sin ventas ni gastos no tiene fila en `finanzas_mensuales` y por lo
 * tanto no aparece en la cadena. El pozo salta ese hueco: sigue vigente y se
 * arrastra al primer mes que sí tenga movimiento.
 */
export function runReserve(meses, shares, tipos = []) {
  const ordenados = [...meses].sort((a, b) => String(a.mes).localeCompare(String(b.mes)))
  const porMes = new Map()
  let pozo = 0

  for (const fila of ordenados) {
    const reparto = splitProfit(fila, shares, tipos, pozo)
    porMes.set(String(fila.mes).slice(0, 7), reparto)
    pozo = reparto.pozo.saliente
  }

  return porMes
}

/**
 * La cuenta de cada uno sobre todo lo facturado, no sobre un mes.
 *
 * El reparto es por venta: cada varilla vendida le deja a cada uno lo suyo, y
 * se liquida cuando se puede, no una vez por mes. Así que la pregunta de esta
 * pantalla es una sola: sumando todo lo que se vendió, cuánto le tocó a cada
 * uno, cuánto cobró y qué saldo le queda. Un saldo negativo es que cobró de
 * más —por ejemplo, meses liquidados antes de que el material y la fabricación
 * se descontaran de cada venta— y se compensa con lo que le vaya tocando.
 *
 * Suma la cadena ya calculada, mes por mes, porque cada mes arrastra el pozo y
 * los gastos de ese mes: rehacer la cuenta sobre el total daría otro resultado
 * en los meses en que el pozo no alcanzó.
 *
 * @param cadena el resultado de `runReserve`
 * @param pagos  todos los pagos registrados
 */
export function cuentaTotal(cadena, pagos) {
  const cuentas = new Map()
  let base = 0
  let costoVendido = 0
  let aportado = 0
  let invertido = 0
  let faltante = 0
  const enQue = new Map()
  let ultimo = null

  for (const reparto of cadena.values()) {
    base += reparto.base
    costoVendido += reparto.costoVendido
    aportado += reparto.pozo.aporte
    invertido += reparto.pozo.cubierto
    faltante += reparto.pozo.faltante
    for (const tipo of reparto.pozo.porTipo ?? []) {
      const junto = enQue.get(tipo.clave) ?? { nombre: tipo.nombre, cubierto: 0, faltante: 0 }
      junto.cubierto += tipo.cubierto
      junto.faltante += tipo.faltante
      enQue.set(tipo.clave, junto)
    }
    ultimo = reparto

    for (const parte of reparto.partes) {
      if (!cuentas.has(parte.id)) {
        cuentas.set(parte.id, {
          ...parte,
          bruto: 0,
          monto: 0,
          cargos: new Map(),
          pagado: 0,
          pagos: [],
        })
      }
      const cuenta = cuentas.get(parte.id)
      /* Los datos de la parte son los de hoy —nombre, porcentaje, activo—; lo
         que se acumula es la plata. */
      Object.assign(cuenta, {
        nombre: parte.nombre,
        porcentaje: parte.porcentaje,
        es_reinversion: parte.es_reinversion,
        activo: parte.activo,
      })
      cuenta.bruto += parte.bruto
      cuenta.monto += parte.monto

      for (const cargo of parte.cargos) {
        const clave = cargo.clave ?? cargo.concepto
        const junto = cuenta.cargos.get(clave) ?? {
          concepto: cargo.porVenta ? clave : cargo.concepto,
          monto: 0,
          unidades: 0,
          porVenta: Boolean(cargo.porVenta),
        }
        junto.monto += cargo.monto
        junto.unidades += cargo.unidades ?? 0
        cuenta.cargos.set(clave, junto)
      }
    }
  }

  for (const pago of pagos) {
    const cuenta = cuentas.get(pago.share_id)
    /* Un pago de una parte que ya no está en el reparto igual salió de la caja;
       se cuenta en el total pero no tiene fila donde mostrarse. */
    if (!cuenta) continue
    cuenta.pagado += Number(pago.monto)
    cuenta.pagos.push(pago)
  }

  const partes = [...cuentas.values()]
    .map((cuenta) => ({
      ...cuenta,
      cargos: [...cuenta.cargos.values()]
        .filter((cargo) => Math.abs(cargo.monto) >= CENTAVO)
        /* Primero lo que se le acredita por venta, después lo que se le descuenta. */
        .sort((a, b) => a.monto - b.monto),
      saldo: cuenta.monto - cuenta.pagado,
    }))
    /* Una parte desactivada sin plata en juego no tiene nada que mostrar. */
    .filter(
      (cuenta) =>
        cuenta.activo || Math.abs(cuenta.monto) >= CENTAVO || Math.abs(cuenta.pagado) >= CENTAVO,
    )

  return {
    base,
    costoVendido,
    partes,
    socios: partes.filter((cuenta) => !cuenta.es_reinversion),
    /* El pozo de toda la historia: lo que se le aportó, lo que se invirtió y
       lo que queda hoy, que es lo que dejó el último mes. */
    pozo: {
      aportado,
      invertido,
      faltante,
      queda: ultimo?.pozo.saliente ?? 0,
      /* Lo gastado desde el pozo por tipo, de mayor a menor. */
      enQue: [...enQue.values()]
        .filter((tipo) => tipo.cubierto + tipo.faltante >= CENTAVO)
        .sort((a, b) => b.cubierto + b.faltante - (a.cubierto + a.faltante)),
    },
  }
}

/**
 * A dónde fue cada peso vendido, sumando toda la historia.
 *
 * Es la cuenta para contestar «falta plata»: lo vendido se abre en todo lo que
 * se lleva una parte —comisiones, gastos que salen de arriba, el material y la
 * fabricación, el porcentaje de cada uno, el pozo— y las líneas tienen que
 * sumar lo vendido. Aparte, lo que todavía no se cobró: plata que la cuenta da
 * por ganada y que no está en la caja.
 *
 * @param meses  las filas de `finanzas_mensuales`
 * @param cadena el resultado de `runReserve` sobre esas mismas filas
 */
export function cuadreTotal(meses, cadena) {
  let vendido = 0
  let comisiones = 0
  let facturado = 0
  let cobrado = 0
  for (const fila of meses) {
    vendido += num(fila.mercaderia) + num(fila.servicios)
    comisiones += num(fila.comisiones)
    facturado += num(fila.facturado)
    cobrado += num(fila.cobrado)
  }

  let proporcionales = 0
  let sinAsignar = 0
  let gastosSocios = 0
  let sinDueno = 0
  const costo = new Map()
  const porcentaje = new Map()

  for (const reparto of cadena.values()) {
    proporcionales += reparto.proporcionales
    sinAsignar += reparto.sinAsignar
    sinDueno += reparto.sinDueno
    for (const item of reparto.aTerceros) {
      costo.set('sin dueño', (costo.get('sin dueño') ?? 0) + item.monto)
    }
    for (const parte of reparto.partes) {
      const p = porcentaje.get(parte.id) ?? { nombre: parte.nombre, monto: 0, reinversion: parte.es_reinversion }
      p.monto += parte.bruto
      porcentaje.set(parte.id, p)
      for (const cargo of parte.cargos) {
        if (cargo.porVenta) {
          costo.set(parte.nombre, (costo.get(parte.nombre) ?? 0) - cargo.monto)
        } else if (!parte.es_reinversion) {
          gastosSocios += cargo.monto
        }
      }
    }
  }

  const lineas = [
    { concepto: 'Comisiones de vendedores', monto: comisiones },
    { concepto: 'Gastos que salen de arriba (flete a nuestro cargo…)', monto: proporcionales },
    ...[...costo].map(([nombre, monto]) => ({ concepto: `Material y fabricación → ${nombre}`, monto })),
    ...[...porcentaje.values()].map((p) => ({
      concepto: p.reinversion ? `${p.nombre} → al pozo` : `Porcentaje de ${p.nombre}`,
      monto: p.monto,
    })),
    { concepto: 'Ganancia sin dueño (porcentajes que no suman 100)', monto: sinAsignar },
  ].filter((linea) => Math.abs(linea.monto) >= CENTAVO)

  const suma = lineas.reduce((acc, linea) => acc + linea.monto, 0)

  return {
    vendido,
    lineas,
    /* Tiene que dar cero: si no, hay plata que la cuenta no sabe dónde puso. */
    diferencia: vendido - suma,
    gastosSocios,
    sinDueno,
    facturado,
    cobrado,
    sinCobrar: facturado - cobrado,
  }
}

/**
 * Cuánto pesa el pozo acumulado, medido en meses de gasto.
 *
 * Es la señal de que hay que invertir más. Un pozo de dos millones no dice
 * nada por sí solo: dice algo cuando se sabe que se están gastando doscientos
 * mil por mes y entonces son diez meses de pauta sin usar. Ahí el pozo dejó de
 * ser una reserva y pasó a ser plata dormida.
 *
 * Se mide contra el promedio de los últimos meses con gasto y no contra el
 * último: un mes sin pauta daría infinito y un mes puntual fuerte lo taparía.
 */
export function pesoDelPozo(cadena, meses = 6) {
  const gastos = [...cadena.values()]
    .slice(-meses)
    .map((reparto) => reparto.pozo.gastos)
    .filter((monto) => monto > 0)

  if (gastos.length === 0) return null

  const promedio = gastos.reduce((sum, monto) => sum + monto, 0) / gastos.length
  const ultimo = [...cadena.values()].at(-1)

  return { promedio, meses: ultimo.pozo.saliente / promedio }
}
