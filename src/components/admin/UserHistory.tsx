import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { format, parseISO, formatDistanceToNowStrict } from 'date-fns';
import { es } from 'date-fns/locale';
import { CalendarCheck, Tag, Wallet, ExternalLink, Check, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { formatCop } from '@/lib/utils';

/* ─── Tipos (GET /users/:id/historial) ───────────────────────────────── */
interface Resumen {
  miembroDesde: string;
  primerPlan: string | null;
  primeraAsistencia: string | null;
  ultimaAsistencia: string | null;
  totalAsistencias: number;
  totalFaltas: number;
  canceladas: number;
  sinMarcar: number;
  proximas: number;
  planesTomados: number;
  tiposDePlan: number;
  totalPagadoCop: number;
  pagosExitosos: number;
  pendienteCop: number;
  pagosPendientes: number;
}
type Resultado = 'asistio' | 'falto' | 'cancelada' | 'sin_marcar' | 'reservada';
interface Asistencia {
  id: string;
  fecha: string;
  horaInicio: string;
  clase: string;
  trainingNombre: string;
  trainingColor: string | null;
  resultado: Resultado;
}
interface PlanHist {
  id: string;
  planNombre: string;
  trainingNombre: string;
  trainingColor: string | null;
  modalidad: string;
  estado: 'activo' | 'vencido' | 'pausado' | 'cancelado';
  fechaInicio: string;
  fechaFin: string;
  precioCopAplicado: number;
  precioEspecial: boolean;
  notasAdmin: string | null;
  createdAt: string;
  asignadoPor: string | null;
  pagos: number;
  pagado: number;
  pendiente: number;
}
interface PagoHist {
  id: string;
  monto: number;
  metodo: string;
  estado: 'pendiente' | 'exitoso' | 'fallido' | 'reembolsado';
  createdAt: string;
  periodoInicio: string | null;
  periodoFin: string | null;
  notas: string | null;
  comprobanteUrl: string | null;
  referenciaExterna: string | null;
  planNombre: string | null;
  registradoPor: string | null;
  enRevision: boolean;
}
interface Historial {
  resumen: Resumen;
  asistenciasPorMes: { mes: string; asistio: number; falto: number }[];
  asistencias: Asistencia[];
  planes: PlanHist[];
  pagos: PagoHist[];
}

/* ─── Helpers ────────────────────────────────────────────────────────── */
const fDia = (d: string) => format(parseISO(d), "d 'de' MMM yyyy", { locale: es });
const fDiaSemana = (d: string) => format(parseISO(d), "EEE d 'de' MMM yyyy", { locale: es });
const fMes = (m: string) => format(parseISO(m + '-01'), 'MMMM yyyy', { locale: es });
const fHora = (h: string) => h.slice(0, 5);

const CHIP = 'text-[10px] px-2 py-0.5 rounded-full border whitespace-nowrap';
const RESULTADO: Record<Resultado, { label: string; cls: string }> = {
  asistio: { label: 'Asistió', cls: 'bg-green-500/10 text-green-400 border-green-500/20' },
  falto: { label: 'No asistió', cls: 'bg-red-500/10 text-red-400 border-red-500/20' },
  cancelada: { label: 'Cancelada', cls: 'bg-foreground/5 text-muted-foreground border-border' },
  sin_marcar: { label: 'Sin marcar', cls: 'bg-amber-500/10 text-amber-400 border-amber-500/20' },
  reservada: { label: 'Reservada', cls: 'bg-primary/10 text-primary border-primary/30' },
};
const PLAN_ESTADO: Record<PlanHist['estado'], { label: string; cls: string }> = {
  activo: { label: 'Vigente', cls: 'bg-green-500/10 text-green-400 border-green-500/20' },
  vencido: { label: 'Vencido', cls: 'bg-foreground/5 text-muted-foreground border-border' },
  pausado: { label: 'Pausado', cls: 'bg-amber-500/10 text-amber-400 border-amber-500/20' },
  cancelado: { label: 'Anterior', cls: 'bg-foreground/5 text-muted-foreground border-border' },
};
const METODO: Record<string, string> = {
  efectivo: 'Efectivo', transferencia: 'Transferencia', nequi: 'Nequi',
  wompi_card: 'Tarjeta', wompi_nequi: 'Nequi (Wompi)', wompi_pse: 'PSE',
};
function pagoEstado(p: PagoHist): { label: string; cls: string } {
  if (p.estado === 'exitoso') return { label: 'Pagado', cls: 'bg-green-500/10 text-green-400 border-green-500/20' };
  if (p.estado === 'pendiente' && p.enRevision) return { label: 'En revisión', cls: 'bg-primary/10 text-primary border-primary/30' };
  if (p.estado === 'pendiente') return { label: 'Pendiente', cls: 'bg-amber-500/10 text-amber-400 border-amber-500/20' };
  if (p.estado === 'reembolsado') return { label: 'Reembolsado', cls: 'bg-foreground/5 text-muted-foreground border-border' };
  return { label: 'Fallido', cls: 'bg-red-500/10 text-red-400 border-red-500/20' };
}

function Dato({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-background border border-border p-3 min-w-0">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="text-sm font-bold mt-0.5 truncate">{value}</p>
      {sub && <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{sub}</p>}
    </div>
  );
}

function Vacio({ children }: { children: string }) {
  return <p className="text-sm text-muted-foreground italic py-4 text-center">{children}</p>;
}

const PAGE = 15;

/* ─── Pestañas ───────────────────────────────────────────────────────── */
function TabAsistencias({ h, userId, canMark }: { h: Historial; userId: string; canMark: boolean }) {
  const qc = useQueryClient();
  const [filtro, setFiltro] = useState<'todas' | Resultado>('todas');
  const [limite, setLimite] = useState(PAGE);
  // Fila ya marcada que el super admin abrió para corregir
  const [corrigiendo, setCorrigiendo] = useState<string | null>(null);

  // Marcar (o corregir) la asistencia de una clase ya pasada. Solo super admin:
  // el backend rechaza a los coaches fuera de su ventana de marcación.
  const marcar = useMutation({
    mutationFn: (v: { bookingId: string; presente: boolean }) => api.post('/attendance/mark', v),
    onSuccess: (_d, v) => {
      toast.success(v.presente ? 'Asistencia marcada' : 'Marcado como no asistió');
      setCorrigiendo(null);
      qc.invalidateQueries({ queryKey: ['user-historial', userId] });
      qc.invalidateQueries({ queryKey: ['user-scoring', userId] });
    },
    onError: (e) => toast.error(
      e instanceof ApiError && e.status === 403 ? 'Solo el super admin puede marcar asistencias desde el perfil.'
        : 'No se pudo marcar la asistencia',
    ),
  });
  const r = h.resumen;
  const marcadas = r.totalAsistencias + r.totalFaltas;
  const pct = marcadas ? Math.round((r.totalAsistencias / marcadas) * 100) : null;
  const lista = filtro === 'todas' ? h.asistencias : h.asistencias.filter((a) => a.resultado === filtro);

  const filtros: { key: 'todas' | Resultado; label: string; n: number }[] = [
    { key: 'todas', label: 'Todas', n: h.asistencias.length },
    { key: 'asistio', label: 'Asistió', n: r.totalAsistencias },
    { key: 'falto', label: 'No asistió', n: r.totalFaltas },
    { key: 'cancelada', label: 'Canceladas', n: r.canceladas },
    { key: 'sin_marcar', label: 'Sin marcar', n: r.sinMarcar },
    { key: 'reservada', label: 'Próximas', n: r.proximas },
  ].filter((f) => f.key === 'todas' || f.n > 0) as { key: 'todas' | Resultado; label: string; n: number }[];

  if (!h.asistencias.length) return <Vacio>Aún no tiene reservas ni asistencias.</Vacio>;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <Dato label="Asistencias" value={String(r.totalAsistencias)} sub={pct !== null ? `${pct}% asistencia` : undefined} />
        <Dato label="No asistió" value={String(r.totalFaltas)} />
        <Dato label="Última vez" value={r.ultimaAsistencia ? format(parseISO(r.ultimaAsistencia), "d MMM yy", { locale: es }) : '—'} />
      </div>

      {h.asistenciasPorMes.length > 0 && (
        <div>
          <p className="text-xs text-muted-foreground mb-1.5">Por mes</p>
          <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
            {h.asistenciasPorMes.map((m) => (
              <div key={m.mes} className="flex items-center gap-2 px-3 py-2 text-sm bg-background">
                <span className="first-letter:uppercase flex-1">{fMes(m.mes)}</span>
                <span className="text-green-400 font-semibold tabular-nums">{m.asistio} asist.</span>
                {m.falto > 0 && <span className="text-red-400 text-xs tabular-nums">{m.falto} falta{m.falto === 1 ? '' : 's'}</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <p className="text-xs text-muted-foreground mb-1.5">Detalle por clase</p>
        <div className="flex gap-1.5 overflow-x-auto pb-1.5 -mx-1 px-1">
          {filtros.map((f) => (
            <button
              key={f.key}
              onClick={() => { setFiltro(f.key); setLimite(PAGE); }}
              className={`shrink-0 px-2.5 h-7 rounded-full border text-[11px] font-medium transition-colors ${
                filtro === f.key ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              {f.label} · {f.n}
            </button>
          ))}
        </div>
        {canMark && r.sinMarcar > 0 && (
          <p className="text-xs text-amber-400 mb-1.5">
            {r.sinMarcar === 1 ? 'Hay 1 clase sin marcar.' : `Hay ${r.sinMarcar} clases sin marcar.`} Puedes marcarlas aquí.
          </p>
        )}
        <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
          {lista.slice(0, limite).map((a) => {
            const marcada = a.resultado === 'asistio' || a.resultado === 'falto';
            const editable = canMark && (a.resultado === 'sin_marcar' || (marcada && corrigiendo === a.id));
            const guardando = marcar.isPending && marcar.variables?.bookingId === a.id;
            return (
              <div key={a.id} className="px-3 py-2 bg-background">
                <div className="flex items-center gap-2.5">
                  <div className="w-1 self-stretch rounded-full shrink-0" style={{ backgroundColor: a.trainingColor || '#3DC4DB' }} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{a.clase}</p>
                    <p className="text-xs text-muted-foreground first-letter:uppercase">{fDiaSemana(a.fecha)} · {fHora(a.horaInicio)}</p>
                  </div>
                  {canMark && marcada ? (
                    <button
                      type="button"
                      title="Corregir asistencia"
                      onClick={() => setCorrigiendo(corrigiendo === a.id ? null : a.id)}
                      className={`${CHIP} ${RESULTADO[a.resultado].cls} hover:brightness-125 transition`}
                    >
                      {RESULTADO[a.resultado].label}
                    </button>
                  ) : (
                    <span className={`${CHIP} ${RESULTADO[a.resultado].cls}`}>{RESULTADO[a.resultado].label}</span>
                  )}
                </div>
                {editable && (
                  <div className="flex items-center justify-end gap-1.5 mt-2">
                    {marcada && <span className="text-[11px] text-muted-foreground mr-auto pl-3.5">Corregir:</span>}
                    <button
                      type="button"
                      disabled={guardando || a.resultado === 'asistio'}
                      onClick={() => marcar.mutate({ bookingId: a.id, presente: true })}
                      className="h-8 px-3 rounded-lg border border-green-500/30 bg-green-500/10 text-green-400 text-xs font-semibold flex items-center gap-1 hover:bg-green-500/20 transition-colors disabled:opacity-40"
                    >
                      <Check size={13} /> Asistió
                    </button>
                    <button
                      type="button"
                      disabled={guardando || a.resultado === 'falto'}
                      onClick={() => marcar.mutate({ bookingId: a.id, presente: false })}
                      className="h-8 px-3 rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 text-xs font-semibold flex items-center gap-1 hover:bg-red-500/20 transition-colors disabled:opacity-40"
                    >
                      <X size={13} /> No asistió
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {lista.length > limite && (
          <button onClick={() => setLimite((n) => n + PAGE * 2)} className="w-full mt-2 h-9 rounded-xl border border-border text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">
            Ver más ({lista.length - limite} restantes)
          </button>
        )}
      </div>
    </div>
  );
}

function TabPlanes({ h }: { h: Historial }) {
  if (!h.planes.length) return <Vacio>Nunca se le ha asignado un plan.</Vacio>;
  const r = h.resumen;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <Dato label="Planes tomados" value={String(r.planesTomados)} />
        <Dato label="Tipos distintos" value={String(r.tiposDePlan)} />
        <Dato label="Primer plan" value={r.primerPlan ? format(parseISO(r.primerPlan), "d MMM yy", { locale: es }) : '—'} />
      </div>
      <div className="space-y-2">
        {h.planes.map((p) => (
          <div key={p.id} className="rounded-xl bg-background border border-border p-3">
            <div className="flex items-start gap-2">
              <div className="w-1 self-stretch rounded-full shrink-0" style={{ backgroundColor: p.trainingColor || '#3DC4DB' }} />
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-sm truncate">{p.planNombre}</p>
                  <span className={`${CHIP} ${PLAN_ESTADO[p.estado].cls}`}>{PLAN_ESTADO[p.estado].label}</span>
                </div>
                <p className="text-xs text-muted-foreground capitalize">{p.trainingNombre} · {p.modalidad}</p>
                <p className="text-xs mt-1.5">{fDia(p.fechaInicio)} – {fDia(p.fechaFin)}</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-muted-foreground">
                  <span>Precio: <span className="text-foreground font-medium">{formatCop(p.precioCopAplicado)}</span>{p.precioEspecial && ' (especial)'}</span>
                  <span>Pagos: <span className="text-foreground font-medium">{p.pagos}</span>{p.pagos > 0 && ` · ${formatCop(p.pagado)}`}</span>
                  {p.pendiente > 0 && <span className="text-amber-400">Debe {formatCop(p.pendiente)}</span>}
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">
                  Asignado el {fDia(p.createdAt.slice(0, 10))}{p.asignadoPor ? ` por ${p.asignadoPor}` : ''}
                </p>
                {p.notasAdmin && <p className="text-xs text-muted-foreground mt-1 italic">“{p.notasAdmin}”</p>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TabPagos({ h }: { h: Historial }) {
  const [limite, setLimite] = useState(PAGE);
  if (!h.pagos.length) return <Vacio>No tiene pagos registrados.</Vacio>;
  const r = h.resumen;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <Dato label="Total pagado" value={formatCop(r.totalPagadoCop)} sub={`${r.pagosExitosos} pago${r.pagosExitosos === 1 ? '' : 's'}`} />
        <Dato label="Pendiente" value={formatCop(r.pendienteCop)} sub={r.pagosPendientes ? `${r.pagosPendientes} cargo${r.pagosPendientes === 1 ? '' : 's'}` : 'Al día'} />
        <Dato label="Último pago" value={(() => { const u = h.pagos.find((p) => p.estado === 'exitoso'); return u ? format(parseISO(u.createdAt), 'd MMM yy', { locale: es }) : '—'; })()} />
      </div>
      <div className="space-y-2">
        {h.pagos.slice(0, limite).map((p) => {
          const est = pagoEstado(p);
          return (
            <div key={p.id} className="rounded-xl bg-background border border-border p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-base font-bold tabular-nums">{formatCop(p.monto)}</p>
                  <p className="text-xs text-muted-foreground truncate">{p.planNombre ?? 'Sin plan asociado'}</p>
                </div>
                <span className={`${CHIP} ${est.cls}`}>{est.label}</span>
              </div>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                <dt className="text-muted-foreground">Registrado</dt>
                <dd>{format(parseISO(p.createdAt), "d 'de' MMM yyyy, h:mm a", { locale: es })}</dd>
                {p.periodoInicio && p.periodoFin && (
                  <>
                    <dt className="text-muted-foreground">Periodo</dt>
                    <dd>{fDia(p.periodoInicio)} – {fDia(p.periodoFin)}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Medio</dt>
                <dd>{METODO[p.metodo] ?? p.metodo}{p.estado === 'pendiente' && !p.enRevision ? ' (por definir)' : ''}</dd>
                {p.notas && (
                  <>
                    <dt className="text-muted-foreground">Concepto</dt>
                    <dd>{p.notas}</dd>
                  </>
                )}
                {p.registradoPor && (
                  <>
                    <dt className="text-muted-foreground">Registró</dt>
                    <dd>{p.registradoPor}</dd>
                  </>
                )}
                {p.referenciaExterna && (
                  <>
                    <dt className="text-muted-foreground">Referencia</dt>
                    <dd className="truncate">{p.referenciaExterna}</dd>
                  </>
                )}
              </dl>
              {p.comprobanteUrl && (
                <a href={p.comprobanteUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                  <ExternalLink size={12} /> Ver comprobante
                </a>
              )}
            </div>
          );
        })}
      </div>
      {h.pagos.length > limite && (
        <button onClick={() => setLimite((n) => n + PAGE * 2)} className="w-full h-9 rounded-xl border border-border text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">
          Ver más ({h.pagos.length - limite} restantes)
        </button>
      )}
    </div>
  );
}

/* ─── Sección de historial de la ficha ───────────────────────────────── */
type Tab = 'asistencias' | 'planes' | 'pagos';

export function UserHistory({ userId, canMark = false }: { userId: string; canMark?: boolean }) {
  const [tab, setTab] = useState<Tab>('asistencias');
  const { data, isLoading, isError } = useQuery({
    queryKey: ['user-historial', userId],
    queryFn: () => api.get<Historial>(`/users/${userId}/historial`),
  });

  const tabs: { key: Tab; label: string; icon: typeof Tag; n?: number }[] = [
    { key: 'asistencias', label: 'Asistencias', icon: CalendarCheck, n: data?.resumen.totalAsistencias },
    { key: 'planes', label: 'Planes', icon: Tag, n: data?.resumen.planesTomados },
    { key: 'pagos', label: 'Pagos', icon: Wallet, n: data?.pagos.length },
  ];

  return (
    <div className="rounded-2xl bg-card border border-border p-4 space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Historial</p>

      {isLoading ? (
        <div className="space-y-2">
          <div className="h-14 rounded-xl bg-background animate-pulse" />
          <div className="h-24 rounded-xl bg-background animate-pulse" />
        </div>
      ) : isError || !data ? (
        <p className="text-sm text-muted-foreground">No se pudo cargar el historial.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Dato
              label="Inscrito desde"
              value={fDia(data.resumen.miembroDesde.slice(0, 10))}
              sub={`Hace ${formatDistanceToNowStrict(parseISO(data.resumen.miembroDesde), { locale: es })}`}
            />
            <Dato
              label="Veces que ha asistido"
              value={String(data.resumen.totalAsistencias)}
              sub={data.resumen.primeraAsistencia ? `Primera vez: ${fDia(data.resumen.primeraAsistencia)}` : 'Aún no asiste'}
            />
          </div>

          <div className="flex rounded-xl bg-background border border-border p-0.5">
            {tabs.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`flex-1 h-9 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  tab === t.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <t.icon size={13} />
                {t.label}
                {t.n !== undefined && <span className="tabular-nums opacity-80">{t.n}</span>}
              </button>
            ))}
          </div>

          {tab === 'asistencias' && <TabAsistencias h={data} userId={userId} canMark={canMark} />}
          {tab === 'planes' && <TabPlanes h={data} />}
          {tab === 'pagos' && <TabPagos h={data} />}
        </>
      )}
    </div>
  );
}
