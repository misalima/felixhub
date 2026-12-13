const DEFAULT_COUNCIL_FETCH_TIMEOUT_MS = 30_000;

export class CouncilFetchError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = "CouncilFetchError";
  }
}

export async function councilFetch<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const { timeoutMs = DEFAULT_COUNCIL_FETCH_TIMEOUT_MS, signal: externalSignal, ...fetchInit } = init ?? {};
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = timeoutMs > 0
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
    : null;

  try {
    const response = await fetch(url, {
      ...fetchInit,
      signal: controller.signal,
      headers: {
        ...(fetchInit.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...fetchInit.headers,
      },
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new CouncilFetchError(payload.error ?? "Não foi possível concluir a operação.", response.status);
    }
    return payload as T;
  } catch (error) {
    if (timedOut) {
      throw new CouncilFetchError("A operação demorou mais que o esperado. Verifique sua conexão e tente novamente.", 408);
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
  }
}
