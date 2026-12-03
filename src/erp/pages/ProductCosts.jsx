/**
 * Cuánto cuesta cada producto y a quién se le paga cada parte.
 *
 * Es lo que Rentabilidad descuenta de cada unidad vendida antes de repartir: de
 * una varilla, el material va a quien lo pone y la fabricación a quien la hace.
 * Lo que queda es la ganancia, y sobre eso corren los porcentajes.
 */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { listProducts } from '../api/products'
import { createShare, listShares } from '../api/profit'
import {
  deleteCostVersion,
  listCostParts,
  saveCostVersion,
  versionesDe,
} from '../api/productCosts'
import { useAsync } from '../lib/useAsync'
import { formatDate, formatPesos } from '../lib/format'
import {
  Async,
  Badge,
  Button,
  Card,
  Empty,
  ErrorNote,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Table,
  Td,
  Th,
} from '../components/ui'

const NUEVA_PERSONA = '__nueva__'

/** El 1º del mes en curso: lo natural es que un costo nuevo valga para el mes entero. */
function primeroDelMes() {
  const hoy = new Date()
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-01`
}

function VersionModal({ producto, version, shares: sharesIniciales, onClose, onSaved }) {
  /* Las partes se copian acá porque se puede agregar una mientras el formulario
     está abierto. Recargar la pantalla para verla cerraría el formulario y se
     perdería lo que se estaba escribiendo. */
  const [shares, setShares] = useState(sharesIniciales)
  /*
    Se arranca de la versión vigente: cambiar el costo casi siempre es mover un
    número, no volver a escribir la lista. Y con la fecha del mes en curso, no
    la de la versión vieja: guardarla con la misma fecha reescribiría las ventas
    de los meses en que valía la anterior.
  */
  const [desde, setDesde] = useState(primeroDelMes)
  const [filas, setFilas] = useState(() =>
    version?.partes.length
      ? version.partes.map((parte) => ({
          concepto: parte.concepto,
          monto: String(Number(parte.monto)),
          share_id: parte.share_id ?? '',
        }))
      : [
          { concepto: 'Material', monto: '', share_id: '' },
          { concepto: 'Fabricación', monto: '', share_id: '' },
        ],
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  /* A quién se le puede pagar: las partes activas, menos la reinversión, que
     no es una persona y no cobra. */
  const personas = shares.filter((share) => share.activo && !share.es_reinversion)

  const cambiar = (i, key, valor) =>
    setFilas((prev) => prev.map((fila, j) => (j === i ? { ...fila, [key]: valor } : fila)))

  /*
    Seba no tenía porcentaje y por eso no estaba en el reparto. Se lo puede
    sumar desde acá, con 0%: cobra sólo lo que fabrica. Sin esta salida habría
    que ir a Rentabilidad, crear la parte y volver a empezar este formulario.
  */
  const elegirPersona = async (i, valor) => {
    if (valor !== NUEVA_PERSONA) {
      cambiar(i, 'share_id', valor)
      return
    }
    const nombre = window.prompt('¿Cómo se llama? Entra al reparto con 0%: cobra sólo esto.')
    if (!nombre?.trim()) return
    try {
      const nueva = await createShare({
        nombre: nombre.trim(),
        porcentaje: 0,
        orden: shares.length + 1,
      })
      setShares((prev) => [...prev, nueva])
      cambiar(i, 'share_id', nueva.id)
    } catch (err) {
      setError(err.message)
    }
  }

  const total = filas.reduce((sum, fila) => sum + (Number(fila.monto) || 0), 0)
  const repiteFecha = producto.versiones.some((v) => v.desde === desde)

  const guardar = async () => {
    const partes = filas
      .map((fila) => ({ ...fila, concepto: fila.concepto.trim() }))
      .filter((fila) => fila.concepto || fila.monto !== '')

    for (const parte of partes) {
      if (!parte.concepto) {
        setError('Cada fila necesita un concepto.')
        return
      }
      const monto = Number(parte.monto)
      if (parte.monto === '' || !Number.isFinite(monto) || monto < 0) {
        setError(`«${parte.concepto}» necesita un monto por unidad.`)
        return
      }
    }
    if (!desde) {
      setError('Poné desde cuándo vale.')
      return
    }

    setSaving(true)
    setError('')
    try {
      await saveCostVersion(
        producto.id,
        desde,
        partes.map((parte) => ({ ...parte, monto: Number(parte.monto) })),
      )
      onSaved()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <Modal title={`Costo de ${producto.nombre}`} onClose={onClose} wide>
      <div className="space-y-4">
        <Table
          head={
            <>
              <Th>Concepto</Th>
              <Th>A quién se le paga</Th>
              <Th align="right">Por unidad</Th>
              <Th align="right"> </Th>
            </>
          }
        >
          {filas.map((fila, i) => (
            <tr key={i}>
              <Td>
                <Input
                  value={fila.concepto}
                  onChange={(e) => cambiar(i, 'concepto', e.target.value)}
                  placeholder="Material"
                />
              </Td>
              <Td>
                <Select
                  value={fila.share_id}
                  onChange={(e) => elegirPersona(i, e.target.value)}
                >
                  <option value="">Nadie de adentro (un proveedor)</option>
                  {personas.map((share) => (
                    <option key={share.id} value={share.id}>
                      {share.nombre}
                      {Number(share.porcentaje) === 0 ? ' (sin %)' : ` (${share.porcentaje}%)`}
                    </option>
                  ))}
                  <option value={NUEVA_PERSONA}>+ Agregar una persona…</option>
                </Select>
              </Td>
              <Td align="right">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={fila.monto}
                  onChange={(e) => cambiar(i, 'monto', e.target.value)}
                  className="w-32 text-right"
                />
              </Td>
              <Td align="right">
                <button
                  type="button"
                  onClick={() => setFilas((prev) => prev.filter((_, j) => j !== i))}
                  className="text-xs font-semibold text-tapita-600 hover:underline"
                >
                  Quitar
                </button>
              </Td>
            </tr>
          ))}
        </Table>

        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setFilas((prev) => [...prev, { concepto: '', monto: '', share_id: '' }])}
            className="text-sm font-semibold text-celeste-700 hover:underline"
          >
            + Agregar concepto
          </button>
          <p className="text-sm text-grafito-600">
            Costo por unidad: <strong className="font-mono">{formatPesos(total)}</strong>
          </p>
        </div>

        <Field
          label="Vale desde"
          hint={
            repiteFecha
              ? 'Ya hay una versión con esta fecha: se reemplaza. Sirve para corregir un error de carga.'
              : 'Las ventas desde este día usan este costo; las de antes siguen con el anterior. Cambiarlo en un mes que ya pagaste cambia lo que le toca a cada uno ese mes.'
          }
        >
          <Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="w-48" />
        </Field>

        <ErrorNote>{error}</ErrorNote>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" onClick={guardar} disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function Producto({ producto, nombreDe, onCambiar, onBorrar }) {
  const [verHistoria, setVerHistoria] = useState(false)
  const hoy = new Date().toISOString().slice(0, 10)
  /* La vigente es la más nueva que ya empezó a valer. Una con fecha futura se
     muestra arriba, marcada, pero no es la que se está aplicando hoy. */
  const vigente = producto.versiones.find((v) => v.desde <= hoy)
  const futuras = producto.versiones.filter((v) => v.futura)
  const viejas = producto.versiones.filter((v) => v !== vigente && !v.futura)

  const tabla = (version) => (
    <Table
      head={
        <>
          <Th>Concepto</Th>
          <Th>Se le paga a</Th>
          <Th align="right">Por unidad</Th>
        </>
      }
    >
      {version.partes.map((parte) => (
        <tr key={parte.id}>
          <Td className="font-medium text-grafito-700">{parte.concepto}</Td>
          <Td className="text-grafito-600">
            {parte.share_id ? nombreDe(parte.share_id) : (
              <span className="text-grafito-400">Un proveedor</span>
            )}
          </Td>
          <Td align="right" className="font-mono">
            {formatPesos(Number(parte.monto))}
          </Td>
        </tr>
      ))}
      <tr>
        <Td className="font-semibold text-grafito-900">Total</Td>
        <Td> </Td>
        <Td align="right" className="font-mono font-semibold">
          {formatPesos(version.total)}
        </Td>
      </tr>
    </Table>
  )

  return (
    <Card
      title={producto.nombre}
      actions={
        <Button variant="soft" className="px-2.5 py-1.5 text-xs" onClick={() => onCambiar(vigente)}>
          {vigente ? 'Cambiar costo' : 'Cargar costo'}
        </Button>
      }
    >
      {futuras.map((version) => (
        <div key={version.desde} className="border-b border-grafito-100">
          <p className="flex items-center gap-2 px-4 pt-3 text-xs text-grafito-500">
            <Badge tone="info">desde el {formatDate(version.desde)}</Badge>
            Cargado, todavía no se aplica.
            <button
              type="button"
              onClick={() => onBorrar(version)}
              className="font-semibold text-tapita-600 hover:underline"
            >
              Borrar
            </button>
          </p>
          {tabla(version)}
        </div>
      ))}

      {vigente ? (
        <>
          <p className="px-4 pt-3 text-xs text-grafito-500">
            Vigente desde el {formatDate(vigente.desde)}
          </p>
          {tabla(vigente)}
        </>
      ) : (
        <Empty>
          Sin costo cargado. Las ventas de este producto no le descuentan nada a nadie
          y Rentabilidad las marca.
        </Empty>
      )}

      {viejas.length > 0 && (
        <div className="border-t border-grafito-100 px-4 py-2.5">
          <button
            type="button"
            onClick={() => setVerHistoria((v) => !v)}
            className="text-xs font-semibold text-celeste-700 hover:underline"
          >
            {verHistoria ? 'Ocultar' : 'Ver'} los costos anteriores ({viejas.length})
          </button>
          {verHistoria &&
            viejas.map((version) => (
              <div key={version.desde} className="mt-3">
                <p className="text-xs text-grafito-500">Desde el {formatDate(version.desde)}</p>
                {tabla(version)}
              </div>
            ))}
        </div>
      )}
    </Card>
  )
}

export default function ProductCosts() {
  const query = useAsync(
    () => Promise.all([listProducts(), listShares(), listCostParts()]),
    [],
  )
  const [editando, setEditando] = useState(null)

  return (
    <>
      <PageHeader
        title="Costo por producto"
        description="Lo que se descuenta de cada unidad vendida, y a quién se le paga, antes de repartir la ganancia."
      />

      <Async query={query}>
        {([productos, shares, partes]) => {
          const nombreDe = (id) => shares.find((share) => share.id === id)?.nombre ?? 'Parte borrada'
          const fabricados = productos
            .filter((p) => p.se_produce !== false)
            .map((p) => ({ ...p, versiones: versionesDe(p.id, partes) }))

          if (fabricados.length === 0) {
            return (
              <Card>
                <Empty>No hay productos que se fabriquen. Se marcan en Productos.</Empty>
              </Card>
            )
          }

          return (
            <>
              <div className="grid gap-6 lg:grid-cols-2">
                {fabricados.map((producto) => (
                  <Producto
                    key={producto.id}
                    producto={producto}
                    nombreDe={nombreDe}
                    onCambiar={(version) => setEditando({ producto, version })}
                    onBorrar={async (version) => {
                      if (!window.confirm(`¿Borrar el costo desde el ${formatDate(version.desde)}?`)) return
                      await deleteCostVersion(producto.id, version.desde)
                      query.reload()
                    }}
                  />
                ))}
              </div>

              <p className="mt-6 max-w-3xl text-xs leading-relaxed text-grafito-500">
                Cómo se usa: de cada unidad vendida —pedido confirmado en adelante, por
                su fecha— se descuenta el total de su producto y cada concepto se le
                acredita a quien se le paga. Lo que queda es la ganancia, y sobre eso
                corren los porcentajes. Lo de cada uno se ve y se liquida en{' '}
                <Link to="/erp/rentabilidad" className="font-semibold underline underline-offset-2">
                  Rentabilidad
                </Link>
                . Quien cobra sólo por lo que hace, como el que fabrica, va como una
                parte con 0%.
              </p>

              {editando && (
                <VersionModal
                  producto={editando.producto}
                  version={editando.version}
                  shares={shares}
                  onClose={() => setEditando(null)}
                  onSaved={() => {
                    setEditando(null)
                    query.reload()
                  }}
                />
              )}
            </>
          )
        }}
      </Async>
    </>
  )
}
