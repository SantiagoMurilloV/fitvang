import { useState, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import { format, addDays, startOfWeek } from 'date-fns';
import { es } from 'date-fns/locale';
import { X, Users2, ChevronLeft, ChevronRight, Clock, Pencil, Trash2, Search, UserPlus } from 'lucide-react';
import Swal from 'sweetalert2';
import { api, ApiError } from '@/lib/api';
import { useUiAction } from '@/lib/ui-actions';
import { Card } from '@/components/shared/Card';
import { Button } from '@/components/shared/Button';

/* ─── Types ─────────────────────────────────────────────────────────── */
export interface Session {
  id: string;
  fecha: string;
  estado: 'programada' | 'cancelada' | 'finalizada';
  nombre: string;
  trainingSlug: string;
  trainingColor: string;
  horaInicio: string;
  horaFin: string;
  ocupados: number;
  capacidadMax: number;
  diaSemana: string;
}

export interface Attendee {
  bookingId: string;
  userId: string;
  nombre: string;
  avatarUrl?: string | null;
  estado: 'activa' | 'asistio' | 'no_asistio';
  esMenor: boolean;
}

const DIAS_ORDER = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
const DIAS_SHORT: Record<string, string> = {
  lunes: 'Lun', martes: 'Mar', miercoles: 'Mié', jueves: 'Jue',
  viernes: 'Vie', sabado: 'Sáb', domingo: 'Dom',
};

/* ─── Agregar reserva (admin reserva a nombre de un usuario) ─────────── */
interface PickUser {
  id: string;
  nombre: string;
  documento: string;
  rol: string;
  esMenor: boolean;
  activo: boolean;
  avatarUrl?: string | null;
}

export function AddBookingSection({ session, attendeeIds, onAdded }: { session: Pick<Session, 'id'>; attendeeIds: Set<string>; onAdded?: () => void }) {
  const qc = useQueryClient();
  const [q, setQ] = useState('');

  const search = useQuery({
    queryKey: ['booking-user-search', q],
    queryFn: () => api.get<{ users: PickUser[] }>(`/users?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length >= 2,
  });
  // Solo clientes/menores activos que no estén ya inscritos en la clase
  const candidates = (search.data?.users ?? []).filter(
    (u) => u.rol === 'user' && u.activo !== false && !attendeeIds.has(u.id),
  );

  const add = useMutation({
    mutationFn: (userId: string) =>
      api.post<{ bookingId?: string; waitlisted?: boolean; posicion?: number }>('/bookings', {
        sessionId: session.id,
        userId,
      }),
    onSuccess: (res) => {
      if (res.waitlisted) toast.success(`Clase llena: quedó en lista de espera (#${res.posicion})`);
      else toast.success('Reserva creada');
      setQ('');
      qc.invalidateQueries({ queryKey: ['session-attendees', session.id] });
      qc.invalidateQueries({ queryKey: ['sessions-week'] });
      onAdded?.();
    },
    onError: (err) => {
      const map: Record<string, string> = {
        sin_plan_activo: 'El usuario no tiene plan activo.',
        plan_no_cubre_training: 'Su plan no cubre este tipo de clase.',
        plan_sin_sesiones: 'Su plan no tiene sesiones disponibles.',
        ya_reservada: 'Ya tiene esta clase reservada.',
        sesion_no_disponible: 'Esta sesión ya no está disponible.',
      };
      if (err instanceof ApiError) toast.error(map[err.data?.error] ?? err.data?.message ?? 'No se pudo crear la reserva.');
      else toast.error('No se pudo crear la reserva.');
    },
  });

  return (
    <div className="p-4 border-t border-border shrink-0 space-y-2">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
        <UserPlus size={13} className="text-primary" /> Agregar reserva
      </p>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre o documento…"
          className="w-full h-10 pl-10 pr-4 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm"
        />
      </div>
      {q.trim().length >= 2 && (
        <div className="max-h-40 overflow-y-auto rounded-xl border border-border divide-y divide-border/60">
          {search.isLoading ? (
            <p className="text-sm text-muted-foreground text-center py-4">Buscando…</p>
          ) : candidates.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">Sin resultados.</p>
          ) : (
            candidates.map((u) => {
              const initials = u.nombre.split(' ').map((s) => s[0]).slice(0, 2).join('');
              return (
                <button
                  key={u.id}
                  onClick={() => add.mutate(u.id)}
                  disabled={add.isPending}
                  className="w-full flex items-center gap-3 px-3 py-2 hover:bg-foreground/5 transition-colors text-left disabled:opacity-50"
                >
                  <div className="size-8 rounded-full bg-primary/20 grid place-items-center text-xs font-bold text-primary shrink-0 overflow-hidden">
                    {u.avatarUrl ? <img src={u.avatarUrl} alt={u.nombre} className="size-full object-cover" /> : initials}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm truncate">{u.nombre}{u.esMenor && <span className="text-[10px] text-muted-foreground ml-1.5">Menor</span>}</p>
                    <p className="text-xs text-muted-foreground truncate">{u.documento}</p>
                  </div>
                  <UserPlus size={14} className="text-primary shrink-0" />
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

/* ─── Attendees Sheet ───────────────────────────────────────────────── */
function AttendeesSheet({ session, onClose, onEdit, onDelete }: { session: Session; onClose: () => void; onEdit: () => void; onDelete: () => void }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['session-attendees', session.id],
    queryFn: () => api.get<{ attendees: Attendee[] }>(`/classes/sessions/${session.id}/attendees`),
  });

  const cancelBooking = useMutation({
    mutationFn: (bookingId: string) => api.delete(`/bookings/${bookingId}`),
    onSuccess: () => {
      toast.success('Reserva cancelada');
      qc.invalidateQueries({ queryKey: ['session-attendees', session.id] });
      qc.invalidateQueries({ queryKey: ['sessions-week'] });
    },
    onError: () => toast.error('No se pudo cancelar la reserva.'),
  });

  async function confirmCancel(a: Attendee) {
    const res = await Swal.fire({
      title: '¿Cancelar reserva?',
      text: `Se cancelará la reserva de ${a.nombre}.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, cancelar',
      cancelButtonText: 'No',
      background: '#ffffff',
      color: '#0B1B2B',
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#E6EDF3',
      reverseButtons: true,
    });
    if (res.isConfirmed) cancelBooking.mutate(a.bookingId);
  }

  return (
    <div className="fixed inset-0 z-50 bg-scrim flex items-end md:items-center justify-center" onClick={onClose}>
      <motion.div
        initial={{ y: 50, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 50, opacity: 0 }}
        className="w-full max-w-md bg-card border-t md:border border-border md:rounded-2xl max-h-[80vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 p-5 border-b border-border shrink-0">
          <div className="min-w-0">
            <p className="font-bold truncate">{session.nombre}</p>
            <p className="text-xs text-muted-foreground">{session.horaInicio} · {session.ocupados}/{session.capacidadMax} reservados</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={onEdit}
              className="size-9 rounded-full bg-blue-500/10 text-blue-400 grid place-items-center hover:bg-blue-500/20 transition-colors"
              title="Editar clase"
            >
              <Pencil size={15} />
            </button>
            <button
              onClick={onDelete}
              className="size-9 rounded-full bg-red-500/10 text-red-400 grid place-items-center hover:bg-red-500/20 transition-colors"
              title="Eliminar clase"
            >
              <Trash2 size={15} />
            </button>
            <button onClick={onClose} className="size-9 rounded-full bg-foreground/5 text-muted-foreground grid place-items-center hover:text-foreground transition-colors"><X size={18} /></button>
          </div>
        </div>
        <div className="overflow-y-auto p-4 space-y-2 flex-1">
          {isLoading ? (
            Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-12 rounded-xl bg-foreground/5 animate-pulse" />)
          ) : !data?.attendees.length ? (
            <p className="text-sm text-muted-foreground text-center py-8">Nadie reservó esta clase aún.</p>
          ) : (
            data.attendees.map((a) => {
              const initials = a.nombre.split(' ').map((s) => s[0]).slice(0, 2).join('');
              const statColor = a.estado === 'asistio' ? 'text-green-400' : a.estado === 'no_asistio' ? 'text-red-400' : 'text-blue-400';
              return (
                <div key={a.bookingId} className="flex items-center gap-3 p-2.5 rounded-xl bg-foreground/5">
                  <div className="size-9 rounded-full bg-foreground/10 grid place-items-center text-xs font-bold shrink-0 overflow-hidden">
                    {a.avatarUrl
                      ? <img src={a.avatarUrl} alt={a.nombre} className="size-full object-cover" />
                      : initials}
                  </div>
                  <p className="flex-1 text-sm font-medium">{a.nombre}</p>
                  <span className={`text-[10px] font-semibold uppercase ${statColor}`}>{a.estado}</span>
                  {a.estado === 'activa' && session.estado === 'programada' && (
                    <button
                      onClick={() => confirmCancel(a)}
                      disabled={cancelBooking.isPending}
                      title="Cancelar reserva"
                      className="size-8 rounded-full bg-red-500/10 text-red-400 grid place-items-center hover:bg-red-500/20 transition-colors disabled:opacity-50 shrink-0"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Reservar a nombre de un usuario — solo clases aún programadas */}
        {session.estado === 'programada' && (
          <AddBookingSection
            session={session}
            attendeeIds={new Set((data?.attendees ?? []).filter((a) => a.estado !== 'no_asistio').map((a) => a.userId))}
          />
        )}
      </motion.div>
    </div>
  );
}

/* ─── Cancel Modal ───────────────────────────────────────────────────── */
function CancelModal({ session, onClose }: { session: Session; onClose: () => void }) {
  const [motivo, setMotivo] = useState('');
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => api.post<{ ok: boolean; notificados: number }>(`/classes/sessions/${session.id}/cancel`, { motivo: motivo || undefined }),
    onSuccess: (data) => {
      toast.success(`Clase cancelada. ${data.notificados} usuario${data.notificados !== 1 ? 's' : ''} notificado${data.notificados !== 1 ? 's' : ''}.`);
      qc.invalidateQueries({ queryKey: ['sessions-week'] });
      onClose();
    },
    onError: () => toast.error('No se pudo cancelar la clase.'),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-scrim">
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="w-full max-w-sm">
        <Card className="border-red-500/30">
          <div className="flex items-start justify-between mb-4">
            <div>
              <p className="font-semibold text-red-400">Cancelar clase</p>
              <p className="text-xs text-muted-foreground mt-0.5">{session.nombre} · {session.horaInicio}</p>
            </div>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={16} /></button>
          </div>
          <label className="text-xs uppercase tracking-wider text-muted-foreground">Motivo (opcional)</label>
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={3}
            placeholder="Ej: El coach está indispuesto..."
            className="mt-1 w-full px-3 py-2 rounded-xl bg-background border border-border focus:border-primary focus:outline-none transition resize-none text-sm"
          />
          <div className="flex gap-2 mt-4">
            <Button variant="ghost" size="sm" onClick={onClose} className="flex-1">Cancelar</Button>
            <Button variant="danger" size="sm" loading={mutation.isPending} onClick={() => mutation.mutate()} className="flex-1">Confirmar</Button>
          </div>
        </Card>
      </motion.div>
    </div>
  );
}

/* ─── Edit Session Modal ─────────────────────────────────────────────── */
function EditSessionModal({ session, onClose }: { session: Session; onClose: () => void }) {
  const [horaInicio, setHoraInicio] = useState(session.horaInicio.slice(0, 5));
  const [capacidadMax, setCapacidadMax] = useState(String(session.capacidadMax || ''));
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => api.patch(`/classes/sessions/${session.id}`, {
      horaInicio: horaInicio.slice(0, 5),
      capacidadMax: capacidadMax ? Number(capacidadMax) : null,
    }),
    onSuccess: () => {
      toast.success('Sesión actualizada.');
      qc.invalidateQueries({ queryKey: ['sessions-week'] });
      onClose();
    },
    onError: (err: any) => toast.error(
      err?.data?.error === 'clase_duplicada'
        ? 'Ya existe otra clase con ese nombre y hora ese día. No se duplicó.'
        : 'No se pudo actualizar la sesión.',
    ),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-scrim" onClick={onClose}>
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
        <Card>
          <div className="flex items-start justify-between mb-4">
            <div>
              <p className="font-semibold">Editar horario</p>
              <p className="text-xs text-muted-foreground mt-0.5">{session.nombre} · afecta todas las sesiones futuras de este horario</p>
            </div>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={16} /></button>
          </div>
          <div className="space-y-3">
            <div>
              <label className="text-xs text-muted-foreground uppercase tracking-wider">Hora inicio</label>
              <input
                type="time"
                value={horaInicio}
                onChange={(e) => setHoraInicio(e.target.value)}
                className="mt-1 w-full h-10 px-3 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground uppercase tracking-wider">Capacidad máx <span className="normal-case text-muted-foreground/50">(opcional)</span></label>
              <input
                type="number"
                value={capacidadMax}
                min={1}
                max={500}
                onChange={(e) => setCapacidadMax(e.target.value)}
                placeholder="Sin límite"
                className="mt-1 w-full h-10 px-3 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm"
              />
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <Button variant="ghost" size="sm" onClick={onClose} className="flex-1">Cancelar</Button>
            <Button size="sm" loading={mutation.isPending} onClick={() => mutation.mutate()} className="flex-1">Guardar</Button>
          </div>
        </Card>
      </motion.div>
    </div>
  );
}

/* ─── Delete Session confirm ─────────────────────────────────────────── */
function useDeleteSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/classes/sessions/${id}`),
    onSuccess: () => {
      toast.success('Sesión eliminada.');
      qc.invalidateQueries({ queryKey: ['sessions-week'] });
    },
    onError: () => toast.error('No se pudo eliminar la sesión.'),
  });
}

/* ─── Session Cell ───────────────────────────────────────────────────── */
function SessionCell({ session, onViewAttendees, onEdit, onDelete }: {
  session: Session;
  onViewAttendees: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const pct = session.capacidadMax > 0 ? (session.ocupados / session.capacidadMax) : 0;
  const isFull = session.ocupados >= session.capacidadMax && session.capacidadMax > 0;

  return (
    <div
      className={`group relative w-full text-left rounded-lg p-1.5 border transition-all ${
        session.estado === 'cancelada'
          ? 'border-red-500/30 bg-red-500/10 opacity-60'
          : 'border-foreground/10 bg-foreground/5 hover:border-foreground/20'
      }`}
      style={{ borderLeftColor: session.trainingColor || '#3DC4DB', borderLeftWidth: 3 }}
    >
      {/* Contenido clickeable para ver reservados */}
      <button className="w-full text-left" onClick={onViewAttendees}>
        <p className="text-[10px] font-semibold truncate leading-tight">{session.nombre}</p>
        <p className="text-[9px] text-muted-foreground">{session.horaInicio.slice(0, 5)}</p>
        <div className="flex items-center gap-1 mt-0.5 pr-9">
          <div className="flex-1 h-0.5 bg-foreground/10 rounded-full overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${pct * 100}%`, backgroundColor: isFull ? '#ef4444' : (session.trainingColor || '#3DC4DB') }} />
          </div>
          <span className="text-[8px] text-muted-foreground">{session.ocupados}</span>
        </div>
      </button>

      {/* Botones de acción — esquina inferior derecha */}
      <div className="absolute bottom-0.5 right-0.5 flex gap-0.5">
        <button
          onClick={(e) => { e.stopPropagation(); onEdit(); }}
          className="size-4 rounded flex items-center justify-center bg-background/80 text-blue-400 active:bg-blue-500/20 transition-colors"
        >
          <Pencil size={8} />
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(); }}
          className="size-4 rounded flex items-center justify-center bg-background/80 text-red-400 active:bg-red-500/20 transition-colors"
        >
          <Trash2 size={8} />
        </button>
      </div>
    </div>
  );
}

/* ─── Weekly Calendar View ───────────────────────────────────────────── */
function WeeklyCalendar() {
  const qc = useQueryClient();
  const [weekOffset, setWeekOffset] = useState(0);
  const [cancelTarget, setCancelTarget] = useState<Session | null>(null);
  const [attendeesTarget, setAttendeesTarget] = useState<Session | null>(null);
  const [editTarget, setEditTarget] = useState<Session | null>(null);
  const deleteSession = useDeleteSession();

  const weekStart = startOfWeek(addDays(new Date(), weekOffset * 7), { weekStartsOn: 1 });
  const weekEnd = addDays(weekStart, 6);
  const from = format(weekStart, 'yyyy-MM-dd');
  const to = format(weekEnd, 'yyyy-MM-dd');

  const { data, isLoading } = useQuery({
    queryKey: ['sessions-week', from, to],
    queryFn: () => api.get<{ sessions: Session[] }>(`/classes/sessions?from=${from}&to=${to}`),
    refetchInterval: 60_000,
  });

  // Agrupar sesiones por día
  const byDay = DIAS_ORDER.reduce<Record<string, Session[]>>((acc, d) => { acc[d] = []; return acc; }, {});
  for (const s of (data?.sessions ?? [])) {
    if (s.diaSemana && byDay[s.diaSemana]) byDay[s.diaSemana].push(s);
  }

  // Horas únicas para el eje Y
  const allHours = [...new Set((data?.sessions ?? []).map((s) => s.horaInicio.slice(0, 2)))].sort();

  async function handleDelete(session: Session) {
    const fecha = format(new Date(session.fecha + 'T12:00:00'), "d 'de' MMMM", { locale: es });
    const result = await Swal.fire({
      title: 'Eliminar sesión',
      html: `<span style="color:#5C6B7A">¿Eliminar <b style="color:#0B1B2B">${session.nombre}</b> del ${fecha}?<br/>Es definitivo: esta sesión no se volverá a generar automáticamente.</span>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
      background: '#ffffff',
      color: '#0B1B2B',
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#E6EDF3',
      customClass: { popup: 'rounded-2xl border border-foreground/10' },
      reverseButtons: true,
    });
    if (result.isConfirmed) deleteSession.mutate(session.id);
  }

  return (
    <div className="space-y-4">
      {/* Controles semana */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button onClick={() => setWeekOffset((v) => v - 1)} className="size-8 rounded-full border border-border flex items-center justify-center hover:bg-foreground/5 transition-colors">
            <ChevronLeft size={14} />
          </button>
          <span className="text-sm font-semibold">
            {format(weekStart, "d MMM", { locale: es })} – {format(weekEnd, "d MMM yyyy", { locale: es })}
          </span>
          <button onClick={() => setWeekOffset((v) => v + 1)} className="size-8 rounded-full border border-border flex items-center justify-center hover:bg-foreground/5 transition-colors">
            <ChevronRight size={14} />
          </button>
          {weekOffset !== 0 && (
            <button onClick={() => setWeekOffset(0)} className="text-xs text-primary hover:underline">Hoy</button>
          )}
        </div>
      </div>

      {/* Grilla semanal */}
      {isLoading ? (
        <div className="h-64 rounded-2xl bg-card animate-pulse" />
      ) : (
        <div className="overflow-x-auto -mx-4 px-0 rounded-lg border border-border bg-card">
          {/* Llena el ancho disponible; en pantallas angostas hace scroll. */}
          <div className="p-3" style={{ minWidth: '680px' }}>
            {/* Cabecera días */}
            <div className="grid gap-1 mb-2" style={{ gridTemplateColumns: '40px repeat(7, minmax(84px, 1fr))' }}>
              <div className="flex items-center justify-center">
                <Clock size={12} className="text-muted-foreground" />
              </div>
              {DIAS_ORDER.map((dia, i) => {
                const date = addDays(weekStart, i);
                const isToday = format(date, 'yyyy-MM-dd') === format(new Date(), 'yyyy-MM-dd');
                return (
                  <div key={dia} className={`text-center py-2 border-b-2 ${isToday ? 'border-primary' : 'border-transparent'}`}>
                    <p className={`text-[11px] font-semibold tracking-wide uppercase ${isToday ? 'text-primary' : 'text-muted-foreground'}`}>
                      {DIAS_SHORT[dia]}
                    </p>
                    <p className={`text-base font-bold mt-0.5 ${isToday ? 'text-primary' : ''}`}>
                      {format(date, 'd')}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Separador */}
            <div className="h-px bg-border mb-2" />

            {/* Filas de horas */}
            {allHours.length === 0 ? (
              <div className="text-center py-12 text-sm text-muted-foreground">
                No hay sesiones esta semana.
              </div>
            ) : (
              allHours.map((hour) => (
                <div key={hour} className="grid gap-1 mb-1 min-h-[68px]" style={{ gridTemplateColumns: '40px repeat(7, minmax(84px, 1fr))' }}>
                  <div className="flex items-start justify-end pr-2 pt-2">
                    <span className="text-[10px] text-muted-foreground font-mono">{hour}:00</span>
                  </div>
                  {DIAS_ORDER.map((dia) => {
                    const sessions = byDay[dia].filter((s) => s.horaInicio.startsWith(hour));
                    return (
                      <div key={dia} className="space-y-1 min-h-[64px] bg-foreground/1.5 border border-foreground/5 rounded-md p-1">
                        {sessions.map((s) => (
                          <SessionCell
                            key={s.id}
                            session={s}
                            onViewAttendees={() => { if (s.estado === 'programada') setAttendeesTarget(s); }}
                            onEdit={() => setEditTarget(s)}
                            onDelete={() => handleDelete(s)}
                          />
                        ))}
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <AnimatePresence>
        {cancelTarget && <CancelModal session={cancelTarget} onClose={() => setCancelTarget(null)} />}
        {attendeesTarget && (
          <AttendeesSheet
            session={attendeesTarget}
            onClose={() => setAttendeesTarget(null)}
            onEdit={() => { const s = attendeesTarget; setAttendeesTarget(null); setEditTarget(s); }}
            onDelete={() => { const s = attendeesTarget; setAttendeesTarget(null); handleDelete(s); }}
          />
        )}
        {editTarget && <EditSessionModal session={editTarget} onClose={() => setEditTarget(null)} />}
      </AnimatePresence>
    </div>
  );
}

/* ─── Main Component ─────────────────────────────────────────────────── */
export function ClassesAdmin() {
  useUiAction('ir-programacion', () => { window.location.href = '/admin/programacion'; });

  return (
    <div className="space-y-6">
      <WeeklyCalendar />
    </div>
  );
}
