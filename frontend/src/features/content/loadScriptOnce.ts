const scripts = new Map<string, Promise<void>>();
export function loadScriptOnce(src: string): Promise<void> {
  const existing = scripts.get(src);
  if (existing) return existing;
  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src; script.async = true;
    script.onload = () => { script.onload = script.onerror = null; resolve(); };
    script.onerror = () => { script.onload = script.onerror = null; reject(new Error("Widget script unavailable")); };
    document.body.appendChild(script);
  });
  scripts.set(src, promise);
  return promise;
}
