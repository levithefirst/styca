export function usd(cents: number): string {
  return "$" + (cents / 100).toFixed(2);
}

export function ckb(n: number, digits = 2): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }) + " CKB";
}

export function ms(n: number | null | undefined): string {
  if (n === null || n === undefined) return "n/a";
  if (n >= 10_000) return (n / 1000).toFixed(1) + " s";
  return Math.round(n) + " ms";
}

export function seconds(n: number | null | undefined): string {
  if (n === null || n === undefined) return "n/a";
  return (n / 1000).toFixed(2) + " s";
}

export function shortHash(h: string | null | undefined, n = 8): string {
  if (!h) return "";
  return h.length > 2 * n + 4 ? `${h.slice(0, n + 2)}...${h.slice(-n)}` : h;
}

export function clock(msVal: number): string {
  const s = Math.max(0, msVal) / 1000;
  return s.toFixed(1) + " s";
}

export function time(t: number | null): string {
  if (!t) return "";
  return new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function dateTime(t: number | null): string {
  if (!t) return "";
  const d = new Date(t);
  return d.toLocaleDateString([], { month: "short", day: "numeric" }) + ", " + time(t);
}
