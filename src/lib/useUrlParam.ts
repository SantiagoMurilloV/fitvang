import { useCallback, useEffect, useState } from 'react';

/**
 * Estado sincronizado con un parámetro de la URL (?clave=valor).
 *
 * Sirve para pantallas que se abren encima de una lista (p. ej. el perfil de un
 * usuario): al recargar la página se vuelve a abrir la misma pantalla, y el
 * botón "atrás" del navegador o del celular la cierra en vez de salir de la
 * sección.
 */
export function useUrlParam(key: string): [string | null, (value: string | null) => void] {
  // Arranca en null y se lee en un efecto: el HTML del servidor no conoce la
  // URL del cliente y así no hay diferencias al hidratar.
  const [value, setValue] = useState<string | null>(null);

  useEffect(() => {
    const leer = () => setValue(new URLSearchParams(window.location.search).get(key));
    leer();
    window.addEventListener('popstate', leer);
    return () => window.removeEventListener('popstate', leer);
  }, [key]);

  const set = useCallback((next: string | null) => {
    const url = new URL(window.location.href);
    if (next) {
      url.searchParams.set(key, next);
      // Entrada nueva en el historial: "atrás" cierra lo que se abrió
      window.history.pushState({ ...(window.history.state ?? {}), urlParam: key }, '', url);
      setValue(next);
      return;
    }
    if (window.history.state?.urlParam === key) {
      // Se abrió desde esta misma página: volver atrás deja el historial limpio
      window.history.back(); // el evento popstate actualiza el estado
      return;
    }
    // Se llegó por recarga o enlace directo: solo se quita el parámetro
    url.searchParams.delete(key);
    window.history.replaceState(window.history.state, '', url);
    setValue(null);
  }, [key]);

  return [value, set];
}
