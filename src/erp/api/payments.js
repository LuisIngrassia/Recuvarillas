/** Cobros. */
import { db, unwrap } from './client'

export const PAYMENT_METHODS = ['efectivo', 'transferencia', 'cheque', 'otro']

export const PAYMENT_METHOD_LABELS = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  cheque: 'Cheque',
  otro: 'Otro',
}

/**
 * Los cobros de todos los pedidos, para la pantalla de caja.
 *
 * Trae el estado del pedido porque no todo cobro es una venta: se puede cobrar
 * una seña contra un presupuesto que todavía no se cerró. Esa plata entró a la
 * caja pero no cuenta como venta en Rentabilidad, y sin este dato la pantalla
 * no podría avisarlo.
 */
export async function listPayments({ from, to, limit = 300 } = {}) {
  let query = db()
    .from('payments')
    .select('*, order:orders(numero, estado, customer:customers(nombre))')
    .order('fecha', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit)

  if (from) query = query.gte('fecha', from)
  if (to) query = query.lte('fecha', to)

  return unwrap(await query)
}

/** Suma una columna de una tabla entera, de a páginas: la API corta en 1000 filas. */
async function sumar(tabla, columna) {
  const PAGINA = 1000
  let total = 0
  for (let desde = 0; ; desde += PAGINA) {
    const filas = unwrap(
      await db().from(tabla).select(columna).order('id').range(desde, desde + PAGINA - 1),
    )
    for (const fila of filas) total += Number(fila[columna])
    if (filas.length < PAGINA) return total
  }
}

/**
 * Lo que tendría que haber hoy en la caja, desde el primer movimiento: todo lo
 * que se cobró, menos todos los gastos, menos todo lo que se les pagó a las
 * partes. No depende de ningún período: es el saldo de hoy.
 *
 * Es lo que tendría que haber según lo cargado. Si no coincide con lo que hay
 * de verdad, falta cargar algo —un gasto, un pago a un socio, un cobro—.
 */
export async function cashBalance() {
  const [cobrado, gastado, pagado] = await Promise.all([
    sumar('payments', 'monto'),
    sumar('expenses', 'monto'),
    sumar('profit_payouts', 'monto'),
  ])
  return { cobrado, gastado, pagado, saldo: cobrado - gastado - pagado }
}

export async function addPayment(payment) {
  return unwrap(await db().from('payments').insert(payment).select().single())
}

export async function deletePayment(id) {
  unwrap(await db().from('payments').delete().eq('id', id))
}
