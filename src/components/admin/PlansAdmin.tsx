import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { Pencil, Trash2, X, Plus, CalendarClock } from 'lucide-react';
import { format, parseISO, addMonths, startOfMonth } from 'date-fns';
import { es } from 'date-fns/locale';
import { api, ApiError } from '@/lib/api';
import { useUiAction } from '@/lib/ui-actions';
import { Card, StatCard } from '@/components/shared/Card';
import { Button } from '@/components/shared/Button';
import { formatCop } from '@/lib/utils';
import Swal from 'sweetalert2';

/* ─── Types ─────────────────────────────────────────────────────────── */
interface TrainingType {
  id: string;
  nombre: string;
  slug: string;
  colorHex: string;
}

interface PlanType {
  id: string;
  nombre: string;
  modalidad: 'individual' | 'pareja' | 'amigos';
  precioBaseCop: number;
  trainingSlug: string;
  trainingNombre: string;
  trainingColor: string;
  trainingTypeId: string;
  activo: boolean;
  duracionDias?: number;
  descripcion?: string;
  // Precios con vigencia: precioBaseCop es el vigente hoy
  precioVigenteDesde?: string | null;
  precioProximo?: { precio: number; desde: string } | null;
}

interface PrecioHist {
  id: string;
  precioCop: number;
  vigenteDesde: string;
  creadoPor: string | null;
}

/* ─── Helpers ────────────────────────────────────────────────────────── */
// formatCop ahora vive en @/lib/utils (antes redefinido localmente)

const MODALIDAD_STYLES: Record<PlanType['modalidad'], string> = {
  individual: 'bg-primary/10 text-primary border-primary/30',
  pareja: 'bg-pink-500/10 text-pink-400 border-pink-500/20',
  amigos: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
};

const MODALIDAD_LABEL: Record<PlanType['modalidad'], string> = {
  individual: 'Individual',
  pareja: 'Pareja',
  amigos: 'Amigos',
};

const hoyLocal = () => format(new Date(), 'yyyy-MM-dd');
const fmtFecha = (d: string) => format(parseISO(d), "d 'de' MMM yyyy", { locale: es });
const INPUT = 'mt-1 w-full h-11 px-4 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm';

/* ─── Historial de precios de un plan (dentro del modal de edición) ──── */
function PriceHistory({ planId, onChanged }: { planId: string; onChanged: () => void }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['plan-precios', planId],
    queryFn: () => api.get<{ precios: PrecioHist[]; hoy: string }>(`/plans/types/${planId}/precios`),
  });
  const quitar = useMutation({
    mutationFn: (priceId: string) => api.delete(`/plans/types/${planId}/precios/${priceId}`),
    onSuccess: () => {
      toast.success('Precio programado eliminado');
      qc.invalidateQueries({ queryKey: ['plan-precios', planId] });
      onChanged();
    },
    onError: () => toast.error('No se pudo quitar ese precio'),
  });

  const precios = data?.precios ?? [];
  const hoy = data?.hoy ?? hoyLocal();
  // El vigente es el más reciente con fecha <= hoy (la lista viene de más nuevo a más viejo)
  const vigenteId = precios.find((p) => p.vigenteDesde <= hoy)?.id ?? precios[precios.length - 1]?.id;

  if (isLoading) return <div className="h-12 rounded-xl bg-background animate-pulse" />;
  if (!precios.length) return null;

  return (
    <div>
      <p className="text-xs text-muted-foreground mb-1.5">Historial de precios</p>
      <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
        {precios.map((p) => {
          const futuro = p.vigenteDesde > hoy;
          const vigente = p.id === vigenteId;
          return (
            <div key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm bg-background">
              <span className="font-semibold tabular-nums">{formatCop(p.precioCop)}</span>
              <span className="text-xs text-muted-foreground">desde {fmtFecha(p.vigenteDesde)}</span>
              <span className="ml-auto flex items-center gap-1.5">
                {futuro && <span className="text-[10px] px-2 py-0.5 rounded-full border bg-amber-500/10 text-amber-400 border-amber-500/20">Programado</span>}
                {vigente && <span className="text-[10px] px-2 py-0.5 rounded-full border bg-green-500/10 text-green-400 border-green-500/20">Vigente</span>}
                {!futuro && !vigente && <span className="text-[10px] text-muted-foreground">Anterior</span>}
                {futuro && precios.length > 1 && (
                  <button
                    type="button"
                    title="Quitar precio programado"
                    onClick={() => quitar.mutate(p.id)}
                    disabled={quitar.isPending}
                    className="size-6 rounded-md text-red-400/70 hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center disabled:opacity-50"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ─── Programar cambio de precios (varios planes, una fecha) ─────────── */
function TarifasModal({ plans, onClose, onSuccess }: { plans: PlanType[]; onClose: () => void; onSuccess: () => void }) {
  const hoy = hoyLocal();
  // Por defecto: el día 1 del mes siguiente (p. ej. 1 de enero para las tarifas del año nuevo)
  const [fecha, setFecha] = useState(format(startOfMonth(addMonths(new Date(), 1)), 'yyyy-MM-dd'));
  const activos = plans.filter((p) => p.activo);
  // Si ya había un precio programado para esa misma fecha, se precarga para poder corregirlo
  const [nuevos, setNuevos] = useState<Record<string, string>>(() =>
    Object.fromEntries(activos.filter((p) => p.precioProximo).map((p) => [p.id, String(p.precioProximo!.precio)])),
  );

  const cambios = activos
    .map((p) => ({ planTypeId: p.id, precioCop: Number(nuevos[p.id] ?? 0), actual: p.precioBaseCop, prog: p.precioProximo }))
    .filter((c) => c.precioCop > 0 && !(c.precioCop === c.actual && !c.prog));
  const fechaValida = !!fecha && fecha >= hoy;

  const save = useMutation({
    mutationFn: () => api.post('/plans/precios/programar', {
      vigenteDesde: fecha,
      precios: cambios.map(({ planTypeId, precioCop }) => ({ planTypeId, precioCop })),
    }),
    onSuccess: () => {
      toast.success(fecha === hoy
        ? `Precios actualizados (${cambios.length})`
        : `${cambios.length} precio${cambios.length === 1 ? '' : 's'} programado${cambios.length === 1 ? '' : 's'} desde el ${fmtFecha(fecha)}`);
      onSuccess();
    },
    onError: () => toast.error('No se pudieron programar los precios'),
  });

  const grupos = activos.reduce<Record<string, PlanType[]>>((acc, p) => {
    (acc[p.trainingNombre] ??= []).push(p);
    return acc;
  }, {});

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end md:items-center justify-center" onClick={onClose}>
      <div className="w-full max-w-lg bg-card border-t md:border border-border md:rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Cambio de precios</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        <p className="text-xs text-muted-foreground">
          Los precios nuevos empiezan a regir en la fecha que elijas. Los pagos ya registrados y los periodos ya cobrados
          no cambian: quien pagó con la tarifa anterior no queda debiendo nada.
        </p>

        <div>
          <label className="text-xs text-muted-foreground">Rigen desde</label>
          <input type="date" value={fecha} min={hoy} onChange={(e) => setFecha(e.target.value)} className={INPUT} />
          {!fechaValida && <p className="text-xs text-red-400 mt-1">La fecha debe ser hoy o una fecha futura.</p>}
        </div>

        <div className="space-y-4">
          {Object.entries(grupos).map(([training, gp]) => (
            <div key={training}>
              <div className="flex items-center gap-2 mb-2">
                <div className="size-2 rounded-full" style={{ backgroundColor: gp[0].trainingColor || '#3DC4DB' }} />
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{training}</p>
              </div>
              <div className="space-y-2">
                {gp.map((p) => (
                  <div key={p.id} className="flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{p.nombre}</p>
                      <p className="text-xs text-muted-foreground">Hoy: {formatCop(p.precioBaseCop)}</p>
                    </div>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      placeholder="Sin cambio"
                      value={nuevos[p.id] ?? ''}
                      onChange={(e) => setNuevos({ ...nuevos, [p.id]: e.target.value })}
                      className="w-32 h-10 px-3 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm text-right tabular-nums"
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <p className="text-xs text-muted-foreground">Deja vacío el plan que no cambia de precio.</p>

        <div className="flex gap-2 pt-1">
          <Button variant="outline" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button className="flex-1" loading={save.isPending} disabled={!cambios.length || !fechaValida} onClick={() => save.mutate()}>
            {cambios.length ? `Programar ${cambios.length} precio${cambios.length === 1 ? '' : 's'}` : 'Programar precios'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ─── Plan Form Modal ────────────────────────────────────────────────── */
function PlanFormModal({
  plan,
  trainingTypes,
  onClose,
  onSuccess,
}: {
  plan?: PlanType;
  trainingTypes: TrainingType[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const isEdit = !!plan;
  const qc = useQueryClient();
  const [form, setForm] = useState({
    nombre: plan?.nombre ?? '',
    modalidad: plan?.modalidad ?? 'individual' as PlanType['modalidad'],
    precioBaseCop: plan?.precioBaseCop ?? 0,
    trainingTypeId: plan?.trainingTypeId ?? (trainingTypes[0]?.id ?? ''),
    duracionDias: plan?.duracionDias ?? 30,
    descripcion: plan?.descripcion ?? '',
    activo: plan?.activo ?? true,
  });
  // Edición: el precio no se sobrescribe; se registra uno nuevo con fecha de vigencia
  const hoy = hoyLocal();
  const [nuevoPrecio, setNuevoPrecio] = useState('');
  const [rigeDesde, setRigeDesde] = useState(hoy);
  const cambiaPrecio = isEdit && Number(nuevoPrecio) > 0;
  const fechaValida = !cambiaPrecio || (!!rigeDesde && rigeDesde >= hoy);

  const save = useMutation({
    mutationFn: async () => {
      const base = {
        nombre: form.nombre,
        modalidad: form.modalidad,
        trainingTypeId: form.trainingTypeId,
        duracionDias: Number(form.duracionDias),
        descripcion: form.descripcion || undefined,
        activo: form.activo,
      };
      if (!isEdit) return api.post('/plans/types', { ...base, precioBaseCop: Number(form.precioBaseCop) });
      await api.patch(`/plans/types/${plan!.id}`, base);
      if (cambiaPrecio) {
        await api.post(`/plans/types/${plan!.id}/precios`, { precioCop: Number(nuevoPrecio), vigenteDesde: rigeDesde });
      }
    },
    onSuccess: () => {
      toast.success(
        !isEdit ? 'Plan creado'
          : cambiaPrecio && rigeDesde > hoy ? `Plan actualizado. Nuevo precio desde el ${fmtFecha(rigeDesde)}`
          : 'Plan actualizado',
      );
      qc.invalidateQueries({ queryKey: ['plan-precios'] });
      onSuccess();
    },
    onError: (e) => toast.error(
      e instanceof ApiError && e.status === 400
        ? 'Revisa los datos: nombre (mínimo 2 letras), precio mayor a 0 y duración entre 1 y 365 días.'
        : 'No se pudo guardar el plan',
    ),
  });

  // Crear una categoría (tipo de entrenamiento) sin salir del form del plan.
  // Sugiere un color que no esté usado por otra categoría.
  async function crearCategoria() {
    const usados = trainingTypes.map((t) => (t.colorHex ?? '').toLowerCase());
    const paleta = ['#A78BFA', '#F472B6', '#38BDF8', '#F87171', '#34D399', '#E879F9', '#FACC15', '#FB923C'];
    const sugerido = paleta.find((p) => !usados.includes(p.toLowerCase())) ?? paleta[0];

    const { value } = await Swal.fire<{ nombre: string; color: string }>({
      title: 'Nueva categoría',
      html: `
        <input id="cat-nombre" placeholder="Nombre (ej: Yoga, Boxeo…)" maxlength="100"
          style="width:100%;height:44px;padding:0 14px;border-radius:12px;background:#0a0a0c;border:1px solid rgba(255,255,255,0.12);color:#f8f8f8;font-size:14px;outline:none;box-sizing:border-box;" />
        <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:12px;font-size:13px;color:#9ca3af;">
          Color de la categoría
          <input type="color" id="cat-color" value="${sugerido}" style="width:52px;height:34px;border:none;background:none;cursor:pointer;" />
        </label>`,
      focusConfirm: false,
      showCancelButton: true,
      confirmButtonText: 'Crear categoría',
      cancelButtonText: 'Cancelar',
      background: '#0f0f11', color: '#f8f8f8',
      confirmButtonColor: '#3DC4DB', cancelButtonColor: '#2a2a2f',
      customClass: { popup: 'rounded-2xl border border-white/10', confirmButton: 'rounded-xl font-semibold', cancelButton: 'rounded-xl font-semibold' },
      reverseButtons: true,
      preConfirm: () => {
        const nombre = (document.getElementById('cat-nombre') as HTMLInputElement).value.trim();
        const color = (document.getElementById('cat-color') as HTMLInputElement).value;
        if (!nombre) {
          Swal.showValidationMessage('El nombre es obligatorio');
          return false;
        }
        return { nombre, color };
      },
    });
    if (!value) return;

    try {
      const { trainingType } = await api.post<{ trainingType: TrainingType }>('/classes/training-types', {
        nombre: value.nombre,
        colorHex: value.color,
      });
      await qc.invalidateQueries({ queryKey: ['training-types'] });
      setForm((f) => ({ ...f, trainingTypeId: trainingType.id }));
      toast.success(`Categoría "${trainingType.nombre}" creada`);
    } catch (e: unknown) {
      toast.error(
        (e as { message?: string })?.message === 'color_en_uso'
          ? 'Ese color ya lo usa otra categoría — elige uno distinto.'
          : 'No se pudo crear la categoría.',
      );
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end md:items-center justify-center" onClick={onClose}>
      <div className="w-full max-w-md bg-card border-t md:border border-border md:rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">{isEdit ? 'Editar plan' : 'Nuevo plan'}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        <div>
          <label className="text-xs text-muted-foreground">Nombre del plan</label>
          <input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })}
            className="mt-1 w-full h-11 px-4 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm" />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted-foreground">Modalidad</label>
            <select value={form.modalidad} onChange={(e) => setForm({ ...form, modalidad: e.target.value as PlanType['modalidad'] })}
              className="mt-1 w-full h-11 px-3 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm">
              <option value="individual">Individual</option>
              <option value="pareja">Pareja</option>
              <option value="amigos">Amigos</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Duración (días)</label>
            <input type="number" value={form.duracionDias} onChange={(e) => setForm({ ...form, duracionDias: Number(e.target.value) })}
              className="mt-1 w-full h-11 px-4 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm" />
          </div>
        </div>

        {!isEdit ? (
          <div>
            <label className="text-xs text-muted-foreground">Precio (COP)</label>
            <input type="number" value={form.precioBaseCop} onChange={(e) => setForm({ ...form, precioBaseCop: Number(e.target.value) })}
              className={INPUT} />
          </div>
        ) : (
          <div className="rounded-xl border border-border p-3 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs text-muted-foreground">Precio vigente</span>
              <span className="text-base font-bold tabular-nums">{formatCop(plan!.precioBaseCop)}</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground">Nuevo precio (COP)</label>
                <input type="number" inputMode="numeric" min={0} placeholder="Sin cambio" value={nuevoPrecio}
                  onChange={(e) => setNuevoPrecio(e.target.value)} className={INPUT} />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">Rige desde</label>
                <input type="date" min={hoy} value={rigeDesde} disabled={!cambiaPrecio}
                  onChange={(e) => setRigeDesde(e.target.value)} className={`${INPUT} disabled:opacity-50`} />
              </div>
            </div>
            {!fechaValida && <p className="text-xs text-red-400">La fecha debe ser hoy o una fecha futura.</p>}
            <p className="text-xs text-muted-foreground">
              Los pagos ya registrados no cambian. El precio nuevo aplica a asignaciones y renovaciones desde esa fecha.
            </p>
            <PriceHistory planId={plan!.id} onChanged={() => qc.invalidateQueries({ queryKey: ['plan-types'] })} />
          </div>
        )}

        <div>
          <div className="flex items-center justify-between">
            <label className="text-xs text-muted-foreground">Categoría (tipo de entrenamiento)</label>
            <button
              type="button"
              onClick={crearCategoria}
              className="flex items-center gap-1 text-[11px] font-semibold text-primary hover:text-primary/80 transition-colors"
            >
              <Plus size={12} /> Nueva
            </button>
          </div>
          <select value={form.trainingTypeId} onChange={(e) => setForm({ ...form, trainingTypeId: e.target.value })}
            className="mt-1 w-full h-11 px-3 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm">
            {trainingTypes.map((t) => (
              <option key={t.id} value={t.id}>{t.nombre}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-xs text-muted-foreground">Descripción (opcional)</label>
          <textarea value={form.descripcion} onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
            rows={2} className="mt-1 w-full px-4 py-3 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm resize-none" />
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.activo} onChange={(e) => setForm({ ...form, activo: e.target.checked })} />
          Plan activo (visible para asignación)
        </label>

        <div className="flex gap-2 pt-1">
          <Button variant="outline" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button className="flex-1" loading={save.isPending} disabled={!fechaValida} onClick={() => save.mutate()}>
            {isEdit ? 'Guardar cambios' : 'Crear plan'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ─── Plan Card ─────────────────────────────────────────────────────── */
function PlanCard({ plan, trainingTypes, onEdit, onRefetch }: { plan: PlanType; trainingTypes: TrainingType[]; onEdit: () => void; onRefetch: () => void }) {
  const qc = useQueryClient();

  const toggle = useMutation({
    mutationFn: () => api.patch(`/plans/types/${plan.id}`, { activo: !plan.activo }),
    onSuccess: () => {
      toast.success(plan.activo ? `"${plan.nombre}" desactivado` : `"${plan.nombre}" activado`);
      onRefetch();
    },
    onError: () => toast.error('No se pudo actualizar el plan.'),
  });

  async function handleDelete() {
    const result = await Swal.fire({
      title: `¿Eliminar "${plan.nombre}"?`,
      text: 'Si el plan ya tiene usuarios o pagos, se archiva y su historial se conserva. Si nunca se usó, se borra del todo.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
      background: '#0f0f11',
      color: '#f8f8f8',
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#2a2a2f',
      customClass: { popup: 'rounded-2xl border border-white/10', confirmButton: 'rounded-xl font-semibold', cancelButton: 'rounded-xl font-semibold' },
      reverseButtons: true,
    });
    if (!result.isConfirmed) return;
    try {
      const r = await api.delete<{ eliminado?: boolean; archivado?: boolean; planesAsignados?: number }>(`/plans/types/${plan.id}`);
      toast.success(r.archivado
        ? `Plan archivado: ya no se puede asignar. Se conserva el historial de sus ${r.planesAsignados} asignaciones.`
        : 'Plan eliminado');
      onRefetch();
    } catch {
      toast.error('No se pudo eliminar el plan');
    }
  }

  return (
    <Card className={plan.activo ? '' : 'opacity-60'}>
      <div className="flex items-start gap-3">
        <div className="size-3 rounded-full shrink-0 mt-1.5" style={{ backgroundColor: plan.trainingColor || '#3DC4DB' }} />
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-sm">{plan.nombre}</p>
              <p className="text-xs text-muted-foreground">{plan.trainingNombre}</p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button onClick={onEdit} className="size-7 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center transition-colors">
                <Pencil size={12} />
              </button>
              <button onClick={handleDelete} className="size-7 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 flex items-center justify-center transition-colors">
                <Trash2 size={12} />
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            <span className={`text-[10px] px-2 py-0.5 rounded-full border ${MODALIDAD_STYLES[plan.modalidad]}`}>
              {MODALIDAD_LABEL[plan.modalidad]}
            </span>
            <span className="text-[10px] text-muted-foreground border border-border rounded-full px-2 py-0.5">
              {formatCop(plan.precioBaseCop)}
            </span>
            {plan.precioProximo && (
              <span className="text-[10px] px-2 py-0.5 rounded-full border bg-amber-500/10 text-amber-400 border-amber-500/20">
                {formatCop(plan.precioProximo.precio)} desde el {fmtFecha(plan.precioProximo.desde)}
              </span>
            )}
            {plan.duracionDias && (
              <span className="text-[10px] text-muted-foreground">{plan.duracionDias} días</span>
            )}
            <button
              onClick={() => toggle.mutate()}
              disabled={toggle.isPending}
              className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${
                plan.activo
                  ? 'bg-green-500/10 text-green-400 border-green-500/20 hover:bg-green-500/20'
                  : 'bg-white/5 text-muted-foreground border-border hover:bg-white/10'
              }`}
            >
              {plan.activo ? 'Activo' : 'Inactivo'}
            </button>
          </div>
        </div>
      </div>
    </Card>
  );
}

/* ─── Main Component ─────────────────────────────────────────────────── */
export function PlansAdmin() {
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editPlan, setEditPlan] = useState<PlanType | null>(null);
  const [showTarifas, setShowTarifas] = useState(false);
  const [verArchivados, setVerArchivados] = useState(false);

  useUiAction('crear-plan', () => { setEditPlan(null); setShowForm(true); });

  const { data, isLoading, isError } = useQuery({
    queryKey: ['plan-types'],
    queryFn: () => api.get<{ planTypes: PlanType[] }>('/plans/types'),
  });

  const { data: trainingData } = useQuery({
    queryKey: ['training-types'],
    queryFn: () => api.get<{ trainingTypes: TrainingType[] }>('/classes/training-types'),
  });

  const trainingTypes = trainingData?.trainingTypes ?? [];
  const plans = data?.planTypes ?? [];
  const activeCount = plans.filter((p) => p.activo).length;
  const archivados = plans.length - activeCount;
  // Los planes archivados (eliminados con historial) no estorban la lista: se ven solo si se piden
  const visibles = verArchivados ? plans : plans.filter((p) => p.activo);

  const grouped = visibles.reduce<Record<string, PlanType[]>>((acc, plan) => {
    const key = plan.trainingNombre || plan.trainingSlug;
    if (!acc[key]) acc[key] = [];
    acc[key].push(plan);
    return acc;
  }, {});

  function refetch() {
    qc.invalidateQueries({ queryKey: ['plan-types'] });
  }

  return (
    <div className="space-y-6">

      {!isLoading && !isError && (
        <div className="grid grid-cols-2 gap-3">
          <StatCard label="Planes activos" value={activeCount} accent />
          <StatCard label="Archivados" value={archivados} />
        </div>
      )}

      {!isLoading && !isError && !!plans.length && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setShowTarifas(true)}>
            <CalendarClock size={14} className="mr-1.5" /> Cambio de precios
          </Button>
          {archivados > 0 && (
            <button
              onClick={() => setVerArchivados((v) => !v)}
              className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 ml-auto"
            >
              {verArchivados ? 'Ocultar archivados' : `Ver archivados (${archivados})`}
            </button>
          )}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-20 rounded-2xl bg-card animate-pulse" />)}
        </div>
      ) : isError ? (
        <Card><p className="text-sm text-muted-foreground text-center py-4">No se pudo cargar los planes.</p></Card>
      ) : !plans.length ? (
        <Card><p className="text-sm text-muted-foreground text-center py-8">No hay planes. Crea el primero.</p></Card>
      ) : (
        <div className="space-y-8">
          {Object.entries(grouped).map(([training, groupPlans], gi) => (
            <motion.div key={training} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: gi * 0.07 }}>
              <div className="flex items-center gap-2 mb-3">
                <div className="size-2.5 rounded-full" style={{ backgroundColor: groupPlans[0].trainingColor || '#3DC4DB' }} />
                <h2 className="font-semibold text-sm uppercase tracking-wider text-muted-foreground">{training}</h2>
                <span className="text-xs text-muted-foreground ml-auto">{groupPlans.filter((p) => p.activo).length}/{groupPlans.length} activos</span>
              </div>
              <div className="space-y-3">
                {groupPlans.map((plan, pi) => (
                  <motion.div key={plan.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: gi * 0.07 + pi * 0.05 }}>
                    <PlanCard
                      plan={plan}
                      trainingTypes={trainingTypes}
                      onEdit={() => { setEditPlan(plan); setShowForm(true); }}
                      onRefetch={refetch}
                    />
                  </motion.div>
                ))}
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {showTarifas && (
        <TarifasModal
          plans={plans}
          onClose={() => setShowTarifas(false)}
          onSuccess={() => { setShowTarifas(false); refetch(); }}
        />
      )}

      {showForm && (
        <PlanFormModal
          plan={editPlan ?? undefined}
          trainingTypes={trainingTypes}
          onClose={() => { setShowForm(false); setEditPlan(null); }}
          onSuccess={() => { setShowForm(false); setEditPlan(null); refetch(); }}
        />
      )}
    </div>
  );
}
