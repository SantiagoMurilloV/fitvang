import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Brain, ChevronLeft, ChevronRight, FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Card, StatCard } from '@/components/shared/Card';
import { formatCop } from '@/lib/utils';

interface MesFin {
  mes: string;
  ingresos: number;
  pagos: number;
  pendiente: number;
  pendientes: number;
}
interface FinanzasResp {
  meses: MesFin[];
  totales: { ingresos: number; pendiente: number; pendientes: number };
}

interface InformeResp {
  mes: string;
  mesNombre: string;
  mesEnCurso: boolean;
  conclusiones: { tono: 'bueno' | 'alerta' | 'malo' | 'info'; texto: string }[];
  recomendaciones: string[];
}
interface AnalisisResp {
  mes: string;
  analisis: string;
  ia: boolean;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function mesLabel(m: string) {
  const [y, mm] = m.split('-');
  return `${MESES[Number(mm) - 1]} ${y}`;
}
const esMes = (s: string | null): s is string => !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
// Mes actual en hora de Colombia (YYYY-MM)
const mesActual = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
function sumarMes(m: string, n: number) {
  const [y, mm] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mm - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const TONO: Record<string, string> = { bueno: 'bg-emerald-400', alerta: 'bg-amber-400', malo: 'bg-red-400', info: 'bg-primary' };

// Markdown ligero (negrita + viñetas)
function renderInline(s: string) {
  return s.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
    p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>,
  );
}
function Rich({ text }: { text: string }) {
  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {text.split('\n').map((line, i) => {
        const t = line.trim();
        if (!t) return <div key={i} className="h-1" />;
        if (/^[-*•]\s+/.test(t)) {
          return (
            <div key={i} className="flex gap-2">
              <span className="text-primary shrink-0">•</span>
              <span>{renderInline(t.replace(/^[-*•]\s+/, ''))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInline(t)}</p>;
      })}
    </div>
  );
}

export function FinanzasAdmin() {
  const fin = useQuery({
    queryKey: ['finanzas'],
    queryFn: () => api.get<FinanzasResp>('/stats/finanzas'),
  });

  // Mes elegido: el de la URL (?mes=2026-12, así llega desde Vang) o el mes actual
  const [mes, setMes] = useState(() => {
    const q = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('mes') : null;
    return esMes(q) ? q : mesActual();
  });
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('mes', mes);
    window.history.replaceState(null, '', url);
  }, [mes]);

  // Meses navegables: del más antiguo con pagos hasta el más reciente, sin huecos
  const { porMes, primero, ultimo, maxIngreso } = useMemo(() => {
    const lista = fin.data?.meses ?? [];
    const map = new Map(lista.map((m) => [m.mes, m]));
    const claves = [...lista.map((m) => m.mes), mesActual(), mes].sort();
    return {
      porMes: map,
      primero: claves[0],
      ultimo: claves[claves.length - 1],
      maxIngreso: Math.max(1, ...lista.map((m) => m.ingresos)),
    };
  }, [fin.data, mes]);
  const sel: MesFin = porMes.get(mes) ?? { mes, ingresos: 0, pagos: 0, pendiente: 0, pendientes: 0 };

  // Conclusiones calculadas (instantáneas) y análisis escrito por Vang (unos segundos).
  // El análisis no se reintenta: el servidor siempre responde, con IA o sin ella.
  const informe = useQuery({
    queryKey: ['finanzas-informe', mes],
    queryFn: () => api.get<InformeResp>(`/stats/finanzas/informe?mes=${mes}`),
    staleTime: 60_000,
  });
  const analisis = useQuery({
    queryKey: ['finanzas-analisis', mes],
    queryFn: () => api.get<AnalisisResp>(`/stats/finanzas/analisis?mes=${mes}`, { timeoutMs: 35_000, retries: 0 }),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const [bajando, setBajando] = useState(false);
  async function abrirExcel() {
    if (bajando) return;
    setBajando(true);
    try {
      const blob = await api.download(`/stats/finanzas/informe.xlsx?mes=${mes}`);
      const nombre = `Fitvang-informe-financiero-${mes}.xlsx`;
      const file = new File([blob], nombre, { type: XLSX_MIME });
      // En el celular se abre la hoja de compartir para elegir Excel, Google Sheets o Numbers
      const esMovil = window.matchMedia('(pointer: coarse)').matches;
      if (esMovil && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: nombre });
          return;
        } catch (e) {
          if ((e as Error)?.name === 'AbortError') return; // el usuario cerró la hoja
        }
      }
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = nombre;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      toast.success('Informe descargado. Ábrelo con Excel, Google Sheets o Numbers.');
    } catch {
      toast.error('No se pudo generar el informe. Intenta de nuevo.');
    } finally {
      setBajando(false);
    }
  }

  const textoVang = analisis.data?.ia ? analisis.data.analisis : '';

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">Cómo va la plata del club, mes a mes y explicado fácil.</p>

      {/* Mes elegido */}
      <Card className="space-y-4">
        {/* Navegación: ‹ (mes anterior)  mes  (mes siguiente) › */}
        <div className="flex items-center justify-between">
          <button
            onClick={() => setMes((m) => sumarMes(m, -1))}
            disabled={mes <= primero}
            aria-label="Mes anterior"
            className="size-9 rounded-full border border-border grid place-items-center hover:border-primary hover:text-primary transition-colors disabled:opacity-40"
          >
            <ChevronLeft className="size-4" />
          </button>
          <p className="text-base font-bold capitalize">{mesLabel(mes)}</p>
          <button
            onClick={() => setMes((m) => sumarMes(m, 1))}
            disabled={mes >= ultimo}
            aria-label="Mes siguiente"
            className="size-9 rounded-full border border-border grid place-items-center hover:border-primary hover:text-primary transition-colors disabled:opacity-40"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>

        {fin.isLoading ? (
          <div className="h-16 rounded-xl bg-foreground/5 animate-pulse" />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3 text-center">
              <div>
                <p className="text-lg font-bold text-emerald-400">{formatCop(sel.ingresos)}</p>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mt-0.5">Ingresos</p>
              </div>
              <div>
                <p className="text-lg font-bold">{sel.pagos}</p>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mt-0.5">Pagos</p>
              </div>
              <div>
                <p className={`text-lg font-bold ${sel.pendiente > 0 ? 'text-amber-400' : ''}`}>{formatCop(sel.pendiente)}</p>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mt-0.5">Por cobrar</p>
              </div>
            </div>
            {/* Barra relativa al mejor mes */}
            <div className="h-1.5 rounded-full bg-foreground/10 overflow-hidden">
              <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${(sel.ingresos / maxIngreso) * 100}%` }} />
            </div>
          </>
        )}
      </Card>

      {/* Informe en hoja de cálculo */}
      <button
        onClick={abrirExcel}
        disabled={bajando}
        className="w-full rounded-2xl bg-primary text-primary-foreground p-4 flex items-center gap-3 text-left hover:opacity-90 transition-opacity disabled:opacity-70"
      >
        <span className="size-10 rounded-xl bg-black/10 grid place-items-center shrink-0">
          {bajando ? (
            <span className="size-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
          ) : (
            <FileSpreadsheet className="size-5" />
          )}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-bold leading-tight">{bajando ? 'Armando el informe…' : 'Abrir informe en Excel'}</span>
          <span className="block text-[11px] opacity-80 mt-0.5">
            Todo {mesLabel(mes)} con gráficos y explicado fácil. Abre en Excel, Google Sheets o Numbers.
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0" />
      </button>

      {/* Análisis de Vang */}
      <Card className="border-primary/30">
        <div className="flex items-center gap-2 mb-3">
          <span className="size-7 rounded-lg bg-primary/15 border border-primary/30 grid place-items-center">
            <Brain className="size-4 text-primary" />
          </span>
          <p className="text-sm font-semibold">Análisis de Vang</p>
          {analisis.isFetching && (
            <span className="ml-auto flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="size-3 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              Vang está escribiendo…
            </span>
          )}
        </div>

        {textoVang ? (
          <Rich text={textoVang} />
        ) : informe.isLoading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => <div key={i} className="h-4 rounded bg-foreground/5 animate-pulse" />)}
          </div>
        ) : informe.data ? (
          // Mientras Vang escribe (o si no pudo), se muestran las conclusiones calculadas
          <div className="space-y-3 text-sm leading-relaxed">
            <div className="space-y-1.5">
              <p className="font-semibold">En palabras sencillas</p>
              {informe.data.conclusiones.map((c, i) => (
                <div key={i} className="flex gap-2">
                  <span className={`mt-1.5 size-2 rounded-full shrink-0 ${TONO[c.tono] ?? TONO.info}`} />
                  <span>{c.texto}</span>
                </div>
              ))}
            </div>
            {informe.data.recomendaciones.length > 0 && (
              <div className="space-y-1.5">
                <p className="font-semibold">Qué hacer ahora</p>
                {informe.data.recomendaciones.map((r, i) => (
                  <div key={i} className="flex gap-2">
                    <span className="text-primary shrink-0">•</span>
                    <span>{r}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No se pudo cargar el análisis. Revisa tu conexión e intenta de nuevo.</p>
        )}
      </Card>

      {/* Totales de siempre */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">Desde que abrió el club</p>
        <div className="grid grid-cols-2 gap-3">
          <StatCard label="Ingresos confirmados" value={fin.data ? formatCop(fin.data.totales.ingresos) : '—'} accent />
          <StatCard
            label={`Por cobrar (${fin.data?.totales.pendientes ?? 0})`}
            value={fin.data ? formatCop(fin.data.totales.pendiente) : '—'}
          />
        </div>
      </div>
    </div>
  );
}
