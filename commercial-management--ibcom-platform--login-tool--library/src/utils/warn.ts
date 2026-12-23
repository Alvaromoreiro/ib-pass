const emitted = new Set<string>();

export function warnOnce(functionName: string, message: string): void {
  const key = `${functionName}: ${message}`;
  if (emitted.has(key)) return;
  emitted.add(key);
  console.warn(`[login-tool] ${key}`);
}
