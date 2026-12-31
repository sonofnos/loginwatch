/**
 * Browser side. Collects a few signals and solves challenges.
 * Anything sent from a browser can be forged, so the server only ever treats
 * these signals as a reason for more suspicion, never for less.
 */
export function watchForm(form: HTMLFormElement) {
  const shown = performance.now();
  let inputs = 0;
  for (const type of ["keydown", "pointerdown", "paste"]) form.addEventListener(type, () => inputs++);
  return () => ({ webdriver: navigator.webdriver === true, elapsedMs: Math.round(performance.now() - shown), inputs });
}

export async function solveChallenge(challenge: string): Promise<{ challenge: string; counter: string }> {
  const bits = Number(challenge.split("~")[1]);
  const encoder = new TextEncoder();
  for (let n = 0; ; n++) {
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(`${challenge}:${n}`)));
    let zeros = 0;
    for (const byte of hash) {
      if (byte === 0) zeros += 8;
      else {
        zeros += Math.clz32(byte) - 24;
        break;
      }
    }
    if (zeros >= bits) return { challenge, counter: String(n) };
  }
}
