/**
 * Cuánto cuesta cada producto, por concepto, y a quién se le paga cada uno.
 *
 * Una varilla vendida no es toda ganancia: $1000 son del material que pone
 * Esteban y $250 de la fabricación que hace Seba. Esos conceptos se cargan acá
 * y Rentabilidad los descuenta de cada venta y se los acredita a cada uno.
 *
 * La lista se versiona entera por `desde`: cambiar un costo es cargar la lista
 * nueva con la fecha desde la que vale. Cada venta usa la versión vigente el
 * día del pedido, así que un mes ya liquidado no se mueve.
 */
import { db, unwrap } from './client'

/** Todas las versiones de todos los productos, de la más nueva a la más vieja. */
export async function listCostParts() {
  return unwrap(
    await db()
      .from('product_cost_parts')
      .select('*')
      .order('desde', { ascending: false })
      .order('orden'),
  )
}

/**
 * Las versiones de un producto, agrupadas: [{ desde, partes, total }].
 *
 * La primera es la vigente hoy salvo que haya una con fecha futura, que se
 * marca aparte: está cargada pero todavía no se aplica a ninguna venta.
 */
export function versionesDe(productId, partes) {
  const porFecha = new Map()
  for (const parte of partes) {
    if (parte.product_id !== productId) continue
    if (!porFecha.has(parte.desde)) porFecha.set(parte.desde, [])
    porFecha.get(parte.desde).push(parte)
  }

  const hoy = new Date().toISOString().slice(0, 10)
  return [...porFecha.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([desde, lista]) => ({
      desde,
      futura: desde > hoy,
      partes: [...lista].sort((a, b) => a.orden - b.orden),
      total: lista.reduce((sum, parte) => sum + Number(parte.monto), 0),
    }))
}

/**
 * Guarda la lista de un producto para una fecha.
 *
 * Si ya había una versión con esa misma fecha se reemplaza entera: es corregir
 * un error de carga, no un cambio de costo. Con otra fecha queda como versión
 * nueva y la anterior sigue valiendo para las ventas de antes.
 *
 * Se borra y se vuelve a insertar en vez de comparar fila por fila porque la
 * lista es corta y lo que importa es que quede exactamente como se ve en
 * pantalla, incluido el orden.
 */
export async function saveCostVersion(productId, desde, partes) {
  unwrap(
    await db()
      .from('product_cost_parts')
      .delete()
      .eq('product_id', productId)
      .eq('desde', desde),
  )

  if (partes.length === 0) return []

  return unwrap(
    await db()
      .from('product_cost_parts')
      .insert(
        partes.map((parte, i) => ({
          product_id: productId,
          desde,
          concepto: parte.concepto,
          monto: parte.monto,
          share_id: parte.share_id || null,
          orden: i + 1,
        })),
      )
      .select(),
  )
}

/** Borra una versión entera. Las ventas de esas fechas pasan a usar la anterior. */
export async function deleteCostVersion(productId, desde) {
  unwrap(
    await db()
      .from('product_cost_parts')
      .delete()
      .eq('product_id', productId)
      .eq('desde', desde),
  )
}
