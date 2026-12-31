import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, parseISO, formatDistanceToNowStrict } from 'date-fns';
import { es } from 'date-fns/locale';
import { X, Search, MessageCircle, ChevronRight } from 'lucide-react';
import { api } from '@/lib/api';
import { formatCop } from '@/lib/utils';

export interface Inactivo {
  id: string;
  nombre: string;
  telefono: string | null;
  avatarUrl: string | null;
  esMenor: boolean;
  cuentaActiva: boolean;
  inscrito: string;
  /** Por qué está en la lista: nunca tomó plan, ya no tiene plan o dejó de pagar. */
  motivo: 'nunca_plan' | 'sin_plan' | 'dejo_de_pagar';
  /** Desde cuándo: inscripción, fin del último plan o cobro más viejo sin pagar. */
  desde: string;
  ultimaAsistencia: string | null;
  totalAsistencias: number;
  planesTomados: number;
  planVigente: { nombre: string; fechaFin: string } | null;
  ultimoPlan: { nombre: string; fechaFin: string; estado: string } | null;
  deuda: { saldoCop: number; cobros: number; desde: string | null } | null;
  acudiente: { nombre: string; telefono: string | null } | null;
}
export interface InactivosResp {
  diasMora: number;
  total: number;
  inactivos: Inactivo[];
}

/** Una sola consulta compartida por el botón del inicio y la lista. */
export function useInactivos() {
  return useQuery({
    queryKey: ['admin-inactivos'],
    queryFn: () => api.get<InactivosResp>('/stats/admin/inactivos'),
    staleTime: 5 * 60_000,
  });
}

const fDia = (d: string) => format(parseISO(d), "d 'de' MMM yyyy", { locale: es });
const hace = (d: string) => formatDistanceToNowStrict(parseISO(d), { locale: es });
const CHIP = 'text-[10px] px-2 py-0.5 rounded-full border whitespace-nowrap';

// Enlace de WhatsApp para celulares colombianos (10 dígitos)
function waLink(tel: string | null | undefined) {
  const d = (tel ?? '').replace(/\D/g, '');
  if (d.length === 10) return `https://wa.me/57${d}`;
  if (d.length === 12 && d.startsWith('57')) return `https://wa.me/${d}`;
  return null;
}

type Filtro = 'todos' | 'sin_plan' | 'nunca_plan' | 'dejo_de_pagar';

export function InactiveUsersModal({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const { data, isLoading, isError } = useInactivos();
  const todos = data?.inactivos ?? [];

  const grupos: Record<Filtro, Inactivo[]> = {
    todos,
    sin_plan: todos.filter((u) => u.motivo === 'sin_plan'),
    nunca_plan: todos.filter((u) => u.motivo === 'nunca_plan'),
    dejo_de_pagar: todos.filter((u) => u.motivo === 'dejo_de_pagar'),
  };
  const filtros: { key: Filtro; label: string }[] = [
    { key: 'todos', label: 'Todos' },
    { key: 'sin_plan', label: 'Ya no tiene plan' },
    { key: 'nunca_plan', label: 'Nunca tomó plan' },
    { key: 'dejo_de_pagar', label: 'Dejó de pagar' },
  ];
  const termino = q.trim().toLowerCase();
  const lista = termino ? grupos[filtro].filter((u) => u.nombre.toLowerCase().includes(termino)) : grupos[filtro];

  return (
    <div className="fixed inset-0 z-50 bg-background flex flex-col" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="flex items-center gap-2 px-4 h-14 border-b border-border shrink-0">
        <h2 className="text-base font-bold">Usuarios inactivos</h2>
        <button
          onClick={onClose}
          className="ml-auto size-9 rounded-full bg-card border border-border grid place-items-center text-muted-foreground hover:text-foreground transition-colors"
        >
          <X className="size-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4" style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 16px)' }}>
        <div className="space-y-3 max-w-2xl mx-auto">
          <p className="text-xs text-muted-foreground">
            Clientes sin plan al día: los que nunca tomaron un plan, los que ya no tienen plan y los que dejaron de pagar (deben un cobro de hace {data?.diasMora ?? 30} días o más). Escríbeles para saber cómo están o envíales una promoción para que vuelvan.
          </p>

          <div className="flex items-center gap-2 h-11 px-3 rounded-xl bg-card border border-border">
            <Search className="size-4 text-muted-foreground shrink-0" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por nombre"
              className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
            {filtros.map((f) => (
              <button
                key={f.key}
                onClick={() => setFiltro(f.key)}
                className={`shrink-0 px-2.5 h-7 rounded-full border text-[11px] font-medium transition-colors ${
                  filtro === f.key ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                {f.label} · {grupos[f.key].length}
              </button>
            ))}
          </div>

          {isLoading ? (
            Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-20 rounded-2xl bg-card animate-pulse" />)
          ) : isError ? (
            <p className="text-sm text-muted-foreground text-center py-8">No se pudo cargar la lista.</p>
          ) : lista.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">
              {todos.length === 0 ? 'Todos tus clientes tienen plan y están al día.' : 'No hay usuarios con ese filtro.'}
            </p>
          ) : (
            lista.map((u) => {
              const contacto = u.esMenor && u.acudiente?.telefono ? u.acudiente.telefono : u.telefono;
              const wa = waLink(contacto);
              const ini = u.nombre.split(' ').map((w) => w[0]).slice(0, 2).join('');
              return (
                <div key={u.id} className="rounded-2xl bg-card border border-border p-3">
                  <a href={`/admin/usuarios?usuario=${u.id}`} className="flex items-center gap-3 group">
                    <div className="size-10 rounded-full bg-primary/20 grid place-items-center text-sm font-bold text-primary shrink-0 overflow-hidden">
                      {u.avatarUrl ? <img src={u.avatarUrl} alt="" className="size-full object-cover" /> : ini}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold truncate capitalize group-hover:text-primary transition-colors">{u.nombre.toLowerCase()}</p>
                      <p className="text-xs text-muted-foreground">
                        {u.motivo === 'nunca_plan'
                          ? <>Nunca ha tomado un plan · inscrito el {fDia(u.inscrito)}</>
                          : u.motivo === 'sin_plan'
                            ? <>{u.ultimoPlan?.estado === 'cancelado' ? 'Plan cancelado' : 'Su plan venció'} · {u.ultimoPlan?.nombre}</>
                            : <>Debe {formatCop(u.deuda?.saldoCop ?? 0)} en {u.deuda?.cobros ?? 0} cobro{u.deuda?.cobros === 1 ? '' : 's'}</>}
                      </p>
                    </div>
                    <ChevronRight className="size-4 text-muted-foreground shrink-0" />
                  </a>

                  <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                    {u.motivo === 'dejo_de_pagar' ? (
                      <span className={`${CHIP} bg-red-500/10 text-red-400 border-red-500/20`}>Sin pagar hace {hace(u.desde)}</span>
                    ) : (
                      <span className={`${CHIP} bg-amber-500/10 text-amber-400 border-amber-500/20`}>Sin plan hace {hace(u.desde)}</span>
                    )}
                    {u.motivo === 'dejo_de_pagar' && u.planVigente && (
                      <span className={`${CHIP} border-border text-muted-foreground`}>Plan: {u.planVigente.nombre}</span>
                    )}
                    {u.motivo !== 'dejo_de_pagar' && u.deuda && (
                      <span className={`${CHIP} bg-red-500/10 text-red-400 border-red-500/20`}>Debe {formatCop(u.deuda.saldoCop)}</span>
                    )}
                    {u.planesTomados > 1 && (
                      <span className={`${CHIP} border-border text-muted-foreground`}>{u.planesTomados} planes tomados</span>
                    )}
                    <span className={`${CHIP} border-border text-muted-foreground`}>
                      {u.ultimaAsistencia ? <>Última clase: {fDia(u.ultimaAsistencia)}</> : 'Nunca ha asistido'}
                    </span>
                    {u.esMenor && <span className={`${CHIP} bg-pink-500/10 text-pink-400 border-pink-500/20`}>Menor</span>}
                    {!u.cuentaActiva && <span className={`${CHIP} border-border text-muted-foreground`}>Cuenta desactivada</span>}
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-2.5">
                    <p className="text-xs text-muted-foreground min-w-0 truncate">
                      {u.esMenor && u.acudiente ? <>Acudiente: <span className="capitalize">{u.acudiente.nombre.toLowerCase()}</span> · </> : null}
                      {contacto ?? 'Sin teléfono'}
                    </p>
                    {wa && (
                      <a
                        href={wa}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 h-8 px-3 rounded-lg border border-green-500/30 bg-green-500/10 text-green-400 text-xs font-semibold flex items-center gap-1.5 hover:bg-green-500/20 transition-colors"
                      >
                        <MessageCircle size={13} /> WhatsApp
                      </a>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
