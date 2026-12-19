/**
 * Memoized On-Demand Vendor Script Loader
 * Loads vendored libraries strictly from same-origin /assets/vendor/* without duplicate tags.
 */
const pendingScripts = new Map();

export function loadVendorScript(src, globalCheck) {
  if (typeof globalCheck === 'function' && globalCheck()) {
    return Promise.resolve();
  }
  if (pendingScripts.has(src)) {
    return pendingScripts.get(src);
  }

  const existing = document.querySelector(`script[data-vendor-src="${src}"]`);
  if (existing && typeof globalCheck === 'function' && globalCheck()) {
    return Promise.resolve();
  }

  const promise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.setAttribute('data-vendor-src', src);
    script.onload = () => {
      if (typeof globalCheck === 'function' && !globalCheck()) {
        pendingScripts.delete(src);
        reject(new Error(`Vendor script loaded but global missing: ${src}`));
        return;
      }
      resolve();
    };
    script.onerror = () => {
      pendingScripts.delete(src);
      script.remove();
      reject(new Error(`Failed to load vendor script: ${src}`));
    };
    document.head.appendChild(script);
  });

  pendingScripts.set(src, promise);
  return promise;
}
