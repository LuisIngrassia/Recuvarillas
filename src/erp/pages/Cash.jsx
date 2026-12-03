/**
 * Caja: todo lo que entró, con su total por medio de pago.
 *
 * Los cobros se cargan desde el pedido y no desde acá, porque un cobro sin
 * pedido al que imputarse no le sirve a nadie: no bajaría ningún saldo. Esta
 * pantalla es para mirar, cuadrar y buscar.
 */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PAYMENT_METHOD_LABELS, cashBalance, listPayments } from '../api/payments'
import { useAsync } from '../lib/useAsync'
import { currentMonth, formatDate, formatPesos, monthRange } from '../lib/format'
import {
  Async,
  Badge,
  Button,
  Card,
  Field,
  Input,
  Money,
  PageHeader,
  Stat,
  Table,
  Td,
  Th,
} from '../components/ui'

/** El primer día del mes corriente, que es el período con el que se abre. */
function startOfMonth() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

export default function Cash() {
  const [from, setFrom] = useState(startOfMonth)
  const [to, setTo] = useState(() => monthRange(currentMonth()).hasta)

  const query = useAsync(() => listPayments({ from, to }), [from, to])

  /* El mes que se está mirando, si el período es justo un mes entero. Si se
     tocaron las fechas a mano, no hay mes elegido y el selector queda vacío. */
  const mesElegido = (() => {
    const mes = from.slice(0, 7)
    const { desde, hasta } = monthRange(mes)
    return from === desde && to === hasta ? mes : ''
  })()

  const elegirMes = (mes) => {
    if (!mes) return
    const { desde, hasta } = monthRange(mes)
    setFrom(desde)
    setTo(hasta)
  }

  /* Un mes para atrás o para adelante desde el que se está mirando. */
  const moverMes = (paso) => {
    const [anio, numero] = (mesElegido || from.slice(0, 7)).split('-').map(Number)
    const fecha = new Date(anio, numero - 1 + paso, 1)
    elegirMes(`${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`)
  }
  /* El saldo de hoy no depende del período elegido: no se vuelve a pedir al
     cambiar las fechas. */
  const saldo = useAsync(cashBalance, [])

  const payments = query.data ?? []
  const total = payments.reduce((sum, payment) => sum + Number(payment.monto), 0)

  /*
    No todo lo que entra a la caja es una venta. Se puede cobrar una seña contra
    un presupuesto que todavía no se cerró: la plata está, pero Rentabilidad no
    la cuenta hasta que el pedido se confirme.

    Es la diferencia que más confunde —"cobré 147.500 y el mes figura en cero"—
    así que la pantalla la muestra en vez de dejar que se descubra sola.
  */
  const sinConfirmar = payments.filter((p) => p.order?.estado === 'presupuesto')
  const montoSinConfirmar = sinConfirmar.reduce((sum, p) => sum + Number(p.monto), 0)

  // El desglose por medio se arma acá porque son las mismas filas que ya están
  // a la vista: pedirle otra consulta a la base sería traer dos veces lo mismo.
  const porMedio = payments.reduce((acc, payment) => {
    acc[payment.metodo] = (acc[payment.metodo] ?? 0) + Number(payment.monto)
    return acc
  }, {})

  return (
    <>
      <PageHeader
        title="Caja"
        description="Lo que hay hoy y los cobros del período, tal como se imputaron a cada pedido."
      />

      {/* Lo que hay hoy: todo lo que entró menos todo lo que salió, desde el
          primer día. Va arriba y separado del período, que es otra pregunta. */}
      <div className="mb-6 rounded-lg border border-grafito-200 bg-white px-5 py-4">
        {saldo.error ? (
          <p className="text-sm text-tapita-600">No se pudo calcular el saldo: {saldo.error.message ?? String(saldo.error)}</p>
        ) : !saldo.data ? (
          <p className="text-sm text-grafito-400">Calculando lo que hay en caja…</p>
        ) : (
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-grafito-500">
                En caja hoy
              </p>
              <Money
                value={saldo.data.saldo}
                className={`text-3xl font-bold ${
                  saldo.data.saldo < 0 ? 'text-tapita-600' : 'text-grafito-900'
                }`}
              />
            </div>
            <dl className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-grafito-400">Cobrado a clientes</dt>
                <dd className="tabular-nums font-semibold text-pasto-600">
                  +{formatPesos(saldo.data.cobrado)}
                </dd>
              </div>
              <div>
                <dt className="text-grafito-400">Gastos pagados</dt>
                <dd className="tabular-nums font-semibold text-grafito-700">
                  −{formatPesos(saldo.data.gastado)}
                </dd>
              </div>
              <div>
                <dt className="text-grafito-400">Pagado a socios</dt>
                <dd className="tabular-nums font-semibold text-grafito-700">
                  −{formatPesos(saldo.data.pagado)}
                </dd>
              </div>
            </dl>
            <p className="w-full text-xs text-grafito-400">
              Desde el primer movimiento cargado, sin importar las fechas de abajo. Si
              no coincide con lo que hay de verdad, falta cargar algo: un gasto, un
              pago a un socio o un cobro.
            </p>
          </div>
        )}
      </div>

      <div className="mb-6 flex flex-wrap items-end gap-3">
        {/* Por mes, que es lo de todos los días: elegirlo pone las dos fechas. */}
        <Field label="Mes">
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              className="px-2.5"
              onClick={() => moverMes(-1)}
              aria-label="Mes anterior"
            >
              ‹
            </Button>
            <Input
              type="month"
              value={mesElegido}
              onChange={(event) => elegirMes(event.target.value)}
            />
            <Button
              variant="ghost"
              className="px-2.5"
              onClick={() => moverMes(1)}
              aria-label="Mes siguiente"
            >
              ›
            </Button>
          </div>
        </Field>
        <Button variant="ghost" onClick={() => elegirMes(currentMonth())}>
          Este mes
        </Button>
        <span className="pb-2 text-xs text-grafito-300">o</span>
        <Field label="Desde">
          <Input
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
        </Field>
        <Field label="Hasta">
          <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Stat
          label="Total cobrado"
          value={formatPesos(total)}
          hint={`${payments.length} cobros`}
          tone="good"
        />
        {Object.keys(PAYMENT_METHOD_LABELS).map((metodo) => (
          <Stat
            key={metodo}
            label={PAYMENT_METHOD_LABELS[metodo]}
            value={formatPesos(porMedio[metodo] ?? 0)}
          />
        ))}
      </div>

      {montoSinConfirmar > 0 && (
        <div className="mt-6 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-800">
          <strong>{formatPesos(montoSinConfirmar)}</strong> de este total son cobros
          contra {sinConfirmar.length === 1 ? 'un presupuesto' : 'presupuestos'} que
          todavía no se{sinConfirmar.length === 1 ? '' : ' '}confirmaron. La plata
          entró, pero hasta que el pedido pase a <em>confirmado</em> no cuenta como
          venta: por eso puede figurar acá y no aparecer en Rentabilidad ni en el
          facturado del mes.
        </div>
      )}

      <div className="mt-6">
        <Card title="Cobros">
          <Async query={query} empty="No hubo cobros en ese período.">
            {(rows) => (
              <Table
                head={
                  <>
                    <Th>Fecha</Th>
                    <Th>Pedido</Th>
                    <Th>Cliente</Th>
                    <Th>Medio</Th>
                    <Th>Nota</Th>
                    <Th align="right">Monto</Th>
                  </>
                }
              >
                {rows.map((payment) => (
                  <tr key={payment.id} className="hover:bg-grafito-50">
                    <Td className="whitespace-nowrap text-grafito-600">
                      {formatDate(payment.fecha)}
                    </Td>
                    <Td className="whitespace-nowrap">
                      <Link
                        to={`/erp/pedidos/${payment.order_id}`}
                        className="font-semibold text-celeste-700 hover:underline"
                      >
                        #{payment.order?.numero}
                      </Link>
                      {payment.order?.estado === 'presupuesto' && (
                        <span className="ml-1.5">
                          <Badge tone="warn">sin confirmar</Badge>
                        </span>
                      )}
                      {payment.order?.estado === 'cancelado' && (
                        <span className="ml-1.5">
                          <Badge tone="bad">anulado</Badge>
                        </span>
                      )}
                    </Td>
                    <Td className="text-grafito-700">{payment.order?.customer?.nombre}</Td>
                    <Td>
                      <Badge>{PAYMENT_METHOD_LABELS[payment.metodo]}</Badge>
                    </Td>
                    <Td className="text-xs text-grafito-400">{payment.nota}</Td>
                    <Td align="right" className="font-medium">
                      <Money value={payment.monto} />
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Async>
        </Card>
      </div>

      <p className="mt-4 text-xs text-grafito-400">
        Los cobros se registran desde la pantalla del pedido, para que bajen el
        saldo de esa cuenta.
      </p>
    </>
  )
}
